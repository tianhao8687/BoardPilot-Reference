// Deterministic failure injection in the async job coordinator. No EDA process required.
import { NativeJobs } from '../server/native-jobs.mjs'
import { Store } from '../server/store.mjs'
import { setup, write } from './support.mjs'
import assert from 'node:assert/strict'
const h = setup(),
  root = h.root,
  p = h.p(),
  key = p.id,
  seq = p.seq
h.stop()
const report = {
  id: 'P08',
  mode: 'simulated editor callback with real SQLite restart',
  at: new Date().toISOString(),
  pass: false,
}
let db = new Store(root),
  notify
const wait = new Promise((ok) => {
  notify = ok
})
const abort = new NativeJobs(db, async (db, key, seq, { signal, progress }) => {
  await wait
  progress('不应发布')
  assert.fail('cancelled item reached publish')
})
try {
  abort.handle(key, seq, 'native', {})
  const queued = abort.get(key)
  assert.equal(queued.state, 'running')
  assert.throws(() => abort.handle(key, seq, 'native', {}), /已有/)
  abort.handle(key, seq, 'stopNative', { id: queued.id })
  notify()
  await abort.settled
  report.cancelled = abort.get(key)
  assert.equal(report.cancelled.state, 'isolated')
  assert.equal(db.read(key).native, undefined)
  assert.throws(() => abort.handle(key, seq, 'native', {}), /对账/)
  abort.handle(key, seq, 'ackNative', { id: queued.id })
  abort.close()
  const crash = new NativeJobs(db, async () => new Promise(() => {}))
  crash.handle(key, seq, 'native', {})
  const previous = crash.get(key)
  crash.close()
  db.close()
  db = new Store(root)
  const resume = new NativeJobs(db, async () => assert.fail('resume must not resend'))
  report.restarted = resume.get(key)
  assert.equal(report.restarted.state, 'isolated')
  assert.equal(report.restarted.id, previous.id)
  assert.throws(() => resume.handle(key, seq, 'native', {}), /对账/)
  assert.equal(db.read(key).copies.length, 0)
  assert.equal(db.read(key).seq, seq)
  report.events = db.events(key)
  report.pass = true
  console.log('P08 PASS · cancel/late result · restart isolation · explicit reconciliation · 0 outputs')
} catch (e) {
  report.error = e.stack
  throw e
} finally {
  db.close()
  write('evidence/interruption.json', report)
}
