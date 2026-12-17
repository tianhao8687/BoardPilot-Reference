import { setup, write } from './support.mjs'
import { reviewAction, reviewFile } from '../server/reviews.mjs'
import { seal, unseal } from '../server/courier.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const owner = setup(),
  mech = setup({ kit: null, prepare: false, name: '结构席' }),
  buyer = setup({ kit: null, prepare: false, name: '采购席' })
const all = [owner, mech, buyer],
  start = owner.key
const act = (t, op, d = {}) => reviewAction(t.c.db, t.key, t.p().seq, { op, ...d })
const send = async (t, op, r = {}) =>
  (await reviewFile(t.c.db, t.key, { op, ticket: r.ticket, version: r.version }))[1].toString()
const receive = (t, raw) => act(t, 'receive', { raw })
const incoming = (t, r) => t.v().team.inbox.find((q) => q.ticket === r.ticket)
const issued = (r) => owner.v().team.issued.find((q) => q.ticket === r.ticket)
const log = {
  id: 'P14/P15',
  mapsTo: ['F01-4', 'F02-4'],
  at: new Date().toISOString(),
  actors: [],
  mode: '3 independent SQLite stores and keys, simulated roles on one PC',
  refused: [],
  pass: false,
}
const refusal = async (label, fn, why) =>
  assert.rejects(
    async () => await fn(),
    (e) => {
      log.refused.push({ label, note: e.message })
      return why.test(e.message)
    },
  )
const assign = async (t, kind, target, reason) => {
  await act(owner, 'assign', { peer: t.v().team.own.id, kind, target, reason })
  const r = owner.v().team.issued[0],
    raw = await send(owner, 'request', r)
  assert.ok(!raw.includes(r.reason || 'BOARDPILOT') && !raw.includes(r.ticket))
  await receive(t, raw)
  return { r, raw }
}
const reply = async (t, r, status, reason, proposal) => {
  const c = incoming(t, r)
  await act(t, 'reply', { ticket: r.ticket, version: c.version, status, reason, proposal })
  return send(t, 'reply', c)
}
const close = async (r, reason, op = 'accept') =>
  act(owner, op, { version: issued(r).version, ticket: r.ticket, reason })
