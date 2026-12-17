import { setup, write } from './support.mjs'
import { reviewAction, reviewFile } from '../server/reviews.mjs'
import { seal } from '../server/courier.mjs'
import { finger, id } from '../server/store.mjs'
import assert from 'node:assert/strict'
const a = setup(),
  b = setup()
const step = (t, op, d = {}) => reviewAction(t.c.db, t.key, t.p().seq, { op, ...d })
const card = async (t) => (await reviewFile(t.c.db, t.key, { op: 'card' }))[1].toString()
const log = { id: 'P14b', pass: false, at: new Date().toISOString(), valid: [], blocked: [] }
try {
  await step(a, 'identity', { name: '工程' })
  await step(b, 'identity', { name: '复核' })
  for (const [x, y] of [
    [a, b],
    [b, a],
  ])
    await step(x, 'trust', { raw: await card(y), confirm: y.v().team.own.id })
  const partner = a.act('addBoard', { slot: '面板', kit: 'K1', prepare: true })
  a.act('harness', {
    op: 'import',
    base: null,
    name: 'WH-01.csv',
    base64: a.file('harness.csv').toString('base64'),
    right: partner,
    rightSeq: a.c.db.read(partner).seq,
  })
  const peer = b.v().team.own.id
  const rows = {}
  for (const [kind, target] of [
    ['mechanical', null],
    ['procurement', null],
    ['pin', 'left/J3.1'],
    ['option', '室外版'],
  ]) {
    await step(a, 'assign', { peer, kind, target, reason: '核对约定' })
    const r = a.v().team.issued[0]
    rows[kind] = r
    const raw = (
      await reviewFile(a.c.db, a.key, { op: 'request', version: r.version, ticket: r.ticket })
    )[1].toString()
    await step(b, 'receive', { raw })
    assert.equal(b.v().team.inbox[0].basis, r.basis)
    log.valid.push(kind)
  }
  const before = finger(b.v().team.inbox)
  const bad = async (kind, modify, re) => {
    const r = structuredClone(rows[kind])
    r.ticket = id()
    modify(r, r.subject)
    r.basis = finger(r.subject)
    const raw = (await seal(a.c.db, peer, 'request', r))[1].toString()
    await assert.rejects(step(b, 'receive', { raw }), (e) => {
      log.blocked.push([kind, e.message])
      return re.test(e.message)
    })
    assert.equal(finger(b.v().team.inbox), before)
  }
  await bad('mechanical', (_, s) => (s.unit = 'mil'), /坐标或单位/)
  await bad('mechanical', (_, s) => (s.choices = [{ part: 'C8' }]), /字段/)
  await bad('mechanical', (_, s) => (s.to = { mm: 23 }), /坐标或单位/)
  await bad('procurement', (_, s) => (s.choices[0].cost = -120), /规格/)
  await bad('procurement', (_, s) => (s.choices[0].pack = { name: '0603' }), /规格/)
  await bad('pin', (_, s) => (s.endpoint.mv = '3300'), /针脚或电平/)
  await bad('pin', (r) => (r.target = 'right/J1.1'), /针脚或电平/)
  await bad('option', (_, s) => (s.fitted = 'no'), /选项/)
  await bad(
    'option',
    (r) => {
      r.version = 2
      r.status = 'accepted'
      r.history.push({ ...r.history[0], version: 2, status: 'accepted' })
    },
    /状态跳转/,
  )
  await bad('pin', (r) => (r.history[0].proposal = { signal: 'X', mv: 2300 }), /不接收建议/)
  await bad(
    'option',
    (r) => {
      r.version = 2
      r.status = 'offered'
      r.history.push({
        ...r.history[0],
        version: 2,
        status: 'offered',
        proposal: { fitted: true, other: 'pin' },
      })
    },
    /建议格式/,
  )
  for (const [kind, proposal] of [
    ['mechanical', { x: 28 }],
    ['procurement', { part: 'A', lot: 500 }],
    ['pin', { signal: 'SDA', mv: 1800 }],
    ['option', { fitted: false }],
  ]) {
    const { ticket, version } = rows[kind]
    await step(b, 'reply', { ticket, version, status: 'offered', reason: '核实', proposal })
    const raw = (await reviewFile(b.c.db, b.key, { op: 'reply', ticket, version }))[1].toString()
    await step(a, 'receive', { raw })
    const update = (await reviewFile(a.c.db, a.key, { op: 'request', ticket, version: 2 }))[1].toString()
    await step(b, 'receive', { raw: update })
    assert.deepEqual(b.v().team.inbox[0].history.at(-1).proposal, proposal)
  }
  log.confirmed = b.v().team.inbox.map((t) => t.status)
  log.pass = true
  console.log(
    log.id,
    log.valid.length,
    'types round-trip',
    log.blocked.length,
    'malformed but correctly signed requests rejected',
  )
} catch (e) {
  log.error = e.stack
  console.error(e.stack.slice(0, 650))
  process.exitCode = 1
} finally {
  write('evidence/team/schema.json', log)
  a.stop()
  b.stop()
}
