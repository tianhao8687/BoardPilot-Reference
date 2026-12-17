import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { unzipSync, strFromU8 } from 'fflate'
import { setup, write } from './support.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
import { inspectArchiveProject } from '../server/intake.mjs'
import { netDiff, trace, patchText } from '../core/sources.mjs'
import { parsePCB } from '../core/board.mjs'
import { readSchNet } from '../server/source-map.mjs'
const input = readFileSync('examples/Logger-B.zip'),
  base64 = input.toString('base64')
const files = unzipSync(input)
const t = setup()
const log = { id: 'P27b', at: new Date().toISOString(), source: sha(input), refused: [], pass: false }
const same = (fn) => {
  const before = finger(t.p())
  fn()
  assert.equal(finger(t.p()), before)
  assert.equal(t.v().analysis.diff.length, 0)
}
function deny(label, fn, regex) {
  same(() =>
    assert.throws(fn, (e) => {
      log.refused.push([label, e.message])
      return regex.test(e.message)
    }),
  )
}
try {
  const pre = inspectArchiveProject(t.c.db, t.key, t.p().seq, { base64 })
  const board = pre.boards[0]
  t.setKey(
    t.act('commitArchive', {
      ticket: pre.ticket,
      doc: board.doc,
      base64,
      mode: 'sheets',
      net: 'sch.enet',
      name: '身份核对',
      rev: 'B',
      variant: '实验组',
      confirm: true,
    }),
  )
  t.load('fw', 'board_config.h', t.file('board_config.h'), { target: 'K3' })
  log.before = finger(t.p())
  const modes = [
    ['missing pins', (c) => (c.pinInfoMap = {}), /引脚表/],
    ['null pin', (c) => (c.pinInfoMap[1] = null), /引脚记录/],
    ['object pin', (c) => (c.pinInfoMap[1].number = {}), /引脚序号/],
    ['object net', (c) => (c.pinInfoMap[1].net = { name: 'SDA' }), /网络名/],
    ['integer net', (c) => (c.pinInfoMap[1].net = 0), /网络名/],
    ['space net', (c) => (c.pinInfoMap[1].net = 'SDA '), /网络名/],
    ['duplicate pin', (c) => (c.pinInfoMap[2] = { ...c.pinInfoMap[1] }), /引脚重复/],
    ['bad symbol', (c) => (c.props.Symbol = 'old'), /原理图符号/],
    ['bad package', (c) => (c.props.Footprint = 'elsewhere'), /封装/],
  ]
  for (const [label, change, rule] of modes) {
    const a = JSON.parse(strFromU8(files['sch.enet']))
    change(Object.values(a.components).find((c) => c.props.Designator === 'TP2'))
    deny(label, () => t.load('sch', 'bad.enet', JSON.stringify(a)), rule)
  }
  const pcb = strFromU8(files['Logger-B/pcb/Main.epcb2'])
  deny('bad padNet', () => parsePCB(pcb.replace('"padNet":"SDA"', '"padNet":{}')), /网络名/)
  deny('bad pad pin', () => parsePCB(pcb.replace('\\"GPIO8\\",\\"p0\\"', '{},\\"p0\\"')), /引脚序号/)
  const latest = JSON.parse(strFromU8(files['sch.enet']))
  const c = Object.values(latest.components).find((c) => c.props.Designator === 'TP2')
  c.pinInfoMap[1].number = 1
  assert.equal(readSchNet(JSON.stringify(latest), t.p().index).find((r) => r.ref === 'TP2').pin, '1')
  const plan = trace(t.p())
  assert.equal(plan.filter((s) => s.mismatch).length, 2)
  const patch = patchText(t.p())
  const ref = readFileSync('fixtures/pico/board_config.h', 'utf8')
  for (const r of plan.filter((s) => s.mismatch)) assert.ok(ref.includes(r.proposed))
  const amb = t.p()
  amb.fw.text += '\n#define SDA_PIN abc\n'
  assert.ok(!trace(amb).find((s) => s.name === 'SDA').mismatch)
  log.firmware = {
    reference: sha(Buffer.from(ref)),
    patch: sha(Buffer.from(patch)),
    conflicts: plan
      .filter((s) => s.mismatch)
      .map((s) => s.name)
      .sort(),
    ambiguousSuppressed: true,
  }
  const row = (ref, pin, name) => ({ board: 'B', ref, pin, name, state: 'connected' })
  const dots = [[row('J1.A', '1', 'SIG')], [row('J1', 'A.1', 'SIG')]]
  log.dotted = netDiff(...dots, 'B')
  assert.equal(log.dotted.length, 1)
  const pair = (n) => row('C8', 'A', n)
  const many = netDiff([pair('A'), pair('B')], [pair('C')], 'B')
  assert.equal(many.length, 3)
  assert.ok(!many.some((r) => r.renamed))
  const n = 20000,
    left = Array.from({ length: n }, (_, i) => row('TP' + i, '1', 'S' + i))
  const right = left.map((r, i) => ({ ...r, name: 'T' + i })).reverse()
  const at = performance.now()
  const rename = netDiff(left, right, 'B')
  const ms = performance.now() - at
  assert.ok(rename.length === n && rename.every((r, i) => r.renamed === 'T' + i))
  log.synthetic = {
    perSide: n,
    renamed: rename.length,
    ms: Math.round(ms),
    ambiguous: many.length,
    ambiguousRenames: 0,
  }
  log.after = finger(t.p())
  assert.equal(log.after, log.before)
  log.pass = true
  console.log(log.id, log.refused.length, log.synthetic, log.firmware.conflicts)
} catch (e) {
  log.error = e.stack
  console.error(e.stack)
  process.exitCode = 1
} finally {
  t.stop()
  write('evidence/intake/' + (log.pass ? 'validation' : 'validation-attempt-' + Date.now()) + '.json', log)
}
