import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from '../scripts/coupon.mjs'
import { primary } from '../fixtures/kit.mjs'
import { anchorToOrigin } from '../core/board.mjs'
import { session, cli, sha, cliPath } from '../server/eda.mjs'
import { rulesDelta } from '../server/release.mjs'
import { temp, write } from './support.mjs'
if (!cliPath()) {
  console.log('需要真实 CLI')
  process.exit(2)
}
const base = temp(),
  a = generate(primary, join(base, 'a')),
  b = generate(primary, join(base, 'b'))
const raw = (m) => join(m.root, 'pcb', 'Main.epcb2')
const initial = sha(readFileSync(raw(a)))
const events = []
const result = { time: new Date().toISOString(), events, initial, status: 'failed' }
const log = 'evidence/edges.json'
try {
  let control
  await session(a, events, async (source) => {
    control = await source.inspect()
    await session(b, events, async (target) => {
      assert.notEqual(source.sid, target.sid)
      assert.notEqual(source.identity.uuid, target.identity.uuid)
      const start = await target.inspect(),
        port = start.parts.find((c) => c.ref === 'J3')
      const proposed = anchorToOrigin(
        { dx: 1, dy: 0, rotation: port.angle, side: 'top', locked: port.locked, routed: false },
        28,
        'front-left',
      )
      assert.equal(proposed, 27)
      assert.equal((await target.move(port, proposed)).saved, true)
    })
    const check = await source.inspect()
    assert.deepEqual(check.parts, control.parts)
  })
  await session(b, events, async (target) => {
    const check = await target.inspect()
    const x = check.parts.find((c) => c.ref === 'J3').x * 0.0254
    assert.ok(Math.abs(x - 27) < 0.02)
    result.offset = { origin: x, center: x + 1 }
  })
  result.sourceAfter = sha(readFileSync(raw(a)))
  assert.equal(result.sourceAfter, initial)
  const locked = generate(primary, join(base, 'locked'))
  const port = control.parts.find((c) => c.ref === 'J3')
  const orig = readFileSync(raw(locked), 'utf8')
  const txt = orig
    .split('\n')
    .map((l) =>
      l.includes(port.id) && l.includes('"COMPONENT"') ? l.replace('"locked":false', '"locked":true') : l,
    )
    .join('\n')
  assert.notEqual(txt, orig)
  writeFileSync(raw(locked), txt)
  await session(locked, events, async (target) => {
    const state = await target.inspect()
    const obj = state.parts.find((c) => c.ref === 'J3')
    assert.ok(obj.locked)
    result.locked = await target.move(obj, 27)
    assert.equal(result.locked.blocked, 'STALE_OR_LOCKED')
  })
  assert.equal(sha(readFileSync(raw(locked))), sha(txt))
  // Deliberately overlap two pads of different nets in a generated fault specimen.
  const specimen = structuredClone(primary)
  specimen.parts.find((c) => c[0] === 'TP3').splice(1, 2, 27, 21)
  const fault = generate(specimen, join(base, 'drc'))
  await session(fault, events, async (target) => {
    const state = await target.inspect()
    const delta = rulesDelta(control.rules, state.rules)
    result.rules = {
      prior: control.rules,
      after: state.rules,
      delta,
      offline: rulesDelta(state.rules, null),
    }
    assert.ok(delta.old.length > 0 && delta.added.length > 0)
    assert.equal(result.rules.offline.state, '未检查')
  })
  result.status = 'passed'
} catch (e) {
  result.error = e.message
  process.exitCode = 1
  console.error(e.message)
} finally {
  result.version = (await cli(['doctor'])).bridgeVersion
  write(log, result)
  console.log(result.status, result.offset, result.locked, result.rules?.delta.added.length)
}
