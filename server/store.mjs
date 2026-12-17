import {attested}from'./firmware/attestation.mjs'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { sha } from './eda.mjs'
import { check } from '../core/sources.mjs'
import { randomUUID } from 'node:crypto'
export const now = () => new Date().toISOString(),
  id = () => randomUUID(),
  finger = (v) => sha(JSON.stringify(v) ?? 'undefined')
export class Store {
  constructor(root) {
    this.root = resolve(root)
    for (const folder of ['objects', 'staged', 'review', 'quarantine'])
      mkdirSync(join(this.root, folder), { recursive: true })
    this.db = new DatabaseSync(join(this.root, 'boardpilot.sqlite'))
    this.db.exec(
      'PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL;PRAGMA busy_timeout=3000;' +
        'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,seq INTEGER,json TEXT);' +
        'CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,project TEXT,time TEXT,kind TEXT,note TEXT,hash TEXT);' +
        'CREATE TABLE IF NOT EXISTS jobs(ticket TEXT PRIMARY KEY,project TEXT,seq INTEGER,approval TEXT,hash TEXT,state TEXT);' +
        'CREATE TABLE IF NOT EXISTS options(key TEXT PRIMARY KEY,json TEXT);',
    )
    this.recover()
  }
  sql(s, ...a) {
    return this.db.prepare(s).run(...a)
  }
  one(s, ...a) {
    return this.db.prepare(s).get(...a)
  }
  all(s, ...a) {
    return this.db.prepare(s).all(...a)
  }
  option(k, def) {
    const r = this.one('SELECT json FROM options WHERE key=?', k)
    return r ? JSON.parse(r.json) : def
  }
  set(k, d) {
    this.sql('INSERT OR REPLACE INTO options VALUES(?,?)', k, JSON.stringify(d))
  }
  list() {
    return this.all(
      "SELECT id,seq,json_extract(json,'$.name') AS name,json_extract(json,'$.rev') AS rev,json_extract(json,'$.board') AS board,json_extract(json,'$.slot') AS slot,coalesce(json_extract(json,'$.family'),id) AS family,json_extract(json,'$.variant') AS variant,json_extract(json,'$.parent') AS parent,CASE WHEN json_extract(json,'$.rebind.ref') IS NOT NULL THEN 'binding' WHEN json_extract(json,'$.g.readOnly') IS NULL AND json_extract(json,'$.g.ref') IS NOT NULL AND json_extract(json,'$.g.frame') IS NULL THEN 'basis' ELSE json_extract(json,'$.pending.state') END AS state,CASE WHEN json_extract(json,'$.pending.action.kind')='silk' THEN json_extract(json,'$.g.ref') ELSE json_extract(json,'$.pending.action.ref') END AS focus,json_extract(json,'$.pending.action.ref') AS target,json_extract(json,'$.pending.action.to') AS x,json_extract(json,'$.pending.source') AS reason,coalesce(json_array_length(json,'$.parked'),0) AS parked FROM projects ORDER BY rowid",
    )
  }
  read(key) {
    const r = this.one('SELECT json FROM projects WHERE id=?', key)
    check(r, '找不到工程，请重新绑定')
    const project=JSON.parse(r.json)
    if(project.fw?.name==='board.h'&&project.observation?.receipt&&project.files?.sch?.hash===project.observation.enet&&
       project.sch?.length&&!project.sch.some(t=>t.port)){
      try{return attested(this,project)}catch{/* Missing archived detail must not prevent reading the project. */}
    }
    return project
  }
  events(key) {
    return this.all('SELECT * FROM events WHERE project=? ORDER BY seq DESC LIMIT 200', key)
  }
  audit(key, kind, note, hash = '') {
    this.sql(
      'INSERT INTO events(project,time,kind,note,hash) VALUES(?,?,?,?,?)',
      key,
      now(),
      kind,
      note,
      hash,
    )
  }
  put(bytes) {
    const hash = sha(bytes),
      file = join(this.root, 'objects', hash)
    if (!existsSync(file)) {
      const tmp = file + '.' + id()
      writeFileSync(tmp, bytes, { flag: 'wx' })
      renameSync(tmp, file)
    }
    check(sha(readFileSync(file)) === hash, '本地资料摘要不符，请从原文件重新导入')
    return hash
  }
  get(hash) {
    check(/^[0-9a-f]{64}$/.test(hash), '无效的资料标识')
    let bytes
    try { bytes = readFileSync(join(this.root, 'objects', hash)) }
    catch (e) {
      const why=e.code==='ENOENT'?'缺少原件':e.code==='EACCES'||e.code==='EPERM'?'没有读取权限':'不能读取本机资料'
      throw Error('MISSING_INPUT · '+why+' '+hash.slice(0,10)+'。请从完整备份恢复或重新导入同版资料。')
    }
    check(sha(bytes) === hash, '文件指纹不符，需重新导入')
    return bytes
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  save(p, kind, note) {
    const old = p.seq
    p.seq = old + 1
    const bytes = JSON.stringify(p)
    check(Buffer.byteLength(bytes) < 20 * 1024 * 1024, '工程数据超过原型容量，请拆分资料')
    if (old)
      check(
        this.sql('UPDATE projects SET json=?,seq=? WHERE id=? AND seq=?', bytes, p.seq, p.id, old).changes,
        '工程已变化，请刷新后重新比较',
      )
    else this.sql('INSERT INTO projects VALUES(?,?,?)', p.id, 1, bytes)
    this.audit(p.id, kind, note, this.put(bytes))
    return p
  }
  update(key, seq, kind, fn) {
    return this.transaction(() => {
      const p = this.read(key)
      check(seq === p.seq, '基线已经变化，旧操作被拦截。请刷新并核对当前版本')
      return this.save(p, kind, fn(p) || '记录更新')
    })
  }
  jobPath(job, where) {
    return join(this.root, where, job.ticket + '.json')
  }
  publish(key, seq, token, fn, checkpoint = (_stage) => {}) {
    check(typeof token === 'string' && /^[0-9a-f]{64}$/.test(token), '无效审批')
    const previous = this.one('SELECT * FROM jobs WHERE approval=? AND project=?', token, key)
    if (previous) {
      check(previous.state === 'published', '上次结果尚未确认，请查隔离记录，重新预览')
      return this.read(key)
    }
    const p = this.read(key)
    check(seq === p.seq, '基线已经变化，请刷新')
    const { data, note } = fn(p)
    const bytes = JSON.stringify(data),
      job = { ticket: id(), project: key, seq, approval: token, hash: sha(bytes) }
    this.transaction(() => {
      check(
        !this.one("SELECT ticket FROM jobs WHERE project=? AND state IN ('staged','checked')", key),
        '写队列繁忙，稍后重新读取',
      )
      this.sql("INSERT INTO jobs VALUES(?,?,?,?,?,'staged')", job.ticket, key, seq, token, job.hash)
    })
    checkpoint('before')
    const file = this.jobPath(job, 'staged')
    writeFileSync(file, bytes, { flag: 'wx', flush: true })
    checkpoint('unacknowledged')
    check(sha(readFileSync(file)) === job.hash, '工作副本写入异常')
    this.sql("UPDATE jobs SET state='checked' WHERE ticket=?", job.ticket)
    renameSync(file, this.jobPath(job, 'review'))
    checkpoint('unpublished')
    return this.transaction(() => {
      const value = readFileSync(this.jobPath(job, 'review'))
      check(sha(value) === job.hash, '副本回读不同')
      p.copies.push({ ticket: job.ticket, hash: this.put(value), time: now(), note })
      this.sql("UPDATE jobs SET state='published' WHERE ticket=?", job.ticket)
      return this.save(p, 'apply', note)
    })
  }
  recover() {
    for (const job of this.all("SELECT * FROM jobs WHERE state IN ('staged','checked')")) {
      const from = ['staged', 'review'].map((k) => this.jobPath(job, k)).find((f) => existsSync(f))
      const state = from
        ? sha(readFileSync(from)) === job.hash
          ? job.state === 'checked'
            ? 'unpublished'
            : 'unacknowledged'
          : 'damaged'
        : 'before'
      if (from) renameSync(from, this.jobPath(job, 'quarantine'))
      this.transaction(() => {
        this.sql('UPDATE jobs SET state=? WHERE ticket=?', state, job.ticket)
        const p = this.read(job.project)
        if (p.pending?.approval === job.approval) {
          p.pending.state = 'quarantined'
          p.pending.approval = null
        }
        this.save(p, 'recovery', '中断点 ' + state + ' · ' + job.ticket + ' · 未发布，需重新预览')
      })
    }
    for (const { id: key } of this.list()) {
      const p = this.read(key)
      let changed = false
      for (const j of p.tasks)
        if (j.state === 'running') {
          j.state = 'paused'
          j.reason = '重启后等待复核，未自动重发'
          changed = true
        }
      if (changed) this.save(p, 'restart', '已暂停未完成任务')
    }
  }
  close() {
    this.db.close()
  }
}
