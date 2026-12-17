import {attention,rowKey} from './agents/attention.mjs'
import{measureReport}from'./measurements.mjs'
// Derived, read-only engineering queue. A follow-up never grants approval or modifies a project.
import { check, clean, netDiff } from '../core/sources.mjs'
import { reportFit } from '../core/fit.mjs'
import { finger, now } from './store.mjs'
import { benchStatuses, roles } from './project.mjs'
import { mountView } from './mount.mjs'
import { reviewState } from './reviews.mjs'

const cache = new WeakMap()
const localDay = (time = Date.now()) => new Date(time + 28800000).toISOString().slice(0, 10)
const clip = (s, max = 132) =>
  String(s ?? '').length > max ? String(s).slice(0, max) + '…' : String(s ?? '')
const kinds = { mechanical: '结构', procurement: '采购', pin: '接口', option: '装配' }
const levels = ['stop', 'todo', 'later']
const compact = (a) => [...new Set(a.filter(Boolean).map((t) => clip(t)))]
const stamp = (id, kind, basis) => finger([id, kind, basis])
const identity = (p) => ({
  project: p.id,
  seq: p.seq,
  name: p.name,
  board: p.slot || p.board,
  rev: p.rev,
  variant: p.variant,
})
const route = (page, extra = {}) => ({ page, ...extra })

