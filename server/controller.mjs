import{saveCondition,electrical}from'./mlcc.mjs'
import{orderReport}from'./order.mjs'
import{fromDraft}from'./design.mjs'
import{endurance}from'../core/endurance.mjs'
import {newQwiic}from'./qwiic.mjs'
import {preserveParent}from'./agents/question.mjs'
import { fixture } from './project.mjs'
import { commitArchiveProject } from './intake.mjs'
import { sourceReport } from './source-map.mjs'
import { agenda, followAgenda } from './agenda.mjs'
import { reportFit } from '../core/fit.mjs'
import { useInterface } from './interface.mjs'
import { normalizeBudget, assessModule, shareModule } from '../core/budget.mjs'
import { Store, now, id, finger } from './store.mjs'
import { createMount, mountView, prepareMount, signMount, trialHistory } from './mount.mjs'
import { probeView, bindProbe, packFirmware } from './probe.mjs'
import {
  measurementState,
  measureReport,
  capturePackage,
  addMeasurement,
  retireMeasurement,
  exampleMeasurement,
} from './measurements.mjs'
import {
  makeProject,
  labels,
  roles,
  handoff,
  scope,
  importSource,
  logState,
  explicitResult,
  benchSummary,
  checkPlan,
  requirementKey,
  needsBudgetReview,
} from './project.mjs'
import { Scheduler, begin, compute, finish, invalidate, checkModel } from './tasks.mjs'
import {
  targetPart,
  dispatch,
  preview,
  decide,
  recall,
  retire,
  applyApproved,
  takeover,
  undo,
  setConstraint,
} from './changes.mjs'
import { review, freeze, verifyZip, stale, exportDraft, compareFiles, rulesDelta } from './release.mjs'
import {
  quoteForSets,
  patchText,
  trace,
  netDiff,
  requirements,
  clean,
  check,
  number,
  int,
} from '../core/sources.mjs'
import { packet, recover } from './handoff.mjs'
import { exportFlow, replayFlow, flowReceipt, replaySummary } from './workflow.mjs'
import { hasModel, planner, availablePlanners } from './model.mjs'
import { treeDiff, resolveFinding, withdrawFinding } from './findings.mjs'
import { NativeJobs } from './native-jobs.mjs'
import { SelectionLink } from './selection.mjs'
import { proposeBinding, confirmBinding } from './rebind.mjs'
import { replanAction, replanView, replanRecords } from './replan.mjs'
import { cliPath, sha } from './eda.mjs'
import { detour } from '../core/detour.mjs'
import { reviewState, supersedeBranch } from './reviews.mjs'
import { viewHarness, harnessAction, harnessFile } from './harness.mjs'
const intro = '按 C2 开孔定位接口，丝印跟随，核算整批缺料'
const summary = (p, scope) => p.tasks.filter((t) => t.role === scope).at(0)
const setLot = (p, data) => {
  const old=new Set(p.omitted||[])
  if(p.dnp&&p.ref)old.add(p.ref)
  p.ref = clean(data.ref || p.ref)
  check(
    p.parts.some((r) => r.ref === p.ref),
    '报价中不存在该位号',
  )
  p.lot = int(data.lot, '批量', 1, 1e6)
  p.dnp = data.dnp===undefined?old.has(p.ref):!!data.dnp
  if(p.dnp)old.add(p.ref);else old.delete(p.ref)
  p.omitted=[...old].sort()
  p.candidate = data.candidate || null
  check(
    !p.candidate || p.parts.some((r) => r.ref === p.ref && p.candidate === r.part),
    '物料候选不在当前报价表',
  )
  invalidate(p, 'lot', '采购参数已变化')
  return '更新 ' + p.ref + ' · ' + p.lot + ' 套，板框不受影响'
}
const viewable = (p, hash) =>
  [
    ...Object.values(p.files),
    ...p.archive,
    ...p.releases,
    ...p.copies,
    ...p.logs,
    ...(p.trials || []),
    ...(p.measurements || []),
    p.native,
  ].some((f) => f && f.hash === hash)
