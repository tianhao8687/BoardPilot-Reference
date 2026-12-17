import { inflateRawSync, crc32 } from 'node:zlib'
import { check, clean, csv, int } from '../core/sources.mjs'

// Read a bounded subset of Gerber ZIPs in memory, without extracting any paths.
function inspectZip(bytes, selected) {
  const end = bytes.lastIndexOf(Buffer.from('504b0506', 'hex'))
  check(end >= 0 && end + 22 <= bytes.length, '缺少 ZIP 目录')
  const count = bytes.readUInt16LE(end + 10)
  let cursor = bytes.readUInt32LE(end + 16)
  check(count > 0 && count <= 250 && cursor < end, '目录过大、为空或格式不支持')
  const layers = [],
    text = {}
  let expanded = 0
  for (let i = 0; i < count; i++) {
    check(cursor + 46 <= end && bytes.readUInt32LE(cursor) === 0x02014b50, '目录项异常')
    const u16 = (k) => bytes.readUInt16LE(cursor + k),
      u32 = (k) => bytes.readUInt32LE(cursor + k)
    const size = u32(24),
      compressed = u32(20),
      pos = u32(42),
      method = u16(10),
      crc = u32(16),
      flags = u16(8)
    const name = bytes.subarray(cursor + 46, cursor + 46 + u16(28)).toString('utf8')
    cursor += 46 + u16(28) + u16(30) + u16(32)
    check(
      cursor <= end && !name.includes('\0') && !name.includes('..') && !/^[\\/]/.test(name),
      '归档路径异常',
    )
    const ext = name.split('.').at(-1).toUpperCase()
    if (!['GTL', 'GBL', 'GKO', 'GTS', 'GBS', 'GTP', 'GBP', 'GTO', 'GBO', 'DRL', 'GDD'].includes(ext))
      continue
    check(
      pos + 30 < bytes.length &&
        bytes.readUInt32LE(pos) === 0x04034b50 &&
        [0, 8].includes(method) &&
        (flags & 1) === 0,
      '不支持加密或特殊压缩',
    )
    const start = pos + 30 + bytes.readUInt16LE(pos + 26) + bytes.readUInt16LE(pos + 28)
    expanded += size
    check(
      expanded <= 16 * 1024 * 1024 &&
        size <= 5 * 1024 * 1024 &&
        size > 0 &&
        start + compressed <= bytes.length,
      '超过本地解压上限',
    )
    const src = bytes.subarray(start, start + compressed)
    const data = method === 0 ? src : inflateRawSync(src, { maxOutputLength: size })
    check(data.length === size && crc32(data) === crc, '制造附件校验失败')
    if (selected) {
      check(/^[a-z0-9_. -]+$/i.test(name) && !selected.has(name.toUpperCase()), '制造图层名冲突或需要人工确认')
      selected.set(name.toUpperCase(), {name, data})
    }
    const str = data.toString('latin1')
    layers.push({
      name,
      ext,
      size,
      mm: ext === 'DRL' ? str.includes('METRIC') : str.includes('%MOMM*%'),
      end: ext === 'DRL' ? str.includes('M30') : str.includes('M02*'),
    })
    if (ext === 'GKO' || ext === 'DRL') (text[ext] ??= []).push(str)
  }
  check(layers.length, '未识别 Gerber 图层')
  const edge = text.GKO?.length === 1 ? text.GKO[0] : ''
  const xy = [...edge.matchAll(/^G01X(-?\d+)Y(-?\d+)D0[12]\*/gm)].map((m) => [+m[1] / 1e5, +m[2] / 1e5])
  let rect = null
  if (
    edge.includes('%FSLAX45Y45*%') &&
    edge.includes('%MOMM*%') &&
    xy.length === 5 &&
    xy[0][0] === xy[4][0] &&
    xy[0][1] === xy[4][1] &&
    xy.slice(1).every(([x, y], i) => (x === xy[i][0]) !== (y === xy[i][1])) &&
    new Set(xy.map((r) => r[0])).size === 2 &&
    new Set(xy.map((r) => r[1])).size === 2
  ) {
    const xs = xy.map((r) => r[0]),
      ys = xy.map((r) => r[1])
    rect = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    }
  }
  const npth = (text.DRL || []).filter(
    (v) => v.includes('TYPE=NON_PLATED') && v.includes('METRIC') && v.includes('G90'),
  )
  const holes =
    npth.length === 1
      ? [...npth[0].matchAll(/^X(-?\d+\.\d+)Y(-?\d+\.\d+)\s*$/gm)].map((r) => [+r[1], +r[2]])
      : null
  return {
    layers,
    rect,
    holes,
    missing: ['GTL', 'GBL', 'GKO', 'DRL'].filter((ext) => !layers.some((l) => l.ext === ext)),
  }
}
// Only the checked manufacturing layers are eligible to leave this process.
export function fabricationLayers(bytes) {
  const selected = new Map()
  inspectZip(bytes, selected)
  return Array.from(selected.values())
}
export function inspectArchive(bytes) {
  try {
    return inspectZip(bytes)
  } catch (e) {
    return { error: '未核验 · ' + e.message.slice(0, 120), layers: [], missing: ['板框', '钻孔', '铜层'] }
  }
}
export function parseBom(text) {
  const seen = new Set(),
    parts = []
  for (const [i, row] of csv(text).entries()) {
    const refList = clean(row.Designator || row.ref || row['位号'], 'BOM 位号', 6000)
      .split(/[,，;\s]+/)
      .filter(Boolean)
    const count = int(row.Quantity || row['数量'] || refList.length, 'BOM 数量', 1, 10000)
    check(count === refList.length, 'BOM 第 ' + (i + 2) + ' 行数量与位号个数不一致')
    for (const ref of refList) {
      clean(ref, 'BOM 位号')
      check(!seen.has(ref), 'BOM 重复位号 ' + ref)
      seen.add(ref)
      parts.push({
        ref,
        line: i + 2,
        pack: row.Footprint || row['封装'] || '',
        mpn: row['Manufacturer Part'] || row['制造商料号'] || '',
        supplier: row['Supplier Part'] || row['供应商料号'] || '',
        fitted: !/^(no|false|0|不装|DNP)$/i.test(row.fitted || row['装配'] || 'yes'),
      })
    }
  }
  check(parts.length && parts.length <= 30000, 'BOM 位号数量异常')
  return parts
}
export function fabrication(p) {
  const geo = p.g,
    bom = p.bom || [],
    z = p.fab,
    xy = p.xy || []
  const fitted = bom.filter((b) => b.fitted)
  const coord = new Map(xy.map((c) => [c.ref, c]))
  const fittedRefs = new Set(fitted.map((b) => b.ref))
  const mismatches = []
  if (xy.length && bom.length) {
    for (const row of fitted) {
      const other = coord.get(row.ref)
      if (!other) mismatches.push(row.ref + ' 缺贴装坐标')
      else if (row.pack && other.pack && row.pack !== other.pack) mismatches.push(row.ref + ' 封装不一致')
    }
    for (const row of xy) if (!fittedRefs.has(row.ref)) mismatches.push(row.ref + ' 在坐标中，但未列装配')
  }
  if (geo && bom.length) {
    const expected = new Set(geo.parts.map((o) => o.ref)),
      found = new Set(bom.map((o) => o.ref))
    for (const ref of expected) if (!found.has(ref)) mismatches.push(ref + ' 设计有，BOM 无')
    for (const ref of found) if (!expected.has(ref)) mismatches.push(ref + ' BOM 有，设计无')
  }
  const eq = (a, b) => Math.abs(a - b) <= 0.02
  let edge = '未核验',
    holes = '未核验'
  if (z && geo && !geo.unbounded) {
    const r = z.rect
    if (r)
      edge =
        eq(r.x, geo.origin[0]) &&
        eq(r.y, geo.origin[1]) &&
        eq(r.width, geo.width) &&
        eq(r.height, geo.height)
          ? '轮廓尺寸与原点相符'
          : '轮廓尺寸或原点不符'
    if (z.holes?.length && geo.holes.length)
      holes =
        z.holes.length === geo.holes.length &&
        geo.holes.every(
          ([x, y]) =>
            z.holes.filter(([u, v]) => eq(x + geo.origin[0], u) && eq(y + geo.origin[1], v)).length === 1,
        )
          ? '非金属化孔中心相符'
          : '孔数或位置不符'
  }
  const restrictions = [
    ...(z?.missing || []),
    ...(z?.layers.filter((v) => !v.mm || !v.end).map((v) => v.name + ' 单位或终止符未识别') || []),
  ]
  const unknown = fitted.filter((b) => !b.mpn).map((b) => b.ref)
  return {
    bom: bom.length,
    fitted: fitted.length,
    unknown,
    mismatches,
    edge,
    holes,
    restrictions,
    files: z?.layers.length || 0,
    error: z?.error || null,
    production: false,
  }
}