function unresolvedSamples(p, add) {
  if(p.measurements?.length)for(const s of measureReport(p).retests){
    if(!s.pending.length)continue
    const {before}=s.pending[0]
    const demo=s.pending.every(t=>t.before.exercise)
    add('sample',['recording',s.sample,s.epoch,s.part,s.build,s.pending.map(t=>[t.before.id,t.before.hash])],{
      tier:demo?2:1,rank:2,label:demo?'练习待补测':'波形待复测',
      title:clip(s.sample,42)+' · '+clip(before.point,22)+' 的测量条件已变化',
      detail:s.pending.length+' 组原件未找到相同条件的本轮复测',
      source:clip(before.device)+' / '+clip(before.channel)+' · '+before.hash.slice(0,10),
      facts:[['板号',clip(s.sample)],['当前实装',clip(s.part)+' · '+clip(s.build)],['旧条件',clip(before.condition||'未记录')],['变更',s.changed.join('、')||'工程更新']],
      impact:s.pending.slice(0,5).map(t=>clip(t.before.signal+' / '+t.before.point+' · '+t.reason)),
      next:s.guidance,keep:demo?'练习仅用于核对流程，不作为实物验收。':'复测记录需人工判读，已采集不代表验证通过。',
      action:'核对 '+clip(s.sample,24)+' 的复测范围',target:route('bench',{sample:s.sample})
    })
  }
  if (!p.logs.length) return
  for (const { sample: s, alerts, outstanding } of benchStatuses(p)) {
    const sid = s.id
    if (alerts.length) {
      const head = alerts[0]
      add('interpret', [sid, s.epoch, alerts.map((r) => [r.id, r.hash, r.checks?.length])], {
        tier: 1,
        rank: 1,
        label: '结果待判读',
        title: clip(sid, 40) + ' · ' + clip(head.result, 20) + ' 等待判读',
        detail: alerts.length + ' 条本轮记录需要人工查看',
        source: clip(head.file, 72) + ' 第 ' + head.line + ' 行 · ' + head.hash.slice(0, 10),
        facts: [
          ['板号', clip(sid)],
          ['当前实装', clip(s.part) + ' · ' + clip(s.build)],
          ['原始结果', clip(head.result)],
          ['条件', clip(head.condition)],
        ],
        impact: alerts
          .slice(0, 4)
          .map((r) => compact([r.point, r.channel, r.result, r.condition, r.unit]).join(' · ')),
        next: '回到原始记录逐行判读，写明依据。NACK 的含义取决于通信阶段，请核对上下文。',
        keep: '匹配条件、标为已阅或随后出现 ACK 都不会替代原结果，也不代表验证通过。',
        action: '判读 ' + clip(sid, 24) + ' 的记录',
        target: route('bench', { sample: sid, log: head.id }),
      })
    }
    if (!outstanding.length) continue
    const first = outstanding[0],
      change = s.changes.at(-1)
    add('sample', [sid, s.epoch, s.part, s.build, outstanding.map((r) => [r.id, r.hash])], {
      tier: 1,
      rank: 2,
      label: '待复测',
      title: clip(s.id, 46) + ' · ' + clip(s.ref, 24) + ' 变更后需复测',
      detail: outstanding.length + ' 组原条件还缺本轮记录',
      source: clip(first.file, 72) + ' 第 ' + first.line + ' 行 · ' + first.hash.slice(0, 10),
      facts: [
        ['板号', clip(s.id)],
        ['原记录', clip(first.part) + ' · ' + clip(first.build)],
        ['当前实装', clip(s.part) + ' · ' + clip(s.build)],
        ['变更说明', clip(change?.note || '检查实装历史')],
      ],
      impact: outstanding
        .slice(0, 4)
        .map((r) => compact([r.point, r.channel, r.condition, r.unit]).join(' · ') || '条件待核对'),
      next: '在同一板号下补测相同测试点、通道、条件与单位，检查实装和固件。已有记录只表示条件相符。',
      keep: '其他样机按各自的实装历史判断，不借用它们的结论。',
      action: '查看样机 ' + clip(s.id, 24),
      target: route('bench', { sample: sid }),
    })
  }
}
function assembly(p, add) {
  const hasSet = !!(p.files.bom && p.files.placement && p.files.manufacture)
  if (!hasSet && !p.trials?.length) return
  const m = mountView(p)
  if (hasSet && m.blocked.length) {
    const refs = new Set(p.bom.map((t) => t.ref))
    const missing = p.xy
      .filter((t) => !refs.has(t.ref))
      .map((t) => t.ref)
      .filter(Boolean)
    const head = missing.length ? clip(missing[0], 35) + ' 在坐标中，BOM 缺项' : '装配资料无法对齐'
    const b = p.bom.length,
      x = p.xy.length
    add('mount', m.base, {
      tier: 0,
      rank: 1,
      label: '挡住交付',
      title: head,
      detail: '全装 BOM ' + b + ' 件 · 贴装坐标 ' + x + ' 件',
      source:
        clip(p.files.bom.name, 36) + ' / ' + clip(p.files.placement.name, 36) + ' · ' + m.base.slice(0, 10),
      facts: [
        ['BOM', b + ' 个位号'],
        ['贴装坐标', x + ' 个位号'],
        ['差异项', String(m.blocked.length) + ' 项已列出'],
      ],
      impact: m.blocked.slice(0, 5),
      next: '回到装配基线，对照原表和规则报告。若有不装件，从一致的全装基线单独选择。',
      keep: '原件与已冻结的历史包保留。当前资料不能生成新装配复核包。',
      action: '核对装配基线',
      target: route('release', { dialog: 'mount', tab: 'new' }),
    })
  }
  for (const lot of m.lots.filter((t) => t.status === 'pending')) {
    add('lot', [lot.id, lot.hash, lot.obsolete], {
      tier: lot.obsolete ? 0 : 1,
      rank: lot.obsolete ? 2 : 0,
      label: lot.obsolete ? '旧批待退' : '待审文件',
      title: clip(lot.batch, 40) + (lot.obsolete ? ' · 基线已变化' : ' · 核对装配文件'),
      detail: clip(lot.variant, 44) + ' · ' + lot.qty + ' 套 · ' + lot.items + ' 个已装件',
      source: '冻结包 ' + lot.hash.slice(0, 10) + ' · 基线 ' + lot.base.slice(0, 10),
      facts: [
        ['装配批次', clip(lot.batch)],
        ['不装件', clip(lot.omitted.join('、') || '无')],
        ['每板装配', lot.items + ' 个位号'],
      ],
      impact: lot.obsolete ? ['新输入与冻结包不同，旧包已不能采纳。'] : lot.issues.slice(0, 4),
      next: lot.obsolete
        ? '核对旧批，注明理由退回。新建独立批次再审。'
        : '核对两表、方向和缺项，保留意见并选择文件已审或退回。',
      keep: '文件复核不授权生产或下单，历史包独立保存。',
      action: '查看批次记录',
      target: route('release', { dialog: 'mount', tab: 'lots', lot: lot.id }),
    })
  }
}
function geometry(p, add) {
  const g = p.g
  if (p.rebind?.ref) {
    add('binding', [p.rebind.ref, finger(p.rebind)], {
      tier: 0,
      rank: 3,
      label: '待重绑',
      title: clip(p.rebind.ref, 32) + ' 对应哪个新版器件',
      detail: '新版对象不唯一 · 先核对对应关系',
      source: '新版导入 · ' + clip(p.files.geometry?.name || '原始工程'),
      facts: [
        ['原位号', clip(p.rebind.ref)],
        ['版本', clip(p.rev)],
      ],
      impact: ['未明确对应关系前，不能沿用旧版定位。'],
      next: '查看身份、封装和网络，指定真实的新版对象。证据不足时取消导入。',
      keep: '原板未改，不能凭名称相同自动合并。',
      action: '核对新版器件',
      target: route('tools'),
    })
  }
  if (g?.ref && !g.readOnly && !g.frame) {
    add('basis', [g.ref, g.drawings, p.files.drawings?.hash], {
      tier: 0,
      rank: 3,
      label: '缺基准',
      title: '图纸基准未确认 · ' + g.ref,
      detail: '图纸原点或开孔待核对',
      source: clip(p.files.drawings?.name || '外部尺寸资料'),
      facts: [
        ['接口', g.ref],
        ['图纸数量', String(g.drawings?.length || 0)],
      ],
      impact: ['布局与跟随丝印暂停，未确定基准前不能写入。'],
      next: '在板图查看开孔基准与约束。核对坐标原点、方向及偏移后再决定。',
      keep: '不依赖图纸的采购可继续。',
      action: '核对开孔基准',
      target: route('board', { selected: g.ref }),
    })
  }
  const r = p.pending
  if (r?.action && g) {
    const a = r.action
    const fit = a.kind === 'layout' ? reportFit(p, a.to) : null
    const clashes = compact([
      ...(a.overlaps || []).map((ref) => '与 ' + ref + ' 冲突'),
      fit?.blocked && fit.reason,
    ])
    const jobs = p.tasks.filter((t) => r.taskIds.includes(t.id))
    const independent = p.tasks.filter(
      (t) => !r.taskIds.includes(t.id) && t.state === 'done' && t.role === 'procurement',
    )
    const blocked = clashes.length > 0 || r.state === 'quarantined'
    const label = blocked
      ? r.state === 'quarantined'
        ? '已隔离'
        : '有冲突'
      : { approved: '待应用', deferred: '已延后', pending: '待决定' }[r.state] || '待核对'
    const action = { layout: '接口位置', silk: '丝印位置', key: '按键位置' }[a.kind] || '位置'
    const issues = compact([
      ...clashes,
      a.warning,
      fit?.state === 'unknown' && '缺少三维资料，插拔空间未验证',
    ])
    const basis = [r.id, r.epoch, a, p.files.envelope?.hash, g.frame, g.fixed, g.hard]
    add('geometry', basis, {
      tier: blocked ? 0 : r.state === 'deferred' ? 2 : 1,
      rank: blocked ? 4 : 3,
      label,
      title: a.ref + ' · ' + action + ' ' + a.from + ' → ' + a.to + ' mm',
      detail: jobs.length ? jobs.length + ' 项任务共用这次决定' : '工程师预览 · 原图未改',
      source: clip(r.source),
      facts: [
        ['器件或文字', a.ref],
        ['板内 X', a.from + ' → ' + a.to + ' mm'],
        ['给定目标', a.requested + ' mm'],
        ['受影响任务', compact(jobs.map((t) => roles[t.role])).join('、') || '手工操作'],
      ],
      impact: issues.length ? issues : ['仍需在板图上核对候选范围和布线条件。'],
      next: blocked
        ? '先核对冲突或隔离原因，调整后重新预览。'
        : r.state === 'approved'
          ? '批准尚未应用。核对副本再执行，也可以退回。'
          : '查看板图和依据。可同意、退回、延后或自己调整。',
      keep: independent.length
        ? '采购结果可继续使用。布局决定不会替你改料。'
        : '独立任务可继续。批准只对这一处变更有效。',
      taskCount: jobs.length,
      geometryKind: a.kind,
      decisionState: r.state,
      action: '在板图查看 ' + a.ref,
      target: route('board', { selected: a.kind === 'silk' ? g.ref : a.ref }),
    })
  }
  for (const v of p.parked || []) {
    add('parked', [v.id, v.baseline], {
      tier: 2,
      rank: 5,
      label: '已暂存',
      title: v.action.ref + ' · 暂存位置 ' + v.action.requested + ' mm',
      detail: '需按当前基准重新比较',
      source: clip(v.source),
      facts: [['原目标', v.action.requested + ' mm']],
      impact: ['恢复后重新计算，不沿用旧批准。'],
      next: '在本版暂存提案中恢复并比较，或放弃这条候选。',
      keep: '在明确恢复前，不改变目前的工作副本。',
      action: '查看暂存提案',
      target: route('decisions', { parked: v.id }),
    })
  }
}
function projectRows(p) {
  const out = []
  const add = (kind, basis, row) => out.push({ ...identity(p), id: stamp(p.id, kind, basis), kind, ...row })
  geometry(p, add)
  if (p.index?.enet && p.sch.length) {
    const diff = netDiff(p.sch, p.pcb, p.board)
    if (diff?.length) {
      const row = diff[0],
        net = clip(row.name || row.renamed || '未知网络', 64)
      add('sourceDiff', [p.index.enet, p.index.geometry, diff], {
        tier: 0,
        rank: 3,
        label: '两侧不符',
        title: net + ' · 图板端点需核对',
        detail: diff.length + ' 项差异 · 同板器件已定位',
        source: clip(p.files.sch.name) + ' / ' + clip(p.index.pcbName),
        facts: [
          ['首项网络', net],
          ['差异项', String(diff.length)],
          ['图纸', p.index.pages.length + ' 页'],
        ],
        impact: diff
          .slice(0, 4)
          .map((v) =>
            clip(
              v.name +
                (v.renamed
                  ? ' → ' + v.renamed
                  : ' · 原理图独有 ' + v.removed.length + '，板图独有 ' + v.added.length),
            ),
          ),
        next: '查看原始网表和测试点，核对改名、引脚或换版。需要时重新导出原理图网表。',
        keep: '不更改原件。先核对本次导出时间和图页范围。',
        action: '对照两侧网络',
        target: route('signals', { signal: row.name || row.renamed }),
      })
    }
  }
  assembly(p, add)
  unresolvedSamples(p, add)
  return out
}