function assemblyChange(p, reason, source) {
  const pending = p.pending
  if (pending?.action.kind === 'layout') {
    pending.epoch = id()
    if (pending.state === 'approved') {
      pending.state = 'pending'
      delete pending.approval
      for (const task of p.tasks.filter((t) => pending.taskIds.includes(t.id))) delete task.decision
    }
  }
  const item = { source, choice: p.envelope ? 'fit' : 'retireFit', scope: scope(p), at: now(), reason }
  p.decisions.unshift(item)
  ;(p.fitLog ??= []).unshift(item)
}
export class Controller {
  constructor(root, seed = true, open) {
    this.db = new Store(root,open)
    this.links = new SelectionLink(this.db)
    this.nativeJobs = new NativeJobs(this.db)
    this.pool = new Scheduler(this.db)
    if (seed && !this.db.list().length)
      this.create({ name: '便携记录仪', rev: 'B', kit: 'K1', prepare: true })
  }
  create(data, parent) {
    const s = this.db
    const value = makeProject(s, data)
    value.family = parent?.family || parent?.id || value.id
    if (parent) {
      value.slot = clean(data.slot, '子板名称', 64)
      check(
        !s.list().some((row) => row.family === value.family && (row.slot || row.board) === value.slot),
        '项目已有该板位，请选择其他名称或分出版本',
      )
    }
    if (data.prepare && value.g) {
      const records = []
      dispatch(
        value,
        {
          goal: intro,
          steps: ['layout', 'silk', 'procurement', 'signal'],
          x: value.g.recommended,
          lot: value.lot,
        },
        records,
      )
      for (const rec of records) finish(value, rec, compute(rec.input))
    }
    s.transaction(() => {
      s.save(value, 'create', value.kit ? '从练习板新建 · ' + value.kit : '新建本地工程')
      s.set('current', value.id)
    })
    return value
  }
  state(key) {
    const db = this.db,
      p = db.read(key || db.option('current')),
      nav = db.option('nav:' + p.id, {
        page: p.g ? 'board' : 'plan',
        selected: p.g?.ref || '',
        signal: trace(p)[0]?.name || '',
      })
    const projects = db.list(),
      team = reviewState(db, p)
    return {
      p,
      nav,
      agenda: agenda(db, projects, team),
      replan: replanView(p),
      replanHistory: replanRecords(p),
      nativeJob: this.nativeJobs.get(p.id),
      selection: this.links.show(p.id),
      entry: db.option('entry', 'resume'),
      projects,
      team,
      harness: viewHarness(db, p),
      events: db.events(p.id),
      available: { eda: !!cliPath(), model: hasModel() || hasModel('phi'), cloud: false },
      planners: availablePlanners(),
      replays: (p.replays || []).map((t) => replaySummary(p, t)),
      labels,
      roles,
      analysis: {
        fit: reportFit(p),
        probe: probeView(p),
        mount: mountView(p),
        readings: (p.measurements || []).map((m) => measurementState(p, m)),
        proposedFit: p.pending?.action.kind === 'layout' ? reportFit(p, p.pending.action.to) : null,
        budgetNeedsReview: needsBudgetReview(p),
        energy: checkPlan(p.plan),
        endurance: endurance(p,p.plan.budget,needsBudgetReview(p)),
        trace: trace(p),
        diff: netDiff(p.sch, p.pcb, p.board),
        prices: quoteForSets(p),
        procurement: orderReport(p),
        electrical:electrical(p),
        review: review(p),
        obsolete: p.releases.map((r) => stale(p, r)),
        ruleChanges: rulesDelta(p.priorRules, p.rules),
        bench: benchSummary(p),
        flagged: p.logs.filter((r) => r.linked && explicitResult(r)).map((r) => r.id),
        logs: p.logs.map((l) =>
          logState(
            p.samples.find((s) => s.id === l.sample),
            l,
          ),
        ),
        nativeReady: p.native?.finger === finger(p.g),
      },
      library: db.option('library', []),
      comparison: treeDiff(db, p),
    }
  }
  action(key, seq, cmd, d = {}) {
    const db = this.db,
      queue = [],
      stop = []
    if (cmd === 'agendaOpen' || cmd === 'agendaNote') return followAgenda(db, key, seq, cmd, d)
    if (['native', 'stopNative', 'ackNative'].includes(cmd)) return this.nativeJobs.handle(key, seq, cmd, d)
    if (cmd === 'entry') {
      check(['resume', 'review'].includes(d.value), '未知启动偏好')
      db.read(key)
      db.set('entry', d.value)
      return key
    }
    if (cmd === 'harness') {
      db.transaction(() => {
        const p = db.read(key)
        check(p.seq === seq, '工程已变化，请刷新')
        harnessAction(db, p, d)
      })
      return key
    }
    if (cmd === 'commitArchive') return commitArchiveProject(db, key, seq, d)
    if(cmd==='create'&&d.kit==='DRAFT')return fromDraft(db,key,seq,d)
    if(cmd==='create'&&d.kit==='QWIIC')return newQwiic(db,key,seq,d)
    if (cmd === 'create') return this.create(d).id
    if (cmd === 'mountDemo') return createMount(db, key, seq, d)
    if (cmd === 'module') return useInterface(db, key, seq, d)
    if (cmd === 'addBoard') {
      const parent = db.read(key)
      check(parent.seq === seq, '基线已经变化')
      return this.create({ ...d, name: parent.name, rev: parent.rev, variant: parent.variant }, parent).id
    }
    if (cmd === 'switch' || cmd === 'navigate') {
      db.read(key)
      db.set('current', key)
      if (cmd === 'navigate')
        db.set('nav:' + key, {
          page: clean(d.page),
          selected: String(d.selected || '').slice(0, 100),
          signal: String(d.signal || '').slice(0, 100),
          ...(d.page === 'decisions' && d.localQueue === true ? { localQueue: true } : {}),
        })
      return key
    }
    if (cmd === 'bind') return confirmBinding(db, key, seq, d)
    if (cmd === 'fork') {
      const src = db.read(key)
      check(seq === src.seq, '旧工程已变化')
      const p = structuredClone(src)
      Object.assign(p, {
        id: id(),
        seq: 0,
        parent: key,
        parentSnapshot: preserveParent(db,src),
        created: now(),
        name: clean(d.name || p.name),
        rev: clean(d.rev, '版本'),
        variant: clean(d.variant || p.variant),
        pending: null,
        parked: [],
        rebind: null,
        mapping: null,
        history: [],
        copies: [],
        tasks: [],
        decisions: [],
        samples: [],
        logs: [],
        requests: [],
        undo: [],
        releases: [],
        notes: [],
        native: null,
      })
      if (p.plan.budget) {
        p.budgetBasis = null
        p.templateUses = []
        for (const o of p.plan.budget.options) for (const m of o.loads) m.authorized = false
      }
      p.family = src.family || src.id
      // Retain only a read-only drawing reference for same-board branches, never an approval, release or writable engineering source.
      const origin=src.index||src.viewerBase
      p.viewerBase=origin&&src.variant===p.variant&&src.board===origin.board&&src.g?.doc===origin.doc&&src.files.geometry?.hash===origin.geometry&&
        (src.files.source?.hash===origin.source||src.viewerBase===origin)?{...structuredClone(origin),inherited:true,verifiedElectrical:false}:null
      delete p.index
      p.sourceSeq = src.seq
      p.parentInputs = structuredClone(src.files)
      p.findings = []
      p.files = { ...src.files }
      for (const file of [
        'placement',
        'envelope',
        'drc',
        'log',
        'binary',
        'manufacture',
        'source',
        'reproduction',
        'confirmation',
      ])
        if (p.files[file]) {
          p.archive.push({ ...p.files[file], kind: file })
          delete p.files[file]
        }
      p.block = null
      p.envelope = null
      p.fitLog = []
      p.trials = []
      p.replays = []
      delete p.replanning
      delete p.replans
      p.manufacturingDemo = null
      p.probe = null
      p.measurements = []
      p.rules = null
      p.xy = []
      p.fab = null
      p.ruleInput = null
      p.fw.target = ''
      if (p.g) {
        p.g.fixed = false
        p.g.hard = null
        p.g.active = null
      }
      db.transaction(() => {
        if (d.replaceReviews === true && src.rev !== p.rev) supersedeBranch(db, src, p)
        db.save(p, 'branch', '从 ' + scope(src) + ' #' + seq + ' 分出，证据需复核')
        db.set('current', p.id)
      })
      return p.id
    }
    if (cmd === 'apply') {
      check(!Object.keys(d).some((k) => k !== 'token'), '执行时不接受修改动作')
      db.publish(key, seq, d.token, (p) => applyApproved(p, d.token))
      return key
    }
    if (cmd === 'agent') {
      const p = db.read(key),
        j = check(
          p.tasks.find((j) => j.id === d.task),
          '未授权的任务',
        )
      if (d.op === 'summary') return { role: j.role, run: j.run, state: j.state, result: j.result }
      db.audit(key, 'denied', '只读任务请求被拒绝 · 未记录请求正文')
      throw Error('只读任务没有写入、外传或目录权限')
    }
    db.update(key, seq, cmd, (p) => {
      switch (cmd) {
        case 'preview': {
          const r = preview(
            p,
            number(d.x, '目标坐标'),
            ['key', 'silk'].includes(d.kind) ? d.kind : 'layout',
            clean(d.source || '手动候选'),
          )
          if (d.follow===true && r.action.kind==='layout') r.needsSilk=true
          return '预览 ' + r.action.ref + ' → ' + r.action.to + ' mm'
        }
        case 'recall':
          return recall(p, d)
        case 'resumeReview':
          check(p.pending?.state === 'deferred', '没有被延后的提案')
          p.pending.state = 'pending'
          return '恢复延后提案'
        case 'decide':
          return decide(p, d.choice, d.reason)
        case 'takeover':
          return takeover(p, d)
        case 'constraint':
          return setConstraint(p, d)
        case 'unlock': {
          check(p.g?.fixed, '当前未固定')
          retire(p, '解除固定')
          p.g.fixed = false
          p.decisions.unshift({
            choice: 'unlock',
            reason: clean(d.reason || '工程师解除固定'),
            scope: scope(p),
            at: now(),
            source: p.g.ref,
          })
          return '解除 X 固定，保留开孔约束'
        }
        case 'undo':
          return undo(p)
        case 'replayFlow':
          return replayFlow(p, d, queue)
        case 'replan':
          return replanAction(p, d, queue)
        case 'dispatch':
          dispatch(p, d, queue)
          return '派发 ' + queue.length + ' 项工作 · ' + d.goal
        case 'task': {
          const j = check(
            p.tasks.find((t) => t.id === d.id),
            '任务未找到',
          )
          if (j.forReplanning)
            check(
              ['cancel', 'pause'].includes(d.op),
              '单次分工已绑定本次接管。请回板图按当前资料重新分工。',
            )
          if (d.op === 'peer') {
            check(
              j.role === 'model' && j.state === 'done' && j.result?.observed?.parsed,
              '需要已完成的规划结果',
            )
            const other = planner(d.model),
              source = planner(j.params.model)
            check(other.id !== source.id && d.confirm === true, '需明确选择另一位规划器复核')
            check(j.resultHash === finger(j.result) && j.resultHash === d.hash, '原提案已变化，请重新查看')
            const [review] = dispatch(
              p,
              { steps: ['model'], model: other.id, goal: j.goal, budget: d.budget ?? 1 },
              queue,
              { origin: source.id, plan: j.result.observed.parsed },
            )
            review.reviewFor = { id: j.id, hash: j.resultHash }
            return '只读交叉复核 · ' + source.name + ' → ' + other.name
          }
          if (['cancel', 'pause'].includes(d.op)) {
            check(['running', 'ready', 'review', 'paused'].includes(j.state), '此任务已经结束')
            stop.push(j.id)
            j.state = d.op === 'cancel' ? 'cancelled' : 'paused'
            j.reason = d.op === 'cancel' ? '人工取消' : '等待接手'
            if (p.pending?.taskIds.includes(j.id) && d.op === 'cancel') {
              p.pending.taskIds = p.pending.taskIds.filter((k) => k !== j.id)
              if (!p.pending.taskIds.length) retire(p, '全部关联任务已取消')
            }
          } else if (['retry', 'handoff', 'resume'].includes(d.op)) {
            check(!['cancelled', 'running'].includes(j.state), '请暂停任务后再接手')
            if (d.op === 'handoff') {
              check(j.role !== 'model', '已完成的规划请从原记录发起交叉复核')
              const pack = packet(p)
              j.lastHandoff = db.put(JSON.stringify(pack))
              if (j.state === 'done') {
                j.worker = j.worker === '本地规则' ? '独立复核' : '本地规则'
              } else {
                const recovered = recover(JSON.parse(db.get(j.lastHandoff)), j.id)
                j.worker = recovered.worker
                j.params = recovered.payload.params
              }
            }
            if (d.budget != null) j.budget = int(d.budget, '轮次上限', 0, 20)
            if (j.state === 'superseded') throw Error('这轮输入已过期，请从当前基线重新派发')
            queue.push(begin(p, j))
          } else throw Error('未知操作')
          return roles[j.role] + ' · ' + j.worker + ' · ' + j.state
        }
        case 'discardBinding': {
          check(p.rebind && d.ref === p.rebind.ref, '重绑请求已失效')
          p.rebind = null
          return '放弃重绑，保留原板'
        }
        case 'import': {
          if (d.kind === 'geometry' && p.g?.readOnly)
            return proposeBinding(db, p, d.name, Buffer.from(d.base64, 'base64'))
          if (d.kind === 'drawings') {
            retire(p, '新图纸待选基准')
            invalidate(p, 'opening', '新图纸未确认')
          }
          const file = importSource(db, p, d.kind, d.name, Buffer.from(d.base64, 'base64'), d)
          if (d.kind === 'envelope') assemblyChange(p, '使用新装配模型', file.hash)
          invalidate(p, d.kind === 'budget' ? 'modules' : d.kind, '导入了新资料')
          return labels[d.kind] + ' · ' + file.name + ' · ' + file.hash.slice(0, 12)
        }
        case 'savePlan': {
          const source = String(d.source || '')
          if (source !== p.plan.source) importSource(db, p, 'input', '需求.txt', Buffer.from(source))
          else if (d.rows) {
            check(d.rows.length === p.reqs.length, '需求来源已变化，先重新解析')
            d.rows.forEach((row, i) => {
              const req = p.reqs[i]
              req.text = clean(row.text, '需求', 700)
              req.verify = clean(row.verify, '验证办法', 500)
              check(['未知', '偏好', '硬约束', '目标'].includes(row.kind), '未知类型')
              req.kind = row.kind
            })
          }
          p.plan.notes = String(d.notes || '').slice(0, 8000)
          p.plan.interfaces = (d.interfaces || [])
            .filter((x) => x.trim())
            .map((x) => clean(x, '接口', 350))
            .slice(0, 150)
          p.plan.modules = (d.modules || [])
            .filter((m) => m.name?.trim())
            .map((m) => ({
              name: clean(m.name, '模块'),
              domain: String(m.domain || '').slice(0, 60),
              level: String(m.level || '').slice(0, 60),
              license: m.license === true,
            }))
            .slice(0, 40)
          for (const k of ['capacity', 'current']) p.plan[k] = d[k] ? number(d[k], k, 0.00001) : null
          invalidate(p, 'input', '要求已变化')
          return '方案已保存 · ' + p.reqs.length + ' 条要求 · 未验证续航'
        }
        case 'retireFit': {
          check(p.envelope && d.hash === p.files.envelope?.hash, '当前模型已变化')
          const reason = clean(d.reason, '撤下原因', 250)
          p.archive.push({ ...p.files.envelope, kind: 'envelope' })
          delete p.files.envelope
          p.envelope = null
          assemblyChange(p, reason, d.hash)
          return '人工撤下三维包。恢复未检查状态，不作为插拔证明'
        }
        case 'budget': {
          p.plan.budget = normalizeBudget(d)
          p.budgetBasis = requirementKey(p)
          invalidate(p, 'modules', '更换了方案模块或供电条件')
          return '更新两套方案的预算和复测清单，续航未实测'
        }
        case 'reuseModule': {
          check(p.template && d.hash === p.files.template?.hash, '模板来源已变化，先重新核对')
          check(p.plan.budget && !needsBudgetReview(p), '请先保存当前需求下的方案预算')
          const n = int(d.option, '目标方案', 0, 1),
            side = p.plan.budget.options[n]
          const c = assessModule(p.template, side)
          check(c.allowed, [...c.problems, ...c.missing].join('。'))
          check(d.authorized === true, '需要人工确认授权与使用条件')
          side.loads.push(c.module)
          p.plan.budget = normalizeBudget(p.plan.budget)
          p.templateUses ??= []
          p.templateUses.unshift({
            at: now(),
            hash: d.hash,
            option: n,
            row: side.loads.length - 1,
            source: scope(p),
            assessed: side.name,
            conditions: c.checks,
            verified: false,
          })
          invalidate(p, 'modules', '加入复用模块，需复测')
          return '已将模块加入 ' + side.name + '，单价与实测仍待补。来源 ' + d.hash.slice(0, 12)
        }
        case 'assembly': {
          check(d.confirm===true,'请确认本版装配关系')
          p.assembly=d.unknown?null:{boards:int(d.boards,'每套板数',1,10000),panel:d.panel?int(d.panel,'每拼板数',1,10000):null,source:'工程师确认 · '+p.variant}
          invalidate(p,'lot','装配关系已变更')
          return p.assembly?'更新每套装配 '+p.assembly.boards+' 块板':'装配关系改为待确认'
        }
        case 'capacitor': return saveCondition(p,d)
        case 'quote':
          return setLot(p, d)
        case 'firmware': {
          check(['pcb', 'firmware'].includes(d.keep), '选择保留一侧')
          p.keep = d.keep
          p.fw.target = String(d.target || '')
            .trim()
            .slice(0, 90)
          invalidate(p, 'fw', '固件目标变动')
          return (p.keep === 'pcb' ? '保留硬件' : '保留固件') + '，仅生成候选'
        }
        case 'mount':
          return prepareMount(db, p, d)
        case 'signMount':
          return signMount(db, p, d)
        case 'probe':
          return bindProbe(db, p, d)
        case 'measure':
          return addMeasurement(db, p, d)
        case 'retireMeasure':
          return retireMeasurement(p, d)
        case 'sample': {
          const sid = clean(d.sample, '板号')
          check(!p.samples.some((s) => s.id === sid), '板号已存在')
          p.samples.push({
            id: sid,
            ref: clean(d.ref, '观察位号'),
            part: clean(d.part, '实装料号'),
            build: clean(d.build, '固件构建'),
            rev: p.rev,
            variant: p.variant,
            epoch: 0,
            changes: [],
          })
          invalidate(p, 'samples', '样机增加')
          return '新增样机 ' + sid
        }
        case 'rework': {
          const s = check(
            p.samples.find((t) => t.id === d.sample),
            '请先选定板号',
          )
          const build = clean(d.build, '构建'),
            part = clean(d.part, '料号'),
            note = clean(d.note || '人工登记', '记录', 400)
          check(s.build !== build || s.part !== part || d.note?.trim(), '请说明此次变化')
          const event = {
            before: { build: s.build, part: s.part },
            after: { build, part },
            at: now(),
            note,
            epoch: s.epoch,
          }
          s.changes.push(event)
          s.epoch++
          s.part = part
          s.build = build
          invalidate(p, 'samples', '样机配置变化')
          return s.id + ' · ' + note + ' · 实物记录不反写设计'
        }
        case 'reviewLog': {
          check(
            d.confirm === true &&
              ['seen', 'reopen'].includes(d.state) &&
              Object.keys(d).every((k) =>
                ['confirm', 'id', 'sample', 'hash', 'line', 'state', 'note'].includes(k),
              ),
            '只能对指定行明确记录核对意见',
          )
          const s = check(
            p.samples.find((v) => v.id === d.sample),
            '请选择所属样机',
          )
          const r = check(
            p.logs.find(
              (v) => v.id === d.id && v.hash === d.hash && v.line === d.line && v.sample === s.id,
            ),
            '来源或样机不符',
          )
          check(logState(s, r) === '条件匹配' && explicitResult(r), '仅可核对本轮的指定结果')
          const seen = r.checks?.at(-1)?.state === 'seen'
          check((d.state === 'seen') !== seen, '这条意见已变化，请刷新')
          const note = clean(d.note, '核对意见', 200)
          db.get(r.hash)
          ;(r.checks ??= []).push({ state: d.state, note, at: now(), epoch: s.epoch, pass: false })
          invalidate(p, 'log', '核对意见已变化')
          return (
            s.id +
            ' · ' +
            r.file +
            ' 第 ' +
            r.line +
            ' 行 · ' +
            (seen ? '重新打开' : '已阅，保留原结果') +
            ' · ' +
            note
          )
        }
        case 'bindLog': {
          const row = check(
            p.logs.find((r) => r.id === d.log && !r.linked),
            '无此待关联记录',
          )
          const sample = check(
            p.samples.find((s) => s.id === d.sample),
            '必须人工指定板号',
          )
          check(!row.sample || row.sample === sample.id, '日志板号不符')
          check(
            (!row.part || row.part === sample.part) && (!row.build || row.build === sample.build),
            '与当前装配或构建不符，请保留为历史',
          )
          row.sample = sample.id
          row.build = sample.build
          row.part = sample.part
          row.condition = clean(d.condition || row.condition, '测试条件', 200)
          row.epoch = sample.epoch
          row.linked = true
          row.manual = now()
          invalidate(p, 'log', '日志已人工关联')
          return sample.id + ' · 已人工关联第 ' + row.line + ' 行'
        }
        case 'request': {
          const sample = check(
            p.samples.find((s) => s.id === d.sample),
            '需要选择样机',
          )
          p.requests.unshift({
            sample: sample.id,
            epoch: sample.epoch,
            note: clean(d.note, '变更建议', 600),
            changes: sample.changes.at(-1) || null,
            at: now(),
            cause: '未知',
            state: '待评审',
          })
          return '已建变更请求，未修改设计'
        }
        case 'freeze': {
          const snap = freeze(db, p)
          verifyZip(db.get(snap.hash), snap)
          return '冻结评审包 · ' + snap.hash.slice(0, 12) + ' · 已校验 · 禁止投产'
        }
        case 'verify': {
          const r = check(
            p.releases.find((x) => x.id === d.id),
            '未知评审包',
          )
          const res = verifyZip(d.base64 ? Buffer.from(d.base64, 'base64') : db.get(r.hash), r)
          return '复核 ' + res.count + ' 份文件 · 摘要与范围一致，不代表生产批准'
        }
        case 'resolveFinding':
          return resolveFinding(db, p, d)
        case 'withdrawFinding':
          return withdrawFinding(p, d)
        case 'lesson': {
          const decision = p.decisions.find((x) =>
            ['fixed', 'approve', 'manual', 'hard', 'preference'].includes(x.choice),
          )
          check(decision, '先在工程中确认一项决定')
          const lib = db.option('library', [])
          lib.unshift({
            id: id(),
            title: clean(d.title, '建议', 300),
            condition: clean(d.condition, '适用条件', 300),
            source: scope(p),
            at: now(),
            evidence: decision,
            version: 1,
            active: true,
          })
          db.set('library', lib)
          return '经验保存为建议，不继承坐标'
        }
        case 'adopt': {
          const r = check(
            db.option('library', []).find((t) => t.id === d.id && t.active),
            '建议已撤回',
          )
          p.notes.unshift({ ...r, confirmed: now() })
          return '人工引用建议 · ' + r.title
        }
        case 'revoke': {
          const lib = db.option('library', []),
            r = check(
              lib.find((t) => t.id === d.id && t.active),
              '记录已撤回',
            )
          r.counter = clean(d.counter, '反例', 350)
          r.active = false
          r.version++
          r.revoked = now()
          db.set('library', lib)
          return '撤回 · ' + r.title
        }
        default:
          throw Error('不支持的操作')
      }
    })
    for (const j of stop) this.pool.cancel(j)
    for (const rec of queue) this.pool.launch(rec)
    return key
  }
  download(key, type, hash) {
    const p = this.db.read(key)
    if (type === 'sourceMap' && p.index)
      return ['source-index.json', Buffer.from(JSON.stringify(sourceReport(p), null, 2))]
    if (type === 'workflowExample') return ['K1-review.bpflow', fixture('K1-review.bpflow')]
    if (type === 'workflow') return exportFlow(p, hash)
    if (type === 'flowReceipt') return flowReceipt(p, hash)
    if (type === 'harness') return harnessFile(this.db, p, hash)
    if (type === 'trialHistory') return trialHistory(p, hash)
    if (type === 'firmwareReference') return ['rp2040-k3.zip', packFirmware()]
    if (type === 'probeBuild' && p.probe?.hash && p.probe.hash === hash && probeView(p).state === 'bound')
      return ['bound-probe.zip', this.db.get(hash)]
    if (type === 'scopeExample') return exampleMeasurement(hash)
    if (type === 'retestPack') return capturePackage(this.db,p)
    if (type === 'measureReport')
      return ['measurements.json', Buffer.from(JSON.stringify(measureReport(p), null, 2))]
    if (type === 'detour' && ['before', 'after', 'report'].includes(hash)) {
      const raw = fixture('detour/report.json'),
        report = JSON.parse(raw)
      if (hash === 'report') return ['route-review.json', raw]
      const bytes = fixture('detour/' + hash + '.zip')
      check(
        report.format === 'boardpilot.detour.1' && report[hash].archive === sha(bytes),
        '工程对照包与验证记录不一致',
      )
      return ['route-' + hash + '.zip', bytes]
    }
    if (type === 'routePlan') {
      check(
        p.g?.readOnly && p.files.geometry && hash?.source === p.files.geometry.hash,
        '源板已变化，请重新选择走线',
      )
      const plan = detour(p.g, hash.id, hash.rule)
      return [
        'route-plan.json',
        Buffer.from(
          JSON.stringify(
            {
              format: 'boardpilot.route-plan.1',
              scope: scope(p),
              seq: p.seq,
              source: p.files.geometry,
              plan,
              production: false,
            },
            null,
            2,
          ),
        ),
      ]
    }
    if (type === 'fitExample' && p.kit === 'K1' && ['hit', 'pass', 'near'].includes(hash))
      return ['fit-' + hash + '.zip', fixture('fit-' + hash + '.zip')]
    if (type === 'fit' && p.envelope)
      return [
        'fit.json',
        Buffer.from(
          JSON.stringify(
            {
              scope: scope(p),
              seq: p.seq,
              source: p.files.envelope,
              current: reportFit(p),
              candidate: p.pending?.action.kind === 'layout' ? reportFit(p, p.pending.action.to) : null,
              history: p.fitLog,
              production: false,
            },
            null,
            2,
          ),
        ),
      ]
    if (type === 'mapping' && p.mapping)
      return ['mapping.json', Buffer.from(JSON.stringify(p.mapping, null, 2))]
    if (type === 'module') {
      check(p.plan.budget && !needsBudgetReview(p), '请保存并复核当前方案')
      check(typeof hash === 'string' && /^[01]\/(0|[1-9]\d?)$/.test(hash), '请选择已保存的模块')
      const [option, index] = hash.split('/').map(Number)
      const m = check(p.plan.budget.options[option].loads[index], '模块已变化')
      return ['module.json', Buffer.from(JSON.stringify(shareModule(m), null, 2))]
    }
    if(type==='capacitor')return ['electrical.json',Buffer.from(JSON.stringify(electrical(p),null,2))]
    if(type==='procurement')return ['procurement.json',Buffer.from(JSON.stringify(orderReport(p),null,2))]
    if (type === 'draft') return ['design.json', Buffer.from(JSON.stringify(exportDraft(p), null, 2))]
    if (type === 'patch')
      return [p.keep === 'pcb' ? 'firmware.patch' : 'reroute.txt', Buffer.from(patchText(p))]
    if (type === 'handoff') return ['handoff.json', Buffer.from(JSON.stringify(packet(p), null, 2))]
    if (type === 'object' && viewable(p, hash)) return ['source.bin', this.db.get(hash)]
    throw Error('文件未授权或不在当前工程')
  }
  close() {
    this.nativeJobs.close()
    this.pool.stop()
    this.db.close()
  }
}
