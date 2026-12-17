import{importElectrical}from'./mlcc.mjs'
import {importComparison}from'./order.mjs'
import { readSchNet } from './source-map.mjs'
import { parseEnvelope } from './envelope.mjs'
import { readFileSync } from 'node:fs'
import { budgetCSV, evaluate, readModule } from '../core/budget.mjs'
import { join } from 'node:path'
import { primary, second, pads } from '../fixtures/kit.mjs'
import { now, id, finger } from './store.mjs'
import {
  parseParts,
  parseNet,
  parseLogs,
  requirements,
  clean,
  check,
  int,
  number,
  trace,
  quote,
  power,
  csv,
} from '../core/sources.mjs'
import { parseBom, inspectArchive } from './fabrication.mjs'
import { parsePCB, round } from '../core/board.mjs'
export const labels = {
  envelope: '三维装配包',
  budget: '方案预算表',
  template: '模块与测试模板',
  pcb: 'PCB 网表',
  sch: '原理图网表',
  geometry: 'PCB 源码',
  drawings: '开孔尺寸表',
  bom: '装配 BOM',
  parts: '物料与报价',
  orderCheck:'人工订单对照',
  datasheet:'电容物性证据',
  fw: '固件定义',
  input: '需求原文',
  log: '样机记录',
  placement: '贴装坐标',
  manual: '手册摘录',
  reproduction: '复现记录',
  confirmation: '确认证据',
  manufacture: '制造资料',
  binary: '固件文件',
  source: '工程归档',
  drc: '规则报告',
}
export const roles = {
  layout: '布局',
  silk: '丝印',
  procurement: '采购',
  signal: '引脚核对',
  bench: '样机验证',
  plan: '方案',
  model: '本地规划',
}
export const fixture = (file) => readFileSync(join('fixtures', file))
export const raw = (bytes) =>
  new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(
    bytes,
  )
