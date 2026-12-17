// Independent expectations. No imports from generator, adapter or domain functions.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
export function readNet(data) {
  const rows = []
  for (const c of Object.values(data.components)) {
    for (const p of Object.values(c.pinInfoMap)) {
      if (p.net) rows.push(p.net + ' ' + c.props.Designator + '.' + p.number)
    }
  }
  return rows.sort()
}
export function expectations(hold) {
  return hold
    ? [
        'DATA_R IC11.GPIO14',
        'DATA_R IC16.DA',
        'DATA_R TP10.1',
        'CLK_R IC11.GPIO13',
        'CLK_R IC16.CK',
        'CLK_R TP12.1',
      ].sort()
    : ['SDA U1.GPIO8', 'SDA TP2.1', 'SDA U4.SDA', 'SCL U1.GPIO9', 'SCL TP3.1', 'SCL U4.SCL'].sort()
}
const mm = (n) => Number(((n * 25.4) / 1000).toFixed(4))
export function placement(bytes) {
  const lines = Buffer.from(bytes)
    .toString('utf16le')
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  const head = lines.shift().split('\t')
  const data = lines.map((x) => Object.fromEntries(x.split('\t').map((c, i) => [head[i], c])))
  return { head, data }
}
function order(a, b) {
  return a.id.localeCompare(b.id)
}
export function report(before, after, sch, mode, file) {
  const hold = mode === 'H1',
    ref = hold ? 'P17' : 'J3',
    target = hold ? 34 : mode === 'K2' ? 29 : 28
  const count = hold ? 7 : 16
  assert.deepEqual(readNet(sch), expectations(hold), 'schematic endpoints')
  for (const r of [before, after]) {
    assert.equal(r.parts.length, count)
    assert.equal(r.holes.length, 4)
    assert.deepEqual(readNet(r.nets), expectations(hold), 'PCB endpoints')
    assert.deepEqual(r.selection.selected.slice().sort(), r.selection.ids.slice().sort())
    assert.equal(r.selection.ids.length, 2)
    assert.ok(r.xy?.length > 100 && r.xy[0] === 255 && r.xy[1] === 254)
    assert.equal(placement(r.xy).data.length, count)
    assert.equal(r.rules.failedItems, 0)
  }
  const get = (r) => r.parts.find((p) => p.ref === ref)
  const old = get(before),
    current = get(after)
  assert.equal(mm(old.x), hold ? 40.5 : 32)
  assert.ok(Math.abs(mm(current.x) - target) <= 0.02)
  assert.equal(current.angle, hold ? 90 : 0)
  assert.deepEqual(before.holes.slice().sort(order), after.holes.slice().sort(order))
  const holes = before.holes.map((p) => [+mm(p.x).toFixed(2), +mm(p.y).toFixed(2)]).sort()
  assert.deepEqual(
    holes,
    (hold
      ? [
          [-4.5, 7.2],
          [62.5, 7.2],
          [-4.5, 39.2],
          [62.5, 39.2],
        ]
      : [
          [3.2, 3.2],
          [52.8, 3.2],
          [3.2, 26.8],
          [52.8, 26.8],
        ]
    ).sort(),
  )
  const fixed = (r) =>
    r.parts.map((p) => ({ ...p, x: p.ref === ref ? null : mm(p.x), y: mm(p.y) })).sort(order)
  assert.deepEqual(fixed(before), fixed(after), 'unapproved pose change')
  if (mode === 'K2') assert.equal(mm(after.silk[0].x), 35)
  else assert.deepEqual(before.silk, after.silk)
  // Inspect the actual persisted record, without consulting the adapter's state.
  const rows = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('"COMPONENT"') && l.includes(current.id) && l.includes('||'))
  assert.ok(rows.length > 0)
  const raw = JSON.parse(rows.at(-1).split('||')[1].replace(/\|$/, ''))
  assert.ok(Math.abs(raw.x * 0.0254 - target) <= 0.02)
  const key = (r) => [r.ruleName, r.errorType, ...[r.obj1, r.obj2].sort()].join('|')
  const oldKeys = before.rules.violations.map(key),
    newKeys = after.rules.violations.map(key)
  const added = newKeys.filter((k) => !oldKeys.includes(k)),
    removed = oldKeys.filter((k) => !newKeys.includes(k))
  const result = {
    ref,
    originXmm: hold ? -7.5 : 0,
    from: mm(old.x),
    to: mm(current.x),
    target,
    localTarget: hold ? 41.5 : target,
    actualSilkX: mm(after.silk[0].x),
    angle: current.angle,
    unchanged: count - 1,
    holes,
    nets: readNet(sch),
    diskX: mm(raw.x),
    physicalFit: 'unchecked',
    drc: { status: after.rules.state, before: oldKeys.length, after: newKeys.length, added, removed },
    rats: [before.rats.items.length, after.rats.items.length],
  }
  assert.equal(result.rats[0], result.rats[1])
  return result
}
