import { setup, write } from './support.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const t = setup({ kit: 'H1', prepare: true })
const log = { id: 'P28a', at: new Date().toISOString(), model: false, refused: [], pass: false }
const work = () => t.v().replan
const act = (d) => t.act('replan', d)
const deny = (name, d, why) => {
  const before = finger(t.p())
  assert.throws(
    () => act(d),
    (e) => {
      log.refused.push([name, e.message])
      return why.test(e.message)
    },
  )
  assert.equal(finger(t.p()), before)
}
const locked = () => {
  const p = t.p()
  return finger([
    p.g,
    p.pending,
    p.lot,
    p.ref,
    p.decisions,
    p.copies,
    p.parts,
    p.tasks.find((j) => j.id === log.prior),
  ])
}
try {
  deny('no takeover', { op: 'manual' }, /固定/)
  t.act('takeover', {
    x: 41.5,
    drawing: 'R7',
    fixed: true,
    acceptDrawing: true,
    reason: '保留已核对的 R7 开孔',
  })
  const p = t.p(),
    base = work().base.inputs
  log.prior = p.tasks.find((t) => t.role === 'procurement').id
  log.before = locked()
  const request = { op: 'manual', text: '只增加一组 92 套，已有报价和网络核对保留', lot: 92, base }
  deny('wrong project', { ...request, base: 'wrong' }, /变化/)
  deny('hidden action', { ...request, choice: 'approve' }, /其他操作/)
  deny('array batch', { ...request, lot: [92] }, /整数/)
  deny('no consent', { op: 'read', model: 'qwen', text: '接管后复算', base }, /授权/)
  act(request)
  const rev = work(),
    approve = {
      op: 'confirm',
      base,
      token: rev.token,
      steps: ['signal', 'procurement'],
      confirm: true,
      reason: '只算新批量，沿用同一份网络报告',
    }
  for (const [name, patch, why] of [
    ['tampered seal', { token: 'foreign' }, /变化/],
    ['write geometry', { steps: ['layout'] }, /受阻/],
    ['approve silk', { steps: ['silk'] }, /受阻/],
    ['no sample', { steps: ['bench'] }, /受阻/],
    ['change lot', { lot: 1000 }, /其他操作/],
    ['repeat', { steps: ['procurement', 'procurement'] }, /不重复/],
    ['no evidence', { reason: '' }, /确认依据/],
    ['no confirm', { confirm: false }, /范围/],
  ])
    deny(name, { ...approve, ...patch }, why)
  t.act('freeze')
  assert.equal(base, work().base.inputs)
  act(approve)
  await t.finished()
  const r = t.v().replanHistory[0]
  assert.ok(r.outcomes.every((v) => v.current))
  assert.deepEqual(
    r.links.map((r) => r.mode),
    ['reuse', 'run'],
  )
  assert.equal(t.p().tasks.length, p.tasks.length + 1)
  const result = t.p().tasks.find((t) => t.id === r.links[1].job).result
  assert.equal(result.prices[0].demand, 184)
  assert.deepEqual(t.v().analysis.obsolete[0], ['接管后分工'])
  assert.equal(locked(), log.before)
  deny('single-use plan', approve, /变化/)
  log.after = locked()
  log.receipt = r
  const chosen = work().base
  assert.deepEqual([chosen.x, chosen.to, chosen.lot], [41.5, 47.5, 36])
  act({ ...request, text: '查阅上一次的 92 套结果' })
  assert.equal(work().rows.find((v) => v.role === 'procurement').mode, 'reuse')
  const stale = work().token
  t.act('quote', { lot: 400, ref: 'C31', dnp: false })
  assert.ok(work().stale)
  deny('changed inputs', { ...approve, token: stale }, /变化/)
  t.act('freeze')
  const bytes = t.c.db.get(t.p().releases[0].hash)
  const out = JSON.parse(Buffer.from(unzipSync(bytes)['engineering/replanning.json']))
  assert.equal(out.production, false)
  assert.equal(out.records[0].outcomes[1].current, false)
  log.newBase = out.records[0].outcomes
  log.review = sha(bytes)
  write('evidence/replan/H1-review.zip', bytes)
  t.resume()
  assert.equal(t.v().replanHistory.length, 1)
  log.restart = true
  log.pass = true
  console.log(
    log.id,
    log.refused.length,
    'rejected',
    r.outcomes.map((t) => t.summary),
  )
} catch (e) {
  log.error = e.stack
  console.error(e.stack)
  process.exitCode = 1
} finally {
  t.stop()
  write('evidence/replan/' + (log.pass ? 'manual' : 'manual-attempt-' + Date.now()) + '.json', log)
}
