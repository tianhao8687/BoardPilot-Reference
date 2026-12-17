import assert from 'node:assert/strict'
import { setup, write } from './support.mjs'
import { scope } from '../server/project.mjs'
import { finger } from '../server/store.mjs'
const t = setup()
const log = {
  id: 'F01-3b',
  at: new Date().toISOString(),
  mode: 'Two logical board slots in one project; same physical template on purpose',
  pass: false,
}
try {
  const a = t.key,
    origin = t.p()
  const b = t.act('addBoard', { slot: '面板', kit: 'K1', prepare: true })
  t.setKey(b)
  assert.equal(t.p().family, origin.family)
  assert.equal(t.v().projects.filter((r) => r.family === origin.family && r.state === 'pending').length, 2)
  assert.throws(() => t.act('addBoard', { slot: '面板', kit: 'K1' }), /已有/)
  const other = t.p(),
    token = t.approve()
  t.setKey(a)
  assert.throws(() => t.act('apply', { token }), /审批/)
  t.act('decide', { choice: 'reject', reason: '主板仍保留 C2 之前的安装位置' })
  const hash = finger(t.p())
  t.setKey(b)
  t.act('apply', { token })
  t.act('switch')
  t.resume()
  assert.equal(t.key, b)
  assert.equal(t.p().g.parts.find((c) => c.ref === 'J3').x, 28)
  assert.equal(finger(t.c.db.read(a)), hash)
  log.sibling = {
    project: t.p().family,
    slot: t.p().slot,
    scope: scope(t.p()),
    object: t.p().g.ref,
    x: 28,
    history: t.p().history[0].state,
  }
  t.setKey(a)
  t.act('switch')
  t.resume()
  assert.equal(t.p().g.parts.find((c) => c.ref === 'J3').x, 32)
  assert.equal(t.p().history[0].state, 'rejected')
  assert.equal(t.p().decisions[0].source, origin.pending.source)
  log.original = {
    project: t.p().family,
    scope: scope(t.p()),
    slot: t.p().board,
    x: 32,
    history: t.p().history[0].state,
    reason: t.p().decisions[0].reason,
    source: t.p().decisions[0].source,
  }
  log.pass = true
  console.log('PASS F01-3b · one project, main J3 stays 32, panel J3 at 28 after restart')
} catch (e) {
  log.error = e.stack
  throw e
} finally {
  write('evidence/subboards.json', log)
  t.stop()
}
