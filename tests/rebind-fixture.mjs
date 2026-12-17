import { generate } from '../scripts/coupon.mjs'
import { primary } from '../fixtures/kit.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
export function makeRevisions(dir) {
  const a = generate(primary, dir)
  const raw = readFileSync(join(a.root, 'pcb', 'Main.epcb2'), 'utf8')
  const items = raw.trim().split('\n')
  const rows = items
    .map((s) => s.split('||'))
    .map(([h, v]) => [JSON.parse(h), JSON.parse(v.replace(/\|$/, ''))])
  const uid = rows.find(([h, v]) => h.type === 'ATTR' && v.key === 'Designator' && v.value === 'U1')[1]
    .parentId
  const newId = 'aaa191271f3d9913'
  const copy = rows.filter(
    ([h, v]) =>
      (h.type === 'COMPONENT' && h.id === uid) ||
      (h.type === 'ATTR' && v.parentId === uid) ||
      (h.type === 'PAD_NET' && h.id.includes(uid)),
  )
  const more = structuredClone(copy)
  let i = rows.at(-1)[0].ticket
  for (const [h, v] of copy) {
    if (h.type === 'COMPONENT') v.attrs['Unique ID'] = 'renumbered-base'
    if (v.key === 'Designator') v.value = 'U90'
  }
  for (const [h, v] of more) {
    h.ticket = ++i
    if (h.type === 'COMPONENT') {
      h.id = newId
      v.attrs['Unique ID'] = 'renumbered-copy'
      v.x += 800
    } else if (h.type === 'ATTR') {
      h.id = 'a20000' + i
      v.parentId = newId
      if (v.key === 'Designator') v.value = 'U91'
      if (v.x != null) v.x += 800
    } else h.id = h.id.replaceAll(uid, newId)
  }
  const newFile =
    rows
      .concat(more)
      .map(([h, v]) => JSON.stringify(h) + '||' + JSON.stringify(v) + '|')
      .join('\n') + '\n'
  const unique = raw.replace('"value":"U1"', '"value":"U90"')
  mkdirSync(dir, { recursive: true })
  for (const [file, bytes] of Object.entries({ raw, newFile, unique }))
    writeFileSync(join(dir, file + '.epcb2'), bytes)
  return { raw, newFile, unique }
}
