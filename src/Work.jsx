import{FaultLibrary}from'./FaultLibrary'
import{Production}from'./Production'
import { ReplanHistory } from './Replan'
import { IntakeButton, SourcePanel } from './Intake'
import { Agenda } from './Agenda'
import { LocalTools } from './Planners'
import { Supply } from './Supply'
import React, { useState } from 'react'
import {
  Toolbar,
  useApp,
  Tag,
  KeyVal,
  Status,
  Table,
  Button,
  Sect,
  Field,
  Notice,
  Empty,
  Download,
  Import,
  Evidence,
  bytes64,
  stamp,
  short,
} from './shared'
import { TaskRows } from './Board'
import {
  Plus,
  Download as Down,
  Check,
  RefreshCw,
  Layers,
  GitBranch,
  ArrowRight,
  ClipboardCheck,
  Archive,
  History,
  PackageCheck,
  FileUp,
  Upload,
  BookOpen,
  ShieldCheck,
  PlugZap,
  Cable,
} from 'lucide-react'
import { Findings } from './Findings'
import { Binding, Mapping } from './Binding'
export function Projects() {
  const { visibleProjects:projects, p, open, swap, go, comparison } = useApp()
  return (
    <>
      <Toolbar title="项目与版本" detail="每个分支独立保存审批、资料和样机。">
        <IntakeButton />
        <Button icon={Cable} onClick={() => open('harness')}>
          线束与装配
        </Button>
        <Button icon={Layers} onClick={() => open('addBoard')}>
          添加子板
        </Button>
        <Button icon={GitBranch} onClick={() => open('project', { fork: true })}>
          分出版本
        </Button>
        <Button icon={Plus} tone="primary" onClick={() => open('project')}>
          新建项目
        </Button>
      </Toolbar>
      <Sect title="本机工程">
        <Table heads={['项目', '板卡', '修订', '装配变体', '标识', '来源', '状态']}>
          {projects.map((item) => (
            <tr key={item.id} className={p.id === item.id ? 'highlight' : ''}>
              <td>
                <button className="link" onClick={() => swap(item.id)}>
                  {item.name}
                </button>
              </td>
              <td>{item.slot || item.board}</td>
              <td>{item.rev}</td>
              <td>{item.variant}</td>
              <td>
                <code>{short(item.id)}</code>
              </td>
              <td>
                {item.parent
                  ? '分自 ' + short(item.parent)
                  : item.slot
                    ? '子板 · ' + short(item.family)
                    : '独立工程'}
              </td>
              <td>{item.state ? <Status state={item.state} /> : <Tag>可继续</Tag>}</td>
            </tr>
          ))}
        </Table>
      </Sect>
      <div className="flowgrid">
        <Sect
          title="当前绑定"
          action={
            <Button icon={ArrowRight} onClick={() => go(p.g ? 'board' : 'plan')}>
              继续工作
            </Button>
          }
        >
          <KeyVal k="项目组 / 板位">
            {short(p.family || p.id)} · {p.slot || p.board}
          </KeyVal>
          <KeyVal k="本地板卡 ID">
            <code>{p.id}</code>
          </KeyVal>
          <KeyVal k="板卡 / 图纸">
            {p.board} / {p.g?.doc || '未绑定'}
          </KeyVal>
          <KeyVal k="装配版本">
            {p.rev} · {p.variant}
          </KeyVal>
          <KeyVal k="资料范围">
            {p.kit ? '授权自绘练习板 · 非生产工程' : p.g ? '只读 PCB 索引' : '方案草案'}
          </KeyVal>
          <p>源资料按摘要保存。切换项目后不会沿用另一个板卡的批准。</p>
          <Button onClick={() => go('tools')}>查看资料与重新导入</Button>
        </Sect>
        <Findings />
      </div>
    </>
  )
}
export function TaskPage() {
  const { p, open, available, replan } = useApp()
  return (
    <>
      <Toolbar title="Agent 协作" detail="按工程对象拆分任务，共用一次决策。">
        {replan && <Button onClick={() => open('replan')}>接管后分工</Button>}
        <Button onClick={() => open('workflow')} icon={Layers}>
          工作流
        </Button>
        <Download type="handoff" name="handoff.json">
          交接记录
        </Download>
        <Button icon={Plus} tone="primary" onClick={() => open('dispatch')}>
          派发工作
        </Button>
      </Toolbar>
      <Sect
        title="当前项目任务"
        action={<Tag>{p.tasks.filter((t) => t.state === 'running').length} 执行中</Tag>}
      >
        <TaskRows />
      </Sect>
      <ReplanHistory />
      <div className="flowgrid">
        <Sect title="执行方式">
          <LocalTools />
        </Sect>
        <Sect title="任务交接">
          <p>
            交接记录保存输入摘要、限制、否决理由、当前结果和剩余工作。文件可能包含工程信息，请只交给授权人员。
          </p>
          <Button onClick={() => open('history')} icon={History}>
            查看操作记录
          </Button>
        </Sect>
      </div>
    </>
  )
}
export function Decisions() {
  const { p, run, go } = useApp()
  return (
    <>
      <Agenda />
      {p.parked?.length > 0 && (
        <Sect title="本版暂存提案">
          <Notice>每次依据当前工作副本重新计算。不同动作切换时保留候选，旧批准不会复用。</Notice>
          {p.parked.map((v) => (
            <div id={'held-' + v.id} key={v.id} className="releaseItem">
              <div className="heading">
                <b>
                  {v.action.ref} → {v.action.requested} mm
                </b>
                <Tag>待重新比较</Tag>
              </div>
              <p>
                {v.source} · {stamp(v.at)}
              </p>
              <div className="actions wrap">
                <Button
                  onClick={async () => {
                    const next = await run('recall', { id: v.id }, '已重新计算，需确认')
                    if (next)
                      await go('board', { selected: v.action.kind === 'key' ? v.action.ref : p.g.ref })
                  }}
                >
                  恢复并比较
                </Button>
                <Button onClick={() => run('recall', { id: v.id, discard: true }, '已放弃暂存候选')}>
                  放弃暂存
                </Button>
              </div>
            </div>
          ))}
        </Sect>
      )}
      <Sect title="当前版本的决定">
        {p.decisions.length ? (
          <Table heads={['时间', '决定', '对象', '理由', '依据', '影响任务']}>
            {p.decisions.map((d, i) => (
              <tr key={i}>
                <td>{stamp(d.at)}</td>
                <td>
                  {
                    {
                      module: '复用模块',
                      linkProbe: '关联参考构建',
                      fit: '更新装配',
                      retireFit: '撤下装配',
                      basis: '基准待定',
                      bind: '重绑',
                      approve: '批准',
                      defer: '延后',
                      reject: '退回',
                      fixed: '固定位置',
                      manual: '手工调整',
                      hard: '硬约束',
                      preference: '偏好',
                      undo: '撤回',
                      unlock: '解锁',
                    }[d.choice]
                  }
                </td>
                <td>{d.action ? d.action.ref + ' → ' + d.action.to + ' mm' : '—'}</td>
                <td>{d.reason}</td>
                <td>{d.source}</td>
                <td>{d.affected?.length ?? '—'}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p>还没有人工决定。</p>
        )}
        {p.history.map((r) => (
          <div key={r.id} className="logline">
            <Status state={r.state} />　{r.action.ref} → {r.action.to} mm　{r.why || r.reason}{' '}
            <small>{short(r.id)}</small>
          </div>
        ))}
      </Sect>
    </>
  )
}
export function Delivery() {
  const { p, analysis, run, toast, available, busy, go, nativeJob, open, agenda } = useApp(),
    [extra, E] = useState(null),
    fab = analysis.review.fab
  const critical = agenda.rows.filter(
    (t) => t.project === p.id && (t.level === 'stop' || ['lot', 'sample', 'interpret', 'pilot'].includes(t.kind)),
  )
  const generating = ['running', 'cancelling'].includes(nativeJob?.state)
  const build = () => run('native', {}, '已开始生成，可以切换视图或取消发布')
  return (
    <>
      <Toolbar title="生产交付" detail="冻结评审资料，保留缺项与过期原因。">
        <Import kind="placement">导入坐标</Import>
        <Button onClick={() => open('mount')}>装配批次</Button>
        <Button
          tone="primary"
          icon={Archive}
          onClick={() => run('freeze', {}, '评审包已冻结，文件摘要校验通过')}
        >
          冻结评审包
        </Button>
      </Toolbar>
      <Notice tone="warn">仅供工程评审。缺少实物验证和生产签核，不能投产或下单。</Notice>
      {p.index&&<Production key={p.id+'/'+p.seq}/>}
      {critical.length > 0 && (
        <div className="agendaInbox">
          <ClipboardCheck size={17} />
          <span>
            本版交付前还有 {critical.length} 项需核对 · {critical[0].title}
          </span>
          <Button onClick={() => go('decisions', { localQueue: true })}>查看本版待办</Button>
        </div>
      )}
      <div className="flowgrid">
        <Sect title={p.index?"原工程附件齐套情况":"齐套情况"} action={<Tag tone="bad">禁止投产</Tag>}>
          {p.index&&<Notice>这里只统计原工程内的附件。上方的装配变体另行归档，不会改写原件或补齐投产签核。</Notice>}
          {analysis.review.rows.map(([k, v]) => (
            <KeyVal k={k} key={k}>
              {v}
            </KeyVal>
          ))}
          <div className="actions wrap">
            <Import kind="bom">导入装配 BOM</Import>
            <Import kind="manufacture">导入 Gerber</Import>
            <Button onClick={() => go('tools')}>补充资料</Button>
          </div>
          {(fab.bom > 0 || p.files.manufacture) && (
            <div className="subBlock">
              <h3>制造文件对照</h3>
              <KeyVal k="板框">{fab.edge}</KeyVal>
              <KeyVal k="钻孔">{fab.holes}</KeyVal>
              {fab.unknown.length > 0 && (
                <p>
                  缺制造商料号 · {fab.unknown.slice(0, 18).join('、')}
                  {fab.unknown.length > 18 ? ' 等' : ''}
                </p>
              )}
              {fab.mismatches.length > 0 && (
                <Notice tone="warn">{fab.mismatches.slice(0, 12).join(' · ')}</Notice>
              )}
              {(fab.error || fab.restrictions.length > 0) && (
                <p>{fab.error || '待补或待核对 · ' + fab.restrictions.join('、')}</p>
              )}
              <p>
                仅检查位号、可读封装、毫米制矩形板框及非金属化孔中心。无法仅凭外形判定铜层与当前版本一致。
              </p>
            </div>
          )}
        </Sect>
        <div>
          <Sect title="嘉立创工程副本">
            {p.kit ? (
              <>
                <p>
                  根据当前本地工作副本生成独立练习工程。通过嘉立创打开、保存、重开，复读器件、端点和贴装表。待审提案不写入。
                </p>
                <Button
                  icon={RefreshCw}
                  disabled={!available.eda || !!busy || generating || nativeJob?.state === 'isolated'}
                  onClick={build}
                >
                  {generating
                    ? '正在生成并复核…'
                    : available.eda
                      ? '生成并重开练习副本'
                      : '未检测到本地 CLI'}
                </Button>
                {nativeJob && (
                  <div className="subBlock">
                    <p>{nativeJob.message}</p>
                    {nativeJob.state === 'running' && (
                      <Button onClick={() => run('stopNative', { id: nativeJob.id })}>取消本次发布</Button>
                    )}
                    {nativeJob.state === 'isolated' && (
                      <>
                        <Notice tone="warn">
                          请检查工作区下的 native/{nativeJob.id}。当前操作不会自动再执行。
                        </Notice>
                        <Button onClick={() => run('ackNative', { id: nativeJob.id })}>
                          已核对隔离记录
                        </Button>
                      </>
                    )}
                  </div>
                )}
                {analysis.nativeReady && p.native.outputs && (
                  <p>已导出 · {p.native.outputs.join('、')}。练习板制造文件不替换已导入的正式资料。</p>
                )}
                {analysis.nativeReady && (
                  <div className="actions wrap">
                    <Download hash={p.native.hash} name="BoardPilot-EDA.zip" tone="primary">
                      下载可编辑工程
                    </Download>
                    <Tag>{p.native.version}</Tag>
                  </div>
                )}
              </>
            ) : (
              <Notice>导入项目只读。请从嘉立创手动导出完整工程归档。</Notice>
            )}
          </Sect>
          <Sect title="规则检查" action={<Evidence kind="drc" />}>
            <KeyVal k="适用范围">{analysis.review.rule}</KeyVal>
            {p.rules && (
              <>
                <p>
                  本次报告 {p.rules.violations.length} 条。
                  {p.priorRules
                    ? '旧问题 ' +
                      analysis.ruleChanges.old.length +
                      ' 条，新增 ' +
                      analysis.ruleChanges.added.length +
                      ' 条。'
                    : '尚无可比较的上一轮。'}
                </p>
                <details>
                  <summary>查看报告明细</summary>
                  {p.rules.violations.slice(0, 80).map((r, i) => (
                    <p key={i}>
                      {p.priorRules &&
                        (analysis.ruleChanges.added.some((a) => a.globalIndex === r.globalIndex)
                          ? '新增 · '
                          : '已有 · ')}
                      {r.errorType} · {r.obj1 || r.explanation}
                    </p>
                  ))}
                </details>
              </>
            )}
            <Import kind="drc">导入规则报告</Import>
          </Sect>
        </div>
      </div>
      <Sect title="冻结包历史">
        {p.releases.map((r, i) => (
          <div key={r.id} className="releaseItem">
            <div className="heading">
              <h3>
                Rev.{r.rev} · {r.variant} · {r.lot} 套
              </h3>
              <Tag tone={analysis.obsolete[i].length ? 'warn' : 'blue'}>
                {analysis.obsolete[i].length ? '已有变化' : '冻结快照'}
              </Tag>
            </div>
            <p>
              {stamp(r.at)} · {Object.keys(r.hashes).length} 份文件 · SHA-256 <code>{short(r.hash)}</code>
            </p>
            {analysis.obsolete[i].length > 0 && (
              <Notice tone="warn">需更新 · {analysis.obsolete[i].join('、')}</Notice>
            )}
            <div className="actions wrap">
              <Download hash={r.hash} name={'Review-' + short(r.hash) + '.zip'}>
                下载评审包
              </Download>
              <Button
                icon={Check}
                onClick={() => run('verify', { id: r.id }, '已复核本地清单与原始文件摘要')}
              >
                校验原包
              </Button>
              <label className="btn upload">
                校验外部副本
                <input
                  type="file"
                  accept=".zip"
                  onChange={async (e) => {
                    const f = e.target.files[0]
                    if (f) {
                      if (f.size > 8388608) return toast('外部校验上限 8 MB', true)
                      run('verify', { id: r.id, base64: await bytes64(f) }, '文件摘要全部匹配')
                    }
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            <details>
              <summary>查看冻结清单与限制</summary>
              <pre>{JSON.stringify({ missing: r.missing, hashes: r.hashes }, null, 2)}</pre>
            </details>
          </div>
        ))}
        {!p.releases.length && <p>尚未冻结。可在有缺项时保存评审包，后续改动不覆盖旧包。</p>}
      </Sect>
    </>
  )
}
export function Tools() {
  const { available, p, labels, open, go, load, planners } = useApp()
  return (
    <>
      <Toolbar title="资料与接入" detail="每次上传只读取你选择的文件，本机按内容摘要留存。">
        <Button icon={RefreshCw} onClick={() => load(p.id)}>
          刷新状态
        </Button>
        <IntakeButton />
        <Import kind="geometry" />
      </Toolbar>
      <SourcePanel />
      {p.rebind && <Binding key={p.rebind.ref} />}
      <Mapping />
      <div className="flowgrid">
        <Sect title="运行环境">
          <KeyVal k="嘉立创专业版">{available.eda ? '已找到 CLI · 需操作时连接' : '缺少客户端'}</KeyVal>
          <KeyVal k="本地模型">
            {available.model
              ? planners
                  .filter((t) => t.installed)
                  .map((t) => t.name)
                  .join(' / ')
              : '未安装 · 手动分工'}
          </KeyVal>
          <KeyVal k="云模型 / 商城直连">未配置 · 可手动导入</KeyVal>
          <p>
            未连接时仍能查看网表、报价和日志。安装专业版后设置 BOARDPILOT_EDA
            并重启。没有云密钥可手动分工，或按本机 README 配置模型。
          </p>
          <Button icon={ArrowRight} onClick={() => go('release')}>
            生成练习副本
          </Button>
        </Sect>
        <Sect title="支持的资料">
          <p>
            PCB 源码 .epcb2、嘉立创 .enet、CSV 报价与样机记录、C 头文件、需求及手册摘录、坐标表和 DRC 报告。
          </p>
          <p>
            文件仅作数据。可核对部分 Gerber
            板框和钻孔。工程归档及固件二进制只核摘要。不会执行代码、烧录或下单。
          </p>
        </Sect>
      </div>
      <Supply />
      <Sect title="当前项目文件">
        <Table heads={['类型', '来源文件 / 摘要', '所属版本', '大小', '操作']}>
          {Object.entries(labels).map(([k, label]) => (
            <tr key={k}>
              <td>{label}</td>
              <td>{p.files[k] ? <Evidence kind={k} /> : <small>未导入</small>}</td>
              <td>{p.files[k]?.rev || '—'}</td>
              <td>{p.files[k] ? (p.files[k].size / 1024).toFixed(1) + ' KB' : '—'}</td>
              <td>
                <Button
                  disabled={
                    (k === 'geometry' && !!p.g && !p.g.readOnly) ||
                    (!!p.index &&
                      (['source', 'pcb'].includes(k) || (k === 'sch' && p.index.mode === 'board')))
                  }
                  onClick={() => open('import', { kind: k })}
                >
                  {p.files[k] ? (k === 'geometry' ? '比较新版' : '替换') : '导入'}
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      </Sect>
      {!!p.archive.length && (
        <Sect title="历史原件">
          {p.archive.map((f, i) => (
            <KeyVal k={f.name + ' · ' + short(f.hash)} key={i}>
              <Download hash={f.hash} name={f.name} />
            </KeyVal>
          ))}
        </Sect>
      )}
    </>
  )
}
export function Library() {
  const { library, p, run, go } = useApp()
  const [title, T] = useState('先核对开孔基准、朝向和中心偏置'),
    [condition, C] = useState('同系列结构改版，且接口已唯一匹配'),
    [counter, R] = useState('')
  return (
    <>
      <Toolbar title="经验库" detail="保留判断依据和适用条件。每块新板重新确认。" />
      <FaultLibrary key={p.id+'/'+p.seq}/>
      <div className="flowgrid">
        <Sect title="基于最近一次决定保存建议">
          <Field label="建议" value={title} onChange={(e) => T(e.target.value)} />
          <Field label="适用前提" value={condition} onChange={(e) => C(e.target.value)} />
          <Button
            icon={BookOpen}
            tone="primary"
            onClick={() => run('lesson', { title, condition }, '建议已保存，不会自动套用坐标')}
          >
            保存经验
          </Button>
          <p>决定需要有人工来源。可在变更审查中确认，也可以从 PCB 页面记录手动位置。</p>
          <Button onClick={() => go('decisions')}>查看决定</Button>
        </Sect>
        <Sect title="本版引用">
          {p.notes.map((n) => (
            <p key={n.confirmed}>
              {n.title} · v{n.version} ·{' '}
              {library.some((x) => x.id === n.id && x.active) ? '已引用' : '已撤回，仅作历史'}
            </p>
          ))}
          {!p.notes.length && <p>本版尚未引用建议。</p>}
        </Sect>
      </div>
      <Sect title="可追溯建议">
        {!library.length && <p>暂无记录。</p>}
        {library.map((r) => (
          <div key={r.id} className="releaseItem">
            <div className="heading">
              <b>{r.title}</b>
              <Tag>
                {r.active ? '可复核' : '已撤回'} · v{r.version}
              </Tag>
            </div>
            <p>{r.condition}</p>
            <small>
              {r.source} · {r.evidence.source} · {r.evidence.reason}
            </small>
            {r.active ? (
              <>
                <Field label="反例或撤回原因" value={counter} onChange={(e) => R(e.target.value)} />
                <div className="actions wrap">
                  <Button onClick={() => run('adopt', { id: r.id }, '已记录本次引用')}>本版引用</Button>
                  <Button onClick={() => run('revoke', { id: r.id, counter }, '建议已撤回')}>
                    记录反例并撤回
                  </Button>
                </div>
              </>
            ) : (
              <p>{r.counter}</p>
            )}
          </div>
        ))}
      </Sect>
    </>
  )
}
