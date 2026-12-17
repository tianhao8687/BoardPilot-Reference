import { start } from '../server/start.mjs'
import { once } from 'node:events'
import { temp } from './support.mjs'
import assert from 'node:assert/strict'
export async function sandbox(root = temp(), catalog = null) {
  const server = start(root, 0, catalog)
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const html = await (await fetch(origin)).text()
  const nonce = html.match(/name="?session"? content="([a-f0-9]+)"/)?.[1]
  assert.ok(nonce, 'Missing local session nonce')
  const request = async (cmd, id, seq, body = {}, extra = {}) => {
    const r = await fetch(origin + '/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Pilot': nonce, origin, ...extra },
      body: JSON.stringify({ cmd, id, seq, body }),
    })
    const value = await r.json()
    return { status: r.status, ...value, httpStatus: r.status }
  }
  const act = async (...args) => {
    const r = await request(...args)
    assert.equal(r.httpStatus, 200, r.error || args[0])
    return r
  }
  return {
    origin,
    root,
    act,
    request,
    close: () =>
      new Promise((done) => {
        server.close(done)
        server.closeAllConnections()
      }),
  }
}
