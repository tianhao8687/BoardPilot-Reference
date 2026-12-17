import { setup, write } from './support.mjs'
import { inspectArchiveProject } from '../server/intake.mjs'
import { sha } from '../server/eda.mjs'
import { finger } from '../server/store.mjs'
import { readFileSync } from 'node:fs'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
const t = setup(),
  root = t.key,
  stage = t.p().seq,
  first = finger(t.p()),
  dir = 'evidence/intake/'
const input = readFileSync('examples/Logger-B.zip'),
  edited = readFileSync('examples/TP2-edited.zip'),
  secondNet = readFileSync('examples/reopened.enet')
const corpus = unzipSync(input),
  interfaceFiles = unzipSync(edited)
const paths = {
  entry: 'Logger-B/Logger-B.eprj3',
  pcb: 'Logger-B/pcb/Main.epcb2',
  sheet: 'Logger-B/sch/Interfaces/Sensor.esch2',
  cfg: 'Logger-B/sch/Interfaces/Interfaces.ecfg',
  net: 'sch.enet',
}
const enc = (b) => Buffer.from(b).toString('base64')
const zip = (m) => Buffer.from(zipSync(m, { level: 1, mtime: new Date(2000, 0, 1) }))
const change = (f, fn) => {
  const copy = { ...corpus }
  const v = JSON.parse(strFromU8(copy[paths[f]]))
  fn(v)
  copy[paths[f]] = strToU8(JSON.stringify(v))
  return zip(copy)
}
const inspect = (b = input) => inspectArchiveProject(t.c.db, root, stage, { base64: enc(b) })
const save = (ticket, doc, b = input, d = {}) =>
  t.c.action(root, stage, 'commitArchive', {
    ticket,
    doc,
    base64: enc(b),
    name: '导入核对',
    rev: 'B',
    variant: '装配 1',
    mode: 'sheets',
    net: 'sch.enet',
    confirm: true,
    ...d,
  })