const harnessFile = (h) => owner.c.download(owner.key, 'harness', h)[1]
const view = () => owner.v().harness
const order = (op, d = {}) => owner.act('harness', { op, base: view().revisions?.[0]?.hash || null, ...d })
try {
  const cards = []
  for (const [i, t] of all.entries()) {
    await act(t, 'identity', { name: ['项目负责人', '结构工程师', '采购工程师'][i] })
    const card = await send(t, 'card')
    assert.ok(!card.includes('"d":'))
    cards.push(card)
    log.actors.push({ id: t.v().team.own.id, publicBytes: card.length })
  }
  await refusal(
    'incorrect fingerprint',
    () => act(owner, 'trust', { raw: cards[1], confirm: 'unverified' }),
    /指纹/,
  )
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 0],
    [2, 0],
  ])
    await act(all[a], 'trust', { raw: cards[b], confirm: log.actors[b].id })
  for (const t of all) {
    assert.ok(
      !JSON.stringify(t.v()).includes(JSON.parse(readFileSync(t.root + '/identity.private.json')).sign.d),
    )
  }
  const original = finger(owner.p())
  const a = await assign(mech, 'mechanical', null, '只核对开孔尺寸')
  const b = await assign(buyer, 'procurement', null, '只比较 C8 候选')
  const m = incoming(mech, a.r),
    b0 = incoming(buyer, b.r)
  assert.equal(m.subject.ref, 'J3')
  assert.equal(b0.subject.ref, 'C8')
  assert.ok(!JSON.stringify(m).includes('C8') && !JSON.stringify(b0).includes('J3'))
  assert.equal(incoming(buyer, a.r), undefined)
  assert.equal(incoming(mech, b.r), undefined)
  await refusal('wrong recipient', () => receive(buyer, a.raw), /收件人/)
  const slices = a.raw.split('.')
  slices[3] = (slices[3][0] === 'a' ? 'b' : 'a') + slices[3].slice(1)
  await refusal('tampering', () => receive(mech, slices.join('.')), /校验失败/)
  await refusal('replay', () => receive(mech, a.raw), /已接收/)
  const fake = (
    await seal(buyer.c.db, log.actors[0].id, 'reply', {
      ticket: a.r.ticket,
      version: 1,
      basis: a.r.basis,
      status: 'offered',
      reason: '未授权',
      proposal: { x: 23 },
    })
  )[1].toString()
  await refusal('different trusted person', () => receive(owner, fake), /回复人/)
  const deferred = await reply(mech, a.r, 'deferred', '等结构图补齐')
  await receive(owner, deferred)
  await refusal('duplicate reply', () => receive(owner, deferred), /已更新/)
  const next = await send(owner, 'request', issued(a.r))
  await receive(mech, next)
  const late = await reply(mech, a.r, 'offered', 'C3 中心改为 29', { x: 29 })
  const price = await reply(buyer, b.r, 'offered', '优先对比整包报价', { part: 'B', lot: 500 })
  await receive(owner, price)
  assert.equal(owner.p().lot, 100)
  await close(b.r, '已改用新版报价表', 'withdraw')
  assert.equal(finger(owner.p()), original)
  await receive(buyer, await send(owner, 'request', issued(b.r)))
  assert.equal(incoming(buyer, b.r).history.at(-1).reason, '已改用新版报价表')
  const child = owner.act('fork', { rev: 'C', replaceReviews: true })
  owner.setKey(child)
  assert.equal(owner.p().rev, 'C')
  const retired = issued(a.r)
  assert.equal(retired.status, 'superseded')
  assert.equal(issued(b.r), undefined)
  await refusal('late after revision', () => receive(owner, late), /已更新|失效/)
  await receive(mech, await send(owner, 'request', retired))
  assert.deepEqual(
    incoming(mech, a.r).history.map((d) => d.status),
    ['pending', 'deferred', 'superseded'],
  )
  assert.equal(owner.p().copies.length, 0)
  owner.setKey(start)
  assert.equal(finger(owner.p()), original)
  log.P14 = {
    mechanical: incoming(mech, a.r).history,
    procurement: incoming(buyer, b.r).history,
    sourceUntouched: true,
    customerUploads: 0,
    onlyFields: [Object.keys(m.subject), Object.keys(b0.subject)],
    newRev: 'C',
    pass: true,
  }
  write('evidence/team/review.json', log.P14)
  const partner = owner.act('addBoard', { slot: '面板', kit: 'K1', prepare: true })
  const boardBefore = finger(owner.c.db.read(partner))
  const other = owner.add({ name: '无关板卡', kit: 'K1' })
  const bytes = owner.file('harness.csv')
  const draft = {
    name: 'WH-01.csv',
    base64: bytes.toString('base64'),
    right: partner,
    rightSeq: owner.c.db.read(partner).seq,
  }
  await refusal('cross project', () => order('import', { ...draft, right: other }), /同一项目/)
  await refusal(
    'pin not found',
    () =>
      order('import', {
        ...draft,
        base64: Buffer.from(bytes.toString().replace('J3,1', 'J3,55')).toString('base64'),
      }),
    /针号/,
  )
  order('import', draft)
  let base = view()
  const init = base.current
  assert.deepEqual(
    init.groups.map((t) => t.state),
    ['unknown', 'unknown', 'omitted'],
  )
  assert.equal(sha(harnessFile({ kind: 'source' })), sha(bytes))
  order('batch', { name: 'EVT-01', qty: 12, group: '室内版' })
  const batch = view().batches[0].hash,
    archive = sha(harnessFile(batch))
  await refusal(
    'overwrite old lot',
    () => order('batch', { name: 'EVT-01', qty: 25, group: '室外版' }),
    /已存在/,
  )
  const change = await assign(mech, 'pin', 'left/J3.1', '接口降压提案')
  const omit = await assign(buyer, 'option', '室外版', '请确认是否不装线束')
  const pinOffer = await reply(mech, change.r, 'offered', '面板方案调整至 1.8 V', {
    signal: 'SDA',
    mv: 1800,
  })
  const fitOffer = await reply(buyer, omit.r, 'offered', '室外版临时缺件，建议暂不装', { fitted: false })
  await receive(owner, pinOffer)
  await receive(owner, fitOffer)
  assert.equal(view().current.number, 1)
  await close(change.r, '标出受影响的每个组合')
  const second = view().current
  assert.deepEqual(second.affected, ['室内版', '室外版'])
  assert.deepEqual(
    second.groups.map((c) => c.state),
    ['blocked', 'blocked', 'omitted'],
  )
  assert.equal(issued(omit.r).status, 'offered')
  await close(omit.r, '保留必装件缺失风险')
  const third = view().current
  assert.deepEqual(third.affected, ['室外版'])
  assert.equal(third.groups[1].issues[0], '必装线束已设为不装')
  await refusal(
    'stale version',
    () => owner.act('harness', { op: 'batch', base: base.revisions[0].hash }),
    /装配版/,
  )
  const diff = JSON.parse(harnessFile({ kind: 'compare', base: base.revisions[0].hash }))
  assert.deepEqual(diff.affected, ['室内版', '室外版'])
  assert.equal(diff.before.rows[0].left.mv, 3300)
  assert.equal(diff.after.rows[0].left.mv, 1800)
  assert.equal(sha(harnessFile(batch)), archive)
  assert.deepEqual(JSON.parse(harnessFile(batch)).report, init)
  const fresh = await assign(mech, 'pin', 'left/J3.1', '更正之前的电平')
  const stale = await reply(mech, fresh.r, 'offered', '改为 2.5 V', { signal: 'SDA', mv: 2500 })
  order('patch', {
    kind: 'pin',
    target: 'left/J3.1',
    patch: { signal: 'SDA', mv: 3300 },
    reason: '负责人恢复原定义',
  })
  assert.equal(issued(fresh.r).status, 'superseded')
  await refusal('same-field change', () => receive(owner, stale), /更新|失效/)
  assert.equal(view().current.rows[0].left.mv, 3300)
  assert.equal(finger(owner.p()), original)
  assert.equal(finger(owner.c.db.read(partner)), boardBefore)
  const latest = view().revisions[0].hash
  owner.act('switch')
  all.forEach((t) => t.resume())
  assert.equal(view().revisions[0].hash, latest)
  assert.equal(sha(harnessFile(batch)), archive)
  assert.deepEqual(
    all.map((t) => t.v().team.own.id),
    log.actors.map((t) => t.id),
  )
  owner.setKey(partner)
  assert.deepEqual(view().backlinks, [start])
  await refusal('partner cross read', () => harnessFile(batch), /未绑定/)
  owner.act('takeover', { x: 29, reason: '面板坐标变化', fixed: true })
  owner.setKey(start)
  // The right connector is J1. A J3 move on that board must not dirty its cable.
  assert.deepEqual(view().stale, [])
  owner.act('takeover', { x: 29, reason: '主板接口改动', fixed: true })
  assert.deepEqual(view().stale, ['室内版'])
  await refusal(
    'stale assembly',
    () => order('batch', { name: 'EVT-02', qty: 1, group: '室内版' }),
    /源板已变/,
  )
  const batchBytes = harnessFile(batch)
  write('evidence/team/EVT-01.json', batchBytes)
  write('evidence/team/changes.json', diff)
  log.P15 = {
    source: sha(bytes),
    batch: archive,
    initial: init.groups.map((t) => t.state),
    afterInterface: second.affected,
    afterOption: third.affected,
    revisions: view().revisions,
    stale: view().stale,
    batchUnchanged: sha(batchBytes) === archive,
    simulated: true,
    pass: true,
  }
  log.pass = true
  console.log(
    'P14/P15',
    log.refused.length,
    'refusals,',
    log.P15.afterInterface,
    'then',
    log.P15.afterOption,
    'retained',
    log.P15.batchUnchanged,
  )
} catch (e) {
  log.error = e.stack
  console.error(e.stack?.slice(0, 580))
  process.exitCode = 1
} finally {
  all.forEach((t) => t.stop())
  write('evidence/team/run.json', log)
}
