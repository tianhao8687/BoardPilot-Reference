import { check, number } from './sources.mjs'
const round = (n) => Math.round(n * 1000) / 1000
export const controlRule = {
  left: 30,
  right: 33,
  bottom: 15.6,
  top: 16.4,
  gap: 0.25,
  offset: 1,
  direction: 'down',
}
export function admissible(g, line) {
  return !!(
    g?.frame === 'front-left' &&
    !g.unbounded &&
    !g.tracesTruncated &&
    line.name &&
    line.side === 'top' &&
    line.locked === false &&
    line.width > 0 &&
    line.x2 > line.x &&
    line.y === line.y2
  )
}
const sub = ([a, b], [x, y]) => [a - x, b - y]
const cross = ([x, y], [a, b]) => x * b - y * a
function pointDistance(p, a, b) {
  const [u, v] = sub(b, a),
    [x, y] = sub(p, a)
  const k = Math.max(0, Math.min(1, (x * u + y * v) / (u * u + v * v || 1)))
  return Math.hypot(x - k * u, y - k * v)
}
function distance(a, b, c, d) {
  const v = sub(b, a),
    w = sub(d, c),
    z = sub(c, a),
    den = cross(v, w)
  if (Math.abs(den) > 1e-8) {
    const h = cross(z, w) / den,
      k = cross(z, v) / den
    if (h >= 0 && h <= 1 && k >= 0 && k <= 1) return 0
  }
  return Math.min(
    pointDistance(a, c, d),
    pointDistance(b, c, d),
    pointDistance(c, a, b),
    pointDistance(d, a, b),
  )
}
// A constrained 45-degree bypass with a conservative exclusion box, in front-left mm.
// Return a plan, never a write command. Arcs, pads, vias and pours need native checks.
export function detour(g, id, rule) {
  const line = check(
    g?.traces?.find((t) => t.id === id),
    '请重新选择源线段',
  )
  check(g.traces.filter((t) => t.id === id).length === 1, '源线段标识不唯一')
  check(admissible(g, line), '需要已知板框、完整读取、未锁定且向右的顶层水平网络线')
  const { x, y, x2, width } = line
  const left = number(rule.left, '左界', 0, g.width),
    right = number(rule.right, '右界', 0, g.width)
  const bottom = number(rule.bottom, '下界', 0, g.height),
    top = number(rule.top, '上界', 0, g.height)
  const gap = number(rule.gap, '边缘间隙', 0, 20),
    offset = number(rule.offset, '偏移量', 0.05, 50),
    direction = rule.direction
  check(['down', 'up'].includes(direction) && left < right && bottom < top, '请检查方向和矩形边界')
  check(bottom <= y && top >= y && left > x && right < x2, '禁布区应跨过线段，且不涉及两个端点')
  const margin = width / 2 + gap,
    corner = Math.ceil((margin + 0.001) * 10) / 10
  const y1 = round(y + (direction === 'down' ? -offset : offset))
  const delta = round(Math.abs(y1 - y)),
    L = round(left - corner),
    R = round(right + corner)
  check(L - delta > x + 0.001 && R + delta < x2 - 0.001, '端点旁的直线长度不足，不能保留 45° 转角')
  check((direction === 'down' ? bottom - y1 : y1 - top) > margin + 0.001, '偏移太小，未留足线宽与边缘间隙')
  const region = [
    round(x - margin),
    round(Math.min(y, y1) - margin),
    round(x2 + margin),
    round(Math.max(y, y1) + margin),
  ]
  check(
    region[0] >= 0 && region[1] >= 0 && region[2] <= g.width && region[3] <= g.height,
    '绕行超出可用板框',
  )
  const points = [
    [x, y],
    [round(L - delta), y],
    [L, y1],
    [R, y1],
    [round(R + delta), y],
    [x2, y],
  ]
  const risk = []
  for (const other of g.traces) {
    if (other.id === id || other.side !== 'top') continue
    const a = [other.x, other.y],
      b = [other.x2, other.y2]
    if (other.name === line.name) {
      const containsJoint = [a, b].some(([u, v]) => u > x && u < x2 && Math.abs(v - y) < 0.001)
      check(!containsJoint, '这条线含有中间分支，需手工处理')
      continue
    }
    const separation =
      Math.min(...points.slice(1).map((p, i) => distance(points[i], p, a, b))) - (width + other.width) / 2
    if (separation < gap + 0.001)
      risk.push({ id: other.id, net: other.name, separation: round(separation) })
  }
  check(
    !risk.length,
    '与其他可见顶层走线间距不足，请更换方向或手工处理 ' +
      risk
        .map((t) => t.net || t.id)
        .slice(0, 3)
        .join('、'),
  )
  return {
    unit: 'mm',
    doc: g.doc,
    source: line,
    rule: { left, right, bottom, top, gap, offset, direction },
    region,
    points,
    lengthBefore: round(x2 - x),
    lengthAfter: round(x2 - x + 2 * delta * (Math.SQRT2 - 1)),
    native: 'unchecked',
    production: false,
    note: '仅供工程师在副本上复核。未检查焊盘、过孔、圆弧、铺铜、阻抗、完整连通和原生规则。',
  }
}
