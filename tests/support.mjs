// Only test processes opt into this explicit, non-fallback integration profile.
process.env.BOARDPILOT_CODEX_TEST='6.3a-medium'
import { Controller } from '../server/controller.mjs'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from '../server/labdir.mjs'
import { finger } from '../server/store.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
export function temp() {
  return mkdtempSync(join(tmpdir(), 'boardpilot-suite-'))
}
export function setup(opts = { kit: 'K1', prepare: true }) {
  const root = temp()
  let c = new Controller(root, false)
  const data = { name: 'Twin', rev: 'B', ...opts }
  let key = c.create(data).id
  const p = () => c.db.read(key),
    v = () => c.state(key)
  const setKey = (id) => (key = id)
  const act = (cmd, d = {}, seq = p().seq) => c.action(key, seq, cmd, d)
  const add = (data) => c.create(data).id
  const load = (kind, name, body, extra = {}) =>
    act('import', { kind, name, base64: Buffer.from(body).toString('base64'), ...extra })
  const resume = () => {
    c.close()
    c = new Controller(root, false)
    key = c.db.option('current')
  }
  const stop = () => c.close()
  const finished = async () => {
    for (let i = 0; i < 60 && p().tasks.some((t) => t.state === 'running'); i++) await wait(100)
    assert.ok(!p().tasks.some((t) => t.state === 'running'), '执行器超时')
  }
  const file = (name) => readFileSync(join('fixtures', name))
  const approve = () => {
    act('decide', { choice: 'approve', reason: '已核对输入' })
    return p().pending.approval
  }
  const change = () => {
    const token = approve()
    act('apply', { token })
    return token
  }
  return {
    root,
    add,
    p,
    v,
    setKey,
    act,
    load,
    resume,
    stop,
    finished,
    file,
    approve,
    change,
    get c() {
      return c
    },
    get key() {
      return key
    },
  }
}
export function write(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2),
  )
}
