import{assemblyOf,omitted}from'../core/pricing.mjs'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { planner } from './model.mjs'
import { runPlanner } from './planner-client.mjs'
export { checkModel } from './intent.mjs'
import { id, finger, now } from './store.mjs'
import { roles, benchSummary, scope, checkPlan } from './project.mjs'

import { int, number, check, clean, trace, quoteForSets, patchText } from '../core/sources.mjs'
import { inspectMove, round } from '../core/board.mjs'

export const taskDependencies = {
  layout: ['geometry', 'opening'],
  silk: ['geometry', 'opening'],
  procurement: ['parts', 'lot', 'variant'],
  signal: ['pcb', 'sch', 'fw'],
  bench: ['log', 'samples'],
  plan: ['input', 'modules'],
  model: [],
}
export function job(p, role, goal, params = {}, budget = 3) {
  check(Object.hasOwn(roles, role), '未授权的工具')
  const j = {
    id: id(),
    role,
    goal: clean(goal, '任务', 750),
    worker: role === 'model' ? planner(params.model).label : '本地规则',
    time: now(),
    state: 'ready',
    run: 0,
    budget: int(budget, '轮次', 0, 20),
    params,
    dependencies: taskDependencies[role],
    trials: [],
    fee: role === 'model' ? null : 0,
  }
  p.tasks.unshift(j)
  return j
}
export function invalidate(p, source, why) {
  for (const j of p.tasks)
    if (j.dependencies.includes(source) && !['cancelled', 'superseded'].includes(j.state)) {
      j.state = 'superseded'
      j.reason = why
    }
}
export function executionInput(p, j) {
  const params = j.params,
    common = { role: j.role, params, worker: j.worker }
  switch (j.role) {
    case 'procurement':
      return {
        ...common,
        parts: p.parts,
        ref: params.ref || p.ref,
        lot: params.lot ?? p.lot,
        assembly:assemblyOf(p),
        dnp: omitted(p,params.ref||p.ref),
      }
    case 'signal':
      return { ...common, sch: p.sch, pcb: p.pcb, board: p.board, fw: p.fw, keep: p.keep }
    case 'layout':
    case 'silk':
      return { ...common, g: p.g }
    case 'bench':
      return { ...common, samples: p.samples, logs: p.logs }
    case 'plan':
      return { ...common, reqs: p.reqs, plan: p.plan }
    case 'model':
      return { ...common, text: j.goal }
    default:
      throw Error('未授权的工具')
  }
}
export function compute(p) {
  const verify = p.worker === '独立复核'
  if (p.role === 'procurement') {
    const prices = quoteForSets(p)
    check(prices.length, '请导入报价表并确认每套板数及批量')
    if (verify)
      for (const r of prices)
        if (r.gap != null) check(r.gap === (r.order > r.stock ? r.order - r.stock : 0), '库存复核不符')
    return {
      summary:
        p.ref + ' · ' + p.lot + ' 套 · ' + prices.map((r) => r.part + ' ' + r.availability).join(' / '),
      prices,
    }
  }
  if (p.role === 'signal') {
    const rows = trace(p),
      n = rows.filter((r) => r.mismatch).length
    check(rows.length, '需载入网表')
    return {
      summary:
        rows.length + ' 个网络 · ' + n + ' 处冲突 · ' + rows.filter((r) => r.reason).length + ' 项缺证',
      rows: rows.map(({ name, line, macro, pin, value, reason }) => ({
        name,
        line,
        macro,
        pin,
        value,
        reason,
      })),
      patch: n ? patchText(p) : null,
    }
  }
  if (p.role === 'layout' || p.role === 'silk') {
    check(p.g && !p.g.readOnly, '需绑定可计算的练习板，导入板支持人工定位')
    const x = number(p.params.x, '接口中心位置')
    const target = inspectMove(p.g, x, 'layout')
    if (verify) check(Math.abs(target.from + target.delta - target.to) < 0.0001, '位移不符')
    const moved = { ...p.g, parts: p.g.parts.map((c) => (c.ref === p.g.ref ? { ...c, x: target.to } : c)) }
    const result = p.role === 'layout' ? target : inspectMove(moved, round(x + p.g.silk.delta), 'silk')
    return {
      summary:
        result.ref +
        ' 目标 ' +
        result.to +
        ' mm · ' +
        (result.overlaps.length ? '冲突 ' + result.overlaps.join('、') : '待审查'),
      candidate: result,
    }
  }
  if (p.role === 'bench') {
    const rows = benchSummary(p)
    check(rows.length, '还没有样机，先建板号')
    const retest = rows
      .filter((s) => s.retest)
      .map((s) => s.id)
      .join('、')
    const review = rows
      .filter((s) => s.attention)
      .map((s) => s.id)
      .join('、')
    return {
      summary:
        [retest && '需补测 · ' + retest, review && '结果待判读 · ' + review].filter(Boolean).join(' / ') ||
        '记录条件匹配，未作通过判定',
      rows,
      rootCause: null,
    }
  }
  if (p.role === 'plan') {
    check(p.reqs.length, '请补需求原文')
    return {
      summary: p.reqs.length + ' 条需求 · ' + p.reqs.filter((r) => r.kind === '未知').length + ' 项未知',
      ...checkPlan(p.plan),
    }
  }
  throw Error('禁止执行此工具')
}
export function begin(p, j) {
  check(
    j && ['ready', 'paused', 'failed', 'done', 'review', 'superseded'].includes(j.state),
    '此轮不能启动',
  )
  if (j.run >= j.budget) {
    j.state = 'paused'
    j.reason = '达到轮次上限'
    return null
  }
  if (j.run > 0)
    j.trials.push({ run: j.run, worker: j.worker, state: j.state, result: j.result, reason: j.reason })
  if (j.role === 'model') {
    delete j.result
    delete j.resultHash
  }
  j.run++
  j.state = 'running'
  j.start = now()
  j.reason = null
  const input = executionInput(p, j)
  j.input = finger(input)
  return { pid: p.id, jid: j.id, run: j.run, input }
}
export function finish(p, record, value, error) {
  const j = p.tasks.find((r) => r.id === record.jid)
  if (!j || j.run !== record.run || j.state !== 'running') return false
  if (finger(executionInput(p, j)) !== j.input) {
    j.state = 'superseded'
    j.reason = '输入已变化'
    return false
  }
  j.end = now()
  if (error) {
    j.state = 'failed'
    j.reason = String(error).slice(0, 260)
  } else {
    j.result = value
    j.resultHash = finger(value)
    const pending = p.pending
    if (
      pending &&
      pending.taskIds.includes(j.id) &&
      ['pending', 'deferred', 'approved'].includes(pending.state)
    )
      j.state = 'review'
    else j.state = 'done'
  }
  return true
}
export class Scheduler {
  constructor(db) {
    this.db = db
    this.live = new Map()
  }
  cancel(jid) {
    this.live.get(jid)?.()
  }
  launch(rec) {
    if (!rec) return
    const { pid, jid, input } = rec
    const ml = input.role === 'model'
    let stopped = false
    const child = ml
      ? null
      : new Worker(new URL(import.meta.url), { workerData: { task: 'compute', input }, env: {}, execArgv: [] })
    let stopModel
    const close = () => {
      stopped = true
      clearTimeout(timer)
      this.live.delete(jid)
      if (ml) stopModel?.()
      else child.terminate()
    }
    const complete = (value, err) => {
      if (stopped) return
      close()
      try {
        this.db.transaction(() => {
          const p = this.db.read(pid)
          if (finish(p, rec, value, err))
            this.db.save(p, 'tool', roles[input.role] + ' · ' + (err ? '执行失败' : '结果已存档'))
          else this.db.audit(pid, 'late', '过期响应已丢弃 · ' + jid)
        })
      } catch (e) {
        console.error('任务结果未写入', e.message)
      }
    }
    const timer = setTimeout(() => complete(null, '已超时，原件不变，请重试或人工接管'), ml ? 90000 : 15000)
    this.live.set(jid, close)
    if (ml) {
      stopModel = runPlanner(input, complete)
      return
    }
    child.once('error', (e) => complete(null, e.message))
    child.once('exit', () => complete(null, '执行器提前退出'))
    child.once('message', (r) => {
      if (r.error) return complete(null, r.error)
      try {
        complete(r.value)
      } catch (e) {
        complete(null, e.message)
      }
    })
  }
  stop() {
    for (const fn of this.live.values()) fn()
  }
}
if (!isMainThread && workerData?.task === 'compute') {
  try {
    parentPort.postMessage({ value: compute(workerData.input) })
  } catch (e) {
    parentPort.postMessage({ error: e.message })
  }
}
