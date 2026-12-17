// Fixed loopback path. Independent desk sessions can carry a one-time pairing secret. No project values.
import { get } from 'node:http'
import { check, parseParts } from '../core/sources.mjs'
import { sha } from './eda.mjs'
import { now } from './store.mjs'
const path = '/boardpilot/v1/quotes.csv'
const messages = {
  disabled: '未接供应服务。可直接导入 CSV，或由本机管理员配置报价端口后重启。',
  setting: '本机报价端口无效，需为 1024 到 65535 之间的整数。',
  denied: '供应服务拒绝访问。请在本机供应端核对授权，再刷新。可继续使用本地报价文件。',
  timeout: '本机供应服务超时，未取得新库存。检查服务后再刷新。',
  unavailable: '本机供应服务未连接。检查端口与本机进程，仍可手工导入。',
  invalid: '供应响应不是可核对的 UTF-8 报价 CSV，未更新资料。请核对字段和有效期。',
  redirect: '供应服务要求转到其他地址，已停止。请让本机服务直接返回 CSV。',
  oversized: '报价文件超过 1 MB。请按项目拆分后手动导入。',
  ready: '已读取本机报价快照。导入后才会更新本版采购输入，不代表商城实时库存。',
}
function receive(port, deadline, secret) {
  return new Promise((resolve) => {
    let settled = false
    const end = (state, http = null, bytes = null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ state, http, bytes })
    }
    const req = get(
      {
        hostname: '127.0.0.1',
        port,
        path,
        agent: false,
        headers: { Accept: 'text/csv', ...(secret ? { Authorization: 'Bearer ' + secret } : {}) },
      },
      (res) => {
        const http = res.statusCode
        const abort = (state) => {
          end(state, http)
          res.destroy()
        }
        res.on('error', () => end('unavailable', http))
        if ([401, 403].includes(http)) return abort('denied')
        if (http >= 300 && http < 400) return abort('redirect')
        if (http !== 200) return abort('unavailable')
        if (!/^text\/csv(?:;|$)/i.test(res.headers['content-type'] || '')) return abort('invalid')
        const chunks = []
        let size = 0
        res.on('data', (block) => {
          size += block.length
          if (size > 1048576) return abort('oversized')
          chunks.push(block)
        })
        res.on('end', () => end('ready', http, Buffer.concat(chunks)))
      },
    )
    const timer = setTimeout(() => {
      end('timeout')
      req.destroy()
    }, deadline)
    req.on('error', () => end('unavailable'))
  })
}
export class Catalog {
  constructor(port = process.env.BOARDPILOT_CATALOG_PORT, deadline = 2200, secret = null) {
    this.secret = secret
    this.port = port
    this.deadline = deadline
    this.configured = !!port && /^\d+$/.test(String(port)) && Number(port) >= 1024 && Number(port) <= 65535
    this.mark(!port ? 'disabled' : this.configured ? 'unavailable' : 'setting')
  }
  mark(state, http = null, fields = {}) {
    this.info = {
      state,
      configured: this.configured,
      paired: !!this.secret,
      source: this.secret
        ? '本机报价台 · 当前会话'
        : this.configured
          ? '本机接口 ' + this.port + path
          : '无供应接入',
      message:
        this.secret && state === 'denied'
          ? '本机报价台尚未授权、已撤回或文件有变。请让报价人员核对选中的文件并重新授权。可继续使用原快照。'
          : messages[state],
      http,
      at: now(),
      ...fields,
    }
  }
  async init() {
    if (!this.configured) return
    if (this.busy) return this.busy
    this.bytes = null
    this.busy = this.pull().finally(() => {
      this.busy = null
    })
    return this.busy
  }
  async pull() {
    const { state, http, bytes } = await receive(this.port, this.deadline, this.secret)
    if (state !== 'ready') return this.mark(state, http)
    try {
      const rows = parseParts(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      check(
        rows.every((r) => r.date && r.source),
        '供应快照须注明有效日期和来源',
      )
      this.bytes = bytes
      this.mark('ready', http, { hash: sha(bytes), count: rows.length })
    } catch {
      this.mark('invalid', http)
    }
  }
  input(hash) {
    check(
      !this.busy && this.info.state === 'ready' && this.bytes && this.info.hash === hash,
      '供应快照已变化或服务不可用，请重新检查',
    )
    return {
      kind: 'parts',
      name: 'catalog-' + hash.slice(0, 10) + '.csv',
      base64: this.bytes.toString('base64'),
    }
  }
}
// Calculate only on an explicit user action, not when the PCB redraws.
export function usage(db, part) {
  const result = []
  for (const row of db.list()) {
    const p = db.read(row.id),
      hits = []
    for (const r of p.parts.filter((k) => k.part === part)) hits.push('报价 ' + r.ref + ' · L' + r.line)
    if (p.candidate === part) hits.push('采购候选 ' + p.ref + ' · ' + p.lot + ' 套')
    for (const sample of p.samples) {
      if (sample.part === part) hits.push('实装 ' + sample.id + ' / ' + sample.ref)
      else if (sample.changes.some((c) => c.before.part === part || c.after.part === part))
        hits.push('曾实装 ' + sample.id + ' / ' + sample.ref)
    }
    for (const r of p.releases) {
      const q = r.procurementIndex
      if (q && [q.base, q.candidate].includes(part))
        hits.push('评审包 #' + r.seq + ' · ' + q.ref + ' · ' + q.lot + ' 套' + (q.dnp ? ' · 不装' : ''))
    }
    if (hits.length)
      result.push({ id: p.id, name: p.name, slot: p.slot || p.board, rev: p.rev, variant: p.variant, hits })
  }
  return result
}