function cached(db, project) {
  let map = cache.get(db)
  if (!map) {
    map = new Map()
    cache.set(db, map)
  }
  let record = map.get(project.id)
  if (record?.seq !== project.seq) {
    record = { seq: project.seq, rows: projectRows(db.read(project.id)) }
    map.set(project.id, record)
  }
  return record.rows
}
const levelOf = (r, day) => (r.tier === 0 ? 0 : r.follow?.due && r.follow.due <= day ? 1 : r.tier)
export function orderRows(rows, day) {
  for (const t of rows) {
    t.level = levels[levelOf(t, day)]
    t.due = t.follow?.due ? (t.follow.due < day ? 'late' : t.follow.due === day ? 'today' : 'next') : null
  }
  // No hidden score. Blocked delivery or reconciliation stays ahead of dates and soft suggestions.
  const compare = (a, b) => (a === b ? 0 : a < b ? -1 : 1)
  return rows.sort((a, b) => {
    const base = levels.indexOf(a.level) - levels.indexOf(b.level)
    if (base) return base
    if (a.level === 'stop' && a.rank !== b.rank) return a.rank - b.rank
    const date = (r) => r.follow?.due || '9999-12-31'
    return (
      compare(date(a), date(b)) ||
      a.rank - b.rank ||
      b.tickets.length - a.tickets.length ||
      (b.taskCount || 0) - (a.taskCount || 0) ||
      compare(a.name, b.name) ||
      compare(a.board, b.board) ||
      compare(a.id, b.id)
    )
  })
}
export function agenda(db, projects, team) {
  const day = localDay()
  const rows = []
  const byProject = new Map()
  const pending=attention(db,projects)
  for (const q of projects) {
    const project = { ...q, records: cached(db, q).map((item) => ({ ...item, tickets: [] })) }
    for(const {basis,revision,...record} of pending.get(q.id)||[]){
      project.records.push({...identity(q),...record,id:rowKey(q.id,record.kind,basis),tickets:[],decisionState:revision})
    }
    // File reviews use their own append-only chain. Do not cache them by
    // project sequence, because reviewing a ZIP does not edit the project.
    for (const batch of db.option('pilot-reviews:' + q.id, [])) {
      if (batch.status !== 'pending' || batch.project !== q.id) continue
      const a = batch.plan
      const stale = a.seq !== q.seq
      project.records.push({
        ...identity(q),
        id: stamp(q.id, 'pilot', [batch.id, batch.head]),
        kind: 'pilot', tier: 1, rank: 2, label: stale ? '批次已更版' : '试产文件',
        title: a.batch + ' · ' + clip(a.name, 36) + (stale ? ' 待退回' : ' 待复核'),
        detail: a.qty + ' 块计划 · 每板 ' + a.fitted + ' 件 · ' + a.target,
        source: '装配 ' + a.assemblyHash.slice(0,10) + ' / 固件 ' + a.firmwareHash.slice(0,10),
        facts: [['试产批号',a.batch],['版本',a.revision],['不装',a.dnp.join('、')||'无'],['审批依据',clip(batch.history[0].reason)]],
        impact: [clip(a.pinMap),'实装 '+a.fitted+' 件，另核对钢网、方向与人工工艺。'],
        next: stale ? '退回后从新版装配与固件重新核对。' : '核对批次依据、装配范围和同版固件，独立批准或退回。',
        keep: '仅批准文件。没有投产、下单或实测记录。',
        action: '核对批次 ' + a.batch,
        target: route('release',{pilot:batch.id,assembly:a.job}),tickets:[],
      })
    }
    const native = db.option('native:' + q.id)
    if (native?.state === 'isolated') {
      project.records.push({
        ...identity(q),
        id: stamp(q.id, 'isolated', native.id),
        kind: 'isolated',
        tier: 0,
        rank: 0,
        label: '写入待核',
        title: '核对中断的嘉立创副本',
        detail: clip(native.message),
        facts: [
          ['作业号', native.id.slice(0, 10)],
          ['记录时版本', String(native.seq)],
        ],
        source: '隔离记录 · ' + native.id.slice(0, 10),
        impact: ['在核对前，不能再次生成此版的副本。'],
        next: '核实实际保存状态和文件，再到生产交付确认已核对。不要重放旧动作。',
        keep: '工作台没有自动重发写入。',
        action: '查看隔离记录',
        target: route('release'),
        tickets: [],
      })
    }
    rows.push(...project.records)
    byProject.set(q.id, project)
  }
  for (const t of team.attention) {
    const q = byProject.get(t.project)
    if (!q) continue
    const link =
      t.kind === 'mechanical' &&
      q.records.find(
        (item) =>
          item.kind === 'geometry' &&
          item.geometryKind === 'layout' &&
          ['pending', 'deferred'].includes(item.decisionState),
      )
    if (link) {
      link.tickets.push(t.ticket)
      if (link.tier === 2) link.tier = 1
      continue
    }
    rows.push({
      ...identity(q),
      id: stamp(q.id, 'reply', t.ticket),
      kind: 'reply',
      tier: 1,
      rank: 1,
      tickets: [t.ticket],
      label: '收到建议',
      title: (kinds[t.kind] || '工程') + '会审 · 收到建议',
      detail: '采纳前核对来源、范围和理由',
      source: '会审单 ' + t.ticket.slice(0, 10),
      facts: [['职责', kinds[t.kind] || '人工核对']],
      impact: ['已有回复，采纳由负责人决定。'],
      next: '打开会审单，核对双方意见和现有基线。',
      keep: '会审回复不自动写入板图。',
      action: '核对会审回复',
      target: route('decisions', { dialog: 'team', tab: 'send', ticket: t.ticket }),
    })
  }
  for (const row of rows) {
    const record = db.option('follow:' + row.id, null)
    row.follow = record?.current || null
    row.version = finger([row.id, row.seq, row.tickets, row.decisionState, record?.version ?? 0])
  }
  orderRows(rows, day)
  return {
    day,
    rows,
    total: rows.length + team.pending,
    counts: Object.fromEntries(levels.map((k) => [k, rows.filter((t) => t.level === k).length])),
  }
}
function validDate(input) {
  if (input === '') return ''
  check(
    typeof input === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(input),
    '日期应为 2000 至 2099 年的日历日期',
  )
  const time = Date.parse(input + 'T00:00:00Z')
  check(Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === input, '不是有效的日历日期')
  return input
}
function target(db, source, seq, d) {
  check(db.read(source).seq === seq, '页面基线已变化，请刷新')
  const list = agenda(db, db.list(), reviewState(db, db.read(source)))
  const t = list.rows.find((r) => r.id === d.id)
  check(t && t.version === d.version, '待办已变化，请刷新后重新核对')
  return t
}
export function followAgenda(db, source, seq, cmd, d) {
  return db.transaction(() => {
    const t = target(db, source, seq, d)
    if (cmd === 'agendaNote') {
      check(
        Object.keys(d).every((k) => ['id', 'version', 'owner', 'due', 'note', 'clear'].includes(k)),
        '跟进记录不能带审批或其他操作',
      )
      const key = 'follow:' + t.id
      const prior = db.option(key, { version: 0, current: null })
      let current = null
      if (d.clear === true) {
        check(prior.current && !d.owner && !d.note && !d.due, '请确认要清除的跟进记录')
      } else {
        const owner = clean(d.owner, '跟进人', 40)
        const due = validDate(d.due)
        const note = d.note === '' ? '' : clean(d.note, '跟进说明', 160)
        current = { owner, due, note, at: now() }
      }
      const next = { version: prior.version + 1, current }
      db.set(key, next)
      db.audit(
        t.project,
        'follow',
        clip(t.title, 65) +
          ' · ' +
          (current ? '本机跟进 ' + current.owner + (current.due ? ' · ' + current.due : '') : '清除跟进') +
          ' · ' +
          t.id.slice(0, 10),
        db.put(
          Buffer.from(JSON.stringify({ item: t.id, title: t.title, prior: prior.current, after: current })),
        ),
      )
      return source
    }
    check(
      cmd === 'agendaOpen' && Object.keys(d).every((k) => ['id', 'version', 'reply'].includes(k)),
      '只允许打开当前目标',
    )
    if (d.reply === true) check(t.tickets.length, '没有待复核的会审单')
    const where =
      d.reply === true
        ? route('decisions', { dialog: 'team', tab: 'send', ticket: t.tickets[0] })
        : t.target
    const p = db.read(t.project),
      old = db.option('nav:' + t.project, {})
    const nav = {
      page: where.page,
      selected: where.selected || old.selected || p.g?.ref || '',
      signal: where.signal || old.signal || '',
    }
    if (where.conflict) nav.conflict = where.conflict
    if (where.work) nav.work = where.work
    if (where.sample) nav.sample = where.sample
    if (where.log) nav.log = where.log
    if (where.pilot) {nav.pilot=where.pilot;nav.assembly=where.assembly}
    db.set('current', t.project)
    db.set('nav:' + t.project, nav)
    return t.project
  })
}
