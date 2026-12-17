// Continuous linear translation of one convex solid against stationary convex cells.
// Face normals and non-degenerate edge cross products form the separating axes.
import { check } from './sources.mjs'
const minus = (a, b) => a.map((n, i) => n - b[i])
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x]
const unit = (v) => {
  const size = Math.hypot(...v)
  return size < 1e-10 ? null : v.map((n) => n / size)
}
const eps = 1e-6
const uniq = (items) => {
  const seen = new Map()
  for (const item of items) {
    if (!item) continue
    const n = item.find((t) => Math.abs(t) > 1e-10) < 0 ? item.map((t) => -t) : item
    seen.set(n.map((v) => Math.round(v * 1e10)).join('/'), n)
  }
  return [...seen.values()]
}
export function convex(name, role, triangles) {
  const points = [],
    ids = new Map(),
    faces = [],
    edges = new Map(),
    normals = [],
    directions = []
  const index = (point) => {
    const key = point.join('|')
    if (!ids.has(key)) {
      ids.set(key, points.length)
      points.push(point)
    }
    return ids.get(key)
  }
  for (const triangle of triangles) {
    const [a, b, c] = triangle
    const face = triangle.map(index)
    const normal = unit(cross(minus(b, a), minus(c, a)))
    check(normal, '三角形退化，请清理网格')
    normals.push(normal)
    faces.push(face)
    for (let i = 0; i < 3; i++) {
      const u = face[i],
        v = face[(i + 1) % 3],
        k = [Math.min(u, v), Math.max(u, v)].join('/')
      if (edges.has(k)) check(edges.get(k) === v, '三角面绕序不一致或存在重复面')
      if (edges.has(k)) edges.set(k, -1)
      else {
        edges.set(k, u)
        directions.push(unit(minus(points[u], points[v])))
      }
    }
  }
  check(
    points.length >= 4 &&
      [...edges.values()].every((t) => t === -1) &&
      points.length - edges.size + faces.length === 2,
    'STL 必须为封闭的单一凸实体',
  )
  let sign = 0
  for (const [i, normal] of normals.entries()) {
    const off = dot(normal, points[faces[i][0]])
    const distances = points.map((v) => dot(v, normal) - off)
    const lo = Math.min(...distances),
      hi = Math.max(...distances)
    check((lo >= -eps || hi <= eps) && hi - lo > eps, '存在凹面或零厚度，请将外壳拆成独立凸块')
    const s = hi > eps ? 1 : -1
    check(!sign || sign === s, 'STL 法线不一致')
    sign = s
  }
  return { name, role, points, faces, normals: uniq(normals), edges: uniq(directions) }
}
const range = (points, n) => {
  const s = points.map((v) => dot(v, n))
  return [Math.min(...s), Math.max(...s)]
}
const mm = (n) => Math.round(n * 100000) / 100000
function encounter(plug, body, x, stroke, margin) {
  const axes = uniq([
    ...plug.normals,
    ...body.normals,
    ...plug.edges.flatMap((a) => body.edges.map((b) => unit(cross(a, b)))),
  ])
  check(axes.length >= 3, '轴线不足，请检查几何')
  const intervals = axes.map((n) => {
    const [a, b] = range(plug.points, n),
      [lo, hi] = range(body.points, n)
    const k = n[0] * x - stroke * n[1]
    return [lo - b - k, hi - a - k, stroke * n[1]]
  })
  function sweep(extra) {
    let start = 0,
      end = 1
    for (const [lo, hi, speed] of intervals) {
      if (Math.abs(speed) < 1e-10) {
        if (lo > extra || hi < -extra) return null
        continue
      }
      const a = (lo - extra) / speed,
        b = (hi + extra) / speed
      start = Math.max(start, Math.min(a, b))
      end = Math.min(end, Math.max(a, b))
      if (start > end + 1e-9) return null
    }
    return { from: mm(start * stroke), until: mm(end * stroke), seated: end >= 1 - 1e-8 }
  }
  const collision = sweep(eps)
  const tight = collision || sweep(margin + eps)
  return {
    body: body.name,
    role: body.role,
    axes: axes.length,
    state: collision ? 'hit' : tight ? 'near' : 'clear',
    contact: collision,
    guard: tight,
  }
}
export function trial(model, x) {
  check(typeof x === 'number' && Number.isFinite(x), '缺少可核对的接口坐标')
  const rows = model.solids.map((body) =>
    encounter(model.plug, body, x + model.bias, model.stroke, model.margin),
  )
  const conflicts = rows.filter((c) => c.state !== 'clear')
  const first = conflicts.sort((a, b) => a.guard.from - b.guard.from)[0]
  return {
    x,
    origin: model.datum,
    axis: model.axis,
    bias: model.bias,
    ref: model.ref,
    stroke: model.stroke,
    margin: model.margin,
    rows,
    first: first?.guard.from ?? null,
    blocked: !!conflicts.length,
    state: rows.some((r) => r.state === 'hit') ? 'hit' : first ? 'near' : 'clear',
    physicalFit: 'unchecked',
  }
}
export function reportFit(p, x = null) {
  const model = p.envelope,
    g = p.g
  if (!model) return { state: 'unknown', blocked: false, physicalFit: 'unchecked', reason: '缺少三维包络' }
  const part = g?.parts.find((c) => c.ref === model.ref)
  if (
    !g?.frame ||
    !part ||
    model.rev !== p.rev ||
    model.board !== p.board ||
    model.doc !== g.doc ||
    part.y !== model.anchorY ||
    part.rotation !== 0 ||
    part.side !== 'top'
  )
    return {
      state: 'unknown',
      blocked: true,
      physicalFit: 'unchecked',
      reason: '基准、锚点或版本已变，请重新绑定',
    }
  const r = trial(model, x ?? part.x)
  return {
    ...r,
    source: p.files.envelope.hash,
    reason:
      r.state === 'clear'
        ? '给定模型全程无干涉，尚未实测'
        : r.state === 'near'
          ? '可用间隙可能不足，需复核'
          : '插入路径发生干涉',
  }
}
export function gateFit(p, x) {
  if (!p.envelope) return
  const r = reportFit(p, x)
  check(!r.blocked, '装配未通过 · ' + r.reason + '。可调整位置、补图或先记录人工接管理由')
}
