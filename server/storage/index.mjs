import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { SQLite } from './sqlite.mjs'
import { Transactions } from './transaction.mjs'
import { repositories } from './repositories.mjs'

// This is also the boundary for historical local maintenance scripts. Product
// modules use the typed-by-purpose repositories and never pass statements.
export class WorkspaceStorage {
  constructor(root, open = (folder) => new SQLite(folder)) {
    this.root = resolve(root)
    mkdirSync(this.root, { recursive: true })
    this.driver = open(this.root)
    this.kind = this.driver.kind
    this.tx = new Transactions(this.driver)
    this.data = repositories(this.driver, this.tx)
    try {
      this.data.schema.installCore()
    } catch (e) {
      this.driver.close()
      throw e
    }
  }
  transaction(fn) {
    return this.tx.run(fn)
  }
  close() {
    if (this.tx.owner) throw Error('仍有保存正在进行，请稍后再关闭。')
    this.driver.close()
  }
  // Compatibility only for local SQLite repair tools and legacy fixtures.
  get db() {
    this.tx.guard()
    if (this.kind !== 'sqlite') throw Error('此维护入口只接受离线 SQLite 副本')
    return this.driver.db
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
}
