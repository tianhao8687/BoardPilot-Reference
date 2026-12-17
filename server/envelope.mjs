import { inflateRawSync, crc32 } from 'node:zlib'
import { check, clean } from '../core/sources.mjs'
import { convex } from '../core/fit.mjs'
// ZIP entries are read in memory only. Reject aliases, directories, links, and unknown files.
function bundle(bytes) {
  const end = bytes.lastIndexOf(Buffer.from('504b0506', 'hex'))
  check(
    end > 0 && end + 22 === bytes.length && bytes.readUInt32LE(end + 4) === 0,
    '需要单卷、无注释的三维资料 ZIP',
  )
  const n = bytes.readUInt16LE(end + 10),
    dir = bytes.readUInt32LE(end + 16)
  check(n >= 4 && n <= 19 && dir + bytes.readUInt32LE(end + 12) === end, '三维模型数量或索引不符')
  let offset = dir
  const files = new Map()
  for (let k = 0; k < n; k++) {
    check(offset + 46 <= end && bytes.readUInt32LE(offset) === 0x02014b50, '三维资料目录格式不支持')
    const u16 = (i) => bytes.readUInt16LE(offset + i),
      u32 = (i) => bytes.readUInt32LE(offset + i)
    const start = u32(42),
      packed = u32(20),
      unpacked = u32(24),
      method = u16(10),
      flags = u16(8),
      sum = u32(16)
    const id = bytes.subarray(offset + 46, offset + 46 + u16(28)).toString()
    check(
      (id === 'fit.json' || /^[A-Za-z0-9_-]{1,42}\.stl$/.test(id)) && !files.has(id),
      '文件名重复或不支持，仅允许 fit.json 和简单英文 STL 文件名',
    )
    check(
      !(flags & 1) &&
        [0, 8].includes(method) &&
        unpacked > 0 &&
        unpacked <= 16384 &&
        start + 30 <= dir &&
        u32(38) >>> 28 !== 10,
      '三维模型过大、加密或不是普通文件',
    )
    check(
      bytes.readUInt32LE(start) === 0x04034b50 && bytes.readUInt16LE(start + 8) === method,
      '压缩记录不一致',
    )
    const len = bytes.readUInt16LE(start + 26)
    const pos = start + 30 + len + bytes.readUInt16LE(start + 28)
    check(
      bytes.subarray(start + 30, start + 30 + len).toString() === id && pos + packed <= dir,
      '压缩资料路径或边界不符',
    )
    const src = bytes.subarray(pos, pos + packed)
    const data = method === 0 ? src : inflateRawSync(src, { maxOutputLength: unpacked })
    check(data.length === unpacked && crc32(data) === sum, '三维资料校验失败')
    files.set(id, data)
    offset += 46 + u16(28) + u16(30) + u16(32)
  }
  check(offset === end && files.has('fit.json'), '缺少 fit.json 或文件目录不完整')
  return files
}
function stl(bytes) {
  check(bytes.length >= 84, '请提供二进制 STL')
  const n = bytes.readUInt32LE(80)
  check(n >= 4 && n <= 96 && bytes.length === 84 + 50 * n, '每个凸块需要 4 到 96 个二进制 STL 三角面')
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: 3 }, (_, j) =>
      Array.from({ length: 3 }, (_, k) => {
        const x = bytes.readFloatLE(96 + 50 * i + j * 12 + k * 4)
        check(Number.isFinite(x) && Math.abs(x) <= 1000, '无效坐标或超出 ±1000 mm')
        return x
      }),
    ),
  )
}
export function parseEnvelope(p, bytes) {
  const g = check(p.g, '先绑定 PCB')
  check(g.frame === 'front-left' && !g.unbounded, '需要确认矩形板框和正面左下原点')
  const files = bundle(bytes)
  const m = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(files.get('fit.json')))
  check(
    m.format === 'boardpilot.fit.1' &&
      m.unit === 'mm' &&
      m.datum === 'board-left-bottom-top' &&
      m.axis === '+Y',
    '需要毫米单位、顶面左下板角基准和 +Y 直线插入',
  )
  check(
    m.board === p.board && m.rev === p.rev && m.width === g.width && m.height === g.height,
    '板名、版本或板框尺寸不匹配',
  )
  const part = check(
    g.parts.find((c) => c.ref === m.ref),
    '未找到指定接口',
  )
  check(
    part.y === m.anchorY &&
      part.rotation === 0 &&
      part.side === 'top' &&
      (g.readOnly || part.ref === g.ref),
    '锚点、对象、面别或旋转不支持',
  )
  for (const [key, min, max] of [
    ['stroke', 0.1, 150],
    ['margin', 0, 5],
    ['bias', -50, 50],
  ]) {
    check(Number.isFinite(m[key]) && m[key] >= min && m[key] <= max, '请明确行程、安全余量和中心偏置')
  }
  check(Array.isArray(m.bodies) && m.bodies.length + 1 === files.size, '模型清单与文件数不一致')
  const used = new Set()
  const bodies = m.bodies.map((v) => {
    check(
      ['shell', 'plug', 'obstacle'].includes(v.role) &&
        files.has(v.file) &&
        v.file !== 'fit.json' &&
        !used.has(v.file),
      '三维模型角色、文件或唯一标识异常',
    )
    used.add(v.file)
    return convex(v.file, v.role, stl(files.get(v.file)))
  })
  const plug = bodies.filter((b) => b.role === 'plug'),
    solids = bodies.filter((b) => b.role !== 'plug')
  check(
    plug.length === 1 &&
      bodies.some((b) => b.role === 'shell') &&
      bodies.some((b) => b.role === 'obstacle'),
    '需要一个插头、至少一个壳体凸块和一个障碍物',
  )
  check(
    solids.reduce((s, b) => s + b.edges.length, 0) * plug[0].edges.length <= 9000,
    '几何复杂度过高，请用简化的凸包',
  )
  return {
    name: clean(m.name),
    unit: m.unit,
    datum: m.datum,
    axis: m.axis,
    board: p.board,
    doc: g.doc,
    rev: p.rev,
    ref: m.ref,
    anchorY: m.anchorY,
    bias: m.bias,
    margin: m.margin,
    stroke: m.stroke,
    plug: plug[0],
    solids,
  }
}
