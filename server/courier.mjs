// Private keys stay outside project state, exports and the HTTP response.
// The local service is a single trusted operator. Every participant uses a separate data directory.
import {
  generateKeyPair,
  exportJWK,
  importJWK,
  CompactSign,
  CompactEncrypt,
  compactDecrypt,
  compactVerify,
  decodeProtectedHeader,
} from 'jose'
import { join } from 'node:path'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { check, clean } from '../core/sources.mjs'
import { finger } from './store.mjs'
const keyPath = (db) => join(db.root, 'identity.private.json')
const alg = 'ES256',
  wrap = 'ECDH-ES+A256KW',
  enc = 'A256GCM'
const publicKey = (k) => {
  check(
    k?.kty === 'EC' &&
      k.crv === 'P-256' &&
      [k.x, k.y].every((t) => typeof t === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(t)),
    '名片公钥格式错误',
  )
  return { kty: 'EC', crv: 'P-256', x: k.x, y: k.y }
}
function makeCard(name, sig, box) {
  const sign = publicKey(sig),
    receive = publicKey(box)
  check(finger(sign) !== finger(receive), '签名和接收密钥必须独立')
  return {
    format: 'boardpilot.card.1',
    name: clean(name, '显示名', 42),
    sign,
    receive,
    id: finger([sign, receive]),
  }
}
function keys(db) {
  const f = keyPath(db)
  check(existsSync(f), '请先创建此工作区的本地身份')
  const { name, sign, receive } = JSON.parse(readFileSync(f))
  return { sign, receive, card: makeCard(name, sign, receive) }
}
export const contacts = (db) => db.option('review:contacts', [])
export const identity = (db) => (existsSync(keyPath(db)) ? keys(db).card : null)
export async function setupIdentity(db, name) {
  check(!existsSync(keyPath(db)), '本工作区已有身份，请勿重复生成')
  const sig = await generateKeyPair(alg, { extractable: true })
  const box = await generateKeyPair(wrap, { extractable: true })
  const own = makeCard(name, await exportJWK(sig.publicKey), await exportJWK(box.publicKey))
  const body = JSON.stringify({
    name: own.name,
    sign: await exportJWK(sig.privateKey),
    receive: await exportJWK(box.privateKey),
  })
  writeFileSync(keyPath(db), body, { flag: 'wx', mode: 0o600, flush: true })
  return own
}
export async function trust(db, raw, confirmed) {
  const own = keys(db).card
  check(typeof raw === 'string' && raw.length <= 2200, '请选择公开名片 JSON')
  const input = JSON.parse(raw)
  check(input.format === 'boardpilot.card.1' && !input.sign?.d && !input.receive?.d, '只接收公开名片')
  const peer = makeCard(input.name, input.sign, input.receive)
  check(
    input.id === peer.id && peer.id !== own.id && confirmed === peer.id,
    '请核实另一位成员的完整公钥指纹',
  )
  await importJWK(peer.sign, alg)
  await importJWK(peer.receive, wrap)
  const list = contacts(db)
  check(!list.some((c) => c.id === peer.id || c.name === peer.name), '联系人或显示名已存在')
  db.set('review:contacts', [...list, peer])
}
export function getPeer(db, key) {
  return check(
    contacts(db).find((c) => c.id === key),
    '发件人或收件人尚未核对，请先核对公开名片',
  )
}
export async function seal(db, to, kind, data) {
  const own = keys(db),
    peer = getPeer(db, to)
  const body = { format: 'boardpilot.request.1', kind, from: own.card.id, to, data }
  const jws = await new CompactSign(Buffer.from(JSON.stringify(body)))
    .setProtectedHeader({ alg, kid: own.card.id, typ: 'bp-review+jws' })
    .sign(await importJWK(own.sign, alg))
  const token = await new CompactEncrypt(Buffer.from(jws))
    .setProtectedHeader({ alg: wrap, enc, kid: to, typ: 'bp-review+jwe' })
    .encrypt(await importJWK(peer.receive, wrap))
  check(token.length <= 240000, '会审文件过大，请缩小范围')
  return ['review.bpmsg', Buffer.from(token)]
}
export async function unseal(db, raw) {
  check(
    typeof raw === 'string' && raw.length <= 240000 && raw.split('.').length === 5,
    '不是可接收的会审文件',
  )
  const own = keys(db)
  const meta = decodeProtectedHeader(raw)
  check(
    meta.kid === own.card.id && meta.typ === 'bp-review+jwe' && !meta.zip,
    '收件人不符或资料格式不受支持',
  )
  let signed
  try {
    const result = await compactDecrypt(raw, await importJWK(own.receive, wrap), {
      keyManagementAlgorithms: [wrap],
      contentEncryptionAlgorithms: [enc],
    })
    signed = Buffer.from(result.plaintext).toString()
  } catch {
    throw Error('会审文件校验失败，内容未载入')
  }
  const header = decodeProtectedHeader(signed)
  const peer = getPeer(db, header.kid)
  check(header.typ === 'bp-review+jws', '会审签名类型错误')
  const verified = await compactVerify(signed, await importJWK(peer.sign, alg), { algorithms: [alg] })
  const obj = JSON.parse(Buffer.from(verified.payload).toString())
  check(
    obj.format === 'boardpilot.request.1' && obj.to === own.card.id && obj.from === peer.id,
    '请求来源或目标不一致',
  )
  return obj
}
