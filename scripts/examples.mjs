// Four clean-room examples with different deliverables. No installed EDA or model required.
import { temp, write } from '../tests/support.mjs'
import { sandbox } from '../tests/http.mjs'
import { applyPatch } from 'diff'
import { sha } from '../server/eda.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
process.env.BOARDPILOT_EDA='off'
process.env.BOARDPILOT_OFFLINE='1'
const root = temp(),
  out = join(root, 'results')
const app = await sandbox(root)
const receipt = {
  at: new Date().toISOString(),
  mode: 'offline HTTP, isolated store',
  runtime: process.version,
  passed: [],
  products: {},
}
const save = (name, bytes) => {
  write(join(out, name), bytes)
  receipt.products[name] = sha(readFileSync(join(out, name)))
}
try {
  const {p:initial} = await app.act('state')
  let s = await app.act('create',initial.id,initial.seq,{ name: '离线交接检查', rev: 'B', kit: 'K1' })
  receipt.environment = s.available
  const local = async (cmd, body) => (s = await app.act(cmd, s.p.id, s.p.seq, body))
  const get = async (type) => {
    const nonce = (await (await fetch(app.origin)).text()).match(/name="session" content="([^"]+)"/)[1]
    const request = seq => fetch(app.origin + '/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', origin: app.origin, 'X-Pilot': nonce },
      body: JSON.stringify({ cmd: 'download', id: s.p.id, seq, body: { type } }),
    })
    const stale = await request(s.p.seq - 1)
    assert.equal(stale.status,409)
    ;(receipt.staleRejected ??= []).push(type)
    const resp = await request(s.p.seq)
    if (!resp.ok) throw Error('下载失败 '+type+' '+(await resp.text()).slice(0,180))
    return Buffer.from(await resp.arrayBuffer())
  }
  const patch = await get('patch')
  const changed = applyPatch(s.p.fw.text, patch.toString())
  assert.ok(changed.includes('#define SDA_PIN 8') && changed.includes('#define SCL_PIN 9'))
  assert.equal(s.p.copies.length, 0)
  save('K3-firmware.patch', patch)
  save('K3-proposed.h', changed)
  receipt.passed.push('K3')
  const prices = []
  for (const count of [100, 500]) {
    await local('quote', { lot: count })
    prices.push({
      lot: count,
      missing: s.analysis.prices[0].gap,
      deltaFen: s.analysis.prices[1].delta,
      bUnverified: s.analysis.prices[1].equivalence,
    })
  }
  assert.deepEqual(
    prices.map((r) => [r.missing, r.deltaFen]),
    [
      [94, 400],
      [494, 2000],
    ],
  )
  save('K4-prices.json', prices)
  receipt.passed.push('K4')
  await local('rework', { sample: 'B01', part: 'B', build: 'fw-b.3', note: '仅替换 C8' })
  assert.deepEqual(s.analysis.logs, ['需复测', '条件匹配'])
  save('K5-bench.json', {
    logs: s.analysis.logs,
    samples: s.p.samples,
    designWrites: s.p.copies.length,
    rootCause: null,
  })
  receipt.passed.push('K5')
  const restricted = 'ref,part,status,unit_fen,stock\nR1,Unavailable,denied,1,500'
  await local('import', {
    kind: 'parts',
    name: 'denied.csv',
    base64: Buffer.from(restricted).toString('base64'),
  })
  assert.equal(s.analysis.prices[0].availability, '无权查询')
  assert.equal(s.analysis.prices[0].cost, null)
  receipt.refusal = s.analysis.prices[0].availability
  await local('create', {
    name: '空白记录仪',
    rev: 'A',
    text: '必须续航 72 小时。尽量复用控制器。电池容量和负载未知。',
  })
  await local('savePlan', {
    source: s.p.plan.source,
    rows: s.p.reqs,
    interfaces: ['控制器 ↔ 传感器，电平待核实'],
    modules: [{ name: '控制器' }, { name: '传感器' }],
  })
  const draft = await get('draft')
  assert.equal(JSON.parse(draft).calculations.energy.verified, false)
  assert.equal(JSON.parse(draft).calculations.missing.length, 6)
  save('K6-design.json', draft)
  receipt.passed.push('K6')
  console.log('PASS', receipt.passed.join(' / '), '→', out)
} finally {
  await app.close()
  write(join(out, 'receipt.json'), receipt)
}
