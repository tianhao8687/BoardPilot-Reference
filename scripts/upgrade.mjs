import {bindings,extraInventory,extraSections,retireExtra,rebindRecord,requireLocalCopy} from './recovery.mjs'
// Side-by-side migration only. Never load, rename or write the source with a new application.
import { DatabaseSync, backup } from 'node:sqlite'
import { resolve, join, dirname, basename, relative, isAbsolute, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  lstatSync,
  realpathSync,
  renameSync,
  copyFileSync,
  constants,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { Store, now } from '../server/store.mjs'
import { claimWorkspace } from '../server/owner.mjs'
import { setupThreads } from '../server/threads.mjs'
import { install } from '../server/agents/ledger.mjs'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const digest = (v) => sha(JSON.stringify(v))
const check = (v, s) => {
  if (!v) throw Error(s)
  return v
}
const dbname = 'boardpilot.sqlite'
const dirs = ['objects', 'staged', 'review', 'quarantine']
const workDirs = ['desktop', 'native', 'native-copies', 'native-recovered', 'firmware-copies', 'firmware-work', 'native-reads', 'joint-reviews', 'attachments', 'working-copies', 'samples']
const dbpath = (root) => join(root, dbname)
const write = (file, d) =>
  writeFileSync(file, typeof d === 'string' ? d : JSON.stringify(d, null, 2) + '\n', {
    flag: 'wx',
    flush: true,
  })
const load = (file) => JSON.parse(readFileSync(file))
const isHash = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const file = (g) => check(lstatSync(g).isFile() && !lstatSync(g).isSymbolicLink(), '备份中不接受链接或设备')
const folder = (g) =>
  check(lstatSync(g).isDirectory() && !lstatSync(g).isSymbolicLink(), '请使用独立的实际目录，不要选链接')
const entry = (root, path) => {
  const g = resolve(root, path)
  file(g)
  return g
}
const dbOpen = (root) => new DatabaseSync(entry(root, dbname), { readOnly: true, enableLoadExtension: false })
function directory(p) {
  const path = resolve(p)
  let x = path
  while (!existsSync(x)) {
    const parent = dirname(x)
    check(x !== parent, '找不到目标磁盘')
    x = parent
  }
  folder(x)
  return resolve(realpathSync.native(x), relative(x, path))
}
function separate(...paths) {
  const list = paths.map((p) => directory(p))
  for (const a of list)
    for (const b of list) {
      if (a === b) continue
      const rel = relative(a, b)
      check(
        isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep),
        '源、备份、目标须在互不嵌套的独立目录',
      )
    }
  check(
    new Set(list.map((p) => (process.platform === 'win32' ? p.toLowerCase() : p))).size === list.length,
    '数据目录必须互不相同',
  )
  return list
}
function tmpFor(root) {
  check(!existsSync(root), '目录已经存在，防止覆盖，请选择空的新路径')
  const t = join(dirname(root), '.bp-uncommitted-' + randomUUID())
  mkdirSync(dirname(root), { recursive: true })
  mkdirSync(t, { mode: 0o700 })
  return t
}
function commit(folder, target) {
  check(!existsSync(target), '目标已被其他工作占用，未替换')
  renameSync(folder, target)
}
export {objects as manifestFiles,copyChecked}
function copyChecked(from, to, row) {
  const src = entry(from, row.path)
  const target = join(to, row.path)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(src, target, constants.COPYFILE_EXCL)
}
function objects(root) {
  const rows = []
  for (const dir of dirs) {
    const path = join(root, dir)
    if (!existsSync(path)) {
      check(dir !== 'objects', '对象目录缺失')
      continue
    }
    folder(path)
    for (const name of readdirSync(path).sort()) {
      check(
        dir === 'objects' ? isHash(name) : /^[a-f0-9-]{36}\.json$/i.test(name),
        '资料目录存在未识别或未完成的文件，请先核对',
      )
      const data = readFileSync(entry(path, name)),
        hash = sha(data)
      check(dir !== 'objects' || hash === name, 'OBJECT_MISMATCH · 原件摘要不符，停止迁移')
      rows.push({ path: dir + '/' + name, hash, size: data.length })
    }
  }
  // Never copy local pairing material, signing identities or external account folders.
  for (const dir of workDirs) {
    const path = join(root, dir)
    if (!existsSync(path)) continue
    function walk(dir, level) {
      folder(dir)
      check(level <= 24, '工程目录层级过深，不能确认完整性')
      for (const name of readdirSync(dir).sort()) {
        check(
          !/^(?:\.ssh|\.env.*|\.git|\.codex|node_modules|identity\.private\.json|auth\.json|credentials?\.json|.*\.(?:key|pem|pfx|p12|lnk))$/i.test(
            name,
          ),
          '工作副本中有凭据或链接类文件。请先移到安全目录',
        )
        const full = join(dir, name),
          stat = lstatSync(full)
        check(!stat.isSymbolicLink(), '工作副本不允许链接')
        if (stat.isDirectory()) {
          walk(full, level + 1)
          continue
        }
        check(
          stat.isFile() && stat.nlink === 1 && stat.size <= 512 * 1024 * 1024,
          '工作副本文件类型、链接数或大小超限',
        )
        const b = readFileSync(full)
        rows.push({ path: relative(root, full).split(sep).join('/'), size: b.length, hash: sha(b) })
      }
    }
    walk(path, 0)
  }
  return rows
}
function snapshot(db, root) {
  const q = (s, ...params) => db.prepare(s).all(...params)
  check(
    q('PRAGMA integrity_check').every((v) => v.integrity_check === 'ok') &&
      !q('PRAGMA foreign_key_check').length,
    '数据库完整性检查未通过',
  )
  const schema = q('PRAGMA user_version')[0].user_version
  const tables = q(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).map((r) => r.name)
  const all = (name) => (tables.includes(name) ? q('SELECT * FROM "' + name + '" ORDER BY rowid') : [])
  check(
    tables.includes('projects') &&
      tables.includes('options') &&
      tables.every((t) => /^[A-Za-z0-9_]+$/.test(t)),
    '不是已知工作台数据库',
  )
  const manifest = objects(root),
    known = new Set(manifest.filter((v) => v.path.startsWith('objects/')).map((v) => v.hash))
  const attachments = [],
    running = [],
    approved = []
  const ids = all('projects').map((r) => {
    const p = JSON.parse(r.json)
    check(p.id === r.id && p.seq === r.seq, '工程版本标识不符')
    const rows = [
      ...Object.values(p.files),
      ...(p.archive || []),
      ...(p.copies || []),
      ...(p.releases || []),
      ...(p.logs || []),
      p.native,
    ].filter((f) => f?.hash)
    for (const f of rows) {
      check(isHash(f.hash) && known.has(f.hash), '缺少工程附件，不能作为完整迁移')
      attachments.push([p.id, f.hash])
    }
    if (p.pending?.state === 'approved') approved.push([p.id, p.pending.id])
    for (const item of p.tasks) if (item.state === 'running') running.push([p.id, item.id])
    return [
      p.id,
      p.board,
      p.g?.doc,
      p.rev,
      p.variant,
      p.name,
      digest(p.files),
      digest(p.g),
      digest(p.fw),
      digest(p.decisions),
    ]
  })
  const notes = all('options').filter((e) => e.key.startsWith('annotations:'))
  const threads = all('bp_threads'),
    turns = all('bp_turns')
  const cover = {
    projects: ids.length,
    projectDigest: digest(ids),
    attachments: attachments.length,
    attachmentDigest: digest(attachments),
    annotations: notes.reduce((n, r) => n + JSON.parse(r.json).data.annotations.length, 0),
    annotationDigest: digest(notes),
    threads: threads.length,
    threadDigest: digest(threads),
    turns: turns.length,
    turnDigest: digest(turns),
    links: all('bp_run_links').length,
    runs: all('bp_attempts').length,
    requests: all('bp_requests').length,
  }
  const data = tables.map((name) => [name, digest(all(name))])
  const engineering=bindings(all,known)
  return { schema, cover, engineering, manifest, approved, running, content: digest([schema, data, manifest]), data }
}
export function inspect(folderName) {
  const root = directory(folderName),
    db = dbOpen(root)
  try {
    db.exec('BEGIN')
    return snapshot(db, root)
  } finally {
    db.close()
  }
}
function equal(a, b) {
  check(
    a.content === b.content && digest(a.cover) === digest(b.cover),
    'SOURCE_CHANGED · 库或对象已变化，请停止写入后重新快照',
  )
}
export async function backupLegacy(root, dest) {
  const [source, target] = separate(root, dest)
  const before = inspect(source)
  check(before.schema === 0, '仅接受 0.4 或 0.5 的原库，已升级库请使用只读导出')
  if (existsSync(target)) {
    const m = load(entry(target, 'legacy-manifest.json'))
    equal(m, before)
    equal(inspect(target), before)
    return { ...m, replay: true }
  }
  const temp = tmpFor(target)
  const reader = dbOpen(source)
  try {
    reader.exec('BEGIN')
    const wal = existsSync(dbpath(source) + '-wal') ? lstatSync(dbpath(source) + '-wal').size : 0
    await backup(reader, dbpath(temp))
    for (const name of dirs) mkdirSync(join(temp, name))
    for (const info of before.manifest) copyChecked(source, temp, info)
    equal(before, inspect(temp))
    equal(before, inspect(source))
    const m = { type: 'bp.legacy.1', created: now(), walBytes: wal, ...before }
    write(join(temp, 'legacy-manifest.json'), m)
    commit(temp, target)
    return { ...m, replay: false }
  } finally {
    reader.close()
  }
}
function checkUpgrade(before, after) {
  check(
    after.schema === 6 && digest(before.cover) === digest(after.cover),
    'MIGRATION_MISMATCH · 工程、附件、批注或对话发生意外变化',
  )
  check(!after.running.length && !after.approved.length, '历史运行或批准尚未撤销')
  const actual = new Map(after.manifest.map((r) => [r.path, r.hash]))
  check(
    before.manifest.every(
      (v) =>
        actual.get(v.path) === v.hash ||
        (v.path.startsWith('staged/') && actual.get(v.path.replace('staged/', 'quarantine/')) === v.hash) ||
        (v.path.startsWith('review/') && actual.get(v.path.replace('review/', 'quarantine/')) === v.hash),
    ),
    'OBJECT_MISMATCH · 资料不完整',
  )
}
export async function migrate(old, output, archive, options = {}) {
  const [source, dest, base] = separate(old, output, archive)
  const original = await backupLegacy(source, base)
  if (existsSync(dest)) {
    const record = load(entry(dest, 'upgrade-receipt.json'))
    check(record.source === original.content && record.schema === 6, '当前目标来自其他源版本，未覆盖')
    const db = dbOpen(dest)
    try {
      check(
        db.prepare('SELECT source FROM bp_upgrade_log WHERE source=?').get(record.source) &&
          db.prepare('PRAGMA user_version').get().user_version === 6,
        '迁移日志与数据库不符',
      )
    } finally {
      db.close()
    }
    return { ...record, replay: true }
  }
  const temp = tmpFor(dest),
    events = [{ step: 'backup', at: original.created, hash: original.content }]
  try {
    const reader = dbOpen(base)
    try {
      await backup(reader, dbpath(temp))
    } finally {
      reader.close()
    }
    for (const group of dirs) mkdirSync(join(temp, group))
    for (const row of original.manifest) copyChecked(base, temp, row)
    equal(inspect(temp), original)
    events.push({ step: 'copy.checked', at: now() })
    const db = new Store(temp)
    try {
      setupThreads(db)
      install(db)
      install(db)
      db.transaction(() => {
        db.db.exec(
          'CREATE TABLE IF NOT EXISTS bp_upgrade_log(source TEXT PRIMARY KEY, at TEXT, oldVersion INTEGER, newVersion INTEGER, coverage TEXT);CREATE TABLE IF NOT EXISTS bp_legacy(kind TEXT, id TEXT, digest TEXT, PRIMARY KEY(kind,id))',
        )
        db.sql(
          'INSERT INTO bp_upgrade_log VALUES(?,?,?,?,?)',
          original.content,
          now(),
          original.schema,
          6,
          JSON.stringify(original.cover),
        )
        for (const [kind, key] of [
          ['projects', 'id'],
          ['bp_threads', 'id'],
          ['bp_turns', 'id'],
          ['jobs', 'ticket'],
          ['events', 'seq'],
          ['options', 'key'],
        ]) {
          for (const r of db.all('SELECT * FROM ' + kind + ' ORDER BY rowid'))
            db.sql('INSERT INTO bp_legacy VALUES(?,?,?)', kind, String(r[key]), digest(r))
        }
        for (const p of db.list()) {
          const v = db.read(p.id)
          db.set('legacy:' + v.id, { at: now(), source: original.content, rights: 'read-only-history' })
        }
      })
      events.push({ step: 'schema.6', at: now(), legacy: db.one('SELECT count(*) AS n FROM bp_legacy').n })
      db.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      db.close()
    }
    if (options.interrupt) options.interrupt(temp)
    const after = inspect(temp)
    checkUpgrade(original, after)
    equal(inspect(source), original)
    events.push({ step: 'verified', at: now(), hash: after.content })
    const record = {
      type: 'bp.upgrade.1',
      schema: 6,
      source: original.content,
      walBytes: original.walBytes,
      before: original.cover,
      after: after.cover,
      objects: original.manifest.length,
      approvedRevoked: original.approved.length,
      runningParked: original.running.length,
      events,
      replay: false,
    }
    write(join(temp, 'upgrade-receipt.json'), record)
    commit(temp, dest)
    return record
  } catch (e) {
    write(join(temp, '未启用.json'), {
      at: now(),
      source: original.content,
      events,
      released: false,
      reason: '保留未完成的隔离副本，请检查文件及迁移日志。原件未动。',
    })
    throw e
  }
}