export function scope(p) {
  return [p.id, p.slot || p.board, p.rev, p.variant].join('/')
}
export const requirementKey = (p) => finger([p.reqs, p.plan.interfaces, p.plan.modules])
export const needsBudgetReview = (p) => !!p.plan.budget && p.budgetBasis !== requirementKey(p)
export function deps(p) {
  // Missing dependencies must survive JSON round trips in handoff and saved baselines.
  const g = p.g
  return {
    pose: finger(g?.parts),
    envelope: p.files.envelope?.hash ?? null,
    board: finger([g?.width, g?.height, g?.holes, g?.frame]),
    silk: finger(g?.silk),
    nets: finger([p.files.sch?.hash, p.files.pcb?.hash]),
    procurement: finger([p.ref, p.lot, p.dnp, p.parts, p.variant, p.candidate,p.assembly,p.omitted,p.capConditions,p.electrical,p.files.orderCheck?.hash]),
    firmware: finger([p.fw.text, p.fw.target, p.files.binary?.hash]),
    probe: p.probe ? finger([p.probe, p.keep]) : null,
    measurements: p.measurements?.length ? finger(p.measurements) : null,
    bench: finger([p.samples, p.logs]),
    scopeChanges: p.replans?.length
      ? finger([
          p.replans,
          p.replans.flatMap((r) =>
            r.links.map((l) => {
              const t = p.tasks.find((j) => l.job === j.id)
              return [t?.state, t?.resultHash, t?.input]
            }),
          ),
        ])
      : null,
    requirements: finger([p.reqs, p.plan]),
    attachments: finger(Object.entries(p.files).map(([k, v]) => [k, v.hash])),
  }
}
export function impact(old, next) {
  const affected = new Set()
  for (const [k, v] of Object.entries(next)) {
    // Older packets omitted missing values. Do not mark a missing field as a change.
    if ((old[k] ?? null) === (v ?? null)) continue
    for (const row of {
      envelope: ['插拔与装配', '结构与间距'],
      pose: ['工程副本', '贴装坐标', '结构与间距', '制造文件', '布线与 DRC'],
      board: ['板框检查', '结构与间距', '工程副本', '制造文件'],
      silk: ['工程副本', '丝印与间距', '制造文件'],
      nets: ['电气连接', '引脚核对', '网表与布线'],
      procurement: ['采购明细'],
      firmware: ['固件与接口验证'],
      probe: ['固件与接口验证'],
      measurements: ['样机记录', '测量原件'],
      bench: ['样机记录'],
      scopeChanges: ['接管后分工'],
      requirements: ['需求与验证计划'],
      attachments: ['附件清单'],
    }[k] || [])
      affected.add(row)
  }
  return [...affected]
}
export function parsePlacement(text) {
  const rows = csv(text)
  return rows.map((r, i) => {
    const ref = clean(r.Designator || r.ref, '坐标位号')
    const val = (v) => {
      check(/^[-+]?\d+(\.\d+)?(mm|mil)$/.test(v), '坐标需带 mm 或 mil')
      return round(parseFloat(v) * (v.endsWith('mil') ? 0.0254 : 1))
    }
    const x = val(r['Ref X'] || r['Mid X']),
      y = val(r['Ref Y'] || r['Mid Y'])
    const angle = number(r.Rotation, '角度', -360, 360)
    return { line: i + 2, ref, x, y, angle, side: r.Layer, pack: r.Footprint || r['封装'] || '' }
  })
}
export function placementStatus(p) {
  if (!p.xy?.length) return '缺少贴装坐标'
  if (!p.g || p.g.unbounded) return '没有可比板框或基准'
  const rows = p.xy
  if (rows.length !== p.g.parts.length) return '器件数量不符'
  for (const part of p.g.parts) {
    const candidates = rows.filter((r) => r.ref === part.ref)
    const a = candidates[0]
    if (
      candidates.length !== 1 ||
      Math.abs(a.x - (part.x + p.g.origin[0])) > 0.02 ||
      Math.abs(a.y - (part.y + p.g.origin[1])) > 0.02 ||
      (a.angle - part.rotation) % 360 !== 0 ||
      a.side !== (part.side === 'top' ? 'T' : 'B')
    )
      return part.ref + ' 位置、面别、角度或身份不符'
  }
  return ''
}
export function importSource(store, p, kind, name, bytes, extra = {}) {
  check(Object.hasOwn(labels, kind), '请指定资料类型')
  name = clean(name, '文件名', 128)
  if (p.index) {
    if (kind === 'source' || kind === 'pcb')
      throw Error('原始工程和 PCB 端点受只读索引保护。可用新版工程另建索引，或从 PCB 源码比较新版。')
    if (kind === 'sch')
      check(
        p.index.mode === 'sheets' &&
          p.index.source === p.files.source?.hash &&
          p.index.geometry === p.files.geometry?.hash,
        '仅 PCB 模式或来源已变化，请补齐图页后另建索引',
      )
  }
  check(!/[\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..', '非法文件名')
  check(bytes.length && bytes.length <= 8 * 1024 * 1024, '空文件或超过 8 MB')
  const binary = ['binary', 'source', 'manufacture', 'envelope'].includes(kind)
  const text = binary ? '' : raw(bytes),
    hash = store.put(bytes)
  const ref = { name, hash, size: bytes.length, at: now(), board: p.board, rev: p.rev, variant: p.variant }
  if (kind === 'envelope') p.envelope = parseEnvelope(p, bytes)
  if (kind === 'drawings') {
    check(p.g && !p.g.readOnly, '当前只对有锚点定义的练习板开放基准确认')
    const rows = csv(text),
      seen = new Set()
    check(rows.length <= 50, '一次最多 50 张开孔图')
    const drawings = rows.map((r, i) => {
      const name = clean(r.drawing, '图纸编号')
      check(!seen.has(name), '同一图纸编号存在多行，请先区分版本')
      check(r.ref === p.g.ref, '开孔表位号与已绑定接口不符')
      seen.add(name)
      return {
        name,
        x: number(r.x_mm, '中心 X', 0, p.g.width),
        frame: r.frame || null,
        line: i + 2,
        source: hash,
      }
    })
    p.g.drawings = drawings
    p.g.frame = null
    p.g.active = null
    p.g.recommended = null
  }
  if (kind === 'budget') {
    p.plan.budget = budgetCSV(text)
    const rows=csv(text)
    p.budgetSource={name,hash,at:ref.at,options:structuredClone(p.plan.budget.options),records:['A','B'].map(s=>rows.map((r,i)=>r.side===s?i+1:null).filter(Boolean))}
    p.budgetBasis = requirementKey(p)
  }
  if (kind === 'template') {
    check(bytes.length < 4096, '模板过大，请仅提供结构化模块参数')
    p.template = readModule(JSON.parse(text))
  }
  if (kind === 'bom') p.bom = parseBom(text)
  if (kind === 'manufacture') p.fab = inspectArchive(bytes)
  if(kind==='datasheet')importElectrical(p,text,ref)
  if(kind==='orderCheck')p.orderCheck=importComparison(p,text)
  if (kind === 'parts') {
    p.parts = parseParts(text)
    p.ref = p.parts[0].ref
    p.candidate = null
    p.dnp = false
    p.omitted=[]
  }
  if (kind === 'input') {
    p.reqs = requirements(text)
    p.plan.source = text
  }
  if (kind === 'pcb' || kind === 'sch') {
    const net =
      p.index && kind === 'sch'
        ? readSchNet(text, p.index)
        : parseNet(text, { board: p.board, page: extra.page || name })
    check(
      net.some((n) => n.board === p.board),
      '没有当前板卡的端点，请先重新绑定板卡',
    )
    p[kind] = net
    if (p.index && kind === 'sch') p.index.enet = hash
  }
  if (kind === 'geometry') {
    const { g, nets, board } = parsePCB(text)
    check(!p.g && !p.pcb.length && !p.sch.length, '请从空项目导入 PCB，避免覆盖已有绑定')
    p.board = board
    p.g = g
    p.pcb = nets
    p.sourceType = 'import'
    ref.board = board
  }
  if (kind === 'fw') {
    check(!text.includes('\0') && text.length < 600000, '请选择纯文本头文件')
    p.fw = { name, text, target: extra.target?.trim() || '' }
  }
  if (kind === 'log') {
    const records = parseLogs(text)
    for (const r of records) {
      const sample = p.samples.find((s) => s.id === r.sample)
      const seen = p.logs.some((row) => row.hash === hash && row.line === r.line)
      if (!seen)
        p.logs.push({
          ...r,
          id: id(),
          hash,
          file: name,
          linked: !!sample && sample.part === r.part && sample.build === r.build && !!r.condition,
          at: now(),
          epoch: sample?.epoch ?? null,
        })
    }
  }
  if (['reproduction', 'confirmation'].includes(kind))
    check(text.trim() && text.length < 250000 && !text.includes('\0'), '请导入可定位行号的纯文本')
  if (kind === 'manual') {
    check(text.length <= 250000 && !text.includes('\0'), '仅接收 UTF-8 或 UTF-16LE 手册文字摘录')
    p.manual = text
      .split(/\r?\n/)
      .map((v, i) => ({ text: v, line: i + 1 }))
      .filter((v) => v.text.trim())
  }
  if (kind === 'placement') p.xy = parsePlacement(text)
  if (kind === 'drc') {
    const obj = JSON.parse(text)
    const r = obj.rules || obj
    check(
      Array.isArray(r.violations) && r.failedItems === 0 && r.totalCount === r.violations.length,
      '报告不完整，不能据此判断',
    )
    p.priorRules = p.rules
    p.rules = r
    p.ruleInput = finger(p.g)
    p.externalRules = true
  }
  for (const row of p.findings || []) {
    if (
      !row.withdrawn &&
      (row.kind === kind || kind === 'confirmation' || kind === 'reproduction') &&
      p.files[kind]?.hash !== hash
    ) {
      row.withdrawn = now()
      row.reason = '文件变更，需重新确认'
    }
  }
  if (p.files[kind]) p.archive.push({ kind, ...p.files[kind] })
  p.files[kind] = ref
  return ref
}
export function makeProject(store, { name, rev, board, variant, kit, text }) {
  const k = kit === 'H1' ? second : kit === 'K1' ? primary : null
  const p = {
    id: id(),
    seq: 0,
    name: clean(name, '项目名'),
    rev: clean(rev || 'A', '版本', 32),
    board: k?.board || clean(board || 'main', '板卡'),
    variant: clean(variant || '标准装配'),
    created: now(),
    parent: null,
    kit: k ? kit : null,
    sourceType: k ? 'coupon' : 'blank',
    files: {},
    archive: [],
    reqs: [],
    plan: { source: '', capacity: null, current: null, modules: [], interfaces: [], notes: '' },
    tasks: [],
    history: [],
    decisions: [],
    pending: null,
    copies: [],
    g: null,
    lot: 100,
    parts: [],
    dnp: false,
    candidate: null,
    ref: '',
    sch: [],
    pcb: [],
    fw: { text: '', target: '', name: 'config.h' },
    keep: 'pcb',
    samples: [],
    logs: [],
    requests: [],
    releases: [],
    rules: null,
    manual: [],
    notes: [],
    xy: [],
  }
  if (k) {
    const h = kit === 'H1',
      native = JSON.parse(fixture(kit + '/before.json'))
    const parts = k.parts.map(([ref, x, y, rotation, w, h, kind, pins]) => {
      const o = check(
        native.parts.find((t) => t.ref === ref),
        '练习板源数据不完整',
      )
      return {
        ref,
        id: o.id,
        uid: o.uid,
        x: round(o.x * 0.0254 - k.origin[0]),
        y: round(o.y * 0.0254 - k.origin[1]),
        rotation: (o.angle + 360) % 360,
        w,
        h,
        kind,
        pads: pads(kind, w, h, pins),
        locked: o.locked,
        side: o.layer === 1 ? 'top' : 'bottom',
        routed: false,
        dx: 0,
        dy: 0,
      }
    })
    const port = parts.find((x) => x.kind === 'port')
    const g = {
      origin: k.origin,
      doc: native.p.uuid,
      page: k.page,
      ref: port.ref,
      parts,
      width: k.width,
      height: k.height,
      holes: k.holes,
      frame: 'front-left',
      silk: { text: k.silk[0], x: k.silk[1], y: k.silk[2], delta: round(k.silk[1] - port.x) },
      fixed: false,
      hard: null,
      tolerance: 0.02,
      recommended: h ? 41.5 : 28,
      drawings: h
        ? [{ name: 'R7', x: 41.5 }]
        : [
            { name: 'C2', x: 28 },
            { name: 'C3', x: 29 },
          ],
    }
    p.g = g
    p.lot = h ? 36 : 100
    if (!h)
      p.samples = ['B01', 'B02'].map((key) => ({
        id: key,
        part: 'A',
        ref: 'C8',
        build: 'fw-b.3',
        rev: p.rev,
        variant: p.variant,
        epoch: 0,
        changes: [],
      }))
    for (const [kind, file] of [
      ['input', 'requirements.txt'],
      ['pcb', kit + '/before.enet'],
      ['sch', kit + '/schematic.enet'],
      ['placement', kit + '/before-position.csv'],
      ['parts', h ? 'holdout.csv' : 'quotes.csv'],
      ['fw', h ? 'holdout.h' : 'board_config.h'],
      ['drc', kit + '/before.json'],
      ...(h ? [] : [['log', 'samples.csv']]),
    ]) {
      if (h && kind === 'input') continue
      importSource(store, p, kind, file.split('/').at(-1), fixture(file), {
        target: h ? 'R7' : 'Rev.C draft',
        page: kind === 'pcb' ? k.doc : k.page,
      })
    }
    p.externalRules = false
    p.plan.interfaces = trace(p).map(
      (r) => r.name + ' · ' + r.ends.map((t) => t.ref + '.' + t.pin).join(' ↔ '),
    )
    p.plan.modules = ['控制器', '传感器'].map((name) => ({ name, domain: '', level: '', license: false }))
  } else if (text?.trim()) importSource(store, p, 'input', '需求.txt', Buffer.from(text))
  return p
}
export function logState(s, row) {
  if (!row.linked) return '待关联'
  if (!s || s.id !== row.sample || s.epoch !== row.epoch || s.part !== row.part || s.build !== row.build)
    return '需复测'
  return '条件匹配'
}
// A matching acquisition context is not a verdict. NACK can even be expected in some transfers.
export const explicitResult = (row) =>
  /^(?:NACK|FAIL|FAILED|NG|不通过|失败)$/i.test(row.result?.trim() || '')
export function benchStatuses(p) {
  const map = new Map(
    p.samples.map((sample) => [
      sample.id,
      { sample, current: new Set(), old: new Map(), alerts: [], reviewed: [] },
    ]),
  )
  for (const r of p.logs) {
    const g = map.get(r.sample)
    if (!g || !r.linked) continue
    const key = JSON.stringify([r.point, r.channel, r.condition, r.unit])
    if (logState(g.sample, r) === '条件匹配') {
      g.current.add(key)
      if (explicitResult(r)) {
        const ack = r.checks?.at(-1)?.state === 'seen'
        g[ack ? 'reviewed' : 'alerts'].push(r)
      }
    } else g.old.set(key, r)
  }
  return [...map.values()].map((g) => {
    const outstanding = [...g.old].filter(([key]) => !g.current.has(key)).map(([, r]) => r)
    return {
      sample: g.sample,
      matched: g.current.size,
      retest: !g.current.size || !!outstanding.length,
      outstanding,
      alerts: g.alerts,
      reviewed: g.reviewed,
    }
  })
}
export function benchSummary(p) {
  return benchStatuses(p).map((g) => ({
    id: g.sample.id,
    retest: g.retest,
    conditions: g.matched,
    missing: g.outstanding.length,
    attention: g.alerts.length,
    reviewed: g.reviewed.length,
  }))
}
export function checkPlan(plan) {
  const missing = plan.modules.flatMap((m) =>
    [!m.domain && m.name + ' 电源域', !m.level && m.name + ' 电平', !m.license && m.name + ' 授权'].filter(
      Boolean,
    ),
  )
  return { missing, energy: power(plan), ...(plan.budget ? { budget: evaluate(plan.budget) } : {}) }
}
export function handoff(p) {
  return {
    schema: 'boardpilot.handoff.1',
    scope: scope(p),
    family: p.family || p.id,
    slot: p.slot || p.board,
    sourceBoard: p.board,
    seq: p.seq,
    at: now(),
    baseline: deps(p),
    sources: p.files,
    constraints: {
      ref: p.g?.ref,
      fixed: p.g?.fixed,
      x: p.g?.parts.find((r) => r.ref === p.g.ref)?.x,
      hard: p.g?.hard,
      frame: p.g?.frame,
    },
    decisions: p.decisions,
    pending: p.pending,
    parked: p.parked || [],
    refusals: p.history.filter((r) => r.state === 'rejected' || r.state === 'obsolete'),
    work: p.tasks.map((j) => ({
      id: j.id,
      role: j.role,
      goal: j.goal,
      run: j.run,
      state: j.state,
      worker: j.worker,
      reason: j.reason,
      result: j.result,
      resultHash: j.result ? finger(j.result) : null,
      dependencies: j.dependencies,
      next: j.state === 'done' ? '复查产物' : '从当前基线重算，禁止直接写',
    })),
    permissions: ['read-scoped-result', 'submit-proposal'],
    cloud: false,
  }
}
