// Opt-in, one GET to a public developer sandbox. Never used by normal startup.
import { get } from 'node:https'
import { sha } from './eda.mjs'
import { now } from './store.mjs'
import { check } from '../core/sources.mjs'
const url = 'https://sandbox-api.digikey.com/products/v4/search/categories'
const source = 'DigiKey · 产品分类测试环境'
const fallback = '没有取得商品或库存。可继续用本机 CSV。若需真实报价，请通过供应商开发平台核实应用权限。'
export class SandboxCatalog {
  constructor(consent) {
    check(consent === 'single-public-request', '需明确授权匿名访问测试环境')
    this.info = {
      source,
      state: 'pending',
      configured: true,
      message: '等待公开测试端返回状态。',
      at: now(),
      diagnostic: true,
    }
  }
  async init() {
    if (this.once) return this.once
    this.once = new Promise((resolve) => {
      const start = performance.now(),
        at = now()
      let ended = false,
        timer
      const finish = (state, http, detail, proof = {}) => {
        if (ended) return
        ended = true
        clearTimeout(timer)
        this.info = {
          source,
          state,
          http,
          configured: true,
          message: detail + fallback,
          at,
          diagnostic: true,
          method: 'GET',
          url,
          requests: 1,
          elapsedMs: Math.round(performance.now() - start),
          credentials: false,
          requestBytes: 0,
          inventory: false,
          redirects: false,
          ...proof,
        }
        resolve()
      }
      const req = get(
        url,
        {
          agent: false,
          headers: { Accept: 'application/json', 'User-Agent': 'BoardPilot-local-test/0.3' },
        },
        (res) => {
          const http = res.statusCode,
            blocks = []
          let length = 0
          const proof = {
            tls: res.socket.authorized,
            peer: res.socket.getPeerCertificate()?.subject?.CN || null,
            type: res.headers['content-type'] || null,
          }
          const denied = http === 401 || http === 403
          res.on('data', (b) => {
            length += b.length
            if (length > 32000) {
              finish('unavailable', http, '响应超出可核验范围。', proof)
              res.destroy()
              return
            }
            blocks.push(b)
          })
          res.on('end', () => {
            const bytes = Buffer.concat(blocks)
            let code
            try {
              const body = JSON.parse(bytes)
              code = Number(body.StatusCode || body.statusCode || body.status)
            } catch {}
            const extra = {
              ...proof,
              responseBytes: length,
              responseSha256: sha(bytes),
              responseCode: Number.isSafeInteger(code) ? code : null,
            }
            if (denied && proof.tls) finish('denied', http, '测试服务拒绝了无凭证访问。', extra)
            else finish('unavailable', http, '测试返回未确认拒绝状态。', extra)
          })
          res.on('error', () => finish('unavailable', http, '未取得完整结果。', proof))
        },
      )
      req.on('error', (e) => finish('unavailable', null, '连接失败。', { error: e.code || 'unknown' }))
      timer = setTimeout(() => {
        finish('timeout', null, '测试环境连接超时。')
        req.destroy()
      }, 14000)
    })
    return this.once
  }
  input() {
    throw Error('权限检查没有可导入的报价，原资料未变')
  }
}
