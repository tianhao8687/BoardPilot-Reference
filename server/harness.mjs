// The cable is an assembly document. No pin or net is ever written to an EDA board.
import { csv, clean, check, int } from '../core/sources.mjs'
import { finger, id, now } from './store.mjs'
import { fixture } from './project.mjs'
const wiresKey = (p) => 'harness:v1:' + p.id
const rowSide = (row, side) => row[side].ref + '.' + row[side].pin
const keyOf = (row, side) => side + '/' + rowSide(row, side)
const json = (db, h) => JSON.parse(db.get(h))
const put = (db, obj) => db.put(Buffer.from(JSON.stringify(obj, null, 2)))
const digest = (x) => finger(x)
const board = (p, refs) => {
  const endpoints = new Set(refs)
  const parts = p.g.parts.filter((t) => endpoints.has(t.ref))
  check(parts.length === endpoints.size, '所选板缺少线束位号')
  return {
    id: p.id,
    slot: p.slot || p.board,
    rev: p.rev,
    variant: p.variant,
    doc: p.g.doc,
    pins: parts.map(({ ref, x, y, rotation, side, pack, uid }) => ({
      ref,
      x,
      y,
      rotation,
      side,
      pack,
      uid,
    })),
    netSource: p.files.pcb?.hash || p.files.geometry?.hash || null,
  }
}
const signal = (s) => {
  const name = clean(s, '信号名', 40)
  check(!/[;,|\r\n]/.test(name), '请只填单个信号名')
  return name
}
function pin(o, side, p) {
  const ref = clean(o[side + '_ref'], '接口位号', 36),
    pin = clean(o[side + '_pin'], '针脚', 28)
  const part = check(
    p.g.parts.find((t) => t.ref === ref),
    (side === 'left' ? '左' : '右') + '板没有位号 ' + ref,
  )
  check(!/[./]/.test(ref + pin), '位号或针号不能含点号和斜线')
  if (part.pads?.length)
    check(
      part.pads.some((t) => String(t.num) === pin),
      ref + ' 不存在针号 ' + pin,
    )
  return {
    ref,
    pin,
    signal: signal(o[side + '_signal']),
    mv: int(o[side + '_mv'], '逻辑电平 mV', 0, 50000),
  }
}
const yn = (s) => {
  check(['yes', 'no'].includes(s), 'required 和 fitted 仅接受 yes 或 no')
  return s === 'yes'
}
function parse(raw, a, b) {
  const table = csv(raw)
  check(table.length <= 240, '最多 240 根导线')
  const rows = table.map((r, i) => ({
    line: i + 2,
    assembly: clean(r.assembly, '装配组合', 50),
    cable: clean(r.cable, '线束名', 40),
    left: pin(r, 'left', a),
    right: pin(r, 'right', b),
    required: yn(r.required),
    fitted: yn(r.fitted),
  }))
  check(new Set(rows.map((r) => r.cable)).size === 1, '单个文档只允许一条线束')
  check(new Set(rows.map((r) => r.assembly)).size <= 30, '单个文档最多 30 种组合')
  const unique = new Set(),
    identities = new Map()
  for (const r of rows) {
    for (const side of ['left', 'right']) {
      const key = keyOf(r, side),
        k = JSON.stringify([r.assembly, key])
      check(!unique.has(k), '组合内针脚重复，请先核实分线关系')
      unique.add(k)
      check(
        !identities.has(key) || identities.get(key) === digest(r[side]),
        '同一针脚在不同组合中的定义不一致',
      )
      identities.set(key, digest(r[side]))
    }
  }
  return rows
}
function analyze(rows, a, b) {
  const groups = []
  for (const name of new Set(rows.map((t) => t.assembly))) {
    const lines = rows.filter((t) => t.assembly === name),
      { fitted, required } = lines[0]
    check(
      lines.every((t) => t.fitted === fitted && t.required === required),
      '同一组合装配选项不一致',
    )
    const issues = [],
      unknown = []
    if (!fitted && required) issues.push('必装线束已设为不装')
    if (fitted)
      for (const row of lines) {
        const { left: L, right: R } = row
        const pos = rowSide(row, 'left') + ' ↔ ' + rowSide(row, 'right')
        if (L.signal !== R.signal) issues.push(pos + ' 信号不同 ' + L.signal + ' / ' + R.signal)
        if (L.mv !== R.mv) issues.push(pos + ' 电平不同 ' + L.mv + ' / ' + R.mv + ' mV')
        for (const [side, p] of [
          ['left', a],
          ['right', b],
        ]) {
          const t = row[side],
            nets = p.pcb.filter((u) => u.ref === t.ref && String(u.pin) === t.pin && u.name)
          const label = (p.slot || p.board) + ' ' + rowSide(row, side)
          if (!nets.length) unknown.push(label)
          else if (nets.length !== 1 || nets[0].name !== t.signal) issues.push(label + ' 与板网表不符')
        }
      }
    const state = issues.length ? 'blocked' : !fitted ? 'omitted' : unknown.length ? 'unknown' : 'matched'
    const basis = fitted
      ? {
          lines,
          left: board(
            a,
            lines.map((t) => t.left.ref),
          ),
          right: board(
            b,
            lines.map((t) => t.right.ref),
          ),
        }
      : { name, fitted, required }
    groups.push({ name, fitted, required, state, issues, unknown, signature: digest(basis) })
  }
  return groups
}
const changed = (base, groups) =>
  [...new Set([...base, ...groups].map((t) => t.name))].filter(
    (name) =>
      base.find((t) => t.name === name)?.signature !== groups.find((t) => t.name === name)?.signature,
  )
