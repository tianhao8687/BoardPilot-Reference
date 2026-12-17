import { createServer } from 'node:http'
import { resolve, extname } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { Controller } from './controller.mjs'
import { inspectArchiveProject } from './intake.mjs'
import { inspectFlow } from './workflow.mjs'
import { inspectHost } from './planner-client.mjs'
import { reviewAction, reviewFile } from './reviews.mjs'
import { Catalog, usage } from './catalog.mjs'
import { pairInfo } from './quote-desk.mjs'
const pairedCatalog = (root) => {
  const pair = pairInfo(root)
  return new Catalog(pair.port, 2200, pair.secret)
}
export function start(root = resolve('data'), port = 7419, source = null) {
  const nonce = randomBytes(28).toString('hex')
  const html = readFileSync('dist/index.html', 'utf8').replace('SESSION_NONCE', nonce)
  const assets = new Map(
    ['/app.js', '/app.css', '/logo.svg'].map((name) => [name, readFileSync('dist' + name)]),
  )
  const app = new Controller(root)
  let catalog = source || new Catalog()
  if (!source && process.env.BOARDPILOT_PAIR_QUOTES === '1') {
    try {
      catalog = pairedCatalog(root)
    } catch {
      catalog = new Catalog('')
      catalog.mark('unavailable', null, {
        source: '本机报价台',
        message: '未找到本工作区的报价台。请打开报价台后手动连接。可继续使用报价 CSV。',
      })
    }
  }
  const initial = catalog.init()
  const view = (id) => ({ ...app.state(id), catalog: catalog.info })
  const server = createServer(async (req, res) => {
    const allowed = '127.0.0.1:' + server.address().port
    const origin = 'http://' + allowed
    const end = (status, content, mime = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': mime })
      res.end(Buffer.isBuffer(content) || typeof content === 'string' ? content : JSON.stringify(content))
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'",
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (
      req.headers.host !== allowed ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return end(403, { error: '只允许本地工作台' })
    try {
      const url = new URL(req.url, origin)
      if (req.method === 'GET' && url.pathname === '/') return end(200, html, 'text/html; charset=utf-8')
      if (req.method === 'GET' && ['/app.js', '/app.css', '/logo.svg'].includes(url.pathname))
        return end(
          200,
          assets.get(url.pathname),
          { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[extname(url.pathname)],
        )
      if (req.url !== '/api' || req.method !== 'POST') return end(404, { error: '无此入口' })
      if (
        req.headers['x-pilot'] !== nonce ||
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json'
      )
        return end(403, { error: '本地会话已更换，请刷新页面' })
      let length = 0,
        data = []
      for await (const block of req) {
        length += block.length
        if (length > 12000000) return end(413, { error: '请求过大' })
        data.push(block)
      }
      const { cmd, id, seq, body = {} } = JSON.parse(Buffer.concat(data).toString('utf8'))
      if (cmd === 'launch') {
        await initial
        const state = view()
        if (state.entry === 'review') state.nav = { ...state.nav, page: 'decisions' }
        return end(200, state)
      }
      if (cmd === 'state') return end(200, view(id))
      if (cmd === 'reviewAction') {
        await reviewAction(app.db, id, seq, body)
        return end(200, view(id))
      }
      if (cmd === 'pairQuotes') {
        app.db.read(id)
        if (body.confirm !== true || source) throw Error('请明确确认切换报价来源')
        const target = body.disconnect === true ? new Catalog() : pairedCatalog(root)
        await target.init()
        catalog = target
        return end(200, view(id))
      }
      if (cmd === 'refreshCatalog') {
        app.db.read(id)
        await catalog.init()
        return end(200, view(id))
      }
      if (cmd === 'acceptCatalog') {
        const active = catalog
        if (active.info.paired) {
          await active.init()
          if (catalog !== active || active.info.state !== 'ready' || active.info.hash !== body.hash)
            throw Error('报价基线已变化或授权被撤回，请重新核对')
        }
        return end(200, view(app.action(id, seq, 'import', catalog.input(body.hash))))
      }
      if (cmd === 'inspectArchive') return end(200, inspectArchiveProject(app.db, id, seq, body))
      if (cmd === 'inspectFlow') {
        const p = app.db.read(id)
        if (p.seq !== seq) return end(409, { error: '原工程已变化，请刷新' })
        return end(200, inspectFlow(p, body.raw))
      }
      if (cmd === 'discover') {
        app.db.read(id)
        return end(200, await inspectHost())
      }
      if (cmd === 'usage') {
        const p = app.db.read(id)
        if (!p.parts.some((v) => v.part === body.part)) return end(400, { error: '本版未绑定该料号' })
        return end(200, usage(app.db, body.part))
      }
      if (cmd === 'download') {
        if (
          ['module', 'routePlan', 'fit', 'workflow', 'sourceMap'].includes(body.type) &&
          app.db.read(id).seq !== seq
        )
          return end(409, { error: '工程已变化，请刷新并重新核对资料' })
        const [name, bytes] =
          body.type === 'reviewFile'
            ? await reviewFile(app.db, id, body.hash)
            : app.download(id, body.type, body.hash)
        res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"')
        return end(200, bytes, 'application/octet-stream')
      }
      if (cmd === 'agent') return end(200, app.action(id, seq, cmd, body))
      const current = ['selection', 'reselect', 'unlink'].includes(cmd)
        ? await app.links.execute(id, seq, cmd, body)
        : app.action(id, seq, cmd, body)
      if (
        cmd === 'navigate' &&
        body.compact === true &&
        body.page !== 'decisions' &&
        app.db.one('SELECT seq FROM projects WHERE id=?', id)?.seq === seq
      ) {
        return end(200, { nav: app.db.option('nav:' + id), compact: true })
      }
      return end(200, view(current))
    } catch (e) {
      return end(400, {
        error: e.message.replace(/(?:[a-z]:\\|\/Users\/)[^\n]*/gi, '（本地路径）').slice(0, 360),
      })
    }
  })
  server.on('close', () => app.close())
  server.listen(port, '127.0.0.1')
  return server
}
if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const srv = start(
    process.env.BOARDPILOT_DATA || resolve('data'),
    Number(process.env.BOARDPILOT_PORT || 7419),
  )
  srv.on('error', (err) => {
    console.error(
      err.code === 'EADDRINUSE'
        ? '端口被占用，请打开已有工作台或设置 BOARDPILOT_PORT'
        : '启动失败 ' + err.code,
    )
    process.exitCode = 1
  })
  srv.on('listening', () => console.log('BoardPilot · http://127.0.0.1:' + srv.address().port + '/'))
  process.on('SIGINT', () => srv.close())
}
