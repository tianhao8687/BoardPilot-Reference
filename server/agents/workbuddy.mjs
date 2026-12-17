import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { check } from '../../core/sources.mjs'
import { now, id } from '../store.mjs'
import { jsonHash } from './facts.mjs'

const scope = {
  cloud: ['user.task.readable', 'user.task.invokable'],
  local: ['user.localassistant.readable', 'user.localassistant.invokable'],
}
const isKey = (x) => typeof x === 'string' && /^[\w-]{43}$/.test(x)
const opaque = (x) => typeof x === 'string' && /^[\w-]{1,100}$/.test(x)
const hash = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
const reasons = {
  AUTH_REQUIRED: '需重新授权此通道',
  FORBIDDEN: '账号或应用缺少此项权限',
  SCOPE_DENIED: '权限或任务归属不匹配',
  CALL_UNKNOWN: '未获得唯一任务回执，请先对账',
  LINK_EXPIRED: '授权窗口已关闭，请重新开始',
  THREAD_BUSY: '上一轮尚未结清或已有接续',
  PIN_MISMATCH: '一次性确认码不符',
  PC_OFFLINE: 'PC 助理离线',
  OFFLINE: '服务连接失败',
  EXPIRED_REQUEST: '本轮确认已失效',
  UNTRUSTED_ADDRESS: '连接地址未经核准',
  INVALID_RESPONSE: '响应格式未受支持',
  TASK_NOT_READY: '云端任务尚未就绪',
  EXPIRED_TICKET: '本轮通行凭证已失效',
  WRONG_TASK: '返回归属不匹配',
}
const reason = (code) => code + ' · ' + (reasons[code] || '外部通道未确认，请先核对原任务')
const note = '需获准的 BoardPilot 应用和独立 HTTPS 授权服务。未借用其他宿主的账号。'
const validPart = (v) =>
  typeof v === 'string' &&
  /^[a-z0-9][\w./()+-]{1,68}$/i.test(v) &&
  !v.includes('..') &&
  !/^(?:sk-|gh[pousr]_|eyJ|[a-f0-9]{32}|api[_-]?key|bearer|password|client[_-]?secret|access[_-]?token)/i.test(
    v,
  )
