import { setup, write } from './support.mjs'
import { sha } from '../server/eda.mjs'
import { compute } from '../server/tasks.mjs'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const t = setup(),
  file = t.file('bench-retest.csv'),
  dir = 'evidence/agenda/'
const log = {
  id: 'P26b',
  at: new Date().toISOString(),
  input: sha(file),
  pass: false,
  denied: [],
  source: 'synthetic K5 follow-up',
}
const alert = () => t.v().agenda.rows.find((x) => x.kind === 'interpret')
const pre = () => t.v().analysis.bench
const summary = () => compute({ role: 'bench', samples: t.p().samples, logs: t.p().logs })
const deny = (n, fn, re) =>
  assert.throws(fn, (e) => {
    log.denied.push([n, e.message])
    return re.test(e.message)
  })
try {
  t.act('rework', { sample: 'B01', part: 'B', build: 'fw-b.3', note: '更换 C8' })
  t.load('log', 'different.csv', file.toString().replaceAll('SDA', 'SCL').replace('NACK', 'ACK'))
  assert.ok(pre()[0].retest && summary().rows[0].retest)
  log.unrelated = pre()
  t.load('log', 'bench-retest.csv', file)
  const r = t.p().logs.at(-2),
    base = {
      id: r.id,
      line: r.line,
      hash: r.hash,
      state: 'seen',
      sample: 'B01',
      note: '只核对原始结果，需进一步确认通信阶段',
      confirm: true,
    }
  const save = (more) => t.act('reviewLog', { ...base, ...more })
  log.before = pre()
  assert.equal(r.result, 'NACK')
  assert.equal(t.p().logs.at(-1).result, 'ACK')
  assert.ok(!pre()[0].retest && pre()[0].attention === 1 && pre()[1].attention === 0)
  assert.equal(alert().target.log, r.id)
  assert.match(summary().summary, /待判读/)
  deny('unconfirmed', () => save({ confirm: false }), /明确/)
  deny('no reason', () => save({ note: '   ' }), /意见/)
  deny('wrong board', () => save({ sample: 'B02' }), /来源/)
  deny('bad source', () => save({ hash: 'a'.repeat(64) }), /来源/)
  deny('wrong line', () => save({ line: 3 }), /来源/)
  deny('injected verdict', () => save({ pass: true }), /明确/)
  deny('not an alert', () => save({ id: t.p().logs.at(-1).id, line: 3 }), /本轮/)
  t.act('freeze')
  const prior = t.p().releases[0]
  save({})
  assert.ok(!alert() && pre()[0].attention === 0 && pre()[0].reviewed === 1)
  deny('repeat', () => save({}), /已变化/)
  const previous = t.v().analysis.obsolete[0]
  assert.ok(previous.includes('样机记录'))
  t.act('freeze')
  const fresh = t.p().releases[0]
  const bytes = t.c.db.get(fresh.hash),
    files = unzipSync(bytes),
    proof = JSON.parse(Buffer.from(files['review.json']))
  assert.equal(sha(files['input/log/bench-retest.csv']), log.input)
  assert.equal(proof.logs.at(-2).result, 'NACK')
  assert.equal(proof.logs.at(-2).checks[0].pass, false)
  assert.deepEqual(proof.sampleStatus, pre())
  assert.ok(!JSON.parse(Buffer.from(files['manifest.json'])).production)
  log.saved = { prior: prior.hash, hash: fresh.hash, previous, bench: pre(), unmodified: true }
  write(dir + 'bench-review.zip', bytes)
  save({ state: 'reopen', note: '原阶段未核清，再次判读' })
  assert.ok(alert() && pre()[0].attention === 1)
  t.act('rework', { sample: 'B01', part: 'A', build: 'fw-b.4', note: '另存新构建' })
  deny('obsolete', () => save({}), /本轮/)
  assert.ok(!alert() && pre()[0].retest)
  log.after = pre()
  log.history = t.p().logs.at(-2).checks
  log.pass = true
  console.log(
    log.id,
    log.denied.length,
    'refused',
    log.saved.previous,
    log.history.map((t) => t.state),
  )
} catch (e) {
  log.error = e.stack
  console.error(log.error)
  process.exitCode = 1
} finally {
  t.stop()
  write(dir + (log.pass ? 'interpret' : 'interpret-attempt-' + Date.now()) + '.json', log)
}