const related = (db, p, h) => db.read(h.right)
const get = (db, p) => db.option(wiresKey(p), null)
const record = (db, h) => json(db, h.revisions[0].hash)
function saveRevision(db, p, h, raw, rows, reason, actor) {
  const b = related(db, p, h)
  const prior = h.revisions[0],
    groups = analyze(rows, p, b)
  const affected = changed(prior ? record(db, h).groups : [], groups)
  const item = {
    format: 'boardpilot.harness.1',
    id: h.id,
    source: raw,
    number: h.revisions.length + 1,
    previous: prior?.hash || null,
    at: now(),
    cable: rows[0].cable,
    left: board(
      p,
      rows.map((t) => t.left.ref),
    ),
    rightBoard: board(
      b,
      rows.map((t) => t.right.ref),
    ),
    rows,
    groups,
    affected,
    reason,
    actor,
    production: false,
    readOnly: true,
  }
  const hash = put(db, item)
  h.revisions.unshift({ number: item.number, at: item.at, hash, reason, actor, affected })
  db.set(wiresKey(p), h)
  db.audit(p.id, 'harness', reason + ' · ' + (affected.join('、') || '装配关系未变'), hash)
  return item
}
function checkBoard(p, b) {
  check(
    p.g &&
      b.g &&
      p.id !== b.id &&
      (p.family || p.id) === (b.family || b.id) &&
      (p.slot || p.board) !== (b.slot || b.board),
    '请选择同一项目的另一板位，需要两块已绑定 PCB',
  )
}
export function viewHarness(db, p) {
  const h = get(db, p)
  const backlinks = db.option('harness:back:' + p.id, [])
  if (!h) return { backlinks }
  const current = record(db, h),
    b = related(db, p, h)
  const live = analyze(current.rows, p, b)
  return { ...h, current, backlinks, stale: changed(current.groups, live), live }
}
export function wireScope(db, p, kind, target) {
  const h = check(get(db, p), '需要先导入线束表')
  const cur = record(db, h)
  check(
    !changed(cur.groups, analyze(cur.rows, p, related(db, p, h))).length,
    '源板已变化，请重新核对线束表',
  )
  const shared = { id: h.id, cable: cur.cable, source: cur.source.hash }
  if (kind === 'pin') {
    const side = target?.startsWith('left/') ? 'left' : 'right'
    const rows = cur.rows.filter((r) => keyOf(r, side) === target)
    check(rows.length, '没有匹配的针脚')
    return {
      ...shared,
      side,
      slot: (side === 'left' ? cur.left : cur.rightBoard).slot,
      endpoint: rows[0][side],
      affected: rows.map((r) => r.assembly),
    }
  }
  const group = check(
    cur.groups.find((t) => t.name === target),
    '没有匹配的装配选项',
  )
  return { ...shared, name: group.name, required: group.required, fitted: group.fitted }
}
export function normalizePatch(kind, d) {
  if (kind === 'pin') return { signal: signal(d.signal), mv: int(d.mv, '逻辑电平 mV', 0, 50000) }
  check(kind === 'option' && typeof d.fitted === 'boolean', '装配选项有误')
  return { fitted: d.fitted }
}
export function patchWire(db, p, kind, target, patch, reason, actor) {
  const before = wireScope(db, p, kind, target),
    h = get(db, p),
    cur = record(db, h)
  const change = normalizePatch(kind, patch)
  if (kind === 'pin') {
    check(change.signal !== before.endpoint.signal || change.mv !== before.endpoint.mv, '针脚定义没有变化')
    for (const row of cur.rows)
      if (keyOf(row, before.side) === target) Object.assign(row[before.side], change)
  } else {
    check(change.fitted !== before.fitted, '装配选项没有变化')
    for (const row of cur.rows) if (row.assembly === target) row.fitted = change.fitted
  }
  return saveRevision(db, p, h, cur.source, cur.rows, clean(reason, '调整理由', 250), actor)
}
export function harnessAction(db, p, d) {
  const old = get(db, p)
  check((old?.revisions[0]?.hash || null) === (d.base || null), '装配版已变化，请刷新比较')
  if (d.op === 'import') {
    const b = db.read(d.right)
    checkBoard(p, b)
    check(!old || old.right === b.id, '请先在独立版本中更换搭配的板卡')
    check(d.rightSeq === b.seq, '另一板卡已变化，请重新读取')
    const raw = Buffer.from(d.base64, 'base64')
    check(raw.length > 0 && raw.length <= 180000, '线束表过大或为空')
    const rows = parse(new TextDecoder('utf8', { fatal: true }).decode(raw), p, b)
    const h = old || { id: id(), right: b.id, revisions: [], batches: [] }
    if (!old) {
      const key = 'harness:back:' + b.id
      db.set(key, [...new Set([...db.option(key, []), p.id])])
    }
    const source = { hash: db.put(raw), name: clean(d.name, '文件名', 120) }
    return saveRevision(
      db,
      p,
      h,
      source,
      rows,
      old ? clean(d.reason, '更新理由', 250) : '首次导入线束表',
      '本机负责人',
    )
  }
  check(old, '请先导入线束表')
  if (d.op === 'patch') return patchWire(db, p, d.kind, d.target, d.patch, d.reason, '本机负责人')
  check(d.op === 'batch', '未知线束操作')
  const name = clean(d.name, '批次编号', 50)
  check(!old.batches.some((t) => t.name === name), '批次已存在，旧记录不能覆盖')
  const v = viewHarness(db, p)
  check(!v.stale.length, '源板已变动，需重新核对后才能记录批次')
  const group = check(
    v.current.groups.find((t) => t.name === d.group),
    '请选择装配组合',
  )
  const pack = {
    format: 'boardpilot.batch.1',
    name,
    qty: int(d.qty, '数量', 1, 100000),
    at: now(),
    group,
    revision: d.base,
    report: v.current,
    purpose: '评审留样，非实物生产证明',
    production: false,
    readOnly: true,
  }
  const hash = put(db, pack)
  old.batches.unshift({
    name,
    qty: pack.qty,
    at: pack.at,
    group: group.name,
    state: group.state,
    revision: d.base,
    hash,
  })
  db.set(wiresKey(p), old)
  db.audit(p.id, 'batch', '记录评审批次 ' + name + ' · ' + group.name, hash)
}
export function harnessFile(db, p, key) {
  if (key === 'example') return ['harness.csv', fixture('harness.csv')]
  const h = check(get(db, p), '未绑定线束')
  if (key?.kind === 'source') return ['cable.csv', db.get(record(db, h).source.hash)]
  if (key?.kind === 'compare') {
    const base = check(
      h.revisions.find((t) => t.hash === key.base),
      '找不到装配版本',
    )
    const before = json(db, base.hash),
      after = record(db, h)
    const affected = changed(before.groups, after.groups)
    return [
      'changes.json',
      Buffer.from(JSON.stringify({ before, after, affected, production: false, readOnly: true }, null, 2)),
    ]
  }
  const row = check(
    [...h.revisions, ...h.batches].find((t) => t.hash === key),
    '该记录不属于本板',
  )
  return ['harness-review.json', db.get(row.hash)]
}
