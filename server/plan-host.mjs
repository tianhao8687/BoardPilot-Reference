// Minimal MCP stdio server. One locally granted planner per child process, one invocation.
import { createInterface } from 'node:readline'
import { fork } from 'node:child_process'
import { build, version, parameters, tools } from './planner-contract.mjs'
import { limitedEnv } from './eda.mjs'
import { check } from '../core/sources.mjs'
const option = process.argv[2] || ''
const grant = /^--allow=(phi|qwen)$/.exec(option)?.[1]
let phase = 'start',
  spent = false,
  closing = false,
  active = null
const reply = (id, payload) => {
  if (!closing) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n')
}
const error = (id, code, message) => reply(id, { error: { code, message } })
const result = (id, r) => reply(id, { result: r })
const content = (id, value) =>
  result(id, { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value })
const rejected = (id, message) =>
  result(id, { isError: true, content: [{ type: 'text', text: String(message).slice(0, 220) }] })
function cancel() {
  if (!active) return
  const { child, timer } = active
  active = null
  clearTimeout(timer)
  if (child.exitCode === null && !child.killed) child.kill()
}
function call(id, { name, arguments: args }) {
  if (active) throw Error('有未完结的请求')
  const data = parameters(name, args, grant)
  if (data.checked) return content(id, data.checked)
  check(!spent, '此规划器的单次权限已经使用')
  spent = true
  const child = fork(new URL('model.mjs', import.meta.url), [], {
    env: {...limitedEnv(), ...(process.env.BOARDPILOT_MODELS === 'off' ? {BOARDPILOT_MODELS:'off'} : {})},
    execArgv: [],
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  const complete = (obs, problem) => {
    if (active?.child !== child) return
    cancel()
    if (problem) return rejected(id, problem)
    content(id, obs)
  }
  active = { id, child, timer: setTimeout(() => complete(null, '本地推理超时，未改动设计'), 84000) }
  child.once('message', (r) => complete(r.value, r.error))
  child.once('exit', () => complete(null, '本地规划器未返回结果'))
  child.once('error', (e) => complete(null, e.message))
  child.send({ model: data.model, text: data.text })
}
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  let message
  if (Buffer.byteLength(line) > 24000) return error(null, -32600, 'Request too large')
  try {
    message = JSON.parse(line)
  } catch {
    return error(null, -32700, 'Parse error')
  }
  if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string')
    return error(null, -32600, 'Invalid Request')
  const { id, method, params } = message
  if (id === undefined) {
    if (method === 'notifications/initialized' && phase === 'negotiated') phase = 'ready'
    if (method === 'notifications/cancelled' && active && active.id === params?.requestId) cancel()
    return
  }
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(null, -32600, 'Invalid id')
  if (method === 'ping') return result(id, {})
  if (method === 'initialize') {
    if (
      phase !== 'start' ||
      !params ||
      typeof params.protocolVersion !== 'string' ||
      !params.clientInfo ||
      !params.capabilities
    )
      return error(id, -32602, 'Invalid initialization')
    phase = 'negotiated'
    return result(id, {
      protocolVersion: version,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'boardpilot-local-planner', version: build },
    })
  }
  if (phase !== 'ready') return error(id, -32600, 'Initialize before use')
  if (method === 'tools/list') return result(id, { tools: tools() })
  if (method !== 'tools/call') return error(id, -32601, 'Method not found')
  if (!tools().some((t) => t.name === params?.name)) return error(id, -32602, 'Unknown tool')
  try {
    call(id, params)
  } catch (e) {
    rejected(id, e.message)
  }
})
const shutdown = () => {
  closing = true
  cancel()
  rl.close()
}
rl.once('close', () => {
  closing = true
  cancel()
})
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
process.stdout.on('error', shutdown)
