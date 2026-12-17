import { setup, temp, write } from './support.mjs'
import { generate } from '../scripts/coupon.mjs'
import { primary } from '../fixtures/kit.mjs'
import { session, sha } from '../server/eda.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const t = setup({ name: '读取本地选区', kit: null }),
  m = generate(primary, temp()),
  file = join(m.root, 'pcb', 'Main.epcb2')
const bytes = readFileSync(file)
t.load('geometry', 'Main.epcb2', bytes)
const result = {
  id: 'P07',
  mapsTo: 'F12-2',
  at: new Date().toISOString(),
  origin: sha(bytes),
  mode: 'real client headless, programmatic selection',
  events: [],
  pass: false,
}
const cmd = (op, body) => t.c.links.execute(t.key, t.p().seq, op, body)
try {
  await assert.rejects(cmd('selection', { sid: 'not-a-session' }), /会话/)
  await session(m, result.events, async (ctx) => {
    const before = await ctx.inspect()
    await cmd('selection', { sid: ctx.sid })
    const selection = t.v().selection
    result.selection = selection
    assert.deepEqual(selection.items.map((r) => r.id).sort(), before.selection.ids.sort())
    assert.deepEqual(selection.items.map((r) => r.type).sort(), ['component', 'string'])
    assert.equal(t.v().nav.selected, 'J3')
    await ctx.sheet()
    await assert.rejects(cmd('reselect', { ref: selection.ref }), (e) => {
      result.rejected = e.message
      return /切换图页/.test(e.message)
    })
    await ctx.select(m.tab)
    await cmd('reselect', { ref: selection.ref })
    result.reselected = true
  })
  await assert.rejects(cmd('reselect', { ref: t.v().selection.ref }), /关闭/)
  await cmd('unlink')
  assert.equal(t.v().selection, null)
  assert.equal(t.p().copies.length, 0)
  result.after = sha(readFileSync(file))
  assert.equal(result.origin, result.after)
  result.pass = true
  console.log(
    'P07 pass · component and string, wrong tab blocked, focus restored, closed SID blocked, SHA unchanged',
  )
} catch (e) {
  result.error = e.stack
  throw e
} finally {
  t.stop()
  write('evidence/selection.json', result)
}
