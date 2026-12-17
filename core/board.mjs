import { check, clean, number, netName, netPin } from './sources.mjs'
export const round = (v) => Math.round(v * 1000) / 1000
export function anchorToOrigin(part, target, frame) {
  check(frame === 'front-left', '请先确认板正面左侧为基准，向右为正')
  check(part.side === 'top', '底面镜像未标定，拒绝写入')
  check([0, 90, 180, 270].includes(part.rotation), '未标定此角度')
  check(!part.locked, '对象已锁定，先在源工程确认锁定状态')
  check(!part.routed, '存在布线或连接状态未知，需先确认重布范围')
  check(Number.isFinite(part.dx) && Number.isFinite(part.dy), '缺少接口中心偏置')
  const shift = [part.dx, -part.dy, -part.dx, part.dy][part.rotation / 90]
  return round(number(target, '接口中心') - shift)
}
function half(p) {
  return p.rotation % 180 === 0 ? [p.w / 2, p.h / 2] : [p.h / 2, p.w / 2]
}
export function collisions(g, ref, x) {
  const a = g.parts.find((r) => r.ref === ref)
  check(a, '找不到目标对象，请重新绑定')
  const [w, h] = half(a)
  const names = []
  if (x - w < 0 || x + w > g.width || a.y - h < 0 || a.y + h > g.height) names.push('板框')
  for (const r of g.parts) {
    if (r === a) continue
    const [w2, h2] = half(r)
    if (Math.abs(x - r.x) < w + w2 && Math.abs(a.y - r.y) < h + h2) names.push(r.ref)
  }
  g.holes.forEach(([u, v], i) => {
    if (Math.hypot(Math.max(0, Math.abs(x - u) - w), Math.max(0, Math.abs(a.y - v) - h)) < 1.3)
      names.push('安装孔 ' + (i + 1))
  })
  return names
}
export function inspectMove(g, x, kind = 'layout') {
  check(g?.ref, '请先导入板卡')
  check(g.frame, '尚未确认图纸基准，请先核对开孔基准与约束')
  const part = kind === 'key' ? g.parts.find((p) => p.kind === 'key') : g.parts.find((p) => p.ref === g.ref)
  check(part, '请重新绑定目标器件')
  const current = kind === 'silk' ? g.silk.x : part.x
  const to = kind === 'silk' ? round(number(x, '丝印位置')) : anchorToOrigin(part, x, g.frame)
  if (kind === 'layout') {
    check(!g.fixed || current === to, '工程师已固定 X，请先解除固定')
    check(g.hard == null || Math.abs(x - g.hard) <= g.tolerance, '违反已确认的开孔硬约束，请先修改约束')
  }
  const area =
    kind === 'silk'
      ? {
          ...g,
          parts: [...g.parts, { ref: '@silk', x: g.silk.x, y: g.silk.y, w: 3.1, h: 1.2, rotation: 0 }],
        }
      : g
  // In the coupon the string origin is LEFT_BOTTOM, not its centre.
  if (kind === 'silk') area.parts.at(-1).y += 0.6
  const overlaps = collisions(area, kind === 'silk' ? '@silk' : part.ref, kind === 'silk' ? to + 1.55 : to)
  if (
    kind !== 'silk' &&
    Math.abs(to - g.silk.x - 1.55) < half(part)[0] + 1.55 &&
    Math.abs(part.y - g.silk.y - 0.6) < half(part)[1] + 0.6
  )
    overlaps.push(g.silk.text + ' 丝印')
  return {
    kind,
    ref: kind === 'silk' ? g.silk.text : part.ref,
    to,
    requested: x,
    from: current,
    delta: round(to - current),
    overlaps,
    same: to === current,
    warning:
      kind === 'layout' && g.hard == null && g.recommended != null && g.recommended !== x
        ? '偏离开孔偏好，需确认外壳改动'
        : null,
  }
}
export function uniqueBinding(old, options) {
  const same = options.filter((c) => c.board === old.board && c.document === old.document)
  const exact = same.filter((c) => c.uid && c.uid === old.uid)
  const hits = exact.length
    ? exact
    : same.filter((c) => old.pack && c.pack === old.pack && c.signature && c.signature === old.signature)
  return {
    candidates: hits,
    accepted: hits.length === 1 ? hits[0] : null,
    by: exact.length ? '源对象 ID' : '封装与端点拓扑',
  }
}
export function readEDADocuments(text) {
  // Read the newest record for each compound key. Never assume the first document is a PCB.
  const docs = new Map()
  let doc
  for (const [i, line] of text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .entries()) {
    if (!line.trim()) continue
    const j = line.indexOf('||')
    check(j > 0, '第 ' + (i + 1) + ' 行不是完整 EDA 记录')
    const head = JSON.parse(line.slice(0, j)),
      value = /^\|?$/.test(line.slice(j + 2)) ? '' : JSON.parse(line.slice(j + 2).replace(/\|$/, ''))
    if (head.type === 'DOCHEAD') {
      clean(value.uuid, '文档 ID', 128)
      check(!docs.has(value.uuid), '多段同 ID 文档请先在编辑器另存并导出网表')
      doc = { ...value, atoms: new Map() }
      docs.set(value.uuid, doc)
      continue
    }
    check(doc && head.type !== 'DELETE_DOC', '删除段或缺文档头，请重新导出')
    const key = head.type + '#' + head.id,
      prev = doc.atoms.get(key)
    if (prev && prev.ticket === head.ticket && JSON.stringify(prev.value) !== JSON.stringify(value))
      throw Error('同票号存在冲突，请在嘉立创核实')
    if (!prev || prev.ticket < head.ticket) doc.atoms.set(key, { ...head, value, line: i + 1 })
  }
  return docs
}
export function parsePCB(text) {
  const docs = readEDADocuments(text)
  const list = [...docs.values()].filter((d) => d.docType === 'PCB')
  check(list.length === 1, '一次只能载入一个明确的 PCB 文档')
  const data = list[0],
    all = (t) => [...data.atoms.values()].filter((r) => r.type === t && r.value)
  const index = (rows, get) => {
    const m = new Map()
    for (const r of rows) {
      const k = get(r)
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return m
  }
  const byParent = index(all('ATTR'), (a) => a.value.parentId),
    meta = all('META')[0]?.value
  const byPart = index(all('PAD_NET'), (a) => {
    const key = JSON.parse(a.id)
    check(Array.isArray(key) && key[0] === 'PAD_NET' && typeof key[1] === 'string', '焊盘网络标识格式错误')
    if (netName(a.value.padNet)) netPin(key[2])
    return key[1]
  })
  if (meta?.board) clean(meta.board, '板号', 128)
  const frames = all('POLY').filter(
    (r) => r.value.polyType === 'BOARD_OUTLINE' && r.value.path?.[0] === 'R',
  )
  const frame = frames.length === 1 ? frames[0].value.path : null
  const mm = (x) => round(number(x, 'mil', -1e7, 1e7) * 0.0254)
  const origin = frame ? [mm(frame[1]), mm(frame[2] - frame[4])] : [0, 0]
  const components = all('COMPONENT').map(({ value: v, id, line }) => {
    const attr = byParent.get(id) || []
    const names = attr.filter((a) => a.value.key === 'Designator')
    const value = (key) => {
      const r = attr.filter((a) => a.value.key === key)
      check(r.length <= 1, '属性重复，请先整理源文档')
      return r[0]?.value.value || v.attrs?.[key] || null
    }
    const uid = value('Unique ID'),
      pack = value('Footprint')
    if (uid) clean(uid, '器件唯一 ID', 128)
    if (pack) clean(pack, '封装', 128)
    const pins = (byPart.get(id) || [])
      .filter((a) => a.value.padNet)
      .map((a) => [String(JSON.parse(a.id)[2]), a.value.padNet])
      .sort()
    const signature = pins.length ? JSON.stringify(pins) : null
    const ref = clean(names[0]?.value.value || v.attrs?.Designator, '器件位号')
    check(names.length <= 1, '多个位号匹配，需重新导出')
    return {
      id,
      line,
      ref,
      uid,
      pack,
      signature,
      x: round(mm(v.x) - origin[0]),
      y: round(mm(v.y) - origin[1]),
      rotation: v.angle,
      side: v.layerId === 1 ? 'top' : 'bottom',
      locked: !!v.locked,
      routed: true,
      dx: null,
      dy: null,
      w: 1.8,
      h: 1.8,
      kind: 'unknown',
      pads: [],
    }
  })
  check(
    components.length && new Set(components.map((p) => p.ref)).size === components.length,
    '空文档或重号器件，请重新绑定',
  )
  const nets = [],
    objects = new Map(components.map((c) => [c.id, c]))
  for (const a of all('PAD_NET')) {
    const [, key, pin] = JSON.parse(a.id),
      c = objects.get(key)
    if (!c || !a.value.padNet) continue
    nets.push({
      board: meta?.board || data.uuid,
      page: data.uuid,
      name: a.value.padNet,
      ref: c.ref,
      pin: netPin(pin),
      line: a.line,
      state: 'connected',
    })
  }
  const holes = all('PAD')
    .filter((a) => a.value.hole && !a.value.num)
    .map((a) => [round(mm(a.value.centerX) - origin[0]), round(mm(a.value.centerY) - origin[1])])
  const texts = all('STRING')
    .filter((a) => a.value.layerId === 3 && a.value.text)
    .slice(0, 1200)
    .map(({ id, value: v }) => ({
      id,
      text: String(v.text).slice(0, 80),
      x: round(mm(v.x) - origin[0]),
      y: round(mm(v.y) - origin[1]),
      angle: v.angle || 0,
    }))
  const lines = all('LINE').filter((a) => [1, 2].includes(a.value.layerId))
  const traces = lines.slice(0, 6000).map(({ id, value: v }) => ({
    id,
    name: netName(v.netName),
    locked: v.locked !== false,
    side: v.layerId === 1 ? 'top' : 'bottom',
    x: round(mm(v.startX) - origin[0]),
    y: round(mm(v.startY) - origin[1]),
    x2: round(mm(v.endX) - origin[0]),
    y2: round(mm(v.endY) - origin[1]),
    width: mm(v.width),
  }))
  return {
    board: meta?.board || data.uuid,
    nets,
    g: {
      readOnly: true,
      texts,
      traces,
      tracesTruncated: lines.length > traces.length,
      origin,
      width: frame ? mm(frame[3]) : Math.max(10, ...components.map((c) => c.x)) + 5,
      height: frame ? mm(frame[4]) : Math.max(10, ...components.map((c) => c.y)) + 5,
      doc: data.uuid,
      parts: components,
      ref: components[0].ref,
      holes,
      frame: frame ? 'front-left' : null,
      unbounded: !frame,
      silk: null,
    },
  }
}