const report = {
  id: 'P27',
  at: new Date().toISOString(),
  source: sha(input),
  second: sha(edited),
  supplement: sha(secondNet),
  refused: [],
  pass: false,
}
function deny(label, fn, reason) {
  const before = t.c.db.list().map((i) => finger(t.c.db.read(i.id)))
  assert.throws(fn, (e) => {
    report.refused.push([label, e.message])
    return reason.test(e.message)
  })
  assert.deepEqual(
    t.c.db.list().map((i) => finger(t.c.db.read(i.id))),
    before,
  )
}
try {
  const v = inspect(),
    s = v.boards[0]
  assert.equal(t.c.db.list().length, 1)
  assert.deepEqual([s.mapped, s.components, s.connected, s.pages.length], [16, 16, 6, 1])
  assert.equal(s.candidates.filter((n) => n.eligible).length, 1)
  assert.equal(s.candidates.find((n) => n.eligible).path, 'sch.enet')
  report.preview = v.boards
  const commit = (d) => save(v.ticket, s.doc, input, d)
  deny('consent', () => commit({ confirm: false }), /只允许/)
  deny('unknown PCB', () => commit({ doc: 'no-doc' }), /选择 PCB/)
  deny('changed ZIP', () => save(v.ticket, s.doc, edited), /来源摘要/)
  deny('declared PCB net as schematic', () => commit({ net: 'pcb.enet' }), /原理图网表/)
  deny('foreign net path', () => commit({ net: 'alien.enet' }), /不在本次/)
  deny('with approval', () => commit({ approval: 'yes' }), /只允许/)
  deny('silent omission', () => commit({ mode: 'board', net: '' }), /原因/)
  deny('source path', () => inspect(zip({ ...corpus, '../outside.sch': strToU8('never') })), /文件名|非法/)
  deny('duplicates', () => inspect(zip({ ...corpus, 'SCH.enet': corpus['sch.enet'] })), /文件名重复/)
  deny('second workspace', () => inspect(zip({ ...corpus, ...interfaceFiles })), /一份/)
  deny('empty selection', () => inspect(zip({ 'r.txt': strToU8('none') })), /一份/)
  deny('truncated', () => inspect(input.subarray(0, input.length - 8)), /ZIP/)
  const uncompressed = Buffer.from(zipSync(corpus, { level: 0 }))
  const at = uncompressed.indexOf(Buffer.from(corpus[paths.pcb]))
  assert.ok(at > 0)
  uncompressed[at + 8] ^= 1
  deny('crc32', () => inspect(uncompressed), /校验失败/)
  const alien = change('entry', (e) => {
    e.profile.boards.notHere = { uuid: 'notHere', title: '面板' }
    e.profile.pcbs[s.doc].board = 'notHere'
  })
  const a = inspect(alien)
  assert.match(a.boards[0].blocked, /板号不同/)
  deny('wrong board', () => save(a.ticket, s.doc, alien), /板号不同/)
  const repeated = zip({ ...corpus, 'Logger-B/pcb/second.epcb2': corpus[paths.pcb] })
  const u = inspect(repeated)
  deny('duplicate document', () => save(u.ticket, s.doc, repeated), /缺失或重复/)
  const bad = change('net', (e) => {
    Object.values(e.components)[0].props.Designator = 'TP999'
  })
  const d = inspect(bad)
  assert.ok(!d.boards[0].candidates.some((t) => t.eligible))
  deny('unknown designator', () => save(d.ticket, s.doc, bad), /原理图网表/)
  const noSheet = { ...corpus }
  delete noSheet[paths.sheet]
  const missing = zip(noSheet),
    only = inspect(missing)
  assert.equal(only.boards[0].complete, false)
  deny('missing sheet', () => save(only.ticket, s.doc, missing), /不完整/)
  const one = save(only.ticket, s.doc, missing, { mode: 'board', net: '', reason: '补图前先查板位' })
  const b = t.c.state(one)
  assert.equal(b.p.index.mode, 'board')
  assert.equal(b.p.sch.length, 0)
  assert.equal(b.analysis.diff, null)
  assert.equal(b.p.index.files.length, 2)
  report.only = {
    missing: b.p.index.missing,
    why: b.p.index.reason,
    mode: b.p.index.mode,
    diff: b.analysis.diff,
  }
  const k = commit({})
  deny('single-use receipt', () => commit({}), /预览已变化/)
  t.setKey(k)
  const p = t.p(),
    map = p.index
  assert.ok(p.g.readOnly && p.index.enet === sha(corpus[paths.net]))
  assert.equal(t.v().analysis.diff.length, 0)
  assert.equal(p.sch.filter((r) => r.state === 'connected').length, 6)
  assert.ok(p.sch.every((r) => r.page === 'Sensor' && r.sourcePage === map.pages[0].uuid))
  const bytes = t.c.db.get(map.source),
    selected = unzipSync(bytes)
  assert.equal(Object.keys(selected).length, 4)
  for (const { path, hash } of map.files) {
    assert.equal(hash, sha(corpus['Logger-B/' + path]))
    assert.equal(sha(selected[path]), hash)
  }
  assert.ok(!selected['position.csv'] && !selected['inspection.json'])
  deny('board import overwrite', () => t.load('pcb', 'pcb.enet', corpus['pcb.enet']), /只读索引/)
  deny('unrelated file', () => t.load('sch', 'other.enet', secondNet), /器件数不同/)
  deny('unverified source swap', () => t.load('source', 'new.zip', edited), /只读索引/)
  t.load('fw', 'board_config.h', t.file('board_config.h'), { target: '同组 K3' })
  assert.equal(t.v().analysis.trace.filter((x) => x.mismatch).length, 2)
  t.act('freeze')
  const frozen = t.c.db.get(t.p().releases[0].hash),
    f = unzipSync(frozen)
  const idx = JSON.parse(Buffer.from(f['engineering/source-index.json']))
  assert.ok(idx.bound && idx.matches && !idx.production && !idx.verifiedElectrical)
  assert.equal(sha(f['input/source/selected-source.zip']), map.source)
  assert.deepEqual(idx, JSON.parse(t.c.download(k, 'sourceMap')[1]))
  write(dir + 'selected-source.zip', bytes)
  write(dir + 'K3-review.zip', frozen)
  write(dir + 'K3-index.json', idx)
  report.match = {
    rev: p.rev,
    board: p.board,
    parts: map.mapping.length,
    points: p.sch
      .filter((r) => r.state === 'connected')
      .map((r) => [r.name, r.ref, r.pin, r.page, r.sourceLine]),
    zip: sha(bytes),
    review: sha(frozen),
    fwDifferences: 2,
    readOnly: p.g.readOnly,
  }
  const shifted = JSON.parse(strFromU8(corpus[paths.net]))
  const tp = Object.values(shifted.components).find((c) => c.props.Designator === 'TP2')
  const conn = Object.values(tp.pinInfoMap).find((x) => x.net === 'SDA')
  assert.ok(conn)
  conn.net = 'SCL'
  t.load('sch', 'wrong-pin.enet', JSON.stringify(shifted))
  const drift = t.v().analysis.diff,
    item = t.v().agenda.rows.find((j) => j.kind === 'sourceDiff' && j.project === k)
  assert.equal(drift.length, 2)
  assert.ok(item && item.level === 'stop')
  report.drift = { delta: drift, label: item.label, route: item.target.page }
  t.act('agendaOpen', { id: item.id, version: item.version })
  assert.equal(t.v().nav.page, 'signals')
  t.load('sch', 'sch.enet', corpus[paths.net])
  assert.ok(!t.v().agenda.rows.some((j) => j.project === k && j.kind === 'sourceDiff'))
  const alt = inspect(edited)
  const q = save(alt.ticket, alt.boards[0].doc, edited, { net: '' })
  t.setKey(q)
  assert.equal(t.v().analysis.diff, null)
  t.load('sch', 'reopened.enet', secondNet)
  const fresh = t.v()
  assert.equal(fresh.analysis.diff.length, 0)
  assert.ok(fresh.p.sch.every((r) => r.page === 'SensorBus'))
  report.later = {
    refs: fresh.p.index.mapping.length,
    pages: fresh.p.index.pages.length,
    connected: fresh.p.sch.filter((s) => s.state === 'connected').length,
    delta: fresh.analysis.diff.length,
  }
  const profile = JSON.parse(strFromU8(corpus[paths.entry])),
    top = Object.keys(interfaceFiles).find((p) => p.endsWith('.eprj3')),
    altProfile = JSON.parse(strFromU8(interfaceFiles[top]))
  for (const key of ['boards', 'pcbs', 'schematics', 'sheets'])
    Object.assign(profile.profile[key], altProfile.profile[key])
  const multi = { ...corpus, [paths.entry]: strToU8(JSON.stringify(profile)) }
  for (const [path, bytes] of Object.entries(interfaceFiles))
    if (path !== top) multi[path.replace('BP-Interface/', 'Logger-B/')] = bytes
  const two = zip(multi),
    both = inspect(two)
  assert.equal(both.boards.length, 2)
  const other = save(both.ticket, alt.boards[0].doc, two, { net: '' })
  const m = t.c.state(other)
  assert.equal(m.p.g.parts.length, 4)
  assert.ok(m.p.index.files.every((r) => !r.path.includes('Main.epcb2')))
  report.dual = {
    boards: both.boards.map((v) => [v.doc, v.components, v.mapped]),
    selected: m.p.g.doc,
    kept: m.p.index.files.map((f) => f.path),
    fullIndexRetained: true,
  }
  assert.equal(finger(t.c.db.read(root)), first)
  report.original = first
  report.pass = true
  console.log(
    report.id,
    report.refused.length,
    'refused',
    report.match.points.length,
    report.later,
    report.dual,
  )
} catch (e) {
  report.error = e.stack
  console.error(e.stack)
  process.exitCode = 1
} finally {
  t.stop()
  write(dir + (report.pass ? 'check' : 'try-' + Date.now()) + '.json', report)
}
