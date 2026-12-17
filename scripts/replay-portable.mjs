// Reproduce a checked K1 reference on an isolated host. No arbitrary command, model or board writes.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from '../server/labdir.mjs'
import { Controller } from '../server/controller.mjs'
import { inspectFlow } from '../server/workflow.mjs'
import { finger } from '../server/store.mjs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { release } from 'node:os'
if (process.argv[2] !== '--confirm-k1-review') throw Error('需要明确授权 K1 练习工程的四个只读计算')
const raw = readFileSync('fixtures/K1-review.bpflow', 'utf8')
const db = new Controller(mkdtempSync(join(tmpdir(), 'flow-')), false)
try {
  const a = db.create({ kit: 'K1', name: '离线目标', rev: 'B', prepare: false })
  const current = () => db.db.read(a.id)
  const initial = current()
  assert.equal(initial.tasks.length, 0)
  const unchanged = (p) => finger([p.g, p.pending, p.copies, p.files, p.decisions, p.parts, p.samples])
  const view = inspectFlow(initial, raw)
  assert.deepEqual(view.steps.map((t) => t.role).sort(), ['layout', 'procurement', 'signal', 'silk'])
  assert.ok(view.steps.every((t) => !t.changed && !t.blocked))
  const steps = view.steps.map(({ role, target, value }) => ({ role, target, value }))
  assert.equal(steps.find((t) => t.role === 'layout').value, 28)
  assert.equal(steps.find((t) => t.role === 'procurement').value, 100)
  db.action(a.id, initial.seq, 'replayFlow', { raw, steps, confirm: true, bind: view.bind })
  for (let i = 0; i < 340 && current().tasks.some((t) => t.state === 'running'); i++) await pause(110)
  const last = current()
  const r = db.download(a.id, 'flowReceipt', last.replays[0].id)[1]
  const receipt = JSON.parse(r)
  const result = {
    platform: process.platform,
    kernel: release(),
    arch: process.arch,
    node: process.version,
    body: receipt.result,
    checksum: receipt.digest,
    fresh: true,
    noDesignChange: unchanged(initial) === unchanged(last),
    same: receipt.result.steps.map((t) => t.equal),
    modelLoaded: false,
  }
  assert.equal(result.checksum, finger(result.body))
  assert.ok(
    result.noDesignChange && result.body.steps.every((t) => t.equal && t.state === 'done' && !t.stale),
  )
  assert.equal(current().copies.length, 0)
  console.log('BP-REPLAY-RESULT ' + JSON.stringify(result))
} finally {
  db.close()
}
