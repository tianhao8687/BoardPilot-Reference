import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { limitedEnv } from './eda.mjs'
import { build, modelTool, version, explain } from './planner-contract.mjs'
import { check } from '../core/sources.mjs'
const host = fileURLToPath(new URL('plan-host.mjs', import.meta.url))
export function connect(grant) {
  if (grant) modelTool(grant)
  const cp = spawn(process.execPath, [host, ...(grant ? ['--allow=' + grant] : [])], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {...limitedEnv(), ...(process.env.BOARDPILOT_MODELS === 'off' ? {BOARDPILOT_MODELS:'off'} : {})},
  })
  const log = [],
    pending = new Map()
  let serial = 0,
    closed = false
  const finished = new Promise((resolve) => cp.once('close', (code, signal) => resolve({ code, signal })))
  function end(reason) {
    if (closed) return
    closed = true
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(Error(reason || '已关闭本地工具会话'))
    }
    pending.clear()
    cp.stdin.end()
    const timer = setTimeout(() => {
      if (cp.exitCode === null && !cp.killed) cp.kill()
    }, 1600)
    timer.unref()
    finished.then(() => clearTimeout(timer))
  }
  function write(packet) {
    check(!closed, '本地工具连接已关闭')
    log.push({
      direction: 'out',
      id: packet.id,
      method: packet.method,
      target: packet.params?.requestId || packet.params?.name,
    })
    cp.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...packet }) + '\n')
  }
  const rl = createInterface({ input: cp.stdout, crlfDelay: Infinity })
  rl.on('line', (line) => {
    try {
      check(line.length < 65536, '工具输出过大')
      const result = JSON.parse(line)
      check(result.jsonrpc === '2.0', '协议不符')
      const row = pending.get(result.id)
      if (!row) return
      log.push({
        direction: 'in',
        id: result.id,
        error: result.error?.code || result.result?.isError || false,
      })
      clearTimeout(row.timer)
      pending.delete(result.id)
      if (result.error) return row.reject(Error(result.error.message))
      if (result.result?.isError)
        return row.reject(Error(result.result.content?.[0]?.text || '工具调用失败'))
      row.resolve(result.result)
    } catch (e) {
      end(e.message)
    }
  })
  cp.on('error', (e) => end(e.message))
  cp.stdin.on('error', () => end('规划器管道已关闭'))
  cp.once('close', () => end('规划器进程已退出'))
  function request(method, params = {}, timeout = 5000) {
    check(!closed, '本地工具连接已关闭')
    const id = ++serial
    const value = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error('工具超时，请重查状态'))
        end('工具超时')
      }, timeout)
      pending.set(id, { resolve, reject, timer })
      write({ id, method, params })
    })
    return Object.assign(value, { id })
  }
  const notify = (method, params) => write({ method, params })
  const cancel = (id) => {
    const row = pending.get(id)
    if (!row) return false
    notify('notifications/cancelled', { requestId: id, reason: 'Cancelled by local user' })
    pending.delete(id)
    clearTimeout(row.timer)
    row.reject(Error('用户已取消，请重新选择任务'))
    return true
  }
  async function discover() {
    const hello = await request('initialize', {
      protocolVersion: version,
      clientInfo: { name: 'boardpilot-desktop', version: build },
      capabilities: {},
    })
    check(hello.protocolVersion === version && hello.capabilities.tools, '本地工具协议版本不匹配')
    notify('notifications/initialized')
    const listing = await request('tools/list')
    return { version, server: hello.serverInfo, tools: listing.tools, grant: grant || null }
  }
  return { discover, request, cancel, end, log, finished }
}
export async function inspectHost() {
  const client = connect()
  try {
    return await client.discover()
  } finally {
    client.end()
  }
}
export function runPlanner(input, complete) {
  const key = input.params.model || 'qwen'
  const session = connect(key)
  let stopped = false,
    current
  const stop = () => {
    if (stopped) return
    stopped = true
    if (current) session.cancel(current.id)
    session.end()
  }
  ;(async () => {
    try {
      const host = await session.discover()
      if (stopped) return
      const name = modelTool(key)
      check(
        host.tools.some((t) => t.name === name),
        '本地模型尚未安装，请切换或手动分工',
      )
      const args = { text: input.text }
      if (input.params.prior) args.prior = input.params.prior
      current = session.request('tools/call', { name, arguments: args }, 90000)
      const response = await current
      if (stopped) return
      const observed = response.structuredContent
      const result = explain(input, observed)
      result.transport.trace = session.log.slice()
      complete(result)
    } catch (e) {
      if (!stopped) complete(null, e.message)
    } finally {
      stop()
    }
  })()
  return stop
}
