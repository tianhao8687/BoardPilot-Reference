// Author's artificial engineering coupon. Abstract pad layouts, no qualified parts.
import { readFileSync } from 'node:fs'
const b = JSON.parse(readFileSync(new URL('cases.json', import.meta.url))).baseline
export const primary = {
  name: 'Logger-B',
  board: b.board,
  doc: 'Main',
  schematic: 'Interfaces',
  page: 'Sensor',
  width: b.outline_um[0] / 1000,
  height: b.outline_um[1] / 1000,
  origin: [0, 0],
  holes: b.holes_um.map((pair) => pair.map((x) => x / 1000)),
  silk: [b.silk.label, (b.J3.anchor_x_um + b.silk.dx_from_J3_um) / 1000, 3.2],
  parts: [
    ['U1', 15, 16, 0, 7, 7, 'control', ['GPIO8', 'GPIO9']],
    ['U4', 40.5, 18, 0, 4, 4, 'sensor', ['SDA', 'SCL']],
    ['TP2', 27, 21, 0, 1.8, 1.8, 'test', ['1']],
    ['TP3', 30.5, 18, 0, 1.8, 1.8, 'test', ['1']],
    ['J3', b.J3.anchor_x_um / 1000, 3, 0, 9, 6, 'port', []],
    ['C8', 21, 10, 90, 2, 1.25, 'cap', []],
    ['SW1', 46.5, 7.5, 0, 4, 4, 'key', []],
    ['R5', 23, 22, 0, 1.6, 0.8, 'res', []],
    ['R6', 23, 19, 0, 1.6, 0.8, 'res', []],
    ['C2', 8, 15, 90, 2, 1.25, 'cap', []],
    ['C3', 8, 19, 90, 2, 1.25, 'cap', []],
    ['C4', 35.5, 18, 90, 2, 1.25, 'cap', []],
    ['C5', 41, 23, 0, 2, 1.25, 'cap', []],
    ['D1', 10, 6, 0, 2, 1.25, 'led', []],
    ['D2', 15, 6, 0, 2, 1.25, 'led', []],
    ['J1', 29, 27, 0, 13, 2.5, 'header', []],
  ],
  nets: b.nets,
}
export const second = {
  name: 'Humidity-R7',
  board: 'daughter',
  doc: 'Probe7',
  schematic: 'Acquisition',
  page: 'Room',
  width: 73.4,
  height: 38.6,
  origin: [-7.5, 4.2],
  holes: [
    [3, 3],
    [70, 3],
    [3, 35],
    [70, 35],
  ],
  silk: ['BUS', 54, 10],
  parts: [
    ['IC11', 14, 17, 180, 7, 7, 'control', ['GPIO14', 'GPIO13']],
    ['IC16', 60, 25, 90, 5, 5, 'sensor', ['DA', 'CK']],
    ['TP10', 29, 24, 0, 2, 2, 'test', ['1']],
    ['TP12', 38, 21, 0, 2, 2, 'test', ['1']],
    ['P17', 48, 8, 90, 8, 5, 'port', []],
    ['C31', 29, 11, 270, 2, 1.25, 'cap', []],
    ['K4', 64, 6, 0, 4, 4, 'key', []],
  ],
  nets: { DATA_R: ['IC11.GPIO14', 'TP10.1', 'IC16.DA'], CLK_R: ['IC11.GPIO13', 'TP12.1', 'IC16.CK'] },
}
export function pads(kind, w, h, pins) {
  const out = []
  const add = (x, y, W, H) =>
    out.push({
      x,
      y,
      w: W,
      h: H,
      num: pins[out.length] || String(out.length + 1),
      round: kind === 'test' || kind === 'header',
    })
  if (kind === 'control' || kind === 'sensor') {
    const n = kind === 'control' ? 8 : 3
    for (let k = 0; k < n; k++) {
      const t = (k - (n - 1) / 2) * 0.7
      add(w / 2, t, 1.25, 0.44)
    }
    for (let k = 0; k < n; k++) {
      const t = (k - (n - 1) / 2) * 0.7
      add(-w / 2, t, 1.25, 0.44)
    }
    if (kind === 'control')
      for (const side of [-1, 1])
        for (let k = 0; k < n; k++) add((k - (n - 1) / 2) * 0.7, (side * h) / 2, 0.44, 1.25)
  } else if (kind === 'port') {
    for (let i = 0; i < 12; i++) add((i - 5.5) * 0.5, h / 2 - 0.5, 0.29, 1.25)
    for (const s of [-1, 1]) for (const y of [-1.5, 1]) add(s * (w / 2 - 0.25), y, 1, 1.7)
  } else if (kind === 'header') for (let i = -2; i <= 2; i++) add(2.54 * i, 0, 1.7, 1.7)
  else if (kind === 'key') for (const x of [-2, 2]) for (const y of [-1.6, 1.6]) add(x, y, 1.4, 1)
  else if (kind === 'test') add(0, 0, w, h)
  else for (const s of [-1, 1]) add(s * w * 0.45, 0, w * 0.47, h)
  return out
}
