// Offline, disposable copies only. Check the last signed implementation and the
// current implementation against exactly the same saved engineering data.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { hash, bundle, unpack } from '../../server/updates/release.mjs'
import { inventory, assertPreserved } from '../../server/updates/safety.mjs'
import { Store } from '../../server/store.mjs'
import { editThread } from '../../server/threads.mjs'
import { unique, event } from '../../server/agents/ledger.mjs'
import { statements } from '../../server/storage/sqlite-statements.mjs'
import { backupCurrent, restoreExport } from '../../scripts/upgrade.mjs'
import {
  logs,
  write,
  dir,
  folder,
  version,
  check,
  refuse,
  copySeed,
  connection,
  details,
} from '../updates/helpers.mjs'

Object.assign(process.env, {
  BOARDPILOT_OFFLINE: '1',
  BOARDPILOT_CODEX: 'off',
  BOARDPILOT_EDA: 'off',
  BOARDPILOT_NO_BROWSER: '1',
})
for (const k of ['DATA', 'PROFILE', 'INSTALLS', 'CATALOG_PORT', 'WB_GATEWAY', 'ARM_BIN', 'PAIR_QUOTES', 'CODEX_TEST'])
  delete process.env['BOARDPILOT_' + k]
const text = (path) => readFileSync(path, 'utf8')
const digest = (x) => hash(JSON.stringify(x))
function directSQL(file,source) {
  // prepare(attempt, control) on a registered execution adapter takes a job,
  // never a statement. Keep checking SQL text, every DB receiver, and any
  // other arguments (including dynamic queries on an object named adapter).
  const s=file==='agents/work.mjs'?source.replace(/\badapter\?adapter\.prepare\(j,(?:control|\{\})\):/g,''):source
  return /node:sqlite|\.prepare\(|\.sql\(|\.one\(|\.db\.exec\(|\b(?:PRAGMA|SELECT|INSERT INTO|DELETE FROM|CREATE TABLE|sqlite_master)\b/.test(s)
}
function boundary() {
  check('G1','适配器准备运行不接收 SQL。直接数据库句柄、动态语句和 SQL 原文仍全部拦截',
    !directSQL('agents/work.mjs','adapter?adapter.prepare(j,control):null')&&
    ['db.prepare(j,control)','adapter?adapter.prepare(query,{}):null','store.one(q)','node:sqlite','const query="SELECT id"']
      .every(s=>directSQL('agents/work.mjs',s)))
  const files = readdirSync('server', { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.mjs'))
  const offenders = []
  const list = {}
  for (const f of files) {
    if (f.startsWith('storage/')) continue
    const s = text(join('server', f))
    const host = ['owner.mjs', 'updates/library.mjs'].includes(f)
    if (!host && directSQL(f,s))
      offenders.push(f)
    const calls = [...s.matchAll(/\.data\.(\w+\.\w+)\(/g)].map((m) => m[1])
    if (calls.length) list[f] = [...new Set(calls)].sort()
  }
  write('access', {
    list,
    offenders,
    localLocks: ['owner.mjs', 'updates/library.mjs'],
    maintenance: ['scripts/upgrade.mjs', 'scripts/recovery.mjs'],
  })
  check('G1', '业务模块没有专属 SQL 和直接数据库句柄', !offenders.length && Object.keys(list).length >= 26)
  const source = text('server/storage/repositories.mjs')
  const operations = [...source.matchAll(/query\(\s*'([\w.]+)'/g)].map((m) => m[1])
  check(
    'G1',
    '每个持久化操作均有适配实现，淘汰孤立语句',
    equal([...new Set(operations)].sort(), Object.keys(statements).sort()),
  )
}
async function view(program, root, seed) {
  const load = (file) => import(pathToFileURL(join(program, file)))
  const { Store: Database } = await load('server/store.mjs')
  const { setupThreads, readThreads } = await load('server/threads.mjs')
  const { install, findReq, findItem, findAttempt } = await load('server/agents/ledger.mjs')
  const db = new Database(root)
  try {
    setupThreads(db)
    install(db)
    const p = db.read(seed.project),
      g = readThreads(db, p, { thread: seed.thread })
    const a = details(root, seed)
    const job = findAttempt(db, p.id, a.attempt)
    const grant = connection(root, (c) => c.prepare('SELECT * FROM bp_grants WHERE attempt=?').get(job.id))
    const args = [job.id, p.id, new Date().toISOString(), grant.hash]
    const valid = db.data
      ? db.data.grants.valid(...args)
      : db.one(
          'SELECT id FROM bp_grants WHERE attempt=? AND project=? AND withdrawn IS NULL AND until>? AND hash=?',
          ...args,
        )
    const request = findReq(db, p.id, seed.request),
      item = findItem(db, p.id, seed.task)
    return {
      projects: db.list(),
      project: digest(p),
      threads: g.all,
      turns: digest(g.turns),
      thread: g.thread.id,
      history: digest([request, item, job]),
      draft: g.thread.ui.draft,
      refs: g.thread.ui.refs,
      settings: [db.option('current'), db.option('thread:' + p.id), db.option('nav:' + p.id)],
      attachment: a.attachment,
      firmware: hash(db.get(seed.firmware)),
      geometry: hash(db.get(seed.geometry)),
      events: db.events(p.id).map((x) => x.seq),
      pinned: a.pinned,
      archived: a.archived,
      grant: valid?.id || null,
      approved: a.approval,
      openGrants: a.openGrants,
      flags: a.state,
    }
  } finally {
    db.close()
  }
}
async function parity() {
  const data = copySeed('original'),
    { fixture } = data
  const prev = '0.8.1'
  const commit = execFileSync('git', ['rev-parse', 'refs/tags/v' + prev + '^{commit}'], { encoding: 'utf8' }).trim()
  const { dir: old } = unpack(
    execFileSync('git', ['archive', '--format=zip', commit], { maxBuffer: 32e6 }),
    folder,
    '0.8.0',
    prev,
  )
  const root = join(folder, 'current')
  cpSync(data.root, root, { recursive: true })
  const oldState = await view(old, data.root, fixture),
    current = await view(dir, root, fixture)
  for (const [label, fields] of [
    ['工程、版本、配置和排序', ['projects', 'project', 'settings', 'events']],
    [
      '对话、置顶、归档、消息、中文草稿与历史引用',
      ['threads', 'thread', 'turns', 'pinned', 'archived', 'draft', 'refs'],
    ],
    ['附件、固件、图纸与未决委托', ['attachment', 'firmware', 'geometry', 'flags', 'history']],
    ['有效权限和待审状态', ['grant', 'approved', 'openGrants']],
  ]) {
    check(
      'G2',
      '对照 v' + prev + ' 一致 · ' + label,
      fields.every((k) => equal(oldState[k], current[k])),
    )
  }
  check(
    'G2',
    '对照样本含有效测试许可、引用和未确认任务',
    current.grant &&
      current.refs.length &&
      current.flags === 'unknown' &&
      current.draft &&
      current.threads.length === 3,
  )
  const reopened = await view(dir, root, fixture)
  check('G2', '关闭并重开，业务视图和有效权限完全一致', equal(current, reopened))
  const before = inventory(root),
    backup = join(folder, 'sealed'),
    restored = join(folder, 'restored')
  await backupCurrent(root, backup)
  await restoreExport(backup, restored)
  assertPreserved(before, inventory(restored))
  const result = await view(dir, restored, fixture)
  check(
    'G2',
    '从独立备份恢复，附件、草稿、会话和排序均保留，历史权限失效',
    !result.grant &&
      !result.openGrants &&
      result.approved !== 'approved' &&
      [
        'thread',
        'threads',
        'draft',
        'refs',
        'turns',
        'settings',
        'attachment',
        'geometry',
        'firmware',
        'flags',
      ].every((k) => equal(result[k], current[k])) &&
      equal(
        result.projects.map((v) => v.id),
        current.projects.map((v) => v.id),
      ),
  )
  write('comparison', {
    commit,
    oldState,
    current,
    reopened,
    restored: result,
    before: before.key,
    after: inventory(restored).key,
  })
}
async function writes() {
  const { root, fixture } = copySeed('atomic')
  const db = new Store(root),
    second = new Store(root)
  try {
    const p = db.read(fixture.project),
      oldSeq = p.seq
    const title = '测试 · 不得部分提交',
      first = '只保留第一次保存'
    const before = db.events(p.id)
    const outside = () => second.option('test.phase', null)
    const gate = Promise.withResolvers()
    const fault = db.transaction(async () => {
      db.set('test.phase', '半途')
      db.save(p, 'rollback', title)
      await gate.promise
      db.set('test.phase', '后半段')
      throw Error('注入故障')
    })
    check('G3', '等待中独立连接看不到未提交的版本和设置', outside() === null && second.read(p.id).seq === oldSeq)
    await refuse('G3', '其他请求不能搭上未完成事务', () => db.set('unexpected', true), /TRANSACTION_BUSY/)
    gate.resolve()
    await refuse('G3', '异步中途失败可见', () => fault, /注入故障/)
    check(
      'G3',
      '版本、内存、设置与审计事件全部回滚',
      outside() === null &&
        db.option('unexpected', null) === null &&
        second.read(p.id).seq === oldSeq &&
        p.seq === oldSeq &&
        equal(before, db.events(p.id)),
    )
    await db.transaction(async () => {
      db.set('test.phase', '开始')
      await Promise.resolve()
      db.set('test.phase', '结束')
    })
    check('G3', '完成最后一步才提交', outside() === '结束')
    const save = (store, text) =>
      editThread(store, p, { op: 'save', thread: fixture.thread, version: initial, ui: { draft: text } })
    const initial = db.data.threads.read(p.id, fixture.thread).version
    save(db, first)
    await refuse('G3', '第二个连接不能覆盖同版草稿', () => save(second, '冲突的保存'), /另一窗口/)
    const t = second.data.threads.read(p.id, fixture.thread)
    check('G3', '同版保存仅成功一次', t.version === initial + 1 && JSON.parse(t.ui).draft === first)
    const run = {
      id: randomUUID(),
      requirement: fixture.task,
      epoch: 2,
      provider: 'local',
      state: 'queued',
      input: 'offline',
    }
    db.data.attempts.save(run)
    db.data.queue.enqueue(run.id, 'queued', new Date().toISOString())
    await refuse(
      'G3',
      '认领后异常归还整个待执行项',
      () =>
        db.transaction(() => {
          const claim = db.data.queue.claimNext()
          assert.equal(claim.job.id, run.id)
          event(db, p.id, fixture.request, run.id, 'local.test', {}, 'once')
          throw Error('撤回认领')
        }),
      /撤回认领/,
    )
    check('G3', '跟随认领的事件未被单独提交', !second.data.events.attemptHistory(p.id, run.id).length)
    const a = second.data.queue.claimNext(),
      b = db.data.queue.claimNext()
    check(
      'G3',
      '独立连接再认领得到明确空结果，仅一次成功',
      a.claimed && a.job.id === run.id && !b.claimed && b.reason === 'empty',
    )
    const command = { op: 'verify', requestId: randomUUID() }
    let count = 0
    const consume = (store) =>
      unique(store, p.id, p.seq, command, async () => {
        await Promise.resolve()
        count++
        event(store, p.id, fixture.request, run.id, 'test.approved', {}, 'once')
        return { ok: true }
      })
    const one = await consume(db),
      two = await consume(second)
    check(
      'G3',
      '重复命令读回历史，动作、审批记录仅一次',
      one.ok && two.replay && count === 1 && db.data.events.attemptHistory(p.id, run.id).length === 1,
    )
    const stale = second.read(p.id)
    const saved = await db.update(p.id, p.seq, 'test', async (item) => {
      await Promise.resolve()
      item.name = '本地保存成功'
      return '测试'
    })
    await refuse('G3', '过期工程版本不得回写', () => second.save(stale, 'test', '冲突'), /工程已变化/)
    check(
      'G3',
      '冲突没有推进旧对象的版号',
      stale.seq === oldSeq && saved.seq === oldSeq + 1 && second.read(p.id).name === saved.name,
    )
    const token = hash('local-approval')
    let actions = 0
    const publish = (store) =>
      store.publish(p.id, saved.seq, token, () => {
        actions++
        return { data: { local: true }, note: '演练副本' }
      })
    publish(db)
    publish(second)
    check(
      'G3',
      '本机审批消费一次，副本和发布记录不重复',
      actions === 1 &&
        second.data.copies.forApproval(token, p.id).state === 'published' &&
        second.read(p.id).copies.length === saved.copies.length + 1,
    )
  } finally {
    second.close()
    db.close()
  }
}
async function clean() {
  const root = join(folder, 'fresh-sqlite')
  const path = process.env.PATH
  process.env.PATH = dirname(process.execPath)
  try {
    const { sandbox } = await import('../http.mjs')
    const app = await sandbox(root)
    try {
      const state = await app.act('launch')
      const group = await app.act('threads', state.p.id, state.p.seq)
      check(
        'G4',
        '干净环境仅用 Node 启动 SQLite，本机项目和对话可操作',
        state.runtime.version === version && group.thread.id && existsSync(join(root, 'boardpilot.sqlite')),
      )
    } finally {
      await app.close()
    }
  } finally {
    process.env.PATH = path
  }
}
console.log('evidence', folder)
try {
  logs.storage = 'SQLite'
  logs.build = bundle()
  boundary()
  await parity()
  await writes()
  await clean()
  logs.pass = true
} catch (e) {
  logs.pass = false
  logs.error = e.message.slice(0, 500)
  throw e
} finally {
  write('result', logs)
  console.log(logs.pass ? 'PASS' : 'FAIL', logs.checks.length, folder)
}
