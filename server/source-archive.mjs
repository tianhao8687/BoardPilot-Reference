// Bounded, in-memory read of classic single-disk ZIP. Never extract source paths on the host.
import { inflateRawSync, crc32 } from 'node:zlib'
import { check, clean } from '../core/sources.mjs'
import { sha } from './eda.mjs'
const LIMIT = 8 * 1024 * 1024
const allowed = /\.(?:eprj3|epcb2|ecfg|esch2|enet)$/i
const decoder = new TextDecoder('utf-8', { fatal: true })
export function memberName(s) {
  const parts = s.normalize('NFC').split('/')
  check(parts.length <= 10 && s.length <= 510, '项目目录层级或文件名过长')
  for (const p of parts)
    check(
      clean(p, '目录项', 128) === p &&
        !/[\\:*?"<>|\u202a-\u202e\u2066-\u2069]/u.test(p) &&
        !/[. ]$/.test(p) &&
        !/^(con|nul|prn|aux|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p),
      '含不安全的文件名，请重新打包',
    )
  return parts.join('/')
}
export function sources(base64) {
  check(
    typeof base64 === 'string' && base64.length <= Math.ceil(LIMIT / 3) * 4 && base64.length % 4 === 0,
    '请选择不超过 8 MB 的目录包或 ZIP',
  )
  const b = Buffer.from(base64, 'base64')
  check(b.length >= 22 && b.length <= LIMIT && b.toString('base64') === base64, 'ZIP 资料不完整或大小超限')
  const end = b.lastIndexOf(Buffer.from('504b0506', 'hex'))
  check(
    end >= 0 &&
      end + 22 <= b.length &&
      end + 22 + b.readUInt16LE(end + 20) === b.length &&
      b.readUInt32LE(end + 4) === 0,
    '只读普通单卷 ZIP，请先导出 .eprj3 文件夹',
  )
  const n = b.readUInt16LE(end + 10),
    dir = b.readUInt32LE(end + 16)
  check(
    n > 0 && n <= 512 && b.readUInt16LE(end + 8) === n && dir + b.readUInt32LE(end + 12) === end,
    'ZIP 目录超限、分卷或损坏',
  )
  let offset = dir,
    total = 0,
    ignored = 0
  const paths = new Set(),
    files = new Map(),
    ranges = []
  for (let i = 0; i < n; i++) {
    check(offset + 46 <= end && b.readUInt32LE(offset) === 0x02014b50, 'ZIP 索引截断')
    const w = (k) => b.readUInt16LE(offset + k),
      u = (k) => b.readUInt32LE(offset + k)
    const nameBytes = b.subarray(offset + 46, offset + 46 + w(28)),
      full = decoder.decode(nameBytes),
      folder = full.endsWith('/')
    const path = memberName(folder ? full.slice(0, -1) : full)
    const canon = path.toLowerCase()
    check(!paths.has(canon), '项目内文件名重复，不能确定资料来源')
    paths.add(canon)
    const flags = w(8),
      method = w(10),
      size = u(24),
      packed = u(20),
      start = u(42),
      sum = u(16)
    check(
      (flags & ~0x80e) === 0 && [0, 8].includes(method) && w(34) === 0 && u(38) >>> 28 !== 10,
      '不接受加密、分卷、链接或未知压缩方式',
    )
    check(
      start + 30 <= dir &&
        b.readUInt32LE(start) === 0x04034b50 &&
        b.readUInt16LE(start + 6) === flags &&
        b.readUInt16LE(start + 8) === method,
      'ZIP 局部记录与索引不一致',
    )
    const len = b.readUInt16LE(start + 26),
      pos = start + 30 + len + b.readUInt16LE(start + 28)
    check(
      nameBytes.equals(b.subarray(start + 30, start + 30 + len)) && pos + packed <= dir,
      'ZIP 路径或长度与索引不一致',
    )
    if (!(flags & 8))
      check(
        b.readUInt32LE(start + 14) === sum &&
          b.readUInt32LE(start + 18) === packed &&
          b.readUInt32LE(start + 22) === size,
        'ZIP 长度元数据存在冲突',
      )
    check(!ranges.some(([a, z]) => start < z && a < pos + packed), 'ZIP 条目发生重叠')
    ranges.push([start, pos + packed])
    offset += 46 + w(28) + w(30) + w(32)
    if (folder) continue
    if (!allowed.test(path) || path.split('/').some((p) => p.startsWith('.'))) {
      ignored++
      continue
    }
    total += size
    check(
      size > 0 && size <= LIMIT && total <= 24 * 1024 * 1024 && files.size < 140,
      '设计文件为空、超过 8 MB、合计超过 24 MB 或多于 140 份',
    )
    const block = b.subarray(pos, pos + packed)
    const bytes = method === 0 ? block : inflateRawSync(block, { maxOutputLength: size })
    check(bytes.length === size && crc32(bytes) === sum, '来源文件校验失败 · ' + path)
    files.set(path, { name: path.split('/').at(-1), path, hash: sha(bytes), size, bytes })
  }
  check(offset === end, 'ZIP 目录校验失败')
  const list = [...files.values()]
  const indexes = list.filter((t) => /\.eprj3$/i.test(t.path))
  check(
    indexes.length === 1,
    '需要且只能有一份 .eprj3 索引。请选择单个工程文件夹，旧版工程请先在嘉立创另存文件夹格式',
  )
  const index = indexes[0]
  const root = index.path.slice(0, -index.name.length)
  return { hash: sha(b), index, root, list, ignored }
}
