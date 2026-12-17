// Export variants only from a checked, complete population list.
// A "not in BOM" flag is not taken as proof of a matching assembly drawing.
import { unzipSync, zipSync } from 'fflate'
import Papa from 'papaparse'
import { clean, check, int, csv } from '../core/sources.mjs'
import {
  fixture,
  raw,
  makeProject,
  importSource,
  placementStatus,
  scope,
  deps,
  parsePlacement,
} from './project.mjs'
import { fabrication, parseBom } from './fabrication.mjs'
import { sha } from './eda.mjs'
import { finger, now, id } from './store.mjs'
import { probeView, packFirmware } from './probe.mjs'
const json = (v) => Buffer.from(JSON.stringify(v, null, 2))
const basis = (p) => finger([scope(p), deps(p), p.rules, p.ruleInput, p.manufacturingDemo])
const text = (v) => (Array.isArray(v) ? v.join('、') : String(v))
export function createMount(db, source, seq, d) {
  return db.transaction(() => {
    const src = db.read(source)
    check(src.seq === seq && d.confirm === true, '需确认新建独立样例')
    const mode = d.mode
    check(['full', 'negative'].includes(mode), '无此对照')
    const index = JSON.parse(fixture('mount/index.json'))[mode]
    const payload = fixture('mount/' + mode + '.zip')
    check(sha(payload) === index.sha, '样例来源摘要不一致')
    const files = unzipSync(payload)
    for (const [name, digest] of Object.entries(index.files))
      check(files[name] && sha(files[name]) === digest, '原生试验资料不一致')
    const part = unzipSync(files['Logger-B.zip'])['Logger-B/pcb/Main.epcb2']
    const p = makeProject(db, {
      name: mode === 'full' ? '装配评审 · 全量基线' : '装配评审 · C8 异常对照',
      rev: 'B',
      variant: '工程对照',
    })
    p.family = p.id
    p.slot = '试片'
    importSource(db, p, 'geometry', 'Main.epcb2', Buffer.from(part))
    for (const [kind, file] of [
      ['source', 'Logger-B.zip'],
      ['placement', 'position.csv'],
      ['bom', 'bom.csv'],
      ['manufacture', 'gerber.zip'],
      ['drc', 'rules.json'],
    ])
      importSource(db, p, kind, file, Buffer.from(files[file]))
    p.manufacturingDemo = { mode, receipt: index.sha, case: index.source }
    db.save(p, 'mount', '新建独立装配试片 · ' + index.source)
    db.set('current', p.id)
    db.set('nav:' + p.id, { page: 'release', selected: 'C8', signal: 'SDA' })
    return p.id
  })
}
export function mountView(p) {
  const f = fabrication(p),
    blocked = []
  if (!p.g || p.g.unbounded) blocked.push('缺已确认的板框')
  if (!p.files.geometry) blocked.push('请在独立项目绑定 PCB 原文件')
  if (!p.files.bom || !p.files.placement || !p.files.manufacture)
    blocked.push('缺全量 BOM、贴装坐标或制板图包')
  else {
    const xy = placementStatus(p)
    if (xy) blocked.push(xy)
    if (f.fitted !== f.bom) blocked.push('请输入未筛选的全装 BOM，明确在下方选择不装件')
    blocked.push(...f.mismatches.slice(0, 10))
    if (f.error || f.restrictions.length || !f.edge.endsWith('相符') || !f.holes.endsWith('相符'))
      blocked.push('制板图单位、图层、板框或孔位缺证据')
    if (
      !p.rules ||
      p.rules.state !== 'passed' ||
      p.rules.failedItems ||
      p.rules.violations.length ||
      p.ruleInput !== finger(p.g)
    )
      blocked.push('规则报告未过、缺失或与当前板不符')
  }
  const base = basis(p)
  return {
    base,
    blocked,
    unknown: f.unknown,
    refs: (p.bom || []).map((t) => t.ref),
    ready: !blocked.length,
    lots: (p.trials || []).map((t) => ({ ...t, obsolete: t.base !== base })),
    production: false,
  }
}
function tabular(rows) {
  check(rows.length > 0, '不可导出空装配')
  for (const row of rows)
    for (const v of Object.values(row))
      check(
        !/^\s*[=+@-]/.test(String(v)) || /^[+-]?\d+(\.\d+)?(mm|mil)?$/.test(String(v)),
        '资料含可疑表格公式，请人工核实原件',
      )
  const str = Papa.unparse(rows, { delimiter: '\t', newline: '\r\n', quotes: true })
  return Buffer.from('\uFEFF' + str + '\r\n', 'utf16le')
}
const nowAt = () => new Date().toISOString()
function proofBytes(db, p, d, v) {
  const omit = new Set(d.omit),
    files = {},
    proof = {}
  const add = (name, bytes) => {
    files[name] = bytes
    proof[name] = sha(bytes)
  }
  const read = (k) => db.get(p.files[k].hash)
  const bom = csv(raw(read('bom'))),
    xy = csv(raw(read('placement')))
  check(
    bom.every((b) => b.Designator && b.Quantity && b.Footprint) &&
      xy.every(
        (t) =>
          t.Designator && t['Ref X'] && t['Ref Y'] && t['Mid X'] && t['Mid Y'] && t.Layer && t.Footprint,
      ),
    '装配导出需嘉立创英文 CSV 全量表头，含 Ref 与 Mid 两组坐标',
  )
  const fitted = bom.flatMap((row) => {
    const refs = row.Designator.split(/[,，;\s]+/)
      .filter(Boolean)
      .filter((x) => !omit.has(x))
    return refs.length ? [{ ...row, Designator: refs.join(','), Quantity: String(refs.length) }] : []
  })
  const positions = xy.filter((r) => !omit.has(r.Designator))
  const summary = positions.map((t) => {
    for (const k of ['Mid X', 'Mid Y', 'Ref X', 'Ref Y'])
      check(/^[-+]?\d+(\.\d+)?mm$/.test(t[k]), '所有贴装坐标都需保留 mm 单位')
    return {
      ref: t.Designator,
      origin: [t['Ref X'], t['Ref Y']],
      centre: [t['Mid X'], t['Mid Y']],
      layer: t.Layer,
      rotation: t.Rotation,
      pack: t.Footprint,
    }
  })
  const expected = v.refs.filter((t) => !omit.has(t)).sort()
  const bomBytes = tabular(fitted),
    xyBytes = tabular(positions)
  for (const result of [parseBom(raw(bomBytes)), parsePlacement(raw(xyBytes))])
    check(finger(result.map((t) => t.ref).sort()) === finger(expected), '装配文件重新读取不符')
  add('review/BOM.csv', bomBytes)
  add('review/Position.csv', xyBytes)
  add('board/Gerber.zip', read('manufacture'))
  add('board/board.epcb2', read('geometry'))
  add('board/rules.json', read('drc'))
  if (p.files.source) add('board/original-archive.bin', read('source'))
  add('reference/full-BOM.csv', read('bom'))
  add('reference/full-Position.csv', read('placement'))
  let firmware = '未提供本板固件'
  if (p.files.binary) {
    add('firmware/submitted.bin', read('binary'))
    firmware = '原件存档，未确认目标或烧录状态'
  }
  if (p.manufacturingDemo) {
    add('reference/independent-RP2040.zip', packFirmware())
    firmware = '独立 RP2040 参考工程，未验证与本试片硬件兼容'
  }
  const issues = [
    '仅限装配文件复核，不得投产',
    '无实物签核',
    '贴装角度仅核对源图，未确认机器零角、吸嘴和面别约定',
    '未复核钢网开口与不装件关系',
    firmware,
  ]
  const missing = v.unknown.filter((t) => !omit.has(t))
  if (missing.length) issues.push(missing.length + ' 个已装件缺少制造商料号')
  const review = {
    format: 'boardpilot.variant.1',
    scope: scope(p),
    board: p.board,
    rev: p.rev,
    variant: d.variant,
    trial: d.batch,
    qty: d.qty,
    reason: d.reason,
    at: nowAt(),
    baseline: v.base,
    unit: 'mm',
    rotation: 'deg',
    excluded: [...omit].sort(),
    included: expected,
    mount: summary,
    issues,
    missing,
    production: false,
    physical: false,
    order: false,
    hashes: proof,
  }
  add(
    'REVIEW-ONLY.txt',
    Buffer.from(
      [
        '仅限工程师复核，不得投产或下单。',
        'review 含筛选后的全套装配表。reference 仅供对照，包含未筛选原件。',
        '不装件 ' + text(review.excluded),
        ...issues,
      ].join('\r\n'),
    ),
  )
  files['review.json'] = json(review)
  const bytes = Buffer.from(zipSync(files, { level: 6 }))
  check(bytes.length <= 32000000, '交接包超过 32 MB，请拆分来源附件')
  const unpacked = unzipSync(bytes)
  for (const [k, h] of Object.entries(proof)) check(sha(unpacked[k]) === h, '装配包重读错误')
  return { review, bytes }
}
export function prepareMount(db, p, d) {
  const view = mountView(p)
  check(d.confirm === true && d.base === view.base, '请重新确认装配基线和不装件')
  check(view.ready, view.blocked.join('。'))
  check(
    Array.isArray(d.omit) &&
      new Set(d.omit).size === d.omit.length &&
      d.omit.every((t) => view.refs.includes(t)) &&
      d.omit.length < view.refs.length,
    '不装位号未知、重复或整板为空',
  )
  const batch = clean(d.batch, '批次编号', 64),
    reason = clean(d.reason, '依据', 200)
  const list = (p.trials ??= [])
  check(!list.some((t) => t.batch === batch), '该批次已存在，不能覆盖历史')
  const data = {
    ...d,
    batch,
    variant: clean(d.variant, '装配方案', 60),
    qty: int(d.qty, '批量', 1, 100000),
    reason,
  }
  const { review, bytes } = proofBytes(db, p, data, view)
  const mark = { at: now(), status: 'pending', reason }
  const row = {
    id: id(),
    hash: db.put(bytes),
    base: view.base,
    batch,
    variant: data.variant,
    qty: data.qty,
    omitted: review.excluded,
    items: review.included.length,
    issues: review.issues,
    status: mark.status,
    history: [mark],
    production: false,
  }
  list.unshift(row)
  return '冻结装配对照 ' + batch + ' · ' + row.items + ' 个已装件 · 仅供审核'
}
export function signMount(db, p, d) {
  const t = check(
    p.trials?.find((r) => r.id === d.id && r.hash === d.hash),
    '装配记录不匹配',
  )
  const accepted = d.status === 'accepted'
  check(
    t.status === 'pending' || (t.status === 'accepted' && d.status === 'returned'),
    '当前批次已处理，不能复用批准',
  )
  check(accepted || d.status === 'returned', '仅支持文件审核或退回')
  if (accepted) {
    check(t.base === basis(p), '工程有新变化，不可审批旧批次')
    check(d.confirm === true, '请核对限制并确认仅审核本地文件')
    check(sha(db.get(t.hash)) === d.hash, '文件摘要变化')
  }
  const entry = { at: now(), status: d.status, reason: clean(d.reason, '审阅理由', 250) }
  t.history.push(entry)
  t.status = entry.status
  return (accepted ? '已审文件，未批准生产' : '已退回') + ' · ' + t.batch + ' · ' + entry.reason
}
export function trialHistory(p, key) {
  const t = check(
    p.trials?.find((t) => t.id === key),
    '缺少批次',
  )
  return [
    'trial-history.json',
    json({ scope: scope(p), ...t, obsolete: t.base !== basis(p), order: false, production: false }),
  ]
}
