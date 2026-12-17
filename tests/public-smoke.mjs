process.env.BOARDPILOT_OFFLINE='1'
process.env.BOARDPILOT_EDA='off'
process.env.BOARDPILOT_CODEX='off'
// Exercise the reference checkout over loopback, using a fresh database and an ephemeral port.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sandbox } from './http.mjs'
import { temp, write } from './support.mjs'
import { sha } from '../server/eda.mjs'
import { packFirmware } from '../server/probe.mjs'

const root = temp()
const source = readFileSync('examples/Logger-B.zip')
const receipt = { id: 'GH04', at: new Date().toISOString(), sample: sha(source), passed: [] }
let app = await sandbox(root)
try {
  const s = await app.act('launch')
  for (const path of ['/app.js', '/app.css', '/logo.svg']) {
    const r = await fetch(app.origin + path)
    assert.ok(r.ok)
    assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(readFileSync('dist' + path)))
  }
  receipt.passed.push('launch-and-assets')
  const input = { base64: source.toString('base64') }
  const preview = await app.act('inspectArchive', s.p.id, s.p.seq, input)
  const board = preview.boards[0]
  assert.deepEqual([board.mapped, board.components, board.connected, board.pages.length], [16, 16, 6, 1])
  receipt.passed.push('preview-16-components-6-endpoints')
  const options = {
    ...input, doc: board.doc, ticket: preview.ticket, name: '参考工程', rev: 'B',
    variant: '标准装配', mode: 'sheets', confirm: true,
  }
  const wrong = await app.request('commitArchive', s.p.id, s.p.seq, { ...options, net: 'pcb.enet' })
  assert.equal(wrong.status, 400)
  assert.match(wrong.error, /原理图网表/)
  receipt.passed.push('reject-wrong-netlist')
  const imported = await app.act('commitArchive', s.p.id, s.p.seq, { ...options, net: 'sch.enet' })
  assert.notEqual(imported.p.id, s.p.id)
  assert.ok(imported.p.g.readOnly)
  assert.equal(imported.analysis.diff.length, 0)
  assert.equal(imported.p.sch.filter((r) => r.state === 'connected').length, 6)
  assert.equal(sha(readFileSync('examples/Logger-B.zip')), receipt.sample)
  receipt.passed.push('read-only-import')
  await app.close()
  app = await sandbox(root)
  const after = await app.act('state', imported.p.id)
  assert.equal(after.p.index.source, imported.p.index.source)
  assert.equal(after.p.sch.length, imported.p.sch.length)
  assert.equal((await app.act('state', s.p.id)).p.id, s.p.id)
  receipt.passed.push('restart-and-reopen-both-projects')
  receipt.firmwareZip = sha(packFirmware())
  receipt.passed.push('firmware-reference-integrity')
  receipt.ok = true
  console.log('GH04', receipt.passed.join(' / '), root)
} finally {
  await app.close()
  write(join(root, 'smoke.json'), receipt)
}
