import { stage, keys } from './agenda-scene.mjs'
import { setup, write } from './support.mjs'
import { finger } from '../server/store.mjs'
import { reviewAction, reviewFile } from '../server/reviews.mjs'
import assert from 'node:assert/strict'
const { t, main, other, sample, lot, mismatch, inputs } = stage()
const peer = setup({ name: '结构席' })
const log = {
  id: 'P26',
  at: new Date().toISOString(),
  pass: false,
  inputs,
  refused: [],
  ids: { main, other, sample, lot, mismatch },
}
const agenda = () => t.v().agenda,
  lookup = (id, kind) => agenda().rows.find((r) => r.project === id && (!kind || r.kind === kind))
const token = ({ id, version }) => ({ id, version })
const act = (cmd, row, extra = {}) => t.act(cmd, { ...token(row), ...extra })
const post = (row, d) => act('agendaNote', row, d)
const deny = (label, fn, why) =>
  assert.throws(fn, (e) => {
    log.refused.push([label, e.message])
    return why.test(e.message)
  })
const observe = (s) => {
  const r = agenda().rows
  log[s] = r.map(({ project, kind, title, label, level, detail, taskCount, due }) => ({
    project,
    kind,
    title,
    label,
    level,
    detail,
    taskCount,
    due,
  }))
  return r
}
const review = (t, op, d = {}) => reviewAction(t.c.db, t.key, t.p().seq, { op, ...d })
const send = async (t, op, r = {}) =>
  (await reviewFile(t.c.db, t.key, { op, ticket: r.ticket, version: r.version }))[1].toString()
