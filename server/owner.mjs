import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { existsSync, mkdirSync, lstatSync } from 'node:fs'
import { check } from '../core/sources.mjs'
// The exclusive SQLite lock is released by the OS on exit, including a forced exit.
// The data database itself retains WAL and remains available for consistent read-only backups.
export function claimWorkspace(root, { legacy = false } = {}) {
  const folder = resolve(root)
  mkdirSync(folder, { recursive: true })
  check(
    !existsSync(join(folder, '回滚后只读.json')) && !existsSync(join(folder, '未启用.json')),
    '此目录已冻结。请使用核验后的新目录恢复，不可直接运行。',
  )
  const data = join(folder, 'boardpilot.sqlite')
  const resource = join(folder, '.boardpilot-owner.sqlite')
  check(
    !lstatSync(folder).isSymbolicLink() &&
      [resource, data].every((n) => !existsSync(n) || lstatSync(n).isFile()),
    '无效数据路径，请使用实际工作目录',
  )
  if (!legacy && existsSync(data)) {
    const db = new DatabaseSync(data, { readOnly: true })
    try {
      const version = db.prepare('PRAGMA user_version').get().user_version
      const old = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='projects'").get()
      check(
        !old || version === 6,
        version > 6
          ? '本地库由更新版本创建，请用对应版本打开'
          : '旧数据需要先迁移到新目录，原库保持不变。请参照 docs/功能重构/M6.md',
      )
    } finally {
      db.close()
    }
  }
  const lock = new DatabaseSync(resource)
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')
  } catch {
    lock.close()
    throw Error('WORKSPACE_BUSY · 已有服务在处理此目录，请打开原工作台或换用独立目录。')
  }
  let open = true
  return () => {
    if (open) {
      open = false
      lock.close()
    }
  }
}
