import { gateFit } from '../core/fit.mjs'
import { id, now } from './store.mjs'
import { nativeExport } from './native-export.mjs'
import { cliPath } from './eda.mjs'
import { check } from '../core/sources.mjs'

// One disposable directory per request. Cancellation can suppress publication even
// while the editor is executing. No claims that an in-flight CLI call was stopped.
export class NativeJobs {
  constructor(db, execute = nativeExport) {
    this.db = db
    this.execute = execute
    this.running = null
    this.disposed = false
    for (const p of db.list()) {
      const j = this.get(p.id)
      if (j && ['running', 'cancelling'].includes(j.state)) {
        const persisted = db.read(p.id).native?.uid === j.id
        const stage =
          {
            before: '生成前',
            prepared: '写入前',
            inflight: '写入回执未知',
            saved: '已保存待回读',
            verified: '已验证待发布',
          }[j.phase] || '进度未知'
        this.save({
          ...j,
          state: persisted ? 'completed' : 'isolated',
          ended: now(),
          message: persisted
            ? '发现已发布且已回读的同一份副本'
            : stage + ' · 上次执行中断。临时目录已隔离，未自动重发。请核对记录和文件。',
        })
      }
    }
  }
  get(key) {
    return this.db.option('native:' + key, null)
  }
  save(j) {
    if (this.disposed) return
    this.db.set('native:' + j.project, j)
    this.db.audit(j.project, 'native-' + j.state, j.id + ' · ' + j.message)
  }
  handle(key, seq, op, d) {
    const p = this.db.read(key),
      prior = this.get(key)
    if (op === 'stopNative') {
      check(prior?.state === 'running' && this.running?.id === d.id && prior.id === d.id, '该轮不在运行中')
      this.running.controller.abort()
      this.save({
        ...prior,
        state: 'cancelling',
        message: '已取消发布，等待当前客户端调用返回并清理会话。',
      })
      return key
    }
    if (op === 'ackNative') {
      check(prior?.state === 'isolated' && prior.id === d.id, '没有该中断记录')
      this.save({
        ...prior,
        state: 'acknowledged',
        message: '已人工核对。保留隔离目录，后续将从当前基线生成新副本。',
      })
      return key
    }
    check(p.seq === seq, '基线已经变化')
    check(!this.running, '已有客户端任务在执行')
    check(prior?.state !== 'isolated', '上轮结果待对账，请先核对记录')
    check(p.kit && p.g && !p.g.readOnly, '仅支持独立练习板')
    if (p.envelope) gateFit(p)
    check(p.pending?.state !== 'approved', '请先应用或退回已批提案')
    if (this.execute === nativeExport) check(cliPath(), '未找到嘉立创专业版')
    const j = {
      id: id(),
      project: key,
      seq,
      at: now(),
      state: 'running',
      message: '检查原生格式和临时副本',
    }
    const controller = new AbortController()
    this.running = { id: j.id, controller }
    this.save(j)
    const signal = controller.signal
    const progress = (message, phase, proof) => {
      if (signal.aborted || this.disposed) throw Error('工程师已取消')
      j.message = message
      if (phase) j.phase = phase
      if (proof) j.proof = { ...j.proof, ...proof }
      this.save(j)
    }
    this.settled = Promise.resolve()
      .then(() => this.execute(this.db, key, seq, { uid: j.id, progress, signal }))
      .then(() => {
        this.save({
          ...j,
          state: 'completed',
          ended: now(),
          message: '已确认源对象、持久化副本和新会话回读',
        })
      })
      .catch((e) => {
        this.save({
          ...j,
          state: 'isolated',
          ended: now(),
          message: signal.aborted
            ? '已取消发布，未把结果加入评审包。请核对隔离目录。'
            : '未发布 · ' +
              e.message.replace(/(?:[a-z]:\\|\/Users\/)[^\n]*/gi, '（本地路径）').slice(0, 140),
        })
      })
      .finally(() => {
        this.running = null
      })
    return key
  }
  close() {
    this.disposed = true
    this.running?.controller.abort()
  }
}
