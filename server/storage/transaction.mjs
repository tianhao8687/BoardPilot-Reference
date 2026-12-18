import { AsyncLocalStorage } from 'node:async_hooks'

// Keep the existing synchronous API for immediate work. Async callbacks retain
// exclusive ownership across awaits. A second request must never join by accident.
export class Transactions {
  scope = new AsyncLocalStorage()
  owner = null
  constructor(connection) {
    this.connection = connection
  }
  guard() {
    const current = this.scope.getStore()
    if (this.owner && this.owner !== current) throw Error('TRANSACTION_BUSY · 另一笔保存正在进行，请稍后重试')
    if (current?.closed) throw Error('TRANSACTION_CLOSED · 这笔保存已结束')
  }
  onRollback(undo) {
    this.guard()
    if (!this.owner) throw Error('需要在事务中登记恢复操作')
    this.owner.undo.push(undo)
  }
  join(fn) {
    this.guard()
    return this.owner ? fn() : this.run(fn)
  }
  run(fn) {
    this.guard()
    if (this.owner) throw Error('不能在已有保存中另开独立事务')
    const db = this.connection
    const unit = { undo: [], closed: false }
    db.begin()
    this.owner = unit
    const close = () => {
      unit.closed = true
      unit.undo.length = 0
      this.owner = null
    }
    const fail = (error) => {
      try {
        db.rollback()
      } catch (failure) {
        error = new AggregateError([error, failure], '保存失败，事务状态无法确认。请重新连接并核对，未自动重试。')
      } finally {
        try {
          for (const undo of unit.undo.reverse()) undo()
        } finally {
          close()
        }
      }
      throw error
    }
    const finish = (value) => {
      try {
        db.commit()
      } catch (e) {
        return fail(e)
      }
      close()
      return value
    }
    let result
    try {
      result = this.scope.run(unit, fn)
      if (typeof result?.then === 'function') return Promise.resolve(result).then(finish, fail)
    } catch (e) {
      return fail(e)
    }
    return finish(result)
  }
}
export const afterSuccess = (value, next) =>
  typeof value?.then === 'function' ? Promise.resolve(value).then(next) : next(value)
