// A planner can propose scope. The engineer chooses read-only jobs. Never create or retire a geometry approval here.
import { finger, id, now } from './store.mjs'
import { scope, roles } from './project.mjs'
import { dispatch } from './changes.mjs'
import { executionInput } from './tasks.mjs'
import { check, clean, int, quoteForSets } from '../core/sources.mjs'
import { round } from '../core/board.mjs'
import { checkModel } from './intent.mjs'
import { explain } from './planner-contract.mjs'

const only = (d, fields) =>
  check(
    Object.keys(d).every((k) => fields.includes(k)),
    '分工不接受审批、坐标或其他操作',
  )
const availableRoles = ['layout', 'silk', 'procurement', 'signal', 'bench', 'plan']
function basis(p) {
  const r = p.pending
  if (
    !p.g?.fixed ||
    p.g.readOnly ||
    r?.action.kind !== 'silk' ||
    !['pending', 'deferred'].includes(r.state)
  )
    return null
  const fixed = p.decisions.find((v) => v.choice === 'fixed' && v.scope === scope(p))
  const part = p.g.parts.find((v) => v.ref === p.g.ref)
  if (
    !fixed ||
    !part ||
    fixed.action.ref !== part.ref ||
    fixed.action.to !== part.x ||
    round(fixed.action.requested + p.g.silk.delta) !== r.action.to
  )
    return null
  const inputs = finger([
    scope(p),
    fixed,
    p.g,
    r,
    p.files,
    p.ref,
    p.lot,
    p.parts,
    p.dnp,p.assembly,p.omitted,
    p.candidate,
    p.fw,
    p.keep,
    p.sch,
    p.pcb,
    p.samples,
    p.logs,
    p.reqs,
    p.plan,
  ])
  return {
    inputs,
    port: part.ref,
    at: fixed.at,
    source: fixed.source,
    x: part.x,
    text: r.action.ref,
    to: r.action.to,
    proposal: r.id,
    ref: p.ref,
    lot: p.lot,
  }
}
function reusable(p, role, lot) {
  return p.tasks.find((t) => {
    if (
      t.role !== role ||
      t.state !== 'done' ||
      !t.resultHash ||
      t.resultHash !== finger(t.result) ||
      finger(executionInput(p, t)) !== t.input
    )
      return false
    if (role === 'procurement') {
      if (t.params.ref !== p.ref || t.params.lot !== lot) return false
      if (finger(quoteForSets(p,lot)) !== finger(t.result.prices)) return false
    }
    return true
  })
}
// A textual cue is offered for manual selection, never counted as model output.
export function missedCue(text, role, guess, base) {
  const nouns = {
    signal: /引脚|固件|SDA|SCL|代码/i,
    procurement: /采购|报价|核价|库存|备料|缺料|查料|查价/,
    bench: /复测|样机|返修|测试记录/,
    plan: /需求|方案/,
  }
  if (!nouns[role] || guess[role]) return null
  const words = text.normalize('NFKC')
  const clauses = words.split(/[，,。；;！!？?\n]/).filter((c) => nouns[role].test(c))
  if (
    clauses.some((c) =>
      /不|勿|别|禁止|仅保留|保持|先放|无需|暂缓|取消|跳过|只读旧|停止|无须|推迟|下次/.test(c),
    )
  )
    return null
  const entry = clauses.find((c) =>
    /核对|核算|核价|查价|对照|检查|查看|复测|验证|复核|查一下|盘点|列出|比较|新建|创建|评估/.test(c),
  )
  if (!entry) return null
  const shadow = { ...guess, [role]: true }
  if (role === 'procurement') {
    const all = [...words.matchAll(/(?<![.\d+\-−±])(\d+)\s*(套|块|片)/g)]
    if (all.length !== 1 || !entry.includes(all[0][0])) return null
    shadow.lot = Number(all[0][1])
  }
  const checked = checkModel(shadow, words, { layout: base.port, procurement: base.ref })
  if (!checked.steps.includes(role) || (role === 'procurement' && !checked.lot)) return null
  return { line: entry.trim().slice(0, 120), lot: role === 'procurement' ? checked.lot : null }
}
function rowOf(p, base, role, plan, manual) {
  const a = plan?.observed.parsed
  const raw = manual
    ? '手动选择'
    : !a[role]
      ? '未提出'
      : role === 'layout' && a.x_mm != null
        ? 'X ' + a.x_mm + ' mm'
        : role === 'procurement' && a.lot != null
          ? a.lot + ' 套'
          : '提出'
  const picked = manual || plan.steps.includes(role)
  const row = { role, label: roles[role], raw, picked, mode: 'skip', detail: '未纳入本次分工' }
  const deny = (detail) => ({ ...row, mode: 'blocked', detail })
  if (role === 'layout')
    return deny(base.port + ' 已固定 ' + base.x + ' mm。若需再改，请先回板图解除固定。')
  if (role === 'silk')
    return {
      ...row,
      mode: 'pending',
      detail: base.text + ' 按固定位置排到 ' + base.to + ' mm。原候选保留，需回板图单独审批。',
    }
  if (!picked && a?.[role]) return deny('原文含保留或否定要求，已挡住这项工作。')
  if (!picked) {
    const cue = missedCue(p.replanning.text, role, a, base)
    if (!cue) return row
    row.cue = cue
  }
  const lot = manual ? p.replanning.lot : (row.cue?.lot ?? plan.lot)
  if (role === 'procurement') {
    if (!lot) return deny('未能确定批量或位号。手动分工可重新填入。')
    if (!p.parts.some((r) => r.ref === p.ref)) return deny('缺少对应物料或价格表。')
    row.lot = lot
    row.ref = p.ref
  }
  if (role === 'bench' && !p.samples.length) return deny('没有样机板号。请先登记。')
  if (role === 'signal' && !p.pcb.length && !p.sch.length) return deny('缺少网络端点。')
  if (role === 'plan' && !p.reqs.length) return deny('没有可核对的需求。')
  const prior = reusable(p, role, lot)
  if (prior)
    return { ...row, mode: 'reuse', job: prior.id, hash: prior.resultHash, detail: prior.result.summary }
  return {
    ...row,
    mode: 'run',
    detail:
      role === 'procurement'
        ? p.ref + ' 单算 ' + lot + ' 套，不更改原来的 ' + p.lot + ' 套。'
        : {
            bench: '按当前实装列出复测项。',
            signal: '用当前网表和固件核对。',
            plan: '复算现有需求与预算。',
          }[role],
  }
}
export function replanView(p) {
  const base = basis(p)
  if (!base) return null
  const proposal = p.replanning,
    out = { base }
  if (!proposal) return out
  if (proposal.inputs !== base.inputs) return { ...out, stale: true }
  const draft = { id: proposal.id, text: proposal.text, model: proposal.model }
  const job = proposal.job && p.tasks.find((t) => t.id === proposal.job)
  const previous = p.replans?.find((r) => r.id === proposal.id)
  if (previous) return { ...out, draft, receipt: previous }
  let result = null
  if (proposal.model) {
    draft.job = proposal.job
    if (!job || job.state !== 'done')
      return { ...out, draft, state: job?.state || 'failed', reason: job?.reason }
    if (
      job.role !== 'model' ||
      job.run !== 1 ||
      proposal.text !== job.goal ||
      job.params.model !== proposal.model ||
      job.resultHash !== finger(job.result) ||
      job.input !== finger(executionInput(p, job))
    )
      return { ...out, stale: true }
    result = explain(executionInput(p, job), job.result.observed)
  }
  const rows = availableRoles.map((role) => rowOf(p, base, role, result, !result))
  const token = finger([proposal, base, job?.resultHash, rows])
  return {
    ...out,
    draft,
    state: 'ready',
    rows,
    token,
    warnings: result?.warnings || [],
    predicted: result?.observed.parsed || null,
  }
}
export function replanAction(p, d, queue) {
  const base = check(basis(p), '需要人工接管并固定接口，且保留待审丝印')
  check(d.base === base.inputs, '人工位置或资料已变化，请在当前板图重新分工')
  const prev = p.tasks.find((t) => t.id === p.replanning?.job)
  if (d.op === 'read' || d.op === 'manual') {
    only(d, d.op === 'read' ? ['op', 'text', 'model', 'base', 'consent'] : ['op', 'text', 'lot', 'base'])
    check(prev?.state !== 'running', '仍有分工在规划，请等待或取消')
    const text = clean(d.text, '本次说明', 500)
    const pending = { id: id(), inputs: base.inputs, at: now(), text, model: null }
    if (d.op === 'read') {
      check(d.consent === true && ['qwen', 'phi'].includes(d.model), '请明确本次模型与授权')
      const [job] = dispatch(p, { steps: ['model'], goal: text, model: d.model, budget: 1 }, queue)
      pending.job = job.id
      pending.model = d.model
      job.forReplanning = pending.id
    } else {
      check(
        d.lot == null || typeof d.lot === 'number' || (typeof d.lot === 'string' && /^\d*$/.test(d.lot)),
        '请填写整数批量',
      )
      pending.lot = d.lot == null || d.lot === '' ? null : int(d.lot, '批量', 1, 1000000)
    }
    p.replanning = pending
    return d.op === 'read' ? '接管后按新说明规划 · 单次只读' : '手工指定接管后的工作'
  }
  only(d, ['op', 'token', 'base', 'steps', 'reason', 'confirm', 'manual'])
  check(d.op === 'confirm' && d.confirm === true, '请核对本次范围')
  const v = replanView(p)
  check(v.state === 'ready' && v.token === d.token, '分工或依赖已变化，请重新核对')
  const reason = clean(d.reason, '确认依据', 220)
  check(
    Array.isArray(d.steps) &&
      d.steps.length > 0 &&
      d.steps.length <= 4 &&
      new Set(d.steps).size === d.steps.length,
    '请明确选取不重复的只读任务',
  )
  const chosen = d.steps.map((k) =>
    check(
      v.rows.find((r) => r.role === k && ['reuse', 'run'].includes(r.mode)),
      '不能在分工时改动、批准或接用受阻项',
    ),
  )
  const manual = chosen
    .filter((r) => r.cue)
    .map((r) => r.role)
    .sort()
  check(
    Array.isArray(d.manual ?? []) && finger([...(d.manual ?? [])].sort()) === finger(manual),
    '请逐项确认由工程师补选的工作',
  )
  const rolesToRun = chosen.filter((r) => r.mode === 'run').map((r) => r.role)
  const lot = chosen.find((r) => r.role === 'procurement')?.lot
  const jobs = rolesToRun.length
    ? dispatch(p, { steps: rolesToRun, goal: p.replanning.text, lot, budget: 1 }, queue)
    : []
  const links = chosen.map((r) => ({
    role: r.role,
    mode: r.mode,
    lot: r.lot,
    job: r.job || jobs.find((j) => j.role === r.role).id,
    prior: r.hash,
  }))
  const receipt = {
    id: v.draft.id,
    at: now(),
    base,
    reason,
    scope: scope(p),
    request: v.draft,
    rows: v.rows,
    links,
    manual,
    modelHash: prev?.resultHash ?? null,
    predicted: v.predicted,
    warnings: v.warnings,
    approval: false,
    writes: 0,
  }
  ;(p.replans ??= []).unshift(receipt)
  return '重新分工 · 复用 ' + (chosen.length - jobs.length) + ' 项，新增 ' + jobs.length + ' 项只读检查'
}
export function replanRecords(p) {
  return (p.replans || []).map((r) => ({
    ...r,
    outcomes: r.links.map((l) => {
      const j = p.tasks.find((j) => j.id === l.job)
      const current =
        j?.resultHash &&
        finger(j.result) === j.resultHash &&
        j.state === 'done' &&
        j.input === finger(executionInput(p, j)) &&
        (!l.prior || l.prior === j.resultHash)
      return {
        job: l.job,
        role: l.role,
        state: j?.state || 'missing',
        hash: j?.resultHash,
        summary: j?.result?.summary || j?.reason,
        current: !!current,
      }
    }),
  }))
}
