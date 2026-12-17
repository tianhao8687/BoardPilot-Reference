// Test a pair of actual component envelopes, distinct from the text-vs-connector case.
import { setup, write } from './support.mjs'
import { inspectMove } from '../core/board.mjs'
import assert from 'node:assert/strict'
const t = setup()
const receipt = { id: 'F06-3b', mode: 'controlled replay', at: new Date().toISOString(), pass: false }
try {
  const before = t.p()
  // At B, the button at 24 mm clears the old connector centred at 32 mm.
  const keyProposal = inspectMove(before.g, 24, 'key')
  assert.deepEqual(keyProposal.overlaps, [])
  t.act('takeover', { x: 29, fixed: true, acceptDrawing: true, drawing: 'C3', reason: '壳体改版' })
  const after = t.p()
  const redone = inspectMove(after.g, 24, 'key')
  assert.ok(redone.overlaps.includes('J3'))
  t.act('preview', { x: 24, kind: 'key', source: '按键旧候选' })
  assert.throws(() => t.approve(), /冲突/)
  assert.equal(t.p().copies.length, 0)
  assert.equal(t.p().g.parts.find((p) => p.ref === 'SW1').x, 46.5)
  assert.ok(t.v().analysis.review.rule.includes('过期'))
  receipt.initial = keyProposal
  receipt.after = redone
  receipt.protectedX = after.g.parts.find((r) => r.ref === 'J3').x
  receipt.rejected = true
  receipt.pass = true
  console.log('F06-3b PASS · SW1 at 24 clears J3=32, overlaps J3=29, approval refused')
} catch (e) {
  receipt.error = e.stack
  throw e
} finally {
  write('evidence/combined.json', receipt)
  t.stop()
}
