import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { statSync, existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { statements } from './sqlite-statements.mjs'

export class SQLite {
  kind = 'sqlite'
  constructor(root) {
    this.db = new DatabaseSync(join(root, 'boardpilot.sqlite'), { enableLoadExtension: false })
    this.db.exec('PRAGMA busy_timeout=3500')
  }
  begin() {
    this.db.exec('BEGIN IMMEDIATE')
  }
  commit() {
    this.db.exec('COMMIT')
  }
  rollback() {
    if (this.db.isTransaction) this.db.exec('ROLLBACK')
  }
  close() {
    this.db.close()
  }
  perform(name, args) {
    const [op, sql] = statements[name]
    if (op === 'exec') return this.db.exec(sql)
    const stmt = this.db.prepare(sql)
    if (op === 'one') return stmt.get(...args)
    if (op === 'all') return stmt.all(...args)
    if (op === 'sql') return stmt.run(...args)
    throw Error('没有对应的存储操作')
  }
  pendingWrites() {
    const exists = (table, where) =>
      hasTable(this.db, table) && !!this.db.prepare('SELECT 1 FROM ' + table + ' WHERE ' + where + ' LIMIT 1').get()
    return {
      leased: exists('bp_native_leases', 'job IS NOT NULL') || exists('jobs', "state IN ('staged','checked')"),
      running:
        exists('bp_attempts', "state IN ('sending','running','stopping')") ||
        exists('bp_fw_runs', "state='building'") ||
        exists('bp_tool_checks', "state='running'"),
    }
  }
}
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
const readonly = (source) => new DatabaseSync(source, { readOnly: true, enableLoadExtension: false })
export function schemaAt(file) {
  const db = readonly(file)
  try {
    return { version: db.prepare('PRAGMA user_version').get().user_version, initialized: hasTable(db, 'projects') }
  } finally {
    db.close()
  }
}
export function libraryMetadata(file, preview) {
  const live = ['-wal', '-journal'].some((ext) => existsSync(file + ext) && statSync(file + ext).size)
  // A closed WAL database normally creates sidecars even when opened read-only.
  // Never ignore committed WAL contents or a hot rollback journal.
  const db = readonly(preview && !live ? pathToFileURL(file).href + '?immutable=1' : file)
  try {
    db.exec('BEGIN')
    const schema = db.prepare('PRAGMA user_version').get().user_version
    if (preview && ![0, 6].includes(schema)) return { schema, count: 0, projects: [], id: null }
    const count = db.prepare('SELECT COUNT(*) n FROM projects').get().n
    const opt = (k) => JSON.parse(db.prepare('SELECT json FROM options WHERE key=?').get(k)?.json || 'null')
    const id = opt('boardpilot.library') || null
    const last = db
      .prepare("SELECT json_extract(json,'$.name') name FROM projects WHERE id=?")
      .get(opt('current'))?.name
    const projects = []
    let activity = 0
    if (preview) {
      for (const { id, json } of db.prepare('SELECT id,json FROM projects ORDER BY rowid').all()) {
        const p = JSON.parse(json)
        if (!id || p.id !== id || typeof p.name !== 'string') throw Error('工程标识或格式无效')
        const { name, slot, board, rev, variant } = p
        projects.push({ id, name, slot, board, rev, variant })
      }
      for (const [table, col] of [
        ['events', 'time'],
        ['bp_threads', 'updated'],
      ]) {
        if (!hasTable(db, table)) continue
        const last = db.prepare('SELECT max(' + col + ') AS t FROM ' + table).get().t
        activity = Math.max(activity, Date.parse(last) || 0)
      }
    }
    const welcome = !count && !!id && opt('boardpilot.welcome') === id
    return { schema, count, id, last, projects, activity, live, welcome }
  } finally {
    db.close()
  }
}
export function workspaceSnapshot(file) {
  const db = readonly(file)
  try {
    db.exec('BEGIN')
    const rows = (table) =>
      hasTable(db, table) ? db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all() : []
    return {
      projects: rows('projects').map((r) => JSON.parse(r.json)),
      threads: rows('bp_threads'),
      messages: rows('bp_turns'),
      options: rows('options'),
      requests: rows('bp_requests'),
      attempts: rows('bp_attempts'),
      nativePlans: rows('bp_native_plans'),
      grants: rows('bp_grants'),
      sessions: rows('bp_sessions'),
      links: rows('bp_session_turns'),
    }
  } finally {
    db.close()
  }
}

// Read only a matching text draft from another validated installation. Leave
// permissions, tasks, file references and all rows in their respective stores.
export function historicalDraft(file, project, thread) {
  const live = ['-wal', '-journal'].some(ext => existsSync(file + ext) && statSync(file + ext).size)
  const db = readonly(live ? file : pathToFileURL(file).href + '?immutable=1')
  try {
    if (!hasTable(db, 'bp_threads')) return null
    const row = db.prepare('SELECT t.ui,t.updated,p.json FROM bp_threads t JOIN projects p ON t.project=p.id WHERE p.id=? AND t.id=?').get(project.id, thread.id)
    if (!row) return null
    const older = JSON.parse(row.json)
    if (['id', 'board', 'rev', 'variant', 'family'].some(k => project[k] !== older[k])) return null
    const draft = JSON.parse(row.ui).draft
    if (typeof draft !== 'string' || !draft.trim() || draft === thread.ui.draft) return null
    return {draft, refs:[], at:row.updated, source:'同一对话的另一份草稿'}
  } finally { db.close() }
}
