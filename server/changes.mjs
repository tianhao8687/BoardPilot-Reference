import { planner, hasModel } from './model.mjs'
import { gateFit } from '../core/fit.mjs'
import { id, now, finger } from './store.mjs'
import { check, clean, number } from '../core/sources.mjs'
import { inspectMove, round } from '../core/board.mjs'
import { scope, deps } from './project.mjs'
import { job, invalidate, begin } from './tasks.mjs'
export const targetPart = (p) => p.g.parts.find((r) => r.ref === p.g.ref)
function sign(p, r) {
  return finger({
    scope: scope(p),
    id: r.id,
    inputs: p.g,
    assembly: r.action.kind === 'layout' ? p.files.envelope?.hash : undefined,
    approvalEpoch: r.epoch,
    action: r.action,
    source: r.source,
    reason: r.reason,
  })
}
export function retire(p, reason, state = 'obsolete') {
  const r = p.pending
  if (!r) return
  if (['pending', 'deferred', 'approved'].includes(r.state)) {
    r.state = state
    r.retired = now()
    r.why = reason
    for (const t of p.tasks.filter((j) => r.taskIds.includes(j.id))) {
      t.state = 'superseded'
      t.reason = reason
    }
  }
  p.history.unshift(r)
  p.pending = null
}
export function preview(p, x, kind = 'layout', source = '工程师输入', jobs = []) {
  check(p.g && !p.g.readOnly, '此板只读，需人工处理或选用练习副本')
  const action = inspectMove(p.g, x, kind)
  if (
    p.pending &&
    p.pending.scope === scope(p) &&
    finger(action) === finger(p.pending.action) &&
    ['pending', 'deferred'].includes(p.pending.state)
  ) {
    p.pending.taskIds = [...new Set(p.pending.taskIds.concat(jobs.map((t) => t.id)))]
    return p.pending
  }
  if (
    p.pending &&
    ['pending', 'deferred', 'approved'].includes(p.pending.state) &&
    p.pending.action.kind !== kind
  ) {
    const old = p.pending
    const list = (p.parked ??= [])
    check(list.length < 24, '当前暂存提案已满，请先从决策中心处理')
    const follow = old.needsSilk || p.tasks.some((j) => old.taskIds.includes(j.id) && j.role === 'silk')
    list.unshift({
      id: old.id,
      at: now(),
      scope: old.scope,
      source: old.source,
      action: old.action,
      baseline: finger(p.g),
      follow,
    })
    retire(p, '切换到另一项，已暂存。再次比较时需重新批准')
  } else retire(p, '已被新候选取代')
  p.pending = {
    id: id(),
    scope: scope(p),
    at: now(),
    state: 'pending',
    source,
    action,
    taskIds: jobs.map((j) => j.id),
  }
  return p.pending
}
export function recall(p, d) {
  const at = p.parked?.findIndex((v) => v.id === d.id) ?? -1
  check(at >= 0, '此候选已处理')
  const [record] = p.parked.splice(at, 1)
  if (d.discard) {
    p.decisions.unshift({
      source: record.source,
      choice: 'reject',
      at: now(),
      scope: scope(p),
      action: record.action,
      reason: clean(d.reason || '放弃暂存候选'),
    })
    return '已放弃暂存候选'
  }
  check(record.scope === scope(p), '对象范围已变化，请按当前版本重新派发')
  const a = record.action
  const next = preview(p, a.requested, a.kind, record.source)
  next.needsSilk = record.follow
  return '已依当前基线重新计算，未恢复旧批准'
}
export function decide(p, choice, reason) {
  const r = check(p.pending, '无待审提案')
  check(r.scope === scope(p) && ['pending', 'deferred', 'approved'].includes(r.state), '该决定已失效')
  reason = clean(reason || '工程师在本地确认', '理由', 320)
  const item = {
    id: r.id,
    at: now(),
    scope: r.scope,
    choice,
    reason,
    source: r.source,
    action: r.action,
    affected: r.taskIds,
  }
  if (choice === 'approve') {
    check(r.state !== 'approved', '该请求已经批准')
    check(!r.action.overlaps.length, '存在区域冲突，请调整后再批')
    if (r.action.kind === 'layout') gateFit(p, r.action.to)
    check(finger(inspectMove(p.g, r.action.requested, r.action.kind)) === finger(r.action), '输入已经变化')
    r.state = 'approved'
    r.reason = reason
    r.approval = sign(p, r)
    for (const j of p.tasks.filter((j) => r.taskIds.includes(j.id))) j.decision = r.id
  } else if (choice === 'defer') {
    r.state = 'deferred'
    r.approval = null
  } else if (choice === 'reject') {
    retire(p, reason, 'rejected')
  } else throw Error('未知决定')
  p.decisions.unshift(item)
  return reason
}
const constraints = (g) => finger([g.drawings, g.active, g.hard, g.fixed, g.frame, g.recommended])
function remember(p, reason, action) {
  p.undo ??= []
  p.undo.push({ g: structuredClone(p.g), at: now(), reason, action })
  if (p.undo.length > 20) p.undo.shift()
}
export function applyApproved(p, token) {
  const r = check(p.pending, '提案已被取代')
  check(
    r.state === 'approved' && r.approval === token && sign(p, r) === token,
    '审批与当前版本、动作或参数不匹配',
  )
  const a = inspectMove(p.g, r.action.requested, r.action.kind)
  check(!a.overlaps.length && finger(a) === finger(r.action), '候选已变化，请重新审查')
  if (a.kind === 'layout') gateFit(p, a.to)
  remember(p, r.reason, a)
  if (a.kind === 'silk') p.g.silk.x = a.to
  else
    check(
      p.g.parts.find((c) => c.ref === a.ref),
      '对象已变化',
    ).x = a.to
  r.state = 'applied'
  r.applied = now()
  const children = p.tasks.filter((j) => r.taskIds.includes(j.id))
  for (const t of children) {
    t.state = 'done'
    t.decision = r.id
  }
  const next = a.kind === 'layout' && (r.needsSilk || children.some((j) => j.role === 'silk'))
  retire(p, '已完成')
  if (next) preview(p, round(a.to + p.g.silk.delta), 'silk', '相对接口重新计算 · 需单独批准')
  const note = a.ref + ' · ' + a.from + ' → ' + a.to + ' mm · 本地工作副本'
  return {
    data: {
      scope: scope(p),
      token,
      action: a,
      geometry: p.g,
      verification: 'local-only',
      nativeDRC: 'unchecked',
    },
    note,
  }
}
export function takeover(p, d) {
  const g = check(p.g, '未绑定板卡')
  check(!g.readOnly, '导入板只读，请在嘉立创手工改动后重新导入')
  const x = round(number(d.x, '坐标')),
    why = clean(d.reason || '人工接管', '理由', 320)
  check(
    g.frame && (g.hard == null || Math.abs(g.hard - x) <= g.tolerance || d.acceptDrawing),
    '需先确认新开孔图纸才能改变硬约束',
  )
  check(!g.fixed || targetPart(p).x === x, '已固定。先主动解除固定')
  gateFit(p, x)
  const temp = { ...g, hard: null }
  const a = inspectMove(temp, x)
  check(!a.overlaps.length, '当前坐标与 ' + a.overlaps.join(' / ') + ' 冲突')
  const drawing = g.drawings.find((t) => t.name === d.drawing)
  if (d.acceptDrawing) check(drawing && drawing.x === x, '所选图纸与输入位置不一致')
  remember(p, why)
  retire(p, '人工接管 · ' + why)
  invalidate(p, 'geometry', '人工更新了位置')
  if (d.acceptDrawing) {
    g.hard = x
    g.active = drawing.name
  }
  targetPart(p).x = a.to
  g.fixed = d.fixed !== false
  p.undo.at(-1).after = constraints(g)
  p.decisions.unshift({
    at: now(),
    scope: scope(p),
    source: drawing?.name || '手动输入',
    reason: why,
    choice: g.fixed ? 'fixed' : 'manual',
    action: a,
  })
  preview(p, round(x + g.silk.delta), 'silk', '人工位置 + ' + g.silk.delta + ' mm · 原批准失效')
  return '保留 ' + g.ref + ' ' + x + ' mm，丝印需重新确认'
}
export function setConstraint(p, d) {
  const g = check(p.g, '无坐标信息')
  check(!g.readOnly, '导入板需人工处理')
  const x = round(number(d.x, '坐标', 0, g.width))
  check(!g.fixed || !d.hard || targetPart(p).x === x, '已有人工固定值，请先解除固定')
  if (d.confirmed && d.drawing) {
    const source = g.drawings.find((t) => t.name === d.drawing)
    check(source && source.x === x, '所选图纸的坐标与输入不符')
  }
  retire(p, '图纸或基准发生变化')
  invalidate(p, 'opening', '基准已变化')
  g.frame = d.confirmed ? 'front-left' : null
  if (d.confirmed) {
    g.hard = d.hard ? x : null
    g.recommended = x
  }
  g.active = d.confirmed ? clean(d.drawing || '手动基准') : null
  p.decisions.unshift({
    at: now(),
    scope: scope(p),
    choice: !d.confirmed ? 'basis' : d.hard ? 'hard' : 'preference',
    reason: '修改基准与约束',
    source: g.active || '基准未确认',
    action: { ref: g.ref, to: x },
  })
  return g.frame ? '已记录 ' + (d.hard ? '硬约束' : '偏好') : '图纸基准未确认，不接受写入'
}
export function undo(p) {
  const item = p.undo?.pop()
  check(item, '没有可撤回的本地操作')
  retire(p, '人工撤回')
  invalidate(p, 'geometry', '已撤回')
  // Restore only the approved property. A later drawing or hard constraint belongs to a different edit.
  const a = item.action
  if (a) {
    const obj = a.kind === 'silk' ? p.g.silk : p.g.parts.find((t) => t.ref === a.ref)
    check(obj && obj.x === a.to, '对象已变化，请按最新位置复核')
    if (a.kind === 'layout')
      check(
        !p.g.fixed && p.g.frame && (p.g.hard == null || Math.abs(p.g.hard - a.from) <= p.g.tolerance),
        '撤回将违反新约束，请先复核接口位置',
      )
    obj.x = a.from
  } else {
    check(
      (item.after || constraints(item.g)) === constraints(p.g),
      '基准或固定状态已变化，旧操作不能覆盖新图纸',
    )
    p.g = item.g
  }
  p.decisions.unshift({
    at: now(),
    scope: scope(p),
    choice: 'undo',
    source: item.at,
    reason: a ? '仅撤回 ' + a.ref + ' 的横坐标' : '撤回人工位置及其约束',
    action: a ? { ...a, from: a.to, to: a.from } : undefined,
  })
  return '已恢复工作副本，旧包和记录保留'
}
export function dispatch(p, data, queue, reviewSource = null) {
  const steps = [...new Set(data.steps)]
  check(steps.length > 0 && steps.length <= 7, '请选择任务')
  const x = steps.some((k) => ['layout', 'silk'].includes(k)) ? round(number(data.x, '开孔坐标')) : null
  const lot = steps.includes('procurement') ? number(data.lot, '批量', 1, 1000000) : null
  check(lot === null || Number.isSafeInteger(lot), '套数必须为整数')
  const focus = data.selection && p.g?.parts.find((c) => c.ref === data.selection)
  const ref = focus && p.parts.some((r) => r.ref === focus.ref) ? focus.ref : p.ref
  if (steps.includes('model'))
    check(
      !p.tasks.some((j) => j.role === 'model' && j.state === 'running'),
      '当前模型正在规划，请先暂停后再派发',
    )
  let modelParams
  if (steps.includes('model')) {
    check(steps.length === 1, '模型规划和执行需要分开确认')
    const model = planner(data.model)
    check(hasModel(model.id), '此模型尚未安装，可换模型或手动分工')
    modelParams = { model: model.id, targets: { layout: p.g?.ref || null, procurement: ref || null } }
    if (reviewSource) modelParams.prior = reviewSource
  }
  const tasks = steps.map((role) =>
    job(p, role, data.goal, modelParams || { x, lot, ref, selection: focus?.ref || null }, data.budget),
  )
  const related = tasks.filter((j) => ['layout', 'silk'].includes(j.role))
  if (related.length) {
    if (steps.includes('layout')) preview(p, x, 'layout', data.goal, related)
    else {
      check(targetPart(p).x === x, '仅丝印任务需使用当前接口坐标')
      preview(p, round(x + p.g.silk.delta), 'silk', data.goal, related)
    }
  }
  for (const j of tasks) queue.push(begin(p, j))
  return tasks
}