const clean = (x) =>
  String(x ?? '').replace(
    /(?:Bearer\s+\S+|(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|client_secret)\s*[:=]\s*\S+|(?:sk-|gh[pousr]_)[a-z0-9_-]{8,}|[a-z]:\\[^\n]+)/gi,
    '［已隐去］',
  )
function inventory(db) {
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name),
  )
  const all = (sql) => db.prepare(sql).all()
  const rows = (t) => (tables.has(t) ? all('SELECT * FROM ' + t + ' ORDER BY rowid') : [])
  const legacy = new Map(rows('bp_legacy').map((v) => [v.kind + '/' + v.id, v.digest]))
  const changed = (kind, row, id = row.id) => legacy.get(kind + '/' + id) !== digest(row)
  const json = (r) => JSON.parse(r.body)
  const projects = rows('projects')
    .filter((p) => changed('projects', p))
    .map((r) => {
      const p = JSON.parse(r.json)
      return {
        id: p.id,
        seq: p.seq,
        name: clean(p.name),
        board: p.board,
        rev: p.rev,
        variant: p.variant,
        files: Object.values(p.files).map((t) => ({ name: clean(t.name), hash: t.hash })),
      }
    })
  const drafts = rows('bp_threads')
    .filter((r) => changed('bp_threads', r))
    .map((r) => ({
      thread: r.id,
      project: r.project,
      title: clean(r.title),
      draft: clean(JSON.parse(r.ui).draft),
      version: r.version,
    }))
  const notes = rows('bp_turns')
    .filter((v) => changed('bp_turns', v))
    .map((r) => ({
      id: r.id,
      thread: r.thread,
      at: r.at,
      kind: json(r).kind,
      text: clean(json(r).text),
      refs: (json(r).refs || []).map((v) => v.fileHash),
    }))
  const requests = rows('bp_requests')
    .map(json)
    .map((v) => ({
      id: v.id,
      project: v.project,
      thread: v.thread,
      at: v.at,
      original: clean(v.plan.source),
      baseline: v.baseline.id,
    }))
  const requirements = rows('bp_requirements')
    .map(json)
    .map((v) => ({
      id: v.id,
      request: v.request,
      role: v.role,
      state: v.state,
      reason: clean(v.reason),
      proof: v.result?.proof,
      input: v.input,
    }))
  const attempts = rows('bp_attempts')
    .map(json)
    .map((v) => ({
      id: v.id,
      requirement: v.requirement,
      epoch: v.epoch,
      state: v.state,
      provider: v.provider,
      remote: v.remote,
      turn: v.turn,
      reason: clean(v.reason),
      receive: v.receiveHash,
    }))
  const native = rows('bp_native_plans').map((v) => ({ id: v.id, project: v.project, state: v.state }))
  const annotations = rows('options')
    .filter((v) => v.key.startsWith('annotations:') && changed('options', v, v.key))
    .map((v) => ({
      key: v.key,
      notes: JSON.parse(v.json).data.annotations.map((t) => ({
        id: t.id,
        text: clean(t.text),
        page: t.documentId,
      })),
    }))
  return {
    created: now(),
    projects,
    drafts,
    notes,
    requests,
    requirements,
    attempts,
    native,
    annotations,
    ...extraInventory(rows,clean),
    autoResend: false,
  }
}
function saveReadable(temp, d) {
  write(join(temp, '升级后工作.json'), d)
  const sections = [
    ['工程', d.projects.map((v) => v.name + ' · ' + v.rev + ' · ' + v.id)],
    ['对话草稿', d.drafts.map((v) => v.title + '　' + v.draft)],
    ['对话记录', d.notes.map((v) => v.at + '　' + v.text)],
    ['新委托', d.requests.map((v) => v.id + '　' + v.original)],
    ['待核对与结果', d.requirements.map((v) => [v.request, v.role, v.state, v.reason].join('　'))],
    [
      '运行记录',
      d.attempts.map((v) => [v.provider, v.id, v.remote || '无远端编号', v.state, v.reason].join('　')),
    ],
    ['工程副本', d.native.map((v) => v.id + '　' + v.state)],
    ...extraSections(d),
    ['新增或变更批注', d.annotations.flatMap((v) => v.notes.map((r) => r.page + '　' + r.text))],
  ]
  const parts = [
    'BoardPilot 本次升级后的工作，只读摘录',
    d.created,
    '请在原渠道按编号核对未决记录。不得凭此摘录执行批准或重发。完整本机资料保存在同目录的 v06 中。',
  ]
  for (const [tag, lines] of sections)
    parts.push('', '【' + tag + '】', ...(lines.length ? lines : ['无新增内容']))
  write(join(temp, '打开阅读.txt'), '\ufeff' + parts.join('\r\n'))
}
function freezeGrants(root, rebind = null, updating = false) {
  const store = new Store(root)
  try {
    for (const item of store.list()) {
      const p = store.read(item.id)
      if (p.pending?.state !== 'approved') continue
      p.history.unshift({ ...p.pending, state: 'obsolete', why: updating ? '更新后请重新核对授权' : '恢复归档不继承批准', retired: now() })
      p.pending = {
        ...p.pending,
        id: randomUUID(),
        approval: null,
        state: 'pending',
        epoch: (p.pending.epoch || 0) + 1,
      }
      store.save(p, updating?'upgrade':'restore', '撤销旧批准，请重新核对')
    }
  } finally {
    store.close()
  }
  const db = new DatabaseSync(dbpath(root))
  try {
    db.exec('BEGIN IMMEDIATE')
    const at = now()
    const active = db
      .prepare(
        "SELECT * FROM bp_attempts WHERE state IN ('sending','queued','paused','running','stopping','unknown')",
      )
      .all()
    for (const r of active) {
      const j = JSON.parse(r.body)
      j.accept = false
      j.state = ['queued', 'paused'].includes(j.state) ? 'cancelled' : 'unknown'
      j.reason = j.state === 'unknown' ? '未决，需原渠道对账，未重新派发' : '已撤销未发授权'
      db.prepare('UPDATE bp_attempts SET state=?,body=? WHERE id=?').run(j.state, JSON.stringify(j), r.id)
      db.prepare("UPDATE bp_outbox SET status='closed' WHERE attempt=?").run(r.id)
      const row = db
        .prepare('SELECT body FROM bp_requirements WHERE id=? AND epoch=?')
        .get(j.requirement, j.epoch)
      if (row) {
        const q = JSON.parse(row.body)
        db.prepare("UPDATE bp_requirements SET state='blocked',body=? WHERE id=?").run(
          JSON.stringify({ ...q, state: 'blocked', reason: j.reason }),
          q.id,
        )
      }
    }
    retireExtra(db,at,updating)
    db.prepare('UPDATE bp_grants SET withdrawn=coalesce(withdrawn,?)').run(at)
    if (db.prepare("SELECT name FROM sqlite_master WHERE name='bp_native_plans'").get()) {
      for (const r of db
        .prepare(
          "SELECT * FROM bp_native_plans WHERE state IN ('proposed','approved','staging','applying','saving','reopening','verifying')",
        )
        .all()) {
        const v = JSON.parse(r.body),
          state = ['proposed','approved'].includes(r.state) ? 'revoked' : 'uncertain'
        if (v.grant) v.grant.withdrawn = at
        db.prepare('UPDATE bp_native_plans SET state=?,body=?,updated=? WHERE id=?').run(
          state,
          JSON.stringify({ ...v, state, reason: '旧授权中止，请先复核副本' }),
          at,
          r.id,
        )
      }
      if(!updating)for (const r of db.prepare('SELECT * FROM bp_native_plans').all()) {
        const j=JSON.parse(r.body)
        delete j.secret
        requireLocalCopy(j,root,db)
        if(!rebind){j.entry=null;if(j.copy)j.copy=basename(j.copy)}
        const next=rebind?rebindRecord(j,root,rebind):j
        db.prepare('UPDATE bp_native_plans SET body=? WHERE id=?').run(JSON.stringify(next),r.id)
      }
      // Never steal a native writer's lease or remove its on-disk marker during rollback.
      check(
        !db.prepare('SELECT 1 FROM bp_native_leases WHERE job IS NOT NULL LIMIT 1').get(),
        'LEASE_PENDING · 仍有未决原生租约，请核对原副本并完成恢复后再回滚',
      )
    }
    db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)')
    return active.length
  } finally {
    db.close()
  }
}
async function copySnapshot(source, dest, report) {
  const db = dbOpen(source)
  try {
    await backup(db, dbpath(dest))
  } finally {
    db.close()
  }
  for (const name of dirs) mkdirSync(join(dest, name))
  for (const row of report.manifest) copyChecked(source, dest, row)
  equal(inspect(dest), report)
}
export async function rollback(upgraded, archive, recovered, exportPath) {
  const [v6, base, target, out] = separate(upgraded, archive, recovered, exportPath)
  const release = claimWorkspace(v6)
  try {
    const old = load(entry(base, 'legacy-manifest.json')),
      source = inspect(v6)
    check(
      source.schema === 6 &&
        old.schema === 0 &&
        load(entry(v6, 'upgrade-receipt.json')).source === old.content,
      '恢复库与迁移来源不一致',
    )
    equal(old, inspect(base))
    check(!existsSync(target) && !existsSync(out), '请使用两个全新的目录')
    const temp = tmpFor(out),
      save = join(temp, 'v06')
    mkdirSync(save)
    await copySnapshot(v6, save, source)
    copyFileSync(
      entry(v6, 'upgrade-receipt.json'),
      join(save, 'upgrade-receipt.json'),
      constants.COPYFILE_EXCL,
    )
    const work = dbOpen(save)
    let human
    try {
      human = inventory(work)
    } finally {
      work.close()
    }
    saveReadable(temp, human)
    const count = freezeGrants(save)
    const checked = inspect(save)
    const exportReceipt = {
      type: 'bp.recovery.1',
      at: now(),
      schema: 6,
      source: source.content,
      rescue: checked.content,
      legacy: old.content,
      notes: human.notes.length,
      requests: human.requests.length,
      paused: count,
      native: human.native.length,
      coverage: checked.cover,
      engineering: checked.engineering,
      autoResend: false,
    }
    write(join(save,'未启用.json'),{type:'recovery',at:now()})
    write(join(temp, '恢复清单.json'), exportReceipt)
    equal(inspect(v6), source)
    commit(temp, out)
    const restored = tmpFor(target)
    await copySnapshot(base, restored, old)
    equal(inspect(base), old)
    // Freeze the new copy in place. Only the restored legacy directory or a separately re-imported v06 copy is to be opened.
    write(join(v6, '回滚后只读.json'), { at: now(), signature: exportReceipt.rescue, legacy: old.content })
    commit(restored, target)
    return exportReceipt
  } finally {
    release()
  }
}
// The updater must hold both writer locks throughout backup and validation.
export function pauseForUpdate(root) {
  return freezeGrants(root,null,true)
}
export async function backupCurrent(source, exportPath) {
  check(existsSync(dbpath(source)), '未找到原资料库')
  const release=claimWorkspace(source)
  try{return await backupOwned(source,exportPath)}finally{release()}
}
export async function backupOwned(source, exportPath) {
  const [root,output]=separate(source,exportPath)
  check(existsSync(dbpath(root))&&!existsSync(output),'备份须指定已存在的库和全新输出目录')
  {
    const report=inspect(root)
    check(report.schema===6,'仅支持 0.6 库，请先完成旧版迁移')
    const temp=tmpFor(output),copy=join(temp,'v06')
    mkdirSync(copy)
    await copySnapshot(root,copy,report)
    let upgrade=null
    if(existsSync(join(root,'upgrade-receipt.json'))){
       const record=readFileSync(entry(root,'upgrade-receipt.json'))
       upgrade=sha(record)
       writeFileSync(join(copy,'upgrade-receipt.json'),record,{flag:'wx',flush:true})
    }
    const db=dbOpen(copy)
    let index
    try{index=inventory(db)}finally{db.close()}
    saveReadable(temp,index)
    const paused=freezeGrants(copy)
    const saved=inspect(copy)
    check(digest(report.engineering)===digest(saved.engineering),'备份附件变化，拒绝交付')
    const info={type:'bp.local-backup.1',at:now(),schema:6,source:report.content,rescue:saved.content,upgrade,
      coverage:saved.cover,engineering:saved.engineering,paused,autoResend:false}
    write(join(copy,'未启用.json'),{type:'backup',at:info.at})
    write(join(temp,'恢复清单.json'),info)
    equal(inspect(root),report)
    commit(temp,output)
    return info
  }
}
export async function restoreExport(dir, target) {
  const [source, out] = separate(dir, target)
  const info = load(entry(source, '恢复清单.json')),
    from = directory(join(source, 'v06'))
  const saved = inspect(from)
  check(
    ['bp.recovery.1','bp.local-backup.1'].includes(info.type) && saved.schema === 6 && info.rescue === saved.content,
    '备份摘要不符，禁止导入',
  )
  const temp = tmpFor(out)
  await copySnapshot(from, temp, saved)
  if(info.type==='bp.recovery.1'||info.upgrade){
    const data=readFileSync(entry(from,'upgrade-receipt.json'))
    check(!info.upgrade||sha(data)===info.upgrade,'升级记录已改变')
    writeFileSync(join(temp,'upgrade-receipt.json'),data,{flag:'wx',flush:true})
  }
  check(freezeGrants(temp, out) >= 0, '未能撤销历史许可')
  const restored=inspect(temp)
  check(digest(restored.engineering)===digest(saved.engineering),'恢复后工程附件不同')
  equal(inspect(from),saved)
  commit(temp, out)
  return { schema: 6, engineering:restored.engineering, restored: true, coverage: inspect(out).cover, autoResend: false }
}
async function main() {
  const [op, ...args] = process.argv.slice(2)
  const take = (key) => {
    const i = args.indexOf('--' + key)
    check(i >= 0 && args[i + 1] && !args[i + 1].startsWith('--'), '缺少参数 --' + key)
    return resolve(args[i + 1])
  }
  if (op === 'backup') return backupCurrent(take('source'), take('export'))
  if (op === 'migrate') return migrate(take('source'), take('dest'), take('backup'))
  if (op === 'rollback') return rollback(take('source'), take('backup'), take('dest'), take('export'))
  if (op === 'restore') return restoreExport(take('export'), take('dest'))
  if (op === 'check') {
    const { schema, cover, engineering, approved, running, content } = inspect(take('source'))
    return { schema, cover, engineering, approved: approved.length, running: running.length, content }
  }
  throw Error('可用命令 migrate、backup、rollback、restore、check。请参阅 docs/使用说明.md。')
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main()
    .then((q) => console.log(JSON.stringify(q, null, 2)))
    .catch((e) => {
      console.error('未完成。' + e.message)
      process.exitCode = 1
    })
}
