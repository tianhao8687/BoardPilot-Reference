// Portable task parameters. No session identity, raw prompt, model reply, source file or permission.
import { check, clean, int, number } from '../core/sources.mjs'
import { inspectMove } from '../core/board.mjs'
import { roles } from './project.mjs'
import { finger, now, id } from './store.mjs'
import { executionInput, job, begin } from './tasks.mjs'
import { branches } from './intent.mjs'
const geometric = (k) => k === 'layout' || k === 'silk'
const scope = (p) => ({ board: p.board, rev: p.rev, variant: p.variant })
const json = (v) => Buffer.from(JSON.stringify(v, null, 2))
const hex = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
function only(t, fields) {
  check(
    t &&
      typeof t === 'object' &&
      !Array.isArray(t) &&
      Object.keys(t).length === fields.length &&
      fields.every((k) => Object.hasOwn(t, k)),
    '工作流含未知字段或缺字段',
  )
}
function label(t) {
  const name = clean(t, '公开标签', 72)
  check(
    !/[\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/.test(name) && !/^\s*[+=@-]/.test(name),
    '对外标签不能含路径、控制字符或公式',
  )
  return name
}
const unit = (k) => (geometric(k) ? 'mm' : k === 'procurement' ? 'sets' : null)
const target = (p, kind) =>
  geometric(kind) ? p.g?.ref || null : kind === 'procurement' ? p.ref || null : null
function signature(p, k, ref) {
  // Bind to the actual inputs for each role, independent of operator IDs and the task queue.
  let basis
  if (geometric(k)) basis = [p.g, p.files.envelope?.hash]
  if (k === 'procurement') basis = [p.parts.filter((t) => t.ref === ref), p.ref === ref ? p.dnp : false]
  if (k === 'bench') basis = [p.samples, p.logs]
  if (k === 'plan') basis = [p.reqs, p.plan]
  if (k === 'signal') basis = [p.sch, p.pcb, p.board, p.fw, p.keep]
  return finger([scope(p), k, ref, basis])
}
function decode(raw) {
  if (typeof raw === 'string' && raw.slice(0, 400).includes('"boardpilot.handoff.1"'))
    throw Error('这是旧版本的交接记录，请用只读恢复工具打开，工作流须单独导出')
  check(typeof raw === 'string' && Buffer.byteLength(raw) <= 24000, '请选择小于 24 KB 的 .bpflow 文件')
  let v
  try {
    v = JSON.parse(raw.replace(/^\ufeff/, ''))
  } catch {
    throw Error('工作流不是有效的 JSON')
  }
  check(
    v?.flow?.schema === 'boardpilot.flow.1',
    '工作流版本不支持，请从原版本重新导出。交接记录只能只读恢复',
  )
  only(v, ['flow', 'checksum'])
  const f = v.flow
  only(f, ['schema', 'title', 'scope', 'mode', 'steps'])
  check(f.mode === 'read-only' && v.checksum === finger(f), '工作流权限或摘要不符，拒绝重放')
  only(f.scope, ['board', 'rev', 'variant'])
  label(f.title)
  for (const key of Object.values(f.scope)) label(key)
  check(
    Array.isArray(f.steps) && f.steps.length > 0 && f.steps.length <= branches.length,
    '工作流需选择 1 至 6 项工具',
  )
  const used = new Set()
  for (const s of f.steps) {
    only(s, ['role', 'ref', 'unit', 'value', 'source', 'result'])
    check(branches.includes(s.role) && !used.has(s.role), '不支持该工具或同一工具重复')
    used.add(s.role)
    check(hex(s.source) && hex(s.result) && s.unit === unit(s.role), '基线、结果或单位不符')
    if (s.unit) {
      label(s.ref)
      check(Number.isFinite(s.value), '目标参数须为数字')
      if (geometric(s.role)) number(s.value, '绝对横坐标', 0, 5000)
      else int(s.value, '批量', 1, 1e6)
    } else check(s.ref === null && s.value === null, '该工具无需位号或数值')
  }
  return v
}
export function exportFlow(p, d) {
  check(
    d?.confirm === true && Array.isArray(d.jobs) && d.jobs.length > 0 && d.jobs.length <= 6,
    '请先选择可公开的工具参数',
  )
  const steps = d.jobs.map((uid) => {
    const j = check(
      p.tasks.find((t) => t.id === uid),
      '原任务不存在',
    )
    check(
      branches.includes(j.role) &&
        ['review', 'done'].includes(j.state) &&
        j.result &&
        j.resultHash === finger(j.result),
      '使用已完成的工程工具记录，不包含模型或失效结果',
    )
    check(finger(executionInput(p, j)) === j.input, '任务输入已变化，请重新计算')
    const role = j.role,
      ref = role === 'procurement' ? j.params.ref : target(p, role)
    const value = geometric(role) ? j.params.x : role === 'procurement' ? j.params.lot : null
    return { role, ref, unit: unit(role), value, source: signature(p, role, ref), result: j.resultHash }
  })
  const flow = {
    schema: 'boardpilot.flow.1',
    title: label(d.title),
    scope: scope(p),
    mode: 'read-only',
    steps,
  }
  const content = json({ flow, checksum: finger(flow) })
  decode(content.toString())
  return ['workflow.bpflow', content]
}
function missing(p, k, ref) {
  if (geometric(k)) return !p.g || p.g.readOnly || !p.g.frame || !ref ? '请先选择已确定基准的练习板' : ''
  if (k === 'procurement')
    return !ref || !p.parts.some((t) => t.ref === ref) ? '需选中本板已有报价的位号' : ''
  if (k === 'signal') return !p.pcb?.length || !p.sch?.length ? '请导入双侧网表' : ''
  if (k === 'bench') return !p.samples.length ? '请登记样机' : ''
  if (k === 'plan') return !p.reqs.length ? '请先录入需求' : ''
  return '未知步骤'
}
export function inspectFlow(p, raw) {
  const { flow, checksum } = decode(raw)
  const steps = flow.steps.map((s) => {
    const ref = target(p, s.role)
    const basis = signature(p, s.role, ref)
    return {
      ...s,
      label: roles[s.role],
      target: ref,
      basis,
      changed: basis !== s.source || s.ref !== ref,
      blocked: missing(p, s.role, ref),
    }
  })
  const bind = finger([p.id, p.seq, checksum, steps])
  return {
    checksum,
    bind,
    origin: flow.scope,
    title: flow.title,
    steps,
    target: scope(p),
    frame: p.g?.frame || null,
    originX: p.g?.origin?.[0] ?? null,
    boardWrites: 0,
  }
}
export function replayFlow(p, d, queue) {
  const view = inspectFlow(p, d.raw)
  check(d.confirm === true && view.bind === d.bind, '工作流或目标工程已变化，请重新预览并授权')
  check(
    Array.isArray(d.steps) && d.steps.length > 0 && d.steps.length <= view.steps.length,
    '请明确允许重放的工具',
  )
  const chosen = new Set(),
    inputs = []
  let rebound = false,
    x = null
  for (const step of d.steps) {
    only(step, ['role', 'target', 'value'])
    const s = view.steps.find((t) => t.role === step.role)
    check(s && !chosen.has(step.role) && s.target === step.target, '任务不在原工作流、重复或重绑有误')
    check(!s.blocked, s.blocked)
    chosen.add(step.role)
    check(s.unit ? Number.isFinite(step.value) : step.value === null, '必须重新确认目标数值')
    const params = {}
    let coordinates = null
    if (geometric(step.role)) {
      const n = number(step.value, '绝对横坐标', 0, 5000)
      check(x === null || x === n, '布局和丝印的接口中心不一致')
      const pose = inspectMove(p.g, n, 'layout')
      check(Number.isFinite(p.g.origin?.[0]) && n <= p.g.width, '请核对当前板框、接口基准和图纸原点')
      coordinates = {
        frame: p.g.frame,
        anchorX: n,
        componentX: pose.to,
        originX: p.g.origin[0],
        documentX: Number((pose.to + p.g.origin[0]).toFixed(6)),
      }
      x = n
      params.x = n
    } else if (step.role === 'procurement') {
      params.ref = s.target
      params.lot = int(step.value, '批量', 1, 1e6)
    }
    const changed = s.changed || s.value !== step.value
    rebound ||= changed
    inputs.push({ step, params, source: s, changed, coordinates })
  }
  check(!rebound || d.rebind === true, '请人工确认变更映射')
  const reason = rebound ? clean(d.reason, '新基准依据', 180) : null
  const history = (p.replays ??= [])
  check(history.length < 80, '当前版工作流记录已满')
  const batch = {
    id: id(),
    at: now(),
    name: view.title,
    checksum: view.checksum,
    origin: view.origin,
    target: view.target,
    reason,
    steps: [],
    mode: 'read-only',
    order: false,
    boardWrites: 0,
  }
  for (const { step, params, source, changed, coordinates } of inputs) {
    const j = job(p, step.role, '工作流 · ' + view.title, params, 1)
    j.flow = batch.id
    batch.steps.push({
      role: j.role,
      id: j.id,
      coordinates,
      from: source.ref,
      to: step.target,
      unit: source.unit,
      original: source.value,
      value: step.value,
      source: source.source,
      basis: source.basis,
      expected: source.result,
      changed,
    })
    queue.push(begin(p, j))
  }
  history.unshift(batch)
  return '已授权 ' + batch.steps.length + ' 项只读复算 · ' + batch.name
}
export function replaySummary(p, batch) {
  const steps = batch.steps.map((s) => {
    const t = p.tasks.find((t) => t.id === s.id)
    const first = t?.trials?.[0] || t
    const actual = first?.result ? finger(first.result) : null
    return {
      ...s,
      state: first?.state || 'missing',
      summary: first?.result?.summary || first?.reason || '',
      actual,
      equal: actual ? actual === s.expected : null,
      stale: s.basis !== signature(p, s.role, target(p, s.role)),
    }
  })
  return { ...batch, steps }
}
export function flowReceipt(p, uid) {
  const batch = check(
    p.replays?.find((t) => t.id === uid),
    '没有此版的重放记录',
  )
  const view = replaySummary(p, batch)
  check(!view.steps.some((t) => t.state === 'running'), '请等待工具完成后取回记录')
  return [
    'workflow-receipt.json',
    json({ format: 'boardpilot.flow-result.1', result: view, digest: finger(view) }),
  ]
}