export function buddyFields(raw = {}) {
  const channel = raw.channel || 'cloud',
    parts = raw.parts || []
  check(
    Object.hasOwn(scope, channel) &&
      Array.isArray(parts) &&
      parts.length <= 4 &&
      parts.every(validPart) &&
      new Set(parts).size === parts.length,
    'MISSING_INPUT · 请分别输入 1 至 4 个不重复的公开完整料号，不含路径、凭据或空格',
  )
  return { channel, parts }
}
export function prepareBuddy(t, scope, buddy) {
  const { channel, parts } = buddyFields(scope)
  if (t.role === 'datasheet' && parts.length) t.context = { parts, channel }
  const state = buddy.state(channel)
  t.reason =
    state.status !== 'ready'
      ? (state.status === 'auth'
          ? 'AUTH_REQUIRED'
          : state.status === 'forbidden'
            ? 'SCOPE_DENIED'
            : 'OFFLINE') +
        ' · ' +
        state.note
      : t.role !== 'datasheet'
        ? 'UNSUPPORTED_PROVIDER · 仅支持核对公开料号手册'
        : !parts.length
          ? 'MISSING_INPUT · 请在新委托中列出完整公开料号'
          : null
  t.state = t.reason ? 'blocked' : 'planned'
}
async function limited(r) {
  const stream = r.body?.getReader()
  check(stream, reason('INVALID_RESPONSE'))
  let bytes = 0
  const items = []
  try {
    for (;;) {
      const { done, value } = await stream.read()
      if (done) break
      if ((bytes += value.length) > 380000) throw Error()
      items.push(value)
    }
    return JSON.parse(Buffer.concat(items).toString('utf8'))
  } finally {
    stream.cancel().catch(() => {})
  }
}
export class BuddyGateway {
  #auth = new Map()
  #pending = new Map()
  #wire
  #base
  #closed = false
  constructor(origin = process.env.BOARDPILOT_WB_GATEWAY, wire = fetch) {
    this.#wire = wire
    try {
      const u = new URL(origin)
      if (
        u.protocol === 'https:' &&
        u.origin === origin &&
        !u.port &&
        /^[a-z0-9-]+(\.[a-z0-9-]+)+[a-z]$/i.test(u.hostname)
      )
        this.#base = origin
    } catch {}
  }
  async #call(d, key) {
    check(this.#base && !this.#closed, 'AUTH_REQUIRED · ' + note)
    let r, value
    try {
      r = await this.#wire(this.#base + '/v1/work', {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: JSON.stringify(d),
        signal: AbortSignal.timeout(d.op === 'reconcile' ? 60000 : 21000),
      })
      value = await limited(r)
    } catch {
      throw Error(reason(['create', 'acknowledge', 'permission'].includes(d.op) ? 'CALL_UNKNOWN' : 'OFFLINE'))
    }
    if (!r.ok)
      throw Error(
        reason(
          Object.hasOwn(reasons, value?.reason)
            ? value.reason
            : r.status === 401
              ? 'AUTH_REQUIRED'
              : r.status === 403
                ? 'FORBIDDEN'
                : 'CALL_UNKNOWN',
        ),
      )
    check(value && typeof value === 'object' && !Array.isArray(value), reason('INVALID_RESPONSE'))
    return value
  }
  #get(channel) {
    check(Object.hasOwn(scope, channel), reason('SCOPE_DENIED'))
    const s = this.#auth.get(channel)
    if (!s || s.until <= Date.now() || this.#closed) {
      this.#auth.delete(channel)
      return null
    }
    return s
  }
  state(channel) {
    const s = this.#get(channel)
    const expired = s?.status === 'ready' && Date.now() - Date.parse(s.at) > 10 * 60e3
    return {
      provider: 'workbuddy-' + channel,
      channel,
      configured: !!this.#base,
      alias: s?.alias,
      scope: scope[channel],
      until: s?.until,
      at: s?.at,
      status: expired ? 'unchecked' : s?.status || 'auth',
      note: !this.#base ? note : !s ? '请单独授权此通道。' : expired ? '请重新检测连接' : s.note,
    }
  }
  list() {
    return Object.keys(scope).map((c) => this.state(c))
  }
  async probe(channel) {
    const s = this.#get(channel)
    if (!s) return this.state(channel)
    try {
      const result = await this.#call({ op: 'probe' }, s.key)
      check(this.#get(channel) === s, reason('AUTH_REQUIRED'))
      check(
        channel === 'cloud'
          ? result.mode === 'cloud' && result.status === 'ready'
          : result.mode === 'message' &&
              typeof result.online === 'boolean' &&
              result.status === (result.online ? 'ready' : 'offline'),
        reason('INVALID_RESPONSE'),
      )
      s.status = result.status
      s.note =
        result.status === 'ready'
          ? channel === 'local'
            ? '仅消息协助，仍需人工核对归属'
            : '可提交公开资料核对'
          : 'PC 助理离线'
    } catch (e) {
      s.status = e.message.startsWith('AUTH_REQUIRED')
        ? 'auth'
        : /SCOPE_DENIED|FORBIDDEN/.test(e.message)
          ? 'forbidden'
          : 'offline'
      s.note = e.message
      if (s.status === 'auth') this.#auth.delete(channel)
    }
    s.at = now()
    return this.state(channel)
  }
  async auth(d) {
    const { channel, step } = d,
      s = this.#get(channel)
    check(this.#base && !this.#closed, 'AUTH_REQUIRED · ' + note)
    if (step === 'begin') {
      check(!s && d.confirm === true, reason('SCOPE_DENIED'))
      const verifier = randomBytes(32).toString('base64url')
      const challenge = createHash('sha256').update(verifier).digest('hex')
      const b = await this.#call({ op: 'begin', channel, challenge })
      check(
        isKey(b.id) &&
          b.channel === channel &&
          b.url === this.#base + '/grant/' + b.id &&
          jsonHash(b.scope) === jsonHash(scope[channel]),
        reason('SCOPE_DENIED'),
      )
      const flow = id()
      this.#pending.set(channel, { flow, verifier, id: b.id, until: Date.now() + 330000 })
      return { flow, url: b.url }
    }
    if (step === 'redeem') {
      const pending = this.#pending.get(channel)
      check(
        !s &&
          pending &&
          !pending.busy &&
          pending.flow === d.flow &&
          pending.until > Date.now() &&
          /^[0-9]{9}$/.test(d.pin),
        reason('LINK_EXPIRED'),
      )
      pending.busy = true
      try {
        const v = await this.#call({ op: 'redeem', id: pending.id, verifier: pending.verifier, pin: d.pin })
        check(
          this.#pending.get(channel) === pending &&
            !this.#closed &&
            v.channel === channel &&
            isKey(v.key) &&
            hash(v.user) &&
            Number.isSafeInteger(v.until) &&
            v.until > Date.now() &&
            v.until <= Date.now() + 2760000 &&
            Array.isArray(v.scope) &&
            jsonHash([...v.scope].sort()) === jsonHash([...scope[channel]].sort()),
          reason('SCOPE_DENIED'),
        )
        this.#pending.delete(channel)
        this.#auth.set(channel, {
          key: v.key,
          user: v.user,
          session: id(),
          until: v.until,
          alias: 'WB·' + v.user.slice(0, 10),
          at: now(),
          status: 'unchecked',
          note: '请检测授权',
        })
        return { provider: await this.probe(channel) }
      } finally {
        pending.busy = false
      }
    }
    if (step === 'probe') return { provider: await this.probe(channel) }
    check(step === 'revoke' && d.confirm === true && s?.alias === d.alias && s, reason('SCOPE_DENIED'))
    this.#auth.delete(channel)
    this.#pending.delete(channel)
    let closed = false
    try {
      closed = (await this.#call({ op: 'revoke' }, s.key)).disconnected === true
    } catch {}
    return { disconnected: true, brokerConfirmed: closed, remoteRevoked: false }
  }
  owns(j) {
    const channel = j?.context?.channel
    if (!Object.hasOwn(scope, channel)) return false
    const current = this.#get(channel)
    return !!current && this.state(channel).status === 'ready' && current.user === j.account
  }
  authorize(t, d) {
    const channel = t.context?.channel || 'cloud',
      v = this.state(channel),
      s = this.#get(channel)
    check(s, reason('AUTH_REQUIRED'))
    check(v.status === 'ready', reason(v.status === 'forbidden' ? 'FORBIDDEN' : 'OFFLINE'))
    check(
      t.role === 'datasheet' && t.context.parts.length && t.context.parts.every(validPart),
      reason('SCOPE_DENIED'),
    )
    check(
      d.consent === true &&
        d.digest === jsonHash(t.context) &&
        d.alias === s.alias &&
        (channel !== 'local' || d.lowRisk === true),
      'SCOPE_DENIED · 请复核料号、账号及 PC 本机权限风险后逐项确认',
    )
    return { account: s.user, session: s.session }
  }
  async run(j, d, recheck = false) {
    const channel = j.context.channel
    const s = this.#get(channel)
    check(s && s.user === j.account && (recheck || s.session === j.session), reason('AUTH_REQUIRED'))
    const result = await this.#call({ ...d, id: j.id }, s.key)
    check(
      this.#get(channel) === s &&
        result.id === j.id &&
        result.channel === channel &&
        result.user === j.account &&
        result.turn === j.id,
      reason('WRONG_TASK'),
    )
    if (result.remote != null)
      check(
        channel === 'cloud'
          ? typeof result.remote === 'string' && /^\d{1,30}$/.test(result.remote)
          : opaque(result.remote),
        reason('WRONG_TASK'),
      )
    return result
  }
  close() {
    for (const s of this.#auth.values()) this.#call({ op: 'revoke' }, s.key).catch(() => {})
    this.#closed = true
    this.#auth.clear()
    this.#pending.clear()
  }
}

const validText = (x) =>
  typeof x === 'string' &&
  x.length > 0 &&
  x.length <= 40000 &&
  !/(?:Bearer\s|sk-[a-z0-9_-]{8}|gh[pousr]_|[A-Z]:\\|file:\/\/|eyJ[a-z0-9_-]{12,}|(?:access|refresh)[_-]?token|api[_-]?key|client[_-]?secret|-----BEGIN)/i.test(
    x,
  )
const stopNote = {
  max_tokens: '回复被截断',
  max_turn_requests: '会话限额已到',
  refusal: '宿主拒绝',
  cancelled: '宿主取消',
  end_turn: '终态与任务号未能匹配',
}
function evidence(j, v) {
  const cloud = j.context.channel === 'cloud'
  check(
    v.remote &&
      v.turn === j.id &&
      validText(v.answer) &&
      v.answer.trimStart().startsWith('BP-' + j.id) &&
      (cloud
        ? v.state === 'review' && v.reason === 'end_turn'
        : v.state === 'manual' && v.reason === 'user_confirmed' && !v.multiple && opaque(v.candidate?.id)),
    reason('WRONG_TASK'),
  )
  const item = cloud ? 'acp-prompt-' + j.id : v.candidate.id
  const artifacts = (Array.isArray(v.artifacts) ? v.artifacts : [])
    .slice(0, 256)
    .filter((a) => hash(a?.key) && hash(a.hash) && ['plan', 'tasks', 'media', 'overview'].includes(a.type))
    .map((a) => ({ key: a.key, type: a.type, hash: a.hash, downloaded: false }))
  return {
    thread: v.remote,
    turn: j.id,
    item,
    correlation: 'local',
    stopReason: v.reason,
    artifacts,
    history: v.history?.supported === true,
    remoteCancelled: false,
  }
}
export function reviewDatasheet(j, raw) {
  check(
    j.role === 'datasheet' &&
      j.message?.thread === j.remote &&
      j.message.turn === j.id &&
      j.remote &&
      validText(raw) &&
      raw.trimStart().startsWith('BP-' + j.id),
    reason('INVALID_RESPONSE'),
  )
  const manual = j.context.channel === 'local'
  check(
    manual ? j.message.stopReason === 'user_confirmed' : j.message.stopReason === 'end_turn',
    reason('INVALID_RESPONSE'),
  )
  const text = raw.slice(raw.indexOf(j.id) + j.id.length).trim()
  const rows = j.context.parts.map((part) => {
    const hits = text.split(/[\r\n]+/).filter((l) => l.toUpperCase().includes(part.toUpperCase()))
    const page = hits
      .map((l) => l.match(/(?:第\s*)?\d{1,4}\s*页|(?:\bp(?:age)?\.?\s*)\d{1,4}/i)?.[0])
      .find(Boolean)
    return {
      part,
      page: page || null,
      mentioned: hits.length > 0,
      missing: hits.length ? (page ? '原厂手册、版本与工况待独立复核' : '缺同一行页码') : '未提及该料号',
    }
  })
  return {
    manual,
    verified: false,
    rows,
    answer: text,
    proof: jsonHash([j.context, raw, j.message]),
    limits: (manual ? 'PC 消息由本人关联。' : '云任务已返回。') + '尚未以原厂手册独立核对，不可据此替换。',
  }
}
export class BuddyRun {
  constructor(gateway, j, c, delay = 1800) {
    this.g = gateway
    this.j = j
    this.c = c
    this.delay = delay
    this.stop = new AbortController()
    this.bound = j.remote
    this.logged = new Set()
  }
  feedback() {
    const v = this.current
    if (!v || this.closed) return null
    const b = { state: v.state, multiple: !!v.multiple, remoteCancelled: false }
    if (
      v.permission &&
      isKey(v.permission.ticket) &&
      v.permission.expires > Date.now() &&
      ['reject', 'public-page-only'].includes(v.permission.action) &&
      v.permission.action === (this.j.context.channel === 'local' ? 'public-page-only' : 'reject')
    ) {
      b.permission = {
        handle: jsonHash([this.j.id, v.permission.ticket]),
        action: v.permission.action,
        expires: v.permission.expires,
      }
    }
    if (
      this.j.context.channel === 'local' &&
      !b.multiple &&
      opaque(v.candidate?.id) &&
      validText(v.candidate.text) &&
      v.candidate.text.startsWith('BP-' + this.j.id)
    )
      b.candidate = { id: v.candidate.id, text: v.candidate.text }
    return b
  }
  async decide(d) {
    const latest = this.feedback()
    check(!this.responding && d.confirm === true && latest, reason('EXPIRED_REQUEST'))
    let command
    if (d.action === 'acknowledge') {
      check(latest.candidate && latest.candidate.id === d.handle, reason('WRONG_TASK'))
      command = { op: 'acknowledge', message: d.handle, confirm: true }
    } else {
      check(
        latest.permission && latest.permission.handle === d.handle && d.action === latest.permission.action,
        reason('EXPIRED_REQUEST'),
      )
      command = { op: 'permission', ticket: this.current.permission.ticket, action: d.action, confirm: true }
    }
    this.responding = true
    try {
      this.current = null
      const v = await this.g.run(this.j, command)
      if (!this.closed) this.current = v
    } finally {
      this.responding = false
    }
  }
  async start() {
    const j = this.j,
      c = this.c
    const ctx = c.read({ op: 'context', project: j.project, attempt: j.id, digest: j.contextHash })
    check(
      jsonHash(ctx) === j.contextHash && ctx.channel === j.context.channel && ctx.parts.length,
      reason('SCOPE_DENIED'),
    )
    c.audit('turn.sending', { provider: 'workbuddy', channel: ctx.channel, hash: j.contextHash })
    this.sent = true
    let v = await this.g.run(j, {
      op: 'create',
      channel: ctx.channel,
      parts: ctx.parts,
      confirm: true,
      lowRisk: j.lowRisk,
      previous: j.previous,
    })
    for (;;) {
      if (this.closed) return
      check(
        [
          'creating',
          'working',
          'message',
          'review',
          'manual',
          'unknown',
          'blocked',
          'incomplete',
          'unverified',
          'withdrawn',
        ].includes(v.state),
        reason('INVALID_RESPONSE'),
      )
      if (!this.responding) this.current = v
      if (v.remote && !this.linked) {
        check(!this.bound || v.remote === this.bound, reason('WRONG_TASK'))
        this.bound = v.remote
        c.bind({
          remote: v.remote,
          turn: j.id,
          hostVersion: ctx.channel === 'cloud' ? 'WorkBuddy ACP 1' : 'WorkBuddy PC 消息',
        })
        this.linked = true
      }
      check(!this.bound || !v.remote || this.bound === v.remote, reason('WRONG_TASK'))
      if (v.state !== this.phase || this.ask !== !!v.permission) {
        this.ask = !!v.permission
        this.phase = v.state
        c.audit('workbuddy.progress', {
          state: v.state,
          permission: this.ask,
          multiple: !!v.multiple,
          correlation: 'local',
          remote: v.remote,
        })
      }
      for (const row of Array.isArray(v.events) ? v.events.slice(0, 130) : []) {
        if (
          ![
            'registered',
            'acp.connected',
            'acp.loaded',
            'acp.prompt',
            'acp.end',
            'acp.declined',
            'acp.permission',
            'cloud.bound',
            'pc.before',
            'pc.sent',
            'channel.error',
          ].includes(row?.type) ||
          !Number.isSafeInteger(row.at)
        )
          continue
        const key = jsonHash(row)
        if (!this.logged.has(key)) {
          this.logged.add(key)
          c.audit(
            'workbuddy.' + row.type,
            {
              at: row.at,
              hash: key,
              task: v.remote || null,
              stopReason: Object.hasOwn(stopNote, row.reason) ? row.reason : undefined,
            },
            'wb:' + key,
          )
        }
      }
      if (['review', 'manual'].includes(v.state)) {
        c.bind({ message: evidence(j, v) })
        this.closed = true
        c.end('returned', v.answer, '')
        return
      }
      if (!['creating', 'working', 'message'].includes(v.state)) {
        const status = v.state === 'unknown' ? 'unknown' : v.state === 'withdrawn' ? 'cancelled' : 'failed'
        const why = Object.hasOwn(stopNote, v.reason)
          ? stopNote[v.reason] + ' · ' + v.reason
          : Object.hasOwn(reasons, v.reason)
            ? reason(v.reason)
            : v.state === 'withdrawn'
              ? '已停止本地接纳，远端停止未证实'
              : '本轮没有可信的完整响应'
        this.closed = true
        c.end(status, '', why)
        return
      }
      await wait(this.delay, null, { signal: this.stop.signal })
      while (this.responding) await wait(80, null, { signal: this.stop.signal })
      v = await this.g.run(j, { op: 'state' })
    }
  }
  async reconcile() {
    const j = this.j
    let v = await this.g.run(j, { op: 'state' }, true)
    if (v.state === 'unknown' && j.context.channel === 'cloud')
      v = await this.g.run(j, { op: 'reconcile' }, true)
    check(!j.remote || v.remote === j.remote, reason('WRONG_TASK'))
    return {
      state: v.state === 'withdrawn' ? 'cancelled' : 'unknown',
      turn: v.turn,
      remote: v.remote,
      reason:
        '仅对账。' +
        (v.history?.supported ? '已核对原任务产物目录。' : '未取得本轮完整可核验证据。') +
        '未重派或恢复旧授权。',
      artifacts: (v.artifacts || []).filter((x) => hash(x?.hash)).map((x) => x.hash),
    }
  }
  async interrupt() {
    if (this.closed) return
    this.close()
    this.c.end('cancelled', '', '已停止本地接纳。没有远端停止证据。')
    if (this.sent) await this.g.run(this.j, { op: 'disconnect' })
  }
  close() {
    this.closed = true
    this.current = null
    this.stop.abort()
  }
}
