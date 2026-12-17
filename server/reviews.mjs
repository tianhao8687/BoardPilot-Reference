import { identity, contacts, setupIdentity, trust, getPeer, seal, unseal } from './courier.mjs'
import { wireScope, patchWire, normalizePatch } from './harness.mjs'
import { check, clean, number, int, quote } from '../core/sources.mjs'
import { id, now, finger } from './store.mjs'
import { preview } from './changes.mjs'
import { invalidate } from './tasks.mjs'
const out = 'review:issued',
  box = 'review:received'
const who = { mechanical: '结构', procurement: '采购', pin: '接口', option: '装配' }
const live = (r) => ['pending', 'deferred', 'offered'].includes(r.status)
const checked = (items, d) => {
  const row = check(
    items.find((r) => r.ticket === d.ticket),
    '未找到该会审单',
  )
  check(row.version === d.version, '会审单已更新，需重新读取')
  return row
}
function scope(db, p, kind, target) {
  const board = { project: p.id, slot: p.slot || p.board, rev: p.rev, variant: p.variant }
  if (kind === 'mechanical') {
    const a = p.pending?.action
    check(
      a?.kind === 'layout' && ['pending', 'deferred'].includes(p.pending.state),
      '当前没有待确认的接口位置',
    )
    return {
      ...board,
      ref: a.ref,
      from: a.from,
      to: a.requested,
      unit: 'mm',
      width: p.g.width,
      drawing: p.g.active || null,
      frame: p.g.frame || null,
      source: finger([p.pending.id, p.pending.epoch, a, p.g.hard, p.g.fixed, p.files.envelope?.hash]),
    }
  }
  if (kind === 'procurement') {
    const rows = quote(p.parts, p.ref, p.lot, p.dnp)
    check(rows.length, '当前没有采购候选')
    return {
      ...board,
      ref: p.ref,
      lot: p.lot,
      dnp: p.dnp,
      selected: p.candidate || null,
      source: finger(p.parts),
      choices: rows.map(({ part, nominal, pack, gap, order, cost, expired }) => ({
        part,
        nominal,
        pack,
        gap,
        order,
        cost,
        expired,
      })),
    }
  }
  check(['pin', 'option'].includes(kind), '未知职责')
  return { ...board, ...wireScope(db, p, kind, target) }
}
function proposed(r, d) {
  const s = r.subject
  if (r.kind === 'mechanical') return { x: number(d.x, '接口中心 X', 0, s.width) }
  if (r.kind === 'procurement') {
    check(
      s.choices.some((c) => c.part === d.part),
      '只可推荐当前表内候选',
    )
    return { part: d.part, lot: int(d.lot, '批量', 1, 1e6) }
  }
  return normalizePatch(r.kind, d)
}
function append(r, status, reason, actor, proposal) {
  check(
    r.history.length < 100 && (!Object.hasOwn(states, status) || r.history.length < 99),
    '审阅记录即将满，请结束后另建会审单',
  )
  r.status = status
  r.version++
  r.history.push({
    version: r.version,
    at: now(),
    status,
    actor,
    reason: clean(reason, '理由', 240),
    ...(proposal ? { proposal } : {}),
  })
}
function match(db, r) {
  try {
    return finger(scope(db, db.read(r.subject.project), r.kind, r.target)) === r.basis
  } catch {
    return false
  }
}
function refresh(db) {
  const rows = db.option(out, [])
  let changed = false
  for (const r of rows)
    if (live(r) && !match(db, r)) {
      append(r, 'superseded', '源资料或受审对象已变化，需按新基准另发', '工作台')
      changed = true
    }
  if (changed) db.set(out, rows)
  return rows
}
export function supersedeBranch(db, src, next) {
  const rows = db.option(out, [])
  for (const r of rows)
    if (r.subject.project === src.id && live(r)) {
      append(r, 'superseded', '换版 ' + src.rev + ' → ' + next.rev + '，原审阅仅留档', '负责人')
      r.successor = next.id
    }
  db.set(out, rows)
}
export function reviewState(db, p) {
  const directory = contacts(db),
    own = identity(db)
  const rows = refresh(db)
  const inbox = db.option(box, [])
  const issued = rows.filter((r) => [r.subject.project, r.successor].includes(p.id))
  return {
    own,
    contacts: directory,
    inbox,
    issued,
    active: issued.filter((r) => live(r) && r.subject.project === p.id).length,
    attention: rows
      .filter((r) => r.status === 'offered')
      .map((r) => ({ ticket: r.ticket, project: r.subject.project, kind: r.kind })),
    pending: inbox.filter((r) => ['pending', 'deferred'].includes(r.status) && !r.reply).length,
  }
}
function register(db, p, d) {
  const peer = getPeer(db, d.peer),
    kind = d.kind
  const target = ['option', 'pin'].includes(kind) ? clean(d.target, '目标', 100) : null
  const subject = scope(db, p, kind, target)
  const rows = refresh(db)
  check(rows.length < 500, '会审记录容量已满')
  const basis = finger(subject)
  check(
    !rows.some((r) => live(r) && r.kind === kind && r.basis === basis && r.peer === peer.id),
    '该成员已有相同的会审单',
  )
  const r = { ticket: id(), kind, target, version: 0, peer: peer.id, subject, basis, history: [] }
  append(r, 'pending', d.reason, identity(db).name)
  schema(r)
  check(Buffer.byteLength(JSON.stringify(r)) < 65000, '会审内容过大，请缩小范围')
  db.set(out, [r, ...rows])
  db.audit(
    p.id,
    'review',
    '提交' + who[kind] + '会审 · ' + peer.name + ' · ' + r.ticket.slice(0, 8),
    finger(r),
  )
}
// An authenticated message can still have a wrong schema or a broken state transition.
const states = {
  pending: ['deferred', 'offered', 'declined', 'withdrawn', 'superseded'],
  deferred: ['deferred', 'offered', 'declined', 'withdrawn', 'superseded'],
  offered: ['accepted', 'withdrawn', 'superseded'],
}
function schema(d) {
  const s = d.subject,
    k = d.kind
  const object = (v) => v && typeof v === 'object' && !Array.isArray(v)
  const integer = (v, lo = 0, hi = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= lo && v <= hi
  const fields = (o, keys) =>
    check(object(o) && Object.keys(o).every((key) => keys.includes(key)), '会审字段与职责不符')
  const perKind = {
    mechanical: ['ref', 'from', 'to', 'unit', 'width', 'drawing', 'frame'],
    procurement: ['ref', 'lot', 'dnp', 'selected', 'choices'],
    option: ['id', 'cable', 'name', 'required', 'fitted'],
    pin: ['id', 'cable', 'side', 'endpoint', 'affected'],
  }
  check(typeof k === 'string' && Object.hasOwn(who, k), '未知会审职责')
  fields(s, ['project', 'slot', 'rev', 'variant', 'source', ...perKind[k]])
  check(typeof s.source === 'string' && /^[a-f0-9]{64}$/.test(s.source), '会审来源无效')
  for (const value of [s.project, s.slot, s.rev, s.variant]) clean(value)
  if (k === 'mechanical' || k === 'procurement') {
    clean(s.ref)
    check(d.target === null, '任务范围不符')
  } else {
    clean(d.target, '审阅范围', 100)
    clean(s.id)
    clean(s.cable)
  }
  if (k === 'mechanical') {
    check(
      s.unit === 'mm' && [s.from, s.to, s.width].every(Number.isFinite) && s.width > 0,
      '机械坐标或单位无效',
    )
  } else if (k === 'procurement') {
    check(
      integer(s.lot, 1, 1e6) && Array.isArray(s.choices) && s.choices.length > 0 && s.choices.length <= 500,
      '采购批量或候选数无效',
    )
    if (s.selected != null) clean(s.selected)
    const parts = new Set()
    for (const c of s.choices) {
      fields(c, ['part', 'nominal', 'pack', 'gap', 'order', 'cost', 'expired'])
      clean(c.part)
      check(
        !parts.has(c.part) &&
          [c.nominal, c.pack].every((v) => typeof v === 'string' && v.length <= 256) &&
          [c.order, c.gap, c.cost].every((n) => n === null || integer(n)) &&
          typeof c.expired === 'boolean',
        '采购项的数值或规格无效',
      )
      parts.add(c.part)
    }
  } else if (k === 'pin') {
    fields(s.endpoint, ['ref', 'pin', 'signal', 'mv'])
    const e = s.endpoint
    clean(e.ref)
    clean(e.pin)
    clean(e.signal, '信号名', 40)
    check(
      integer(e.mv, 0, 50000) &&
        ['left', 'right'].includes(s.side) &&
        d.target === s.side + '/' + e.ref + '.' + e.pin,
      '会审针脚或电平不符',
    )
    check(Array.isArray(s.affected) && s.affected.length > 0, '缺装配影响范围')
    for (const v of s.affected) clean(v)
  } else {
    check(
      clean(s.name) === d.target && typeof s.required === 'boolean' && typeof s.fitted === 'boolean',
      '装配选项无效',
    )
  }
  let prev = null
  for (const [i, item] of d.history.entries()) {
    fields(item, ['version', 'at', 'status', 'reason', 'actor', 'proposal'])
    check(
      item.version === i + 1 && typeof item.at === 'string' && Number.isFinite(Date.parse(item.at)),
      '会审顺序不符',
    )
    check(i === 0 ? item.status === 'pending' : states[prev]?.includes(item.status), '会审状态跳转无效')
    clean(item.actor, '签名', 50)
    clean(item.reason, '评语', 240)
    if (item.status === 'offered') {
      check(
        object(item.proposal) && finger(proposed(d, item.proposal)) === finger(item.proposal),
        '会审建议格式不符',
      )
    } else check(!Object.hasOwn(item, 'proposal'), '当前步骤不接收建议')
    prev = item.status
  }
}
function validateRequest(db, d, sender) {
  check(
    d && typeof d.ticket === 'string' && /^[0-9a-f-]{36}$/.test(d.ticket) && d.peer === identity(db).id,
    '任务编号或收件人错误',
  )
  check(
    Object.hasOwn(who, d.kind) &&
      d.subject &&
      typeof d.subject.project === 'string' &&
      d.basis === finger(d.subject),
    '任务内容摘要不符',
  )
  check(
    Array.isArray(d.history) &&
      d.history.length > 0 &&
      d.history.length <= 100 &&
      d.version === d.history.length &&
      d.status === d.history.at(-1).status,
    '会审历史不连续',
  )
  check(
    ['pending', 'deferred', 'offered', 'withdrawn', 'declined', 'accepted', 'superseded'].includes(
      d.status,
    ),
    '任务状态无效',
  )
  schema(d)
  const items = db.option(box, [])
  const before = items.find((t) => t.ticket === d.ticket)
  check(before || items.length < 500, '收到的会审记录容量已满')
  if (before) {
    check(
      before.sender === sender &&
        before.kind === d.kind &&
        before.basis === d.basis &&
        d.version > before.version &&
        live(before),
      '已接收、已终结或过期的会审单',
    )
    check(finger(d.history.slice(0, before.version)) === finger(before.history), '审阅路径与本地记录不一致')
  }
  const { ticket, kind, target, version, subject, basis, history, status } = d
  db.set(box, [
    { ticket, kind, target, version, subject, basis, history, status, sender },
    ...items.filter((t) => t.ticket !== ticket),
  ])
}
function receive(db, msg) {
  if (msg.kind === 'request') return validateRequest(db, msg.data, msg.from)
  check(msg.kind === 'reply', '不支持的会审类型')
  const rows = refresh(db),
    d = msg.data,
    r = checked(rows, d)
  check(r.peer === msg.from && r.basis === d.basis, '回复人或审阅范围不匹配')
  check(live(r) && match(db, r), '原请求已失效，无法接收回复')
  check(['offered', 'deferred', 'withdrawn', 'declined'].includes(d.status), '回复类型无效')
  if (r.status === 'offered') check(d.status === 'withdrawn', '已提交的意见需先撤回')
  const patch = d.status === 'offered' ? proposed(r, d.proposal) : null
  append(r, d.status, d.reason, getPeer(db, r.peer).name, patch)
  db.set(out, rows)
  db.audit(
    r.subject.project,
    'review',
    '收到' + who[r.kind] + '会审意见 · ' + r.ticket.slice(0, 8),
    finger(r),
  )
}
function reply(db, d) {
  const rows = db.option(box, []),
    r = checked(rows, d)
  check(!r.reply && live(r), '此单已回签或终结，请先导入最新状态')
  check(['offered', 'deferred', 'withdrawn', 'declined'].includes(d.status), '回复类型无效')
  if (r.status === 'offered') check(d.status === 'withdrawn', '提交意见后只能撤回')
  const proposal = d.status === 'offered' ? proposed(r, d.proposal) : null
  r.reply = {
    ticket: r.ticket,
    version: r.version,
    basis: r.basis,
    status: d.status,
    reason: clean(d.reason, '回复理由', 240),
    proposal,
  }
  db.set(box, rows)
}
function handle(db, p, d) {
  const rows = refresh(db),
    r = checked(rows, d)
  check(r.subject.project === p.id && live(r) && match(db, r), '请求不属于此板或已失效')
  const actor = identity(db).name
  if (d.op === 'withdraw') append(r, 'withdrawn', d.reason, actor)
  else {
    check(d.op === 'accept' && r.status === 'offered', '只可采纳待确认的建议')
    const u = proposed(r, r.history.at(-1).proposal),
      peer = getPeer(db, r.peer)
    const detail = clean(d.reason, '采纳理由', 240)
    if (['pin', 'option'].includes(r.kind)) {
      patchWire(db, p, r.kind, r.target, u, detail, peer.name + ' → ' + actor)
    } else {
      if (r.kind === 'mechanical') {
        preview(p, u.x, 'layout', '结构会审 · ' + peer.name)
      } else {
        p.lot = u.lot
        p.candidate = u.part
        invalidate(p, 'lot', '采纳采购会审建议')
      }
      db.save(p, 'reviewChoice', who[r.kind] + '建议已转入工作区 · ' + peer.name + ' · ' + detail)
    }
    append(r, 'accepted', detail, actor)
  }
  db.set(out, rows)
  db.audit(p.id, 'review', who[r.kind] + ' · ' + r.history.at(-1).reason, finger(r))
}
export async function reviewAction(db, key, seq, d) {
  const p = db.read(key)
  if (d.op === 'identity') return setupIdentity(db, d.name)
  if (d.op === 'trust') return trust(db, d.raw, d.confirm)
  check(identity(db), '请先创建本机身份')
  if (d.op === 'receive') {
    const message = await unseal(db, d.raw)
    return db.transaction(() => receive(db, message))
  }
  return db.transaction(() => {
    if (d.op === 'reply') return reply(db, d)
    check(seq === p.seq, '工程基线已变化，需刷新')
    if (d.op === 'assign') return register(db, p, d)
    if (d.op === 'forget') {
      const peer = getPeer(db, d.peer)
      check(
        !refresh(db).some((t) => t.peer === peer.id && live(t)) &&
          !db.option(box, []).some((t) => t.sender === peer.id && live(t)),
        '该成员仍有会审事项，请先撤回或导入终结状态',
      )
      db.set(
        'review:contacts',
        contacts(db).filter((c) => c.id !== peer.id),
      )
      return
    }
    return handle(db, p, d)
  })
}
export async function reviewFile(db, key, d) {
  const own = check(identity(db), '尚未创建本机身份')
  if (d.op === 'card') return ['identity-card.json', Buffer.from(JSON.stringify(own, null, 2))]
  if (d.op === 'request') {
    const row = checked(refresh(db), d)
    check(row.subject.project === key || row.successor === key, '请从原板打开会审单')
    return seal(db, row.peer, 'request', row)
  }
  check(d.op === 'reply', '未知的文件类型')
  const row = checked(db.option(box, []), d)
  check(row.reply, '请先形成回复')
  return seal(db, row.sender, 'reply', row.reply)
}
