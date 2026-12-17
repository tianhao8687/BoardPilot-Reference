import { setup, write } from './support.mjs'
import { inspectFlow } from '../server/workflow.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const a = setup(),
  h = setup({ kit: 'H1', prepare: false, rev: 'R7' }),
  b = setup({ kit: null, prepare: false })
const log = { id: 'P22', at: new Date().toISOString(), pass: false, refused: [], boardWrites: 0 }
const source = () => finger(a.p())
const get = (d = {}) =>
  a.c.download(a.key, 'workflow', {
    title: '四项工程复核',
    jobs: a.p().tasks.map((t) => t.id),
    confirm: true,
    ...d,
  })[1]
const deny = (name, fn, re) =>
  assert.throws(fn, (e) => {
    log.refused.push([name, e.message])
    return re.test(e.message)
  })
try {
  const before = source(),
    bytes = get(),
    raw = bytes.toString()
  assert.equal(before, source())
  assert.ok(!raw.includes(a.key) && !raw.includes(a.p().tasks[0].goal) && !raw.includes('approval'))
  assert.equal(bytes.toString(), get().toString())
  const old = inspectFlow(a.p(),readFileSync('fixtures/refactor/legacy-K1-review.bpflow','utf8'))
  assert.deepEqual(old.steps.filter(t=>t.changed).map(t=>t.role),['procurement'])
  log.previous = {changes:['procurement'],digest:old.checksum,boardWrites:old.boardWrites}
  assert.deepEqual(readFileSync('fixtures/K1-review.bpflow'),bytes)
  log.file = sha(bytes)
  log.size = bytes.length
  const damaged = (fn) => {
    const f = JSON.parse(raw)
    fn(f.flow)
    return JSON.stringify({ ...f, checksum: finger(f.flow) })
  }
  const read = (raw) => inspectFlow(h.p(), raw)
  const sourceJob = a.p().tasks[0].id
  deny('no confirmation', () => get({ confirm: false }), /选择/)
  deny('empty', () => get({ jobs: [] }), /选择/)
  deny('duplicate', () => get({ jobs: [sourceJob, sourceJob] }), /重复/)
  deny('old handoff', () => read(a.c.download(a.key, 'handoff')[1].toString()), /版本/)
  deny('future version', () => read(damaged((f) => (f.schema = 'boardpilot.flow.9'))), /版本/)
  deny('tampered parameter', () => read(raw.replace('100,', '999,')), /摘要/)
  deny('permissions', () => read(damaged((f) => (f.mode = 'write'))), /权限/)
  deny('command injection field', () => read(damaged((f) => (f.steps[0].command = 'unknown'))), /字段/)
  deny('arbitrary tool', () => read(damaged((f) => (f.steps[0].role = 'model'))), /工具/)
  deny('unit', () => read(damaged((f) => (f.steps.at(-1).unit = 'mil'))), /单位/)
  deny('quantity overflow', () => read(damaged((f) => (f.steps[1].value = 2000000))), /范围/)
  deny('path', () => read(damaged((f) => (f.title = 'D:/board'))), /路径/)
  const plan = read(raw)
  assert.ok(plan.steps.every((t) => t.changed && !t.blocked))
  assert.ok(inspectFlow(b.p(), raw).steps.every((t) => t.blocked))
  const steps = plan.steps.map(({ role, target, unit }) => ({
    role,
    target,
    value: unit === 'mm' ? 41.5 : unit === 'sets' ? 36 : null,
  }))
  const orig = finger(h.p())
  const run = (d = {}) =>
    h.act('replayFlow', {
      raw,
      confirm: true,
      bind: plan.bind,
      steps,
      rebind: true,
      reason: '仅用当前板基准，已核对 P17 与 C31',
      ...d,
    })
  deny('stale token', () => run({ bind: 'stale' }), /重新预览/)
  deny('no consent to rebind', () => run({ rebind: false }), /变更映射/)
  deny('why missing', () => run({ reason: '' }), /依据/)
  deny('missing number', () => run({ steps: steps.map((s) => ({ ...s, value: null })) }), /数值/)
  deny(
    'wrong target',
    () => run({ steps: steps.map((s) => ({ ...s, target: s.target ? 'J3' : null })) }),
    /重绑/,
  )
  deny(
    'inconsistent X',
    () => run({ steps: steps.map((s) => (s.role === 'silk' ? { ...s, value: 42 } : s)) }),
    /中心不一致/,
  )
  deny('task injection', () => run({ steps: [{ role: 'bench', target: null, value: null }] }), /原工作流/)
  assert.equal(finger(h.p()), orig)
  const design = finger(h.p().g)
  run()
  await h.finished()
  const snapshot = h.p().replays[0]
  const file = h.c.download(h.key, 'flowReceipt', snapshot.id)[1]
  log.rebound = JSON.parse(file)
  assert.equal(log.rebound.digest, finger(log.rebound.result))
  assert.ok(log.rebound.result.steps.every((s) => s.changed && s.state === 'done' && !s.stale))
  assert.equal(h.p().pending, null)
  assert.equal(finger(h.p().g), design)
  assert.equal(h.p().tasks.find((t) => t.role === 'procurement').result.prices[0].demand, 72)
  const delta = log.rebound.result.steps.find((t) => t.role === 'layout').coordinates
  assert.equal(h.p().tasks.find((t) => t.role === 'layout').result.candidate.to, 41.5)
  assert.deepEqual(delta, {
    frame: 'front-left',
    anchorX: 41.5,
    componentX: 41.5,
    originX: -7.5,
    documentX: 34,
  })
  write('evidence/planners/H1-receipt.json', file)
  deny('approval reuse', () => run(), /重新预览/)
  h.setKey(h.act('fork', { rev: 'R8' }))
  assert.equal(h.p().replays.length, 0)
  deny('cross version', () => h.c.download(h.key, 'flowReceipt', snapshot.id), /没有此版/)
  const response = execFileSync(process.execPath, ['scripts/replay-portable.mjs', '--confirm-k1-review'], {
    windowsHide: true,
    timeout: 30000,
    encoding: 'utf8',
  }).split('BP-REPLAY-RESULT ')[1]
  log.fresh = JSON.parse(response)
  assert.deepEqual(log.fresh.same, [true, true, true, true])
  write('evidence/planners/K1-receipt.json', log.fresh)
  log.pass = true
  console.log(
    'P22',
    log.refused.length,
    'refused',
    log.fresh.same,
    'H1',
    log.rebound.result.steps.map((v) => v.summary),
  )
} catch (e) {
  log.error = e.stack
  console.error(e.stack?.slice(0, 680))
  process.exitCode = 1
} finally {
  write('evidence/planners/workflow.json', log)
  a.stop()
  h.stop()
  b.stop()
}
