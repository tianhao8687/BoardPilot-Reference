// Local, synthetic, unconnected except for two buses. Never use for fabrication.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { primary, second, pads } from '../fixtures/kit.mjs'
export const mil = (mm) => Number((mm / 0.0254).toFixed(5))
export function generate(k, dir) {
  const root = resolve(dir, k.name)
  const id = (s) =>
    createHash('sha256')
      .update('boardpilot.v1:' + k.name + '/' + s)
      .digest('hex')
      .slice(0, 16)
  const time = 1797447600000,
    stamp = { source: '', version: String(time), updateTime: time }
  const tab = id('pcb'),
    page = id('sheet'),
    board = id('board'),
    sch = id('sch')
  const profile = {
    boards: { [board]: { uuid: board, title: k.board, zIndex: 1 } },
    schematics: { [sch]: { uuid: sch, name: k.schematic, board, ...stamp } },
    sheets: { [page]: { uuid: page, title: k.page, schematic_uuid: sch, zIndex: 1, ...stamp } },
    pcbs: { [tab]: { uuid: tab, title: k.doc, board, parent_uuid: '', ...stamp } },
    panels: {},
    simSchematics: {},
    simulations: {},
  }
  const meta = {
    name: k.name,
    content: 'BoardPilot · UNROUTED INTERFACE COUPON · DO NOT FABRICATE',
    archive: false,
    cbb_project: 0,
    thumb: '',
    ticket: 1,
    g_ticket: 1,
    boards: [],
    block_symbol_attrs_groups: {},
    default_sheet: '',
    branch_uuid: '',
    pcb_count: 1,
    format: 'folder',
    profile,
    config: { defaultSheet: '', settings: {} },
  }
  mkdirSync(join(root, 'pcb'), { recursive: true })
  mkdirSync(join(root, 'sch', k.schematic), { recursive: true })
  writeFileSync(join(root, k.name + '.eprj3'), JSON.stringify(meta, null, 2))
  let records = [],
    ticket = 0
  const rec = (type, key, value) =>
    records.push(
      JSON.stringify(type === 'DOCHEAD' ? { type } : { type, ticket: ++ticket, id: key }) +
        '||' +
        JSON.stringify(value) +
        '|',
    )
  const head = (docType, uuid, meta) => {
    ticket = 0
    rec('DOCHEAD', '', {
      docType,
      client: id('author'),
      uuid,
      updateTime: time,
      version: String(time),
      editVersion: '2.3.0',
      user: {},
    })
    rec('META', 'META', meta)
  }
  const canvas = {
    originX: 0,
    originY: 0,
    unit: 'mm',
    gridXSize: 5,
    gridYSize: 5,
    snapXSize: 1,
    snapYSize: 1,
    gridType: 'GRID',
    multiGridType: 'NONE',
    highlightValue: 0.5,
    layerBrightness: 'NORMAL',
  }
  const poly = (name, layerId, x, y, w, h, polyType = 'NORMAL') =>
    rec('POLY', name, {
      partitionId: '',
      groupId: 0,
      netName: '',
      layerId,
      width: 5,
      path: ['R', mil(x), mil(y + h), mil(w), mil(h), 0, 0],
      locked: false,
      zIndex: -1,
      polyType,
    })
  function pad(key, p, hole = false) {
    const dia = mil(p.w)

    rec('PAD', key, {
      partitionId: '',
      groupId: 0,
      netName: '',
      layerId: hole ? 12 : 1,
      num: p.num,
      centerX: mil(p.x),
      centerY: mil(p.y),
      padAngle: 0,
      hole: hole ? { holeType: 'ROUND', width: dia, height: dia, cornerRadius: 0 } : null,
      defaultPad: {
        padType: p.round ? 'ELLIPSE' : 'RECT',
        width: dia,
        height: mil(p.h),
        ...(p.round ? {} : { radius: 0 }),
      },
      specialPad: [],
      padOffsetX: 0,
      padOffsetY: 0,
      relativeAngle: 0,
      plated: !hole,
      padType: 'NORMAL',
      topSolderExpansion: null,
      bottomSolderExpansion: null,
      topPasteExpansion: null,
      bottomPasteExpansion: null,
      locked: hole,
      zIndex: ticket + 1,
      connectMode: null,
      spokeSpace: null,
      spokeWidth: null,
      spokeAngle: null,
      padLen: 0,
    })
  }
  function attr(parentId, key, value, x = null, y = null, partId = '') {
    rec('ATTR', id(parentId + key), {
      partId,
      groupId: '',
      locked: false,
      zIndex: ticket + 1,
      parentId,
      key,
      value,
      keyVisible: false,
      valueVisible: x != null,
      x,
      y,
      rotation: 0,
      color: null,
      fillColor: null,
      fontFamily: null,
      fontSize: 10,
      strikeout: false,
      underline: false,
      italic: false,
      fontWeight: false,
      align: 'LEFT_BOTTOM',
      version: '2.0',
    })
  }
  const style = {
    fontFamily: 'default',
    fontSize: 35,
    strokeWidth: 5,
    bold: 0,
    italic: 0,
    origin: 'LEFT_BOTTOM',
    angle: 0,
    reverse: false,
    expansion: 0,
    mirror: false,
    locked: false,
    zIndex: -1,
  }
  const model = (ref) => k.models?.[ref] || 'BP-' + ref
  const fp = (ref) => id('fp' + ref),
    sy = (ref) => id('sy' + ref),
    dev = (ref) => id('dev' + ref + (k.models?.[ref] || ''))
  const terminals = (kind, w, h, pins) =>
    k.signalOnly && ['control', 'sensor'].includes(kind)
      ? pins.map((num, i) => ({ x: 0, y: (0.5 - i) * 1.8, num, w: 1.4, h: 0.9 }))
      : pads(kind, w, h, pins)
  const deviceName = (ref) => JSON.stringify({ uuid: dev(ref), name: model(ref), source: '' })
  const pinEnds = {}
  for (const [ref, x, y, a, w, h, kind, pins] of k.parts) {
    head('SYMBOL', sy(ref), {
      title: 'BP-' + ref,
      description: 'Interface model',
      tags: [],
      docType: 2,
      source: '',
    })
    rec('CANVAS', 'CANVAS', { originX: 0, originY: 0 })
    const partId = 'p' + id(ref)
    rec('PART', partId, { BBOX: [-25, -22, 25, 22], title: '' })
    rec('RECT', 'e0', {
      partId,
      groupId: '',
      locked: false,
      zIndex: 1,
      dotX1: -25,
      dotY1: 22,
      dotX2: 25,
      dotY2: -22,
      radiusX: 0,
      radiusY: 0,
      rotation: 0,
      strokeColor: null,
      strokeStyle: 'SOLID',
      fillColor: null,
      strokeWidth: 1,
      fillStyle: 'NONE',
    })
    const z = k.parts.findIndex((p) => p[0] === ref)
    const position = [
      [150, 350],
      [550, 350],
      [300, 425],
      [400, 425],
    ][z] || [100 + ((z - 4) % 6) * 110, 220 - Math.floor((z - 4) / 6) * 120]
    const pinSet = terminals(kind, w, h, pins).map((p) => p.num)
    pinEnds[ref] = { position, pins: {} }
    pinSet.forEach((p, i) => {
      let [px, py, r] =
        kind === 'control' ? [40, 10 - 20 * i, 180] : kind === 'test' ? [0, -40, 90] : [-40, 10 - 20 * i, 0]
      if (i >= 2) {
        const j = i - 2
        ;[px, py, r] =
          j < 10
            ? [kind === 'control' ? -40 : 40, 18 - 4 * j, kind === 'control' ? 0 : 180]
            : j < 20
              ? [-18 + (j - 10) * 4, 37, 270]
              : [-18 + (j - 20) * 4, -37, 90]
      }
      rec('PIN', 'pin' + i, {
        partId,
        groupId: '',
        locked: false,
        zIndex: ticket + 1,
        display: true,
        x: px,
        y: py,
        length: 15,
        rotation: r,
        color: null,
        pinShape: 'NONE',
      })
      attr(
        'pin' + i,
        'Pin Name',
        p,
        kind === 'test' || i >= 2 ? null : px < 0 ? -20 : -10,
        kind === 'test' || i >= 2 ? null : py,
        partId,
      )
      attr('pin' + i, 'Pin Number', p, null, null, partId)
      attr('pin' + i, 'Pin Type', 'Undefined', null, null, partId)
      pinEnds[ref].pins[p] = [position[0] + px, position[1] + py]
    })
  }
  for (const [ref, x, y, a, w, h, kind, pins] of k.parts) {
    head('FOOTPRINT', fp(ref), {
      title: 'BP-' + kind + '-' + ref,
      description: 'test only',
      tags: [],
      source: '',
    })
    rec('CANVAS', 'CANVAS', canvas)
    poly('edge', 48, -w / 2, -h / 2, w, h)
    terminals(kind, w, h, pins).forEach((p, i) => pad('p' + i, p))
  }
  for (const [ref, , , , , , kind] of k.parts) {
    head('DEVICE', dev(ref), {
      title: model(ref),
      description: 'practice part only',
      source: '',
      tags: [],
      images: [],
      attributes: {
        Symbol: sy(ref),
        Footprint: fp(ref),
        Designator: ref.replace(/\d+$/, '?'),
        Name: k.models?.[ref] || kind,
        'Add into BOM': 'yes',
        'Convert to PCB': 'yes',
      },
    })
  }
  const library = records.slice()
  const [ox, oy] = k.origin
  head('PCB', tab, { title: k.doc, parent: '', source: '', board, zIndex: null })
  rec('CANVAS', 'CANVAS', canvas)
  for (const [n, t, name, c] of [
    [1, 'TOP', 'Top Layer', '#ff0000'],
    [2, 'BOTTOM', 'Bottom Layer', '#0000ff'],
    [3, 'TOP_SILK', 'Top Silkscreen', '#ffdd44'],
    [4, 'BOTTOM_SILK', 'Bottom Silkscreen', '#00ffff'],
    [11, 'BOARD_OUTLINE', 'Board Outline', '#ff00ff'],
    [12, 'MULTI', 'Multi Layer', '#aaaaaa'],
    [48, 'TOP_ASSEMBLY', 'Top Assembly', '#ff6600'],
  ]) {
    rec('LAYER', JSON.stringify(['LAYER', n]), {
      layerId: n,
      layerType: t,
      layerName: name,
      use: true,
      show: true,
      locked: false,
      activeColor: c,
      activateTransparency: 1,
      inactiveColor: c,
      inactiveTransparency: 1,
    })
  }
  poly(id('outline'), 11, ox, oy, k.width, k.height, 'BOARD_OUTLINE')
  k.holes.forEach(([x, y], i) =>
    pad(id('hole' + i), { x: x + ox, y: y + oy, num: '', w: 2.6, h: 2.6, round: true }, true),
  )
  for (const net of Object.keys(k.nets))
    rec('NET', JSON.stringify(['NET', net]), {
      netType: null,
      specialColor: null,
      retLine: true,
      differentialName: null,
      isPositiveNet: false,
      equalLengthGroupName: null,
    })
  for (const [ref, x, y, a, w, h, kind, pins] of k.parts) {
    const key = id('pcb' + ref)
    rec('COMPONENT', key, {
      partitionId: '',
      groupId: 0,
      layerId: 1,
      x: mil(x + ox),
      y: mil(y + oy),
      angle: a,
      attrs: {
        'Reuse Block': '',
        'Group ID': '',
        'Channel ID': '$1I' + (k.parts.findIndex((p) => p[0] === ref) + 1),
        'Unique ID': id('uid' + ref),
        DeviceName: deviceName(ref),
      },
      locked: false,
      zIndex: -1,
      pinSwap: false,
      pinSwapInfo: {},
      footprintPrimitives: true,
    })
    for (const [label, value] of [
      ['Footprint', fp(ref)],
      ['Designator', ref],
      ['Device', dev(ref)],
    ]) {
      const visible = label === 'Designator'
      rec('ATTR', id(key + label), {
        partitionId: '',
        groupId: 0,
        parentId: key,
        layerId: 3,
        x: visible ? mil(ox + x - 1) : null,
        y: visible ? mil(oy + y + (a % 180 ? w : h) / 2 + 0.8) : null,
        key: label,
        value,
        keyVisible: false,
        valueVisible: visible,
        ...style,
      })
    }
    terminals(kind, w, h, pins).forEach((p, i) => {
      const padNet = Object.entries(k.nets).find(([n, list]) => list.includes(ref + '.' + p.num))?.[0] || ''
      rec('PAD_NET', JSON.stringify(['PAD_NET', key, p.num, 'p' + i]), {
        partitionId: '',
        padNet,
        padLen: null,
        propagationDelay: null,
        attrsMap: {},
      })
    })
  }
  rec('STRING', id('print'), {
    partitionId: '',
    groupId: 0,
    layerId: 3,
    x: mil(ox + k.silk[1]),
    y: mil(oy + k.silk[2]),
    text: k.silk[0],
    ...style,
  })
  writeFileSync(join(root, 'pcb', k.doc + '.epcb2'), records.join('\n') + '\n')
  records = []
  head('SCH', sch, { title: k.schematic, source: '', board, zIndex: null })
  writeFileSync(join(root, 'sch', k.schematic, k.schematic + '.ecfg'), records.join('\n') + '\n')
  records = library
  head('SCH_PAGE', page, { title: k.page, schematic: sch, source: '', zIndex: 1 })
  rec('CANVAS', 'CANVAS', { originX: 0, originY: 0 })
  for (const [ref] of k.parts) {
    const [x, y] = pinEnds[ref].position,
      refId = id('sch' + ref)
    rec('COMPONENT', refId, {
      partId: 'p' + id(ref),
      x,
      y,
      rotation: 0,
      isMirror: false,
      attrs: {
        Footprints: '[]',
        Devices: '[]',
        DeviceName: deviceName(ref),
        FootprintName: null,
        pinClass: {},
        differentialPairClass: {},
        Symbols: '[]',
      },
      zIndex: ticket + 1,
    })
    for (const [key, val] of Object.entries({
      Symbol: sy(ref),
      Device: dev(ref),
      'Unique ID': id('uid' + ref),
      Footprint: fp(ref),
      Name: k.models?.[ref] || k.parts.find((p) => p[0] === ref)[6],
      Designator: ref,
    })) {
      const shown = key === 'Designator' || (key === 'Name' && !!k.models?.[ref])
      attr(refId, key, val, shown ? x - 15 : null, shown ? (key === 'Name' ? y - 36 : y + 25) : null)
    }
  }
  for (const [name, ends] of Object.entries(k.nets)) {
    if (name === k.omitWire) continue
    const [start, mid, end] = ends.map((c) => {
      const [r, p] = c.split('.')
      return pinEnds[r].pins[p]
    })
    const group = id('wire' + name)
    rec('WIRE', group, { zIndex: ticket + 1 })
    const line = (n, a, b) =>
      rec('LINE', id('seg' + name + n), {
        fillColor: null,
        fillStyle: null,
        strokeColor: null,
        strokeStyle: null,
        strokeWidth: null,
        startX: a[0],
        startY: a[1],
        endX: b[0],
        endY: b[1],
        lineGroup: group,
      })
    const junction = [mid[0], start[1]]
    line(1, start, junction)
    line(2, junction, end)
    line(3, junction, mid)
    attr(group, 'NET', name, start[0] + 25, start[1])
  }
  writeFileSync(join(root, 'sch', k.schematic, k.page + '.esch2'), records.join('\n') + '\n')
  return {
    root,
    entry: join(root, k.name + '.eprj3'),
    tab,
    page,
    board,
    ref: (k.parts.find((p) => p[6] === 'port') || k.parts[0])[0],
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const k of [primary, second]) console.log(generate(k, 'lab/coupons'))
