import { setup, write } from './support.mjs'
import { parseScope, parseBP1 } from '../server/measurements.mjs'
import { sha } from '../server/eda.mjs'
import { applyPatch } from 'diff'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const t = setup(),
  log = {
    id: 'P17',
    at: new Date().toISOString(),
    mapsTo: ['F08-4', 'F09-4'],
    rejected: [],
    physical: 'unchecked',
    pass: false,
  }
const refused = (label, fn, reason) =>
  assert.throws(fn, (e) => {
    log.rejected.push([label, e.message])
    return reason.test(e.message)
  })
const dl = (type, hash) => t.c.download(t.key, type, hash)[1],
  view = () => t.v().analysis
const measure = (sample, file, extra = {}) => {
  const s = t.p().samples.find((t) => t.id === sample)
  return t.act('measure', {
    sample,
    part: s.part,
    build: s.build,
    epoch: s.epoch,
    name: file,
    base64: t.file(file).toString('base64'),
    kind: 'scope',
    signal: 'SDA',
    point: 'TP2',
    channel: 'C1',
    condition: '3.3 V · 25 C',
    device: 'SCOPE-001',
    exercise: false,
    ...extra,
  })
}
try {
  const start = t.p(),
    b = view().probe
  assert.ok(!b.before.valid && b.after.valid && b.compiled && b.allowed)
  const patch = dl('patch').toString(),
    header = applyPatch(start.fw.text, patch)
  const zip = unzipSync(dl('firmwareReference'))
  assert.equal(Buffer.from(zip['board_config.h']).toString(), header)
  assert.equal(sha(zip['bp_probe.elf']), b.elf)
  refused('missing consent', () => t.act('probe', b), /核对/)
  refused('different binary', () => t.act('probe', { ...b, confirm: true, elf: 'other' }), /核对/)
  t.act('probe', { ...b, confirm: true })
  assert.deepEqual(t.p().fw, start.fw)
  assert.equal(view().probe.state, 'bound')
  const association = t.p().probe
  assert.equal(sha(dl('probeBuild', association.hash)), association.hash)
  write('evidence/pico/K3-reference.zip', dl('probeBuild', association.hash))
  refused('wrong sample build', () => measure('B01', 'uart-exercise.txt', { kind: 'uart' }), /相同样机/)
  measure('B01', 'scope-a.csv')
  refused('duplicate on second board', () => measure('B02', 'scope-a.csv'), /重复/)
  measure('B02', 'scope-b.csv', {
    condition: '3.1 V · 25 C',
    device: 'SCOPE-002',
    capturedAt: '2026-12-17T05:01:00+08:00',
  })
  const [second, first] = t.p().measurements
  assert.deepEqual([first.max, second.max, first.time.min, second.time.min], [3.32, 3.13, 1, 1])
  assert.ok(first.exercise && second.exercise)
  assert.equal(sha(dl('object', first.hash)), sha(t.file('scope-a.csv')))
  t.act('rework', { sample: 'B01', part: 'B', build: b.id, note: '合成复测流程' })
  assert.deepEqual(
    view().readings.map((t) => t.obsolete),
    [false, true],
  )
  refused(
    'wrong test point',
    () => measure('B01', 'uart-exercise.txt', { kind: 'uart', point: 'TP3' }),
    /测试点/,
  )
  measure('B01', 'uart-exercise.txt', {
    kind: 'uart',
    channel: 'UART0',
    device: 'BP1-001',
    calibration: '无实物校准，流程验证',
  })
  const report = JSON.parse(dl('measureReport'))
  assert.equal(report.items[0].errors, 1)
  assert.equal(report.items[0].read, 2)
  assert.equal(report.items[0].elf, b.elf)
  assert.ok(report.items.every((t) => t.exercise && t.check.physical === 'unchecked'))
  write('evidence/pico/measurements.json', report)
  for (const [title, data, regex] of [
    ['missing unit', 'Time,C1 (V)\n0,0\n1,1', /Time/],
    ['wrong dimension', 'Time (s),C1 (A)\n0,0\n1,1', /电压单位/],
    ['blank', 'Time (s),C1 (V)\n0,0\n1,', /缺值/],
    ['backwards', 'Time (s),C1 (V)\n0,0\n-1,1', /递增/],
    ['repeated', 'Time (s),C1 (V)\n0,0\n0,1', /递增/],
    ['infinite', 'Time (s),C1 (V)\n0,0\n1,NaN', /缺值/],
    ['aliases', 'Time (s),C1 (V),C1 (mV)\n0,0,0\n1,1,1000', /重复/],
  ]) {
    refused(title, () => parseScope(data, 'C1'), regex)
  }
  refused(
    'changed UART clock',
    () => parseBP1(t.file('uart-exercise.txt').toString().replace('100000', '95000')),
    /时钟/,
  )
  const long = parseScope(
    'Time (ns),C1 (mV)\n' +
      Array.from({ length: 8000 }, (_, i) => i + ',' + (i === 4923 ? 5041 : i === 4924 ? -202 : 2200)).join(
        '\n',
      ),
    'C1',
  )
  assert.ok(
    long.display.some(([x, y]) => x === 4.923 && y === 5.041) &&
      long.display.some(([x, y]) => x === 4.924 && y === -0.202) &&
      long.display.length <= 480,
  )
  log.spikes = { raw: long.n, retained: long.display.length, peak: long.max, trough: long.min }
  t.act('freeze')
  const release = t.p().releases[0],
    pack = unzipSync(dl('object', release.hash))
  assert.equal(sha(pack['firmware/reference.zip']), association.hash)
  assert.deepEqual(JSON.parse(Buffer.from(pack['bench/measurements.json'])), report)
  for (const r of report.items) assert.equal(sha(pack['bench/raw/' + r.hash + '.txt']), r.hash)
  t.act('retireMeasure', { id: first.id, reason: '探头接错' })
  assert.ok(t.p().measurements[2].retired)
  assert.ok(view().obsolete[0].includes('测量原件'))
  t.act('firmware', { keep: 'firmware', target: 'Rev.C draft' })
  assert.equal(view().probe.state, 'stale')
  assert.ok(view().readings[0].obsolete)
  refused('old build download', () => dl('probeBuild', association.hash), /不在当前工程|未授权/)
  t.act('freeze')
  const stale = unzipSync(dl('object', t.p().releases[0].hash))
  assert.ok(!stale['firmware/reference.zip'])
  assert.equal(sha(dl('object', release.hash)), release.hash)
  const beforeFork = t.key
  t.setKey(t.act('fork', { rev: 'C' }))
  assert.equal(t.p().measurements.length, 0)
  assert.ok(!t.p().probe)
  t.setKey(beforeFork)
  log.build = association
  log.savedScope = release.hash
  log.rawSources = report.items.map((r) => r.hash)
  log.disabledWhenStale = true
  log.isolated = true
  log.pass = true
  console.log(log.id, log.rejected.length, 'blocks', log.spikes, 'physical', log.physical)
} catch (e) {
  log.error = e.stack
  console.error(e.stack?.slice(0, 580))
  process.exitCode = 1
} finally {
  write('evidence/pico/binding.json', log)
  t.stop()
}
