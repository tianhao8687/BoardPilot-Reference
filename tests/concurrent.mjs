import assert from 'node:assert/strict'
import { sandbox } from './http.mjs'
import { write } from './support.mjs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
const { request, act, close, root } = await sandbox()
const log = {
  id: 'S04',
  time: new Date().toISOString(),
  mode: 'HTTP loopback · 2 independent producers / 1 local writer',
  rounds: [],
  checks: [],
  result: 'failed',
}
const x = (p) => p.g.parts.find((o) => o.ref === 'J3').x
try {
  const init = await act('state'),
    id = init.p.id
  const wrongOrigin = await request('state', id, 1, {}, { origin: 'https://example.invalid' })
  const noSession = await request('state', id, 1, {}, { 'X-Pilot': '' })
  assert.deepEqual([wrongOrigin.status, noSession.status], [403, 403])
  log.checks.push('拒绝外部来源和空会话')
  for (let i = 0; i < 8; i++) {
    const a = await act('state', id)
    assert.equal(x(a.p), 32)
    const jobs = [...a.p.tasks.filter((t) => ['procurement', 'signal'].includes(t.role))]
    assert.equal(jobs.length, 2)
    const propose = (source, x) => request('preview', id, a.p.seq, { x, source })
    const read = (j) => request('agent', id, a.p.seq, { op: 'summary', task: j.id })
    const order = i % 2 ? [29, 28] : [28, 29]
    const [left, right, price, signal] = await Promise.all([
      propose('方案甲', order[0]),
      propose('方案乙', order[1]),
      ...jobs.map(read),
    ])
    assert.deepEqual([left.status, right.status].sort(), [200, 400])
    const winner = [left, right].find((r) => r.status === 200),
      loser = [left, right].find((r) => r.status === 400)
    assert.match(loser.error, /基线已经变化/)
    assert.ok([price, signal].every((r) => r.status === 200 && r.result.summary))
    const at = winner.p.pending.action.to
    assert.equal(x(winner.p), 32)
    const approve = await act('decide', id, winner.p.seq, {
      choice: 'approve',
      reason: '复核同一图元，保留唯一生效者',
    })
    const submit = () => act('apply', id, approve.p.seq, { token: approve.p.pending.approval })
    const results = await Promise.all([submit(), submit(), ...jobs.map(read)])
    assert.ok(results.every((r) => r.status === 200))
    const updated = await act('state', id)
    assert.equal(updated.p.copies.length, i + 1)
    assert.equal(x(updated.p), at)
    assert.equal(updated.p.seq, approve.p.seq + 1)
    const undo = await act('undo', id, updated.p.seq)
    assert.equal(x(undo.p), 32)
    assert.equal(undo.p.copies.at(-1).hash, updated.p.copies.at(-1).hash)
    const old = await request('apply', id, approve.p.seq, { token: approve.p.pending.approval })
    assert.equal(x(old.p), 32)
    assert.equal(undo.p.seq, old.p.seq)
    log.rounds.push({
      sequence: a.p.seq,
      order,
      proposal: [left.status, right.status],
      denied: loser.error,
      selected: at,
      reads: [price.role, signal.role],
      copies: updated.p.copies.length,
      priorHash: undo.p.copies.at(-1).hash,
      undo: x(undo.p),
      retryAfterUndo: x(old.p),
    })
  }
  const db = new DatabaseSync(join(root, 'boardpilot.sqlite'), { readOnly: true })
  log.jobs = db.prepare('SELECT seq,state,hash FROM jobs ORDER BY seq').all()
  log.writes = db.prepare("SELECT count(*) AS n FROM events WHERE kind='apply'").get().n
  assert.equal(log.writes, 8)
  assert.equal(log.jobs.length, 8)
  assert.ok(log.jobs.every((r) => r.state === 'published'))
  db.close()
  log.result = 'passed'
  console.log('S04 PASS · 8 races / 8 commits / 8 undos / 32 parallel reads')
} catch (e) {
  log.error = e.stack
  throw e
} finally {
  await close()
  write('evidence/concurrent.json', log)
}
