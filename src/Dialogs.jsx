import {Upgrade} from './Upgrade'
import { IntakeButton, IntakeDialog } from './Intake'
import { FollowDialog } from './Agenda'
import React, { useState, useEffect } from 'react'
import {
  ArrowRight,
  Plus,
  Check,
  ChevronRight,
  FolderPlus,
  Import as ImportIcon,
  RefreshCw,
  Pencil,
  Pause,
  Bot,
  Play,
  MoveHorizontal,
  History,
  Link2,
  Clock,
  ArrowUpRight,
  FileUp,
} from 'lucide-react'
import {
  Modal,
  Button,
  Field,
  Tag,
  Status,
  KeyVal,
  useApp,
  bytes64,
  Notice,
  AgentIcon,
  Download,
  stamp,
  short,
  Table,
  Empty,
} from './shared'
import { PlannerResult } from './Planners'
import { WorkflowDialog } from './Workflow'
import { MountDialog } from './Mount'
import { FitDialog } from './Fit'
import { DetourDialog } from './Detour'
import { MeasurementDialog } from './Measurements'
import { ProbeDialog } from './Probe'
import { HarnessDialog } from './Harness'
import { TeamDialog } from './Reviews'
import { ModuleDialog } from './Module'
const named = {
  approve: '批准此项',
  reject: '退回提案',
  manual: '我来调整',
  preview: '位置预览',
  constraint: '开孔基准与约束',
}
function DialogProject() {
  const { p, dialog, run, team } = useApp(),
    fork = dialog.fork
  const [replaceReviews, replace] = useState(true)
  const [resumeDraft,setResume]=useState(''),[draftMessage,setDraftMessage]=useState('')
  const [kit, K] = useState(''),
    [name, N] = useState(fork ? p.name : ''),
    [rev, R] = useState(fork && p.rev === 'B' ? 'C' : 'A'),
    [variant, V] = useState(fork ? p.variant : '标准装配'),
    [board, B] = useState('main'),
    [text, T] = useState('')
  function preset(v) {
    K(v)
    setResume('');setDraftMessage('')
    N(v==='DRAFT'?'方案续接':v==='QWIIC'?'温湿度节点 · Qwiic':v === 'K1' ? '便携记录仪' : v === 'H1' ? '温湿度采集器' : '')
    R(v === 'K1' ? 'B' : v === 'H1' ? 'R7' : 'A')
    B(v==='QWIIC'?'Board1_4':v === 'H1' ? 'daughter' : 'main')
  }
  return (
    <Modal title={fork ? '从当前版本分支' : '新建项目'}>
      {!fork && (
        <div className="intakeChoice">
          <span>已有 .eprj3 文件夹或工程 ZIP</span>
          <IntakeButton />
        </div>
      )}
      {fork ? (
        <Notice>保留设计和需求，样机、审批、交付包及验证记录留在原版。</Notice>
      ) : (
        <Field label="从哪里开始">
          <select value={kit} onChange={(e) => preset(e.target.value)}>
            <option value="">空白方案</option>
            <option value="DRAFT">继续编辑 · 导入 design.json</option>
            <option value="QWIIC">真实工程 · Qwiic 温湿度节点与固件</option>
            <option value="K1">记录仪 · K1–K5 练习板</option>
            <option value="H1">温湿度采集器 · H1 换板验证</option>
          </select>
        </Field>
      )}
      {kit==='DRAFT'&&<>
        <Field label="选择已导出的方案"><input aria-label="选择方案 JSON" type="file" accept=".json" onChange={async e=>{
          const f=e.target.files[0];setResume('');setDraftMessage('')
          if(!f)return
          try{
            if(f.size>1800000)throw Error('文件超过 1.8 MB')
            const text=await f.text(),a=JSON.parse(text)
            if(a?.format!=='boardpilot.design.1'||!Array.isArray(a.requirements))throw Error('不是可编辑的方案草案')
            setResume(text);setDraftMessage(a.requirements.length+' 项要求，'+(a.budget?'含 A / B 预算':'无预算')+'。另建工程后请核对条件和来源。')
          }catch(error){setDraftMessage(error.message)}
        }}/></Field>
        <Notice>{draftMessage||'恢复需求、接口与预算输入。原始附件、审批和检测结论不会迁入。'}</Notice>
      </>}
      {kit==='QWIIC'&&<Notice>从 easyboard 公开工程新建独立副本。附 3 页图纸、专业版历史网表、故意反接的诊断配置。请在「变更」选择 I²C1 复核。不会派发外部任务。</Notice>}
      <Field
        label="项目名称"
        value={name}
        placeholder="例如，桌面温湿度记录仪"
        onChange={(e) => N(e.target.value)}
      />
      <div className="fields">
        <Field
          label="板卡"
          disabled={fork || !!kit}
          value={fork ? p.board : board}
          onChange={(e) => B(e.target.value)}
        />
        <Field label="版本" value={rev} onChange={(e) => R(e.target.value)} />
      </div>
      <Field label="装配变体" value={variant} onChange={(e) => V(e.target.value)} />
      {fork && team.active > 0 && p.rev !== rev && (
        <label className="check">
          <input type="checkbox" checked={replaceReviews} onChange={(e) => replace(e.target.checked)} />
          新版取代原版的 {team.active} 张未完结会审单。另开并行版本时取消勾选。
        </label>
      )}
      {!fork && !kit && (
        <Field label="需求原文（可稍后再填）">
          <textarea
            placeholder="续航目标 72 小时，尽量使用现有模块。"
            value={text}
            rows={4}
            onChange={(e) => T(e.target.value)}
          />
        </Field>
      )}
      <Button
        tone="primary full"
        icon={FolderPlus}
        disabled={!name.trim()||(kit==='DRAFT'&&!resumeDraft)}
        onClick={() =>
          run(
            fork ? 'fork' : 'create',
            {
              kit,
              ...(kit==='DRAFT'?{draft:resumeDraft,confirm:true}:{}),
              name,
              rev,
              variant,
              board,
              text,
              prepare: !!kit,
              replaceReviews: !!fork && team.active > 0 && p.rev !== rev && replaceReviews,
            },
            fork ? '已分出独立版本' : '已创建项目',
          )
        }
      >
        {fork ? '创建分支' : '创建并打开'}
      </Button>
    </Modal>
  )
}
function AddBoard() {
  const { p, run } = useApp()
  const [slot, update] = useState(''),
    [kit, setKit] = useState('')
  return (
    <Modal title="添加子板">
      <Notice>
        {p.name} · Rev.{p.rev} · {p.variant}
        。为另一块板建立独立工作区。同名位号的批准、手改、实测与报价分开保存。
      </Notice>
      <Field
        label="子板名称"
        value={slot}
        onChange={(e) => update(e.target.value)}
        placeholder="例如 面板"
      />
      <Field label="子板来源">
        <select value={kit} onChange={(e) => setKit(e.target.value)}>
          <option value="">空白，稍后导入实际 PCB</option>
          <option value="K1">记录仪练习板副本</option>
          <option value="H1">温湿度练习板副本</option>
        </select>
      </Field>
      <p>板位仅用于工作台项目分组。不会自动创建嘉立创多板装配、复制审批或连接线束。</p>
      <Button
        tone="primary full"
        disabled={!slot.trim()}
        onClick={() => run('addBoard', { slot, kit, prepare: !!kit }, '已建立独立子板')}
      >
        创建子板
      </Button>
    </Modal>
  )
}
function DialogImport() {
  const { dialog, labels, run, toast, p, go, open } = useApp(),
    [kind, K] = useState(dialog.kind || 'parts'),
    [file, F] = useState(null),
    [target, T] = useState(''),
    [text, X] = useState('')
  const hints = {
    envelope:
      'ZIP · fit.json 和二进制 STL 凸块。单位 mm。请确认板、版本、原点、接口和直插方向。更换包会撤销对应的旧批准。',
    budget:
      '两套方案 CSV。请按 fixtures/options.csv 输入，同一方案使用同一等效电源轨。会更新已存预算，分享授权需手工确认。',
    template: '选择工作台导出的 module.json，仅导入电气参数和测试模板。到需求与方案里选择目标并复核。',
    drawings: 'CSV · drawing,ref,x_mm,frame。导入后将暂停相关位置与文字任务，请人工确认基准。',
    reproduction: '失败现象的原始文字记录，保留行号。',
    confirmation: '另一份对照或复测文字记录，支持独立引用行号。',
    bom: '嘉立创 BOM CSV · Designator, Quantity, Footprint, Manufacturer Part。与报价表分开导入。',
    manufacture: '嘉立创 Gerber ZIP。核对毫米制矩形板框及非金属化孔，其他图形保留为未核验。',
    pcb: '嘉立创 .enet（JLCEDA JSON）或 CSV · net,ref,pin,board,page',
    sch: '嘉立创 .enet 或 CSV · net,ref,pin,board,page,scope,state',
    datasheet:'先在物料页确认位号。支持三星 MLCC 英文产品页面源文件，或按 fixtures/refactor/mlcc-ratings.json 给出原文、页码和工况摘录。只读数据，不执行网页。',
    orderCheck:'人工对照单 CSV。按 fixtures/refactor/precision-comparison.csv 的列，填入脱敏订单、数量、库存、金额和原报价 SHA-256。不接受其他版本。',
    parts: 'CSV，每行一个位号。ref,part,qty,stock,unit_cny,valid_until,source。元价最多六位小数，阶梯 price_breaks 用数量:分价。pool 为供货池，assembly_stock 为供贴量，assembly_pool 为供贴池。缺报价留空。',
    fw: 'C 头文件。请指定构建目标。遇条件编译或复杂宏请先提供展开结果。',
    log: 'CSV · sample,build,part,point,channel,result,condition,unit,time。无板号的记录需手工匹配。',
    input: '纯文本。按行和句子形成可编辑的要求与检查。',
    geometry: '单个 .epcb2，支持矩形轮廓与器件原点。只读。首次请选空白项目，再次导入会先比较重编号。',
    manual: '粘贴手册文字或选择 TXT，保留行号。不会执行文件内的指令。',
    placement: '支持嘉立创坐标 CSV（UTF-16LE、制表符）。坐标必须带单位。',
    drc: 'JSON · 原生 checkDetailed 结果，含 violations 和 failedItems。',
    source: '已保存工程归档。仅冻结原件及哈希，不运行其中的文件。',
  }
  const isBinary = ['binary', 'manufacture', 'source', 'envelope'].includes(kind)
  const submit = async () => {
    try {
      const f = file || new File([text], kind === 'fw' ? 'board.h' : kind + '.txt')
      if (f.size > 8388608) return toast('单个文件不可超过 8 MB', true)
      const ok = await run(
        'import',
        { kind, name: f.name, base64: await bytes64(f), target },
        '已导入 ' + f.name,
      )
      if (ok && kind === 'envelope') open('fit')
      if (ok && kind === 'geometry') await go(ok.p.rebind ? 'tools' : 'board', { selected: ok.p.g.ref })
    } catch (e) {
      toast('读取失败 · ' + e.message, true)
    }
  }
  return (
    <Modal title="导入工程资料">
      <Field label="资料类型">
        <select
          value={kind}
          onChange={(e) => {
            K(e.target.value)
            F(null)
            X('')
          }}
        >
          {Object.entries(labels).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Notice>
        {hints[kind] || '仅作为原始附件存档，内容未经验证。'}
        <br />
        {p.board} · Rev.{p.rev} · 仅保存到本机
      </Notice>
      {kind === 'fw' && (
        <Field
          label="固件目标"
          placeholder="例如 Rev.C draft"
          value={target}
          onChange={(e) => T(e.target.value)}
        />
      )}
      <Field label="选择本地文件（最多 8 MB）">
        <input key={kind} type="file" onChange={(e) => F(e.target.files[0])} />
      </Field>
      {!file && !isBinary && (
        <Field label="也可以粘贴原文">
          <textarea className="mono" rows={6} value={text} onChange={(e) => X(e.target.value)} />
        </Field>
      )}
      <Button icon={FileUp} disabled={!file && !text.trim()} tone="primary full" onClick={submit}>
        导入并检查
      </Button>
    </Modal>
  )
}
function Position() {
  const { p, dialog, run, go } = useApp(),
    g = p.g,
    mode = dialog.mode
  const [kind, K] = useState(dialog.kind || 'layout'),
    part =
      kind === 'key'
        ? g.parts.find((c) => c.kind === 'key')
        : kind === 'silk'
          ? { ...g.silk, ref: g.silk.text }
          : g.parts.find((c) => c.ref === g.ref),
    [x, V] = useState(String(mode === 'manual' || kind !== 'layout' ? part.x : (g.recommended ?? part.x))),
    [drawing, D] = useState(''),
    [fixed, L] = useState(true),
    [hard, H] = useState(g.hard != null),
    [reason, R] = useState(''),
    [confirmed, C] = useState(mode !== 'constraint')
  const manual = mode === 'manual',
    constraint = mode === 'constraint'
  const select = (v) => {
    D(v)
    const d = g.drawings.find((t) => t.name === v)
    if (d) V(String(d.x))
  }
  return (
    <Modal title={named[mode]}>
      {mode === 'preview' && (
        <Field label="选择动作">
          <select
            value={kind}
            onChange={(e) => {
              const k = e.target.value
              K(k)
              D('')
              V(
                String(
                  k === 'silk'
                    ? g.silk.x
                    : k === 'key'
                      ? g.parts.find((c) => c.kind === 'key').x
                      : g.recommended,
                ),
              )
            }}
          >
            <option value="layout">{g.ref} · 接口</option>
            <option value="silk">{g.silk.text} · 丝印</option>
            <option value="key">{g.parts.find((c) => c.kind === 'key')?.ref} · 按键</option>
          </select>
        </Field>
      )}
      <KeyVal k={part.ref + ' 当前 X'}>{part.x.toFixed(2)} mm</KeyVal>
      {kind === 'layout' && (
        <Field label="开孔图纸">
          <select value={drawing} onChange={(e) => select(e.target.value)}>
            <option value="">手动指定</option>
            {g.drawings.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} · {t.x} mm{t.line ? ' · L' + t.line : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field
        label={kind === 'layout' ? '接口中心 X（mm）' : '目标 X（mm）'}
        type="number"
        step=".01"
        min="0"
        max={g.width}
        value={x}
        onChange={(e) => {
          V(e.target.value)
          D('')
        }}
      />
      {constraint && (
        <>
          {!g.frame && (
            <Notice tone="warn">
              请选择图纸并核对坐标。当前有 {g.drawings.length} 个来源，未采用默认基准。
            </Notice>
          )}
          <label className="check">
            <input type="checkbox" checked={hard} onChange={(e) => H(e.target.checked)} />
            设为硬约束，阻止不兼容提案
          </label>
          <label className="check">
            <input type="checkbox" checked={confirmed} onChange={(e) => C(e.target.checked)} />
            确认从板正面左边量起，向右为正
          </label>
        </>
      )}
      {manual && (
        <>
          <label className="check">
            <input type="checkbox" checked={fixed} onChange={(e) => L(e.target.checked)} />
            固定 X，保留此人工决定
          </label>
          <Field
            label="调整理由"
            value={reason}
            onChange={(e) => R(e.target.value)}
            placeholder="例如，外壳已改用 C3"
          />
          <Notice>
            只更新工作副本。{drawing ? '本次同时确认 ' + drawing + ' 为开孔硬约束。' : ''}
            旧批准将失效，丝印需重新审查。
          </Notice>
        </>
      )}
      {!manual && !constraint && (
        <Notice>以正面左边为零点，仅预览 X。锁定对象和冲突位置不能直接应用。</Notice>
      )}
      <Button
        tone="primary full"
        disabled={!x}
        onClick={async () => {
          const ok = await run(
            manual ? 'takeover' : constraint ? 'constraint' : 'preview',
            {
              x,
              kind,
              drawing,
              acceptDrawing: !!drawing,
              fixed,
              hard,
              reason,
              confirmed,
              source: drawing || '手工输入 · ' + part.ref,
            },
            manual ? '人工位置已记录，丝印需单独审批' : constraint ? '约束已更新' : '已生成位置预览',
          )
          if (ok) await go('board', { selected: kind === 'key' ? part.ref : g.ref })
        }}
      >
        {manual ? '保留我的位置' : constraint ? '保存约束' : '查看差异'}
      </Button>
    </Modal>
  )
}
function Decision() {
  const { dialog, run, p } = useApp(),
    r = p.pending,
    [reason, R] = useState('')
  if (!r) return <Modal title="提案已取代">请重新读取当前版本。</Modal>
  return (
    <Modal title={named[dialog.choice]}>
      <KeyVal k={r.action.ref + ' · 仅 X'}>
        {r.action.from} → {r.action.to} mm
      </KeyVal>
      <p>{r.source}</p>
      <Field
        label="决定理由"
        value={reason}
        placeholder="可记录约束来源和复核结论"
        onChange={(e) => R(e.target.value)}
      />
      <Notice>批准后还要单独应用到本地工作副本。此操作不会更新原工程。</Notice>
      <Button
        tone="primary full"
        icon={Check}
        onClick={() =>
          run(
            'decide',
            { choice: dialog.choice, reason },
            dialog.choice === 'approve' ? '已批准，尚未应用' : '提案已退回',
          )
        }
      >
        {dialog.choice === 'approve' ? '确认批准' : '确认退回'}
      </Button>
    </Modal>
  )
}
function Dispatch() {
  const { p, roles, dialog, available, go, run, nav, planners } = useApp()
  const [model, M] = useState(planners.find((t) => t.installed)?.id || 'qwen')
  const seed = dialog.plan || {},
    [goal, G] = useState(dialog.goal || ''),
    [steps, S] = useState(seed.steps || []),
    [lot, L] = useState(dialog.plan ? (seed.lot ?? '') : p.lot),
    [x, V] = useState(dialog.plan ? (seed.x ?? '') : (p.g?.hard ?? p.g?.recommended ?? '')),
    [budget, B] = useState(3)
  async function send(isModel) {
    const ids = isModel ? ['model'] : steps
    const ok = await run(
      'dispatch',
      {
        goal: goal || ids.map((k) => roles[k]).join('、'),
        steps: ids,
        model: isModel ? model : undefined,
        lot,
        x,
        budget,
        selection: nav.selected,
      },
      '已派发 ' + ids.length + ' 项工作',
    )
    if (ok)
      go(isModel ? 'tasks' : steps.includes('layout') || steps.includes('silk') ? 'board' : 'tasks', {
        selected: p.g?.ref || '',
      })
  }
  return (
    <Modal title={dialog.plan ? '复核规划并派发' : '新建协作任务'}>
      <Field
        label={'任务说明 · ' + p.board + ' / Rev.' + p.rev + (nav.selected ? ' / ' + nav.selected : '')}
      >
        <textarea
          rows={3}
          placeholder="将接口对到 28 mm，跟随丝印，核算 100 套缺料。"
          value={goal}
          onChange={(e) => G(e.target.value)}
        />
      </Field>
      {!dialog.plan && (
        <div className="teamBlock">
          {available.model && (
            <Field label="本地规划器">
              <select value={model} onChange={(e) => M(e.target.value)}>
                {planners.map((t) => (
                  <option key={t.id} value={t.id} disabled={!t.installed}>
                    {t.name} · {t.provider}
                    {!t.installed ? ' · 未安装' : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Button
            icon={Bot}
            disabled={!goal.trim() || !available.model || +budget === 0}
            onClick={() => send(true)}
          >
            {available.model ? '授权本次拆分' : '未安装本地模型，可手动分工'}
          </Button>
        </div>
      )}
      {dialog.plan && (
        <Notice>
          请核对执行范围和数值。模型输出仅供选择。{seed.missing?.join('、')}　{seed.warnings?.join('。')}
        </Notice>
      )}
      {nav.selected && p.g?.ref !== nav.selected && (
        <Notice>
          当前查看 {nav.selected}。布局和丝印工具只支持已标定的 {p.g?.ref || '接口'}
          。按键可从位置预览单独操作。
        </Notice>
      )}
      <h3>选择并行分工</h3>
      <div className="choices">
        {Object.keys(roles)
          .filter((k) => k !== 'model')
          .map((k) => (
            <label className="check" key={k}>
              <input
                type="checkbox"
                disabled={['layout', 'silk'].includes(k) && (!p.g || p.g.readOnly || !p.g.frame)}
                checked={steps.includes(k)}
                onChange={(e) => S(e.target.checked ? [...steps, k] : steps.filter((x) => x !== k))}
              />
              <AgentIcon role={k} />
              {roles[k]}
            </label>
          ))}
      </div>
      <div className="fields">
        {steps.some((k) => ['layout', 'silk'].includes(k)) && (
          <Field
            label={(p.g?.ref || '接口') + ' 中心 X（mm）'}
            type="number"
            value={x}
            onChange={(e) => V(e.target.value)}
          />
        )}
        {steps.includes('procurement') && (
          <Field
            label={
              (p.parts.some((t) => t.ref === nav.selected) ? nav.selected : p.ref || '物料') + ' 批量（套）'
            }
            type="number"
            value={lot}
            onChange={(e) => L(e.target.value)}
          />
        )}
        <Field
          label="每项轮次上限"
          type="number"
          min="0"
          max="20"
          value={budget}
          onChange={(e) => B(e.target.value)}
        />
      </div>
      <p className="muted">本地规划只读这段任务说明。执行器不外传资料，写入仍需逐项审批。</p>
      <Button tone="primary full" icon={Play} disabled={!steps.length} onClick={() => send(false)}>
        派发 {steps.length || ''} 项任务
      </Button>
    </Modal>
  )
}
function Task() {
  const { dialog, p, open, run, roles, go, replan } = useApp(),
    j = p.tasks.find((r) => r.id === dialog.id)
  const [budget, B] = useState(j?.budget || 1)
  if (!j) return <Modal title="任务已更新">请重开任务记录。</Modal>
  const send = (op) => run('task', { id: j.id, op, budget }, '状态已更新', p.id, true)
  return (
    <Modal title={roles[j.role] + '任务'} wide={!!j.params.prior}>
      <div className="heading">
        <h3>{j.goal}</h3>
        <Status state={j.state} />
      </div>
      <KeyVal k="执行者">
        {j.worker} · 第 {j.run} 轮
      </KeyVal>
      <KeyVal k="读取范围">
        {j.dependencies.join('、') || (j.params.prior ? '任务原文和前一份提案' : '任务原文')}
      </KeyVal>
      {j.result && (
        <>
          <p>{j.result.summary}</p>
          <details>
            <summary>查看结果与工具记录</summary>
            <pre>{JSON.stringify(j.result, null, 2).slice(0, 18000)}</pre>
          </details>
        </>
      )}
      {j.reason && <Notice tone="warn">{j.reason}</Notice>}
      {j.role === 'model' && !j.forReplanning && j.result && j.state === 'done' && (
        <PlannerResult job={j} key={j.id} />
      )}
      {j.forReplanning && (
        <>
          <Notice>本轮只用于接管后的分工。请按当前固定位置核对范围。</Notice>
          {replan?.draft?.job === j.id && <Button onClick={() => open('replan')}>回到接管后分工</Button>}
        </>
      )}
      {j.role !== 'model' && (
        <Button
          icon={ArrowUpRight}
          onClick={() =>
            go(
              {
                layout: 'board',
                silk: 'board',
                procurement: 'parts',
                signal: 'signals',
                bench: 'bench',
                plan: 'plan',
              }[j.role],
              { selected: p.g?.ref },
            )
          }
        >
          定位到工程对象
        </Button>
      )}
      {!j.forReplanning && (
        <Field label="轮次上限" type="number" value={budget} onChange={(e) => B(e.target.value)} />
      )}
      <div className="actions wrap">
        {['running', 'review'].includes(j.state) && (
          <Button icon={Pause} onClick={() => send('pause')}>
            暂停
          </Button>
        )}
        {!j.forReplanning && ['paused', 'done', 'failed', 'review'].includes(j.state) && (
          <>
            <Button icon={RefreshCw} onClick={() => send('retry')}>
              {j.state === 'paused' ? '继续' : '重试'}
            </Button>
            {j.role !== 'model' && (
              <Button icon={ArrowRight} onClick={() => send('handoff')}>
                换执行者复核
              </Button>
            )}
          </>
        )}
        {['paused', 'review', 'running'].includes(j.state) && (
          <Button onClick={() => send('cancel')}>取消任务</Button>
        )}
        <Download type="handoff" name="handoff.json">
          导出交接
        </Download>
      </div>
      <KeyVal k="本地费用">{j.fee == null ? '电费未知' : '无调用费'}</KeyVal>
      <p className="muted">
        输入 {short(j.input)} · 结果 {short(j.resultHash)}
      </p>
      {j.trials.map((t) => (
        <details key={t.run}>
          <summary>
            第 {t.run} 轮 · {t.worker}
          </summary>
          <pre>{JSON.stringify(t, null, 2)}</pre>
        </details>
      ))}
    </Modal>
  )
}
function LocalSelection() {
  const { p, run, busy, selection, available } = useApp(),
    [sid, change] = useState('')
  return (
    <Modal title="读取嘉立创当前选区">
      <Notice>
        只对你指定的本机会话操作。先在嘉立创打开相同 PCB，选中器件或顶层文字。识别不一致时不会替换工程。
      </Notice>
      <KeyVal k="已导入">{p.files.geometry?.name}</KeyVal>
      <KeyVal k="文档 ID">
        <code>{p.g?.doc}</code>
      </KeyVal>
      {selection && (
        <>
          <p>最近一次读取 · {stamp(selection.at)}</p>
          {selection.items.map((v) => (
            <KeyVal k={v.title} key={v.id}>
              {v.type === 'string' ? '文字' : '器件'} · X {v.x} / Y {v.y} mm
            </KeyVal>
          ))}
          <div className="actions wrap">
            <Button
              disabled={!!busy}
              onClick={() => run('reselect', { ref: selection.ref }, '已在原 PCB 重新选中，没有保存工程')}
            >
              回到嘉立创选区
            </Button>
            <Button disabled={!!busy} onClick={() => run('unlink', {}, '已清除会话关联')}>
              断开
            </Button>
          </div>
        </>
      )}
      <Field
        label="本机会话 ID"
        placeholder="粘贴 sessionId"
        value={sid}
        onChange={(e) => change(e.target.value)}
      />
      <p>
        从专业版命令行 <code>lceda-pro session list</code> 查看活跃会话。会话 ID
        仅在本次运行保留。切换图页后请先回原 PCB。无需提供账号或密钥。
      </p>
      {!available.eda && (
        <Notice tone="warn">客户端未配置。仍可从本地文件查找位号，或设置 BOARDPILOT_EDA 后重启。</Notice>
      )}
      <Button
        tone="primary full"
        disabled={!available.eda || !sid.trim() || !!busy}
        onClick={() => run('selection', { sid }, '已读取本地选区')}
      >
        {busy === 'selection' ? '读取中…' : '读取选中对象'}
      </Button>
    </Modal>
  )
}
function Search() {
  const { links, p, go, open, analysis } = useApp(),
    [q, Q] = useState('')
  const rows = [
    ...links.map(([k, t]) => [t, '工作区', () => go(k)]),
    ...(p.g?.parts.map((r) => [r.ref, 'PCB', () => go('board', { selected: r.ref })]) || []),
    ...analysis.trace.map((r) => [
      r.name + ' · ' + r.tests.join('、'),
      '信号',
      () => go('signals', { signal: r.name }),
    ]),
    ...Object.values(p.files).map((r) => [r.name, '资料', () => go('tools')]),
    ...p.tasks.map((r) => [r.goal, '任务', () => open('task', { id: r.id })]),
  ]
  return (
    <Modal title="查找工作区或工程对象">
      <input
        placeholder="输入位号、网络、资料名…"
        aria-label="搜索内容"
        value={q}
        onChange={(e) => Q(e.target.value)}
      />
      <div className="selectList">
        {rows
          .filter((r) => r[0].toLowerCase().includes(q.trim().toLowerCase()))
          .slice(0, 70)
          .map(([t, s, fn], i) => (
            <button key={i} onClick={fn}>
              {t}
              <small>{s}</small>
            </button>
          ))}
      </div>
    </Modal>
  )
}
import { Replan } from './Replan'
export function Dialogs() {
  const { p, dialog, visibleProjects:projects, open, swap, events } = useApp()
  switch (dialog.key) {
    case 'replan':
      return <Replan />
    case 'projects':
      return (
        <Modal title="切换项目">
          <div className="selectList">
            {projects.map((r) => (
              <button key={r.id} onClick={() => swap(r.id)}>
                {r.name} · {r.slot || r.board}{' '}
                <small>
                  {r.rev} · {short(r.id)}
                </small>
              </button>
            ))}
          </div>
          <Button tone="primary" icon={Plus} onClick={() => open('project')}>
            新建项目
          </Button>
        </Modal>
      )
    case 'usage':
      return (
        <Modal title={dialog.part + ' 的使用范围'}>
          <Notice>
            按本机完整料号查找。名称相同仍需复核厂商与规格。报价、候选及实装各自记录。早期评审包尚无索引。
          </Notice>
          {dialog.rows.map((r) => (
            <div key={r.id} className="req">
              <Button onClick={() => swap(r.id, 'parts')}>
                {r.name} · {r.slot} / {r.rev}
              </Button>
              <p>
                {r.variant}　{r.hits.join('，')}
              </p>
            </div>
          ))}
        </Modal>
      )
    case 'workflow':
      return <WorkflowDialog key={p.id} />
    case 'mount':
      return <MountDialog key={p.id} />
    case 'scope':
      return <MeasurementDialog />
    case 'probe':
      return <ProbeDialog />
    case 'harness':
      return <HarnessDialog />
    case 'follow':
      return <FollowDialog />
    case 'intake':
      return <IntakeDialog />
    case 'team':
      return <TeamDialog />
    case 'fit':
      return <FitDialog />
    case 'detour':
      return <DetourDialog />
    case 'module':
      return <ModuleDialog />
    case 'project':
      return <DialogProject />
    case 'addBoard':
      return <AddBoard />
    case 'import':
      return <DialogImport />
    case 'position':
      return <Position />
    case 'decision':
      return <Decision />
    case 'dispatch':
      return <Dispatch />
    case 'task':
      return <Task key={dialog.id} />
    case 'selection':
      return <LocalSelection />
    case 'search':
      return <Search />
    case 'history':
      return (
        <Modal title="本地工作区" wide>
          {dialog.section!=='events'&&<Upgrade/>}
          {(!dialog.section||dialog.section==='events')&&<><h3>操作记录</h3>
          <Table heads={['时间', '操作', '结果', '快照摘要']}>
            {events.map((e) => (
              <tr key={e.seq}>
                <td>{stamp(e.time)}</td>
                <td>{e.kind}</td>
                <td>{e.note}</td>
                <td>
                  <code>{short(e.hash)}</code>
                </td>
              </tr>
            ))}
          </Table></>}
        </Modal>
      )
    default:
      return null
  }
}
