import {lockQuotes} from './updates/library.mjs'
// A separate operator process. No HTTP route can publish, select or grant a file.
import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  fstatSync,
  readSync,
  realpathSync,
  lstatSync,
} from 'node:fs'
import { once } from 'node:events'
import { join, basename, extname, resolve } from 'node:path'
import { parseParts, check } from '../core/sources.mjs'
import { now } from './store.mjs'
import { sha } from './eda.mjs'
const entry = (root) => join(root, 'quote-desk.session.json')
const kind = 'boardpilot.quote.desk.1'
function getFile(path) {
  const name = resolve(path)
  check(extname(name).toLowerCase() === '.csv' && lstatSync(name).isFile(), '请选一份本机普通 CSV 文件')
  const current = realpathSync(name),
    fd = openSync(current, 'r')
  try {
    const stat = fstatSync(fd)
    check(stat.isFile() && stat.size > 0 && stat.size <= 1048576, '文件应在 1 字节和 1 MB 之间')
    const bytes = Buffer.alloc(stat.size + 1)
    const total = readSync(fd, bytes, 0, bytes.length, 0)
    check(total === stat.size, '文件正在变化，请重新选择')
    const data = bytes.subarray(0, total)
    const rows = parseParts(new TextDecoder('utf8', { fatal: true }).decode(data))
    check(
      rows.length > 0 && rows.every((t) => t.source && t.date),
      '需要 source 和 valid_until，且至少有一条报价',
    )
    return { current, name: basename(current), count: rows.length, digest: sha(data), data }
  } finally {
    closeSync(fd)
  }
}
export function pairInfo(root) {
  const file = entry(root)
  check(
    existsSync(file) && lstatSync(file).isFile() && lstatSync(file).size < 1200,
    '未找到当前工作区的报价台。请先双击启动报价台，再连接。',
  )
  const v = JSON.parse(readFileSync(file, 'utf8'))
  check(
    v?.format === kind &&
      Number.isSafeInteger(v.port) &&
      v.port >= 1024 &&
      v.port <= 65535 &&
      typeof v.secret === 'string' &&
      /^[0-9a-f]{64}$/.test(v.secret),
    '配对记录无法核对，请重新打开报价台',
  )
  return v
}
export async function createDesk(root) {
  const file = entry(root)
  mkdirSync(root, { recursive: true })
  check(
    !existsSync(file),
    '该目录已有报价台会话。请先正常退出。若已异常退出，关闭旧报价台后把 quote-desk.session.json 另存再重开。',
  )
  const releaseQuoteLock=lockQuotes(root)
  try{return await openDesk(root,file,releaseQuoteLock)}catch(e){releaseQuoteLock();throw e}
}
async function openDesk(root,file,releaseQuoteLock){
  const secret = randomBytes(32).toString('hex')
  let preview,
    allow = null
  const events = []
  const record = (event, meta = {}) => {
    events.push({ at: now(), event, ...meta })
    if (events.length > 120) events.shift()
  }
  function withdraw(reason) {
    preview = null
    allow = null
    record('revoked', { reason })
  }
  function current() {
    check(preview, '请先选择文件')
    try {
      const next = getFile(preview.current)
      check(next.digest === preview.digest && next.current === preview.current, '文件已变化')
      return next
    } catch {
      withdraw('资料已变化或不可读')
      throw Error('原文件变化，必须重新选择并授权')
    }
  }
  function select(path) {
    withdraw('准备新报价文件')
    const { data, ...info } = getFile(path)
    preview = info
    record('selected', { count: info.count, digest: info.digest })
    return { name: info.name, count: info.count, digest: info.digest }
  }
  function grant(confirm) {
    const next = current()
    check(confirm === next.digest.slice(0, 12), '请核对当前文件摘要')
    allow = { hash: next.digest, until: Date.now() + 30 * 60 * 1000 }
    record('allowed', { hash: allow.hash })
    return new Date(allow.until).toISOString()
  }
  const server = createServer((req, res) => {
    const finish = (code, payload) => {
      record('request', { http: code, bytes: payload?.length || 0 })
      res.writeHead(code, {
        'Cache-Control': 'no-store',
        'Content-Type': code === 200 ? 'text/csv; charset=utf-8' : 'text/plain',
        'X-Content-Type-Options': 'nosniff',
        Connection: 'close',
      })
      res.end(payload)
    }
    if (
      req.method !== 'GET' ||
      req.url !== '/boardpilot/v1/quotes.csv' ||
      req.headers.host !== '127.0.0.1:' + server.address().port ||
      req.headers.origin ||
      req.headers.cookie ||
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length'] || 0) !== 0
    )
      return finish(404)
    const supplied = Buffer.from(req.headers.authorization || ''),
      expected = Buffer.from('Bearer ' + secret)
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return finish(401)
    if (!allow || Date.now() >= allow.until) return finish(403)
    try {
      const picked = current()
      if (picked.digest !== allow.hash) return finish(403)
      finish(200, picked.data)
    } catch {
      finish(403)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const token = { format: kind, port: server.address().port, secret }
  try {
    writeFileSync(file, JSON.stringify(token), { mode: 0o600, flag: 'wx', flush: true })
  } catch (e) {
    server.close()
    throw e
  }
  let closed=false
  function close() {
    if(closed)return
    closed=true
    withdraw('关闭服务')
    server.close()
    server.closeAllConnections()
    if (
      existsSync(file) &&
      lstatSync(file).isFile() &&
      readFileSync(file, 'utf8') === JSON.stringify(token)
    )
      unlinkSync(file)
    releaseQuoteLock()
  }
  return {
    select,
    grant,
    withdraw,
    close,
    events,
    state: () => ({
      selected: preview?.name || null,
      allowed: !!allow && allow.until > Date.now(),
      expires: allow ? new Date(allow.until).toISOString() : null,
    }),
  }
}