try {
  log.before = keys(t)
  const a = observe('first')
  assert.deepEqual(
    a.map((r) => r.kind),
    ['mount', 'lot', 'sample', 'geometry', 'geometry'],
  )
  assert.deepEqual(
    a.map((r) => r.project),
    [mismatch, lot, sample, other, main],
  )
  assert.equal(a[0].detail, '全装 BOM 15 件 · 贴装坐标 16 件')
  assert.equal(a[2].target.sample, 'B01')
  assert.equal(a[4].taskCount, 2)
  assert.equal(a[4].level, 'later')
  const local = { owner: '结构 · 周工', due: '2024-02-29', note: '确认 C3 的孔位' }
  deny('calendar', () => post(a[4], { ...local, due: '2025-02-29' }), /日历/)
  deny('missing owner', () => post(a[4], { ...local, owner: '' }), /跟进人/)
  deny('oversized', () => post(a[4], { ...local, note: 'X'.repeat(161) }), /说明/)
  deny('cannot approve', () => post(a[4], { ...local, approval: 'confirm' }), /不能带/)
  deny('foreign view', () => act('agendaOpen', a[0], { page: 'board' }), /只允许/)
  deny('invented return', () => act('agendaOpen', a[0], { reply: true }), /会审单/)
  post(a[4], local)
  deny('stale two-window note', () => post(a[4], local), /已变化/)
  deny('cross board token', () => act('agendaOpen', a[0], { version: a[1].version }), /已变化/)
  const due = observe('due')
  assert.equal(due[0].project, mismatch)
  assert.equal(due[1].project, main)
  assert.equal(due[1].due, 'late')
  assert.equal(lookup(other).follow, null)
  post(a[3], { ...local, owner: '测试席', due: agenda().day })
  assert.equal(lookup(other).due, 'today')
  post(lookup(other), { clear: true })
  assert.equal(lookup(other).follow, null)
  deny('no ABA', () => post(a[3], local), /待办已变化/)
  t.resume()
  assert.equal(lookup(main).follow.owner, local.owner)
  assert.ok(t.v().events.some((r) => r.kind === 'follow'))
  const nav = act('agendaOpen', lookup(sample))
  assert.equal(nav, sample)
  assert.deepEqual([t.c.state(nav).nav.page, t.c.state(nav).nav.sample], ['bench', 'B01'])
  log.afterScheduling = keys(t)
  assert.deepEqual(log.afterScheduling, log.before)
  t.setKey(sample)
  const fix = (fields = {}) => {
    const row = {
      sample: 'B01',
      build: 'fw-b.3',
      part: 'B',
      point: 'TP2',
      channel: 'SDA',
      result: 'NACK',
      condition: '固定回放',
      unit: 'bit',
      time: 1,
      ...fields,
    }
    t.load('log', 'later.csv', Object.keys(row).join(',') + '\n' + Object.values(row).join(',') + '\n')
  }
  const stale = lookup(sample)
  for (const [k, v] of Object.entries({
    sample: 'B02',
    build: 'old',
    part: 'A',
    point: 'TP3',
    channel: 'SCL',
    condition: '不同条件',
    unit: 'V',
  })) {
    fix({ [k]: v })
    assert.ok(lookup(sample), k)
  }
  deny('old link after reimport', () => act('agendaOpen', stale), /待办已变化/)
  fix()
  assert.ok(!lookup(sample, 'sample'))
  assert.equal(lookup(sample, 'interpret').label, '结果待判读')
  assert.equal(t.p().logs.at(-1).result, 'NACK')
  log.retest = {
    unrelated: 7,
    received: 'NACK',
    history: t.v().analysis.logs[0],
    hasComparable: t.v().analysis.logs.at(-1),
    passClaim: false,
  }
  t.setKey(lot)
  const trial = t.v().analysis.mount.lots[0]
  t.act('signMount', {
    id: trial.id,
    hash: trial.hash,
    status: 'accepted',
    reason: '只审核文件',
    confirm: true,
  })
  assert.equal(lookup(lot), undefined)
  assert.equal(t.p().trials[0].production, false)
  t.setKey(main)
  const before = lookup(main),
    project = finger(t.p())
  for (const [seat, name] of [
    [t, '项目负责人'],
    [peer, '结构席'],
  ])
    await review(seat, 'identity', { name })
  for (const [a, b] of [
    [t, peer],
    [peer, t],
  ])
    await review(a, 'trust', { raw: await send(b, 'card'), confirm: b.v().team.own.id })
  await review(t, 'assign', { peer: peer.v().team.own.id, kind: 'mechanical', reason: '请核对 C3' })
  const issue = t.v().team.issued[0]
  await review(peer, 'receive', { raw: await send(t, 'request', issue) })
  const incoming = peer.v().team.inbox[0]
  await review(peer, 'reply', {
    ticket: incoming.ticket,
    version: incoming.version,
    status: 'offered',
    reason: '建议改为 29',
    proposal: { x: 29 },
  })
  await review(t, 'receive', { raw: await send(peer, 'reply', incoming) })
  const combined = lookup(main)
  assert.deepEqual(combined.tickets, [issue.ticket])
  assert.equal(agenda().rows.filter((r) => r.project === main).length, 1)
  assert.equal(agenda().total, 4)
  assert.equal(before.id, combined.id)
  assert.notEqual(before.version, combined.version)
  deny('new reply', () => act('agendaOpen', before), /已变化/)
  act('agendaOpen', combined, { reply: true })
  assert.equal(finger(t.p()), project)
  log.merged = { tasks: combined.taskCount, replies: combined.tickets.length, items: 1, unchanged: true }
  const oldProc = t.p().tasks.find((j) => j.role === 'procurement').resultHash
  t.act('takeover', { x: 29, drawing: 'C3', acceptDrawing: true, fixed: true, reason: 'C3 接管' })
  assert.equal(lookup(main).follow, null)
  assert.equal(lookup(main).tickets.length, 0)
  assert.equal(lookup(main).geometryKind, 'silk')
  assert.equal(t.p().tasks.find((j) => j.role === 'procurement').resultHash, oldProc)
  deny('replaced proposal', () => post(combined, local), /已变化/)
  log.changed = {
    approved: false,
    oldFollowRetired: true,
    newTarget: t.p().pending.action.to,
    review: t.v().team.issued[0].status,
    procurementPreserved: true,
  }
  assert.equal(log.changed.newTarget, 35)
  assert.equal(log.changed.review, 'superseded')
  // Use only a simulated recovery marker. The actual interrupted CLI records are checked by V07.
  const mock = {
    id: 'demo-0001',
    state: 'isolated',
    project: other,
    seq: t.c.db.read(other).seq,
    message: '取证用模拟隔离状态',
  }
  t.c.nativeJobs.save(mock)
  assert.equal(observe('withInterruption')[0].kind, 'isolated')
  const target = act('agendaOpen', agenda().rows[0])
  t.setKey(target)
  assert.equal(target, other)
  assert.equal(t.v().nav.page, 'release')
  t.act('ackNative', { id: mock.id })
  assert.equal(observe('after')[0].kind, 'mount')
  log.simulatedInterruption = true
  log.pass = true
  console.log(
    log.id,
    log.first.map((r) => r.label),
    log.refused.length,
    'rejected',
    log.retest,
    log.merged,
  )
} catch (e) {
  log.error = e.stack
  console.error(log.error)
  process.exitCode = 1
} finally {
  t.stop()
  peer.stop()
  write('evidence/agenda/' + (log.pass ? 'logic-guard' : 'attempt-' + Date.now()) + '.json', log)
}
