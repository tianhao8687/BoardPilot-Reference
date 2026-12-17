import { zipSync } from 'fflate'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
// Original rectangular test fixtures, dimensions chosen to isolate the relevant failure modes.
function binary(tris) {
  const buf = Buffer.alloc(84 + tris.length * 50)
  buf.write('BoardPilot / synthetic fit fixture / dimensions in mm')
  buf.writeUInt32LE(tris.length, 80)
  tris.forEach(([a, b, c], i) => {
    const d = b.map((x, k) => x - a[k]),
      e = c.map((x, k) => x - a[k])
    const normal = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]]
    const len = Math.hypot(...normal)
    ;[...normal.map((v) => v / len), ...a, ...b, ...c].forEach((v, j) =>
      buf.writeFloatLE(v, 84 + 50 * i + 4 * j),
    )
  })
  return buf
}
export function cuboid([x, y, z], [X, Y, Z]) {
  const p = [
    [x, y, z],
    [X, y, z],
    [X, Y, z],
    [x, Y, z],
    [x, y, Z],
    [X, y, Z],
    [X, Y, Z],
    [x, Y, Z],
  ]
  const sides = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ]
  return binary(
    sides.flatMap(([a, b, c, d]) => [
      [p[a], p[b], p[c]],
      [p[a], p[c], p[d]],
    ]),
  )
}
export function makeFit(mode = 'pass', adjust = () => {}) {
  const files = {},
    bodies = []
  const add = (name, role, a, b) => {
    const file = name + '.stl'
    bodies.push({ file, role })
    files[file] = cuboid(a, b)
  }
  add('plug', 'plug', [-4.2, -7, 0.2], [4.2, 0.8, 3.2])
  add('left', 'shell', [16, -2, -1.5], [23.1, -1, 5.2])
  add('right', 'shell', [32.9, -2, -1.5], [40, -1, 5.2])
  add('lintel', 'shell', [23.1, -2, 3.9], [32.9, -1, 5.2])
  add('sill', 'shell', [23.1, -2, -1.5], [32.9, -1, -0.5])
  add('rib', 'obstacle', [27, -11, mode === 'hit' ? 2.9 : mode === 'near' ? 3.3 : 4.2], [29, -10, 5])
  const m = {
    format: 'boardpilot.fit.1',
    name: 'C2 · ' + { hit: '内筋干涉', pass: '间隙对照', near: '公差对照' }[mode],
    board: 'main',
    rev: 'B',
    width: 56,
    height: 30,
    unit: 'mm',
    datum: 'board-left-bottom-top',
    axis: '+Y',
    anchorY: 3,
    bias: 0,
    ref: 'J3',
    stroke: 12,
    margin: 0.2,
    bodies,
  }
  adjust(m, files)
  files['fit.json'] = Buffer.from(JSON.stringify(m, null, 2))
  return Buffer.from(zipSync(files, { mtime: new Date(2025, 0, 1) }))
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const mode of ['hit', 'pass', 'near']) writeFileSync('fixtures/fit-' + mode + '.zip', makeFit(mode))
