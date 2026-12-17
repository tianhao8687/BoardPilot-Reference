import { setup, write } from './support.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const t = setup(),
  dir = 'evidence/dnp/',
  log = { id: 'P19', at: new Date().toISOString(), pass: false, rejected: [], production: false }
const v = () => t.v().analysis.mount
const trial = (d = {}) =>
  t.act('mount', {
    base: v().base,
    confirm: true,
    omit: [],
    qty: 100,
    batch: 'EVT-A',
    variant: '全量',
    reason: '核对文件',
    ...d,
  })
const get = (row) => t.c.download(t.key, 'object', row.hash)[1]
const reject = (label, fn, pattern) =>
  assert.throws(fn, (e) => {
    log.rejected.push([label, e.message])
    return pattern.test(e.message)
  })
const sign = (row, status, reason) =>
  t.act('signMount', { id: row.id, hash: row.hash, status, reason, confirm: true })
try {
  const source = t.key,
    base = finger(t.p())
  reject('no consent', () => t.act('mountDemo', { mode: 'negative' }), /确认/)
  t.setKey(t.act('mountDemo', { mode: 'negative', confirm: true }))
  log.realNegative = {
    case: t.p().manufacturingDemo,
    bom: t.p().bom.length,
    position: t.p().xy.length,
    rules: t.p().rules.state,
    errors: v().blocked,
  }
  assert.ok(!v().ready && v().blocked.some((r) => r.includes('C8 在坐标中')))
  reject('real P18', () => trial({ omit: ['C8'] }), /C8/)
  t.setKey(t.act('mountDemo', { mode: 'full', confirm: true }))
  const original = finger(t.p().files)
  assert.ok(v().ready)
  reject('DNP absent', () => trial({ omit: ['D99'] }), /不装位号/)
  reject('DNP repeated', () => trial({ omit: ['C8', 'C8'] }), /不装位号/)
  reject('full omission', () => trial({ omit: v().refs }), /不装位号/)
  trial()
  const full = t.p().trials[0]
  assert.equal(full.items, 16)
  reject('unapproved state', () => sign(full, 'production', '越权'), /仅支持/)
  sign(full, 'accepted', '文件复核，禁止下单')
  sign(full, 'returned', '制造商料号待补')
  reject('resubmit after return', () => sign(full, 'accepted', '不可重复'), /不能复用/)
  const hash = sha(get(full))
  reject('overwrite historical lot', () => trial(), /不能覆盖/)
  trial({ omit: ['C8'], batch: 'EVT-B', variant: 'C8 不装', qty: 500 })
  const light = t.p().trials[0]
  assert.equal(light.items, 15)
  assert.equal(finger(t.p().files), original)
  assert.equal(sha(get(full)), hash)
  for (const [file, r] of [
    ['full-review.zip', full],
    ['C8-omitted.zip', light],
  ]) {
    const body = get(r),
      pack = unzipSync(body),
      receipt = JSON.parse(Buffer.from(pack['review.json']))
    assert.equal(receipt.production, false)
    assert.equal(receipt.order, false)
    for (const [name, h] of Object.entries(receipt.hashes)) assert.equal(sha(pack[name]), h)
    write(dir + file, body)
  }
  log.full = full.hash
  log.dnp = light.hash
  const history = JSON.parse(t.c.download(t.key, 'trialHistory', full.id)[1])
  assert.deepEqual(
    history.history.map((t) => t.status),
    ['pending', 'accepted', 'returned'],
  )
  write(dir + 'history.json', history)
  const position = t.c.db.get(t.p().files.placement.hash)
  const bad = Buffer.from(position.toString('utf16le').replace('"90"', '"0"'), 'utf16le')
  t.load('placement', 'angle.csv', bad)
  assert.ok(v().lots.every((t) => t.obsolete))
  reject('stale approval', () => sign(light, 'accepted', '旧输入'), /工程有新变化/)
  reject('wrong rotation', () => trial({ batch: 'EVT-C' }), /角度/)
  assert.equal(sha(get(full)), full.hash)
  t.setKey(t.act('fork', { rev: 'C' }))
  assert.equal(t.p().trials.length, 0)
  reject('read across revision', () => get(full), /未授权/)
  t.setKey(source)
  assert.equal(finger(t.p()), base)
  log.originalsPreserved = true
  log.pass = true
  console.log('P19', full.items, '→', light.items, log.rejected.length, 'refused, returned lot preserved')
} catch (e) {
  log.error = e.stack
  console.error(e.stack?.slice(0, 580))
  process.exitCode = 1
} finally {
  write(dir + 'mount.json', log)
  t.stop()
}
