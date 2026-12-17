import { setup, write } from './support.mjs'
import { parseEnvelope } from '../server/envelope.mjs'
import { trial } from '../core/fit.mjs'
import { makeFit } from '../scripts/make-fit.mjs'
import { sha } from '../server/eda.mjs'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const t = setup(),
  log = {
    id: 'P12',
    mapsTo: 'F06-4',
    at: new Date().toISOString(),
    models: {},
    refused: [],
    samples: [],
    pass: false,
  }
const load = (m) => t.load('envelope', 'fit-' + m + '.zip', t.file('fit-' + m + '.zip'))
try {
  const initial = t.p(),
    token = t.approve()
  assert.equal(t.v().analysis.fit.physicalFit, 'unchecked')
  const procurement = initial.tasks.find((j) => j.role === 'procurement').result
  for (const name of ['pass', 'near', 'hit']) {
    const bytes = t.file('fit-' + name + '.zip'),
      mesh = parseEnvelope(t.p(), bytes),
      steps = trial(mesh, 28)
    log.models[name] = {
      sha: sha(bytes),
      current: trial(mesh, 32).state,
      candidate: steps.state,
      rib: steps.rows.at(-1),
    }
    // Direct interval oracle using the dimensions on the drawings, separate from SAT.
    for (const x of [24, 26, 27.4, 27.6, 28, 28.4, 28.6, 30, 32, 34]) {
      const clearance = Math.min(x - 4.2 - 23.1, 32.9 - x - 4.2)
      const expected =
        clearance <= 0 || name === 'hit' ? 'hit' : clearance <= 0.2 || name === 'near' ? 'near' : 'clear'
      const actual = trial(mesh, x)
      assert.equal(actual.state, expected, name + ' ' + x)
      log.samples.push({ name, x, expected, observed: actual.state })
    }
  }
  const c = log.models.hit.rib.contact
  assert.ok(!c.seated && Math.abs(c.from - 0.2) < 0.0001 && Math.abs(c.until - 9) < 0.0001)
  for (const [label, adjust, pattern] of [
    ['units', (m) => (m.unit = 'inch'), /毫米/],
    ['axis', (m) => (m.axis = '-X'), /直线/],
    ['revision', (m) => (m.rev = 'C'), /版本/],
    ['bias', (m) => delete m.bias, /偏置/],
    [
      'empty shell',
      (m) => m.bodies.filter((x) => x.role === 'shell').forEach((x) => (x.role = 'obstacle')),
      /壳体/,
    ],
    ['truncated', (_, files) => (files['plug.stl'] = files['plug.stl'].subarray(0, 151)), /三角面/],
    [
      'open mesh',
      (_, files) => {
        const b = files['plug.stl']
        b.writeUInt32LE(11, 80)
        files['plug.stl'] = b.subarray(0, b.length - 50)
      },
      /封闭/,
    ],
    ['nonfinite', (_, files) => files['plug.stl'].writeFloatLE(NaN, 96), /无效坐标/],
  ]) {
    const before = t.p()
    assert.throws(
      () => t.load('envelope', 'invalid.zip', makeFit('pass', adjust)),
      (e) => {
        log.refused.push({ label, message: e.message })
        return pattern.test(e.message)
      },
    )
    assert.deepEqual(t.p(), before)
  }
  load('hit')
  assert.equal(t.p().pending.state, 'pending')
  assert.throws(() => t.act('apply', { token }), /审批/)
  assert.throws(() => t.approve(), /装配未通过/)
  assert.throws(() => t.act('takeover', { x: 28, fixed: true }), /装配未通过/)
  assert.throws(() => t.act('native'), /装配未通过/)
  load('near')
  assert.throws(() => t.approve(), /可用间隙可能不足/)
  load('pass')
  const report = JSON.parse(t.c.download(t.key, 'fit')[1])
  assert.equal(report.current.state, 'hit')
  assert.equal(report.candidate.state, 'clear')
  write('evidence/fit/candidate.json', report)
  t.change()
  assert.equal(t.v().analysis.fit.state, 'clear')
  t.act('freeze')
  const frozen = t.p().releases[0]
  const current = JSON.parse(
    Buffer.from(unzipSync(t.c.download(t.key, 'object', frozen.hash)[1])['fit.json']),
  )
  assert.equal(current.current.state, 'clear')
  assert.equal(current.current.physicalFit, 'unchecked')
  assert.equal(current.production, false)
  const h = t.p().files.envelope.hash
  assert.throws(() => t.act('retireFit', { hash: h, reason: ' ' }), /撤下原因/)
  t.act('retireFit', { hash: h, reason: '机械图版本待核' })
  assert.equal(t.v().analysis.fit.state, 'unknown')
  assert.ok(t.v().analysis.obsolete[0].includes('插拔与装配'))
  assert.deepEqual(t.p().tasks.find((j) => j.role === 'procurement').result, procurement)
  assert.equal(t.p().copies.length, 1)
  log.safety = {
    approvalRevoked: true,
    oldTokenRefused: true,
    procurementPreserved: true,
    at28: current.current.state,
    unbound: t.v().analysis.fit.state,
    stale: t.v().analysis.obsolete[0],
    physicalFit: current.current.physicalFit,
    production: false,
  }
  log.pass = true
  console.log(
    'P12 ·',
    log.samples.length,
    'analytical cases,',
    log.refused.length,
    'invalid inputs, true intermediate contact',
    c,
    'isolated unknown after retirement',
  )
} catch (e) {
  log.error = e.stack
  throw e
} finally {
  write('evidence/fit/run.json', log)
  t.stop()
}
