import{Retest}from'./Retest'
import {CapacitorReview} from './CapacitorReview'
import {OrderReview} from './OrderReview'
import {omitted}from'../core/pricing.mjs'
import{Endurance}from'./Endurance'
import {pinText}from'../core/sources.mjs'
import {ArmBuild}from'./ArmBuild'
import { LogOpinion } from './Agenda'
import React, { useState, useEffect } from 'react'
import { Supply } from './Supply'
import { ModulePanel } from './Module'
import { Budget } from './Budget'
import {
  useApp,
  Toolbar,
  Field,
  Button,
  Table,
  Import,
  Download,
  Tag,
  Empty,
  Notice,
  KeyVal,
  mm,
  money,
  short,
  Evidence,
  Sect,
  toRows,
  stamp,
} from './shared'
import {
  ArrowRight,
  ArrowLeftRight,
  Plus,
  ClipboardCheck,
  FileDown,
  FlaskConical,
  Check,
  Save,
  Cable,
  ArrowUpRight,
  Search,
  RefreshCw,
  ScanLine,
  X,
  Microchip,
  SquareTerminal,
  Copy,
} from 'lucide-react'
export function Plan() {
  const { p, run, analysis, open, go } = useApp()
  const [compare, show] = useState(false)
  const [source, S] = useState(p.plan.source),
    [rows, R] = useState(p.reqs),
    [modules, M] = useState(p.plan.modules),
    [it, I] = useState(p.plan.interfaces.join('\n')),
    [notes, N] = useState(p.plan.notes),
    [cap, C] = useState(p.plan.capacity || ''),
    [current, A] = useState(p.plan.current || '')
  const edit = (set, a, i, r) => set(a.map((v, n) => (i === n ? { ...v, ...r } : v)))
  async function save() {
    const v = await run(
      'savePlan',
      { source, rows, notes, modules, interfaces: toRows(it), capacity: cap, current },
      '已保存方案与检查映射',
    )
    if (v) R(v.p.reqs)
  }
  useEffect(() => {
    S(p.plan.source)
    R(p.reqs)
  }, [p.files.input?.hash])
  const changed = source !== p.plan.source
  const missing = modules.flatMap((m) =>
    [!m.domain && m.name + ' 电源域', !m.level && m.name + ' 电平', !m.license && m.name + ' 授权'].filter(
      Boolean,
    ),
  )
  return (
    <>
      <Toolbar title="需求与方案" detail="从原始要求追到验证办法和接口。">
        {!compare && <Import kind="input">导入需求</Import>}
        <Download type="draft" name="design.json">
          导出已存草案
        </Download>
        {!compare && (
          <Button tone="primary" icon={Save} onClick={save}>
            保存方案
          </Button>
        )}
      </Toolbar>
      <div className="tabs planTabs">
        <button aria-pressed={!compare} onClick={() => show(false)}>
          要求与接口
        </button>
        <button aria-pressed={compare} onClick={() => show(true)}>
          A / B 方案预算
        </button>
      </div>
      {compare ? (
        <Budget key={p.files.budget?.hash} />
      ) : (
        <>
          <div className="flowgrid">
            <div>
              <Sect title="需求原文" action={<Evidence kind="input" />}>
                <textarea
                  aria-label="需求原文"
                  rows="5"
                  value={source}
                  placeholder="粘贴客户要求，每条保留原文和来源行号。"
                  onChange={(e) => S(e.target.value)}
                />
                <div className="actions end">
                  <Button onClick={save} icon={RefreshCw}>
                    按原文更新要求
                  </Button>
                </div>
                {changed && (
                  <Notice tone="warn">保存后将按新原文重建下方要求。尚未保存的逐条改动会被替换。</Notice>
                )}
              </Sect>
              <Endurance value={analysis.endurance}/>
              <Sect title="需求与验证映射">
                {rows.map((r, i) => (
                  <div className="req" key={i}>
                    <div className="heading">
                      <small>
                        原文 L{r.line} · {r.source}
                      </small>
                      <select
                        aria-label={'要求类型 ' + (i + 1)}
                        disabled={changed}
                        value={r.kind}
                        onChange={(e) => edit(R, rows, i, { kind: e.target.value })}
                      >
                        {['目标', '硬约束', '偏好', '未知'].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      aria-label={'要求 ' + (i + 1)}
                      value={r.text}
                      disabled={changed}
                      onChange={(e) => edit(R, rows, i, { text: e.target.value })}
                    />
                    <Field
                      label="验证办法"
                      disabled={changed}
                      value={r.verify}
                      onChange={(e) => edit(R, rows, i, { verify: e.target.value })}
                    />
                  </div>
                ))}
                {!rows.length && <Empty title="还没有需求" detail="添加原文后，按行和句子提取要求。" />}
              </Sect>
            </div>
            <div>
              <Sect title="续航估算" action={<Tag tone="warn">未实测</Tag>}>
                <div className="fields">
                  <Field
                    label="可用容量 / mAh"
                    value={cap}
                    placeholder="待补"
                    type="number"
                    onChange={(e) => C(e.target.value)}
                  />
                  <Field
                    label="平均电流 / mA"
                    value={current}
                    placeholder="待补"
                    type="number"
                    onChange={(e) => A(e.target.value)}
                  />
                </div>
                {+cap > 0 && +current > 0 ? (
                  <Notice>估算 {(+cap / +current).toFixed(1)} 小时。请用实际工况复验。</Notice>
                ) : (
                  <Notice tone="warn">
                    {!(+cap > 0) && '缺电池可用容量。'}
                    {!(+current > 0) && '缺平均电流或负载曲线。'}
                  </Notice>
                )}
              </Sect>
              <Sect
                title="模块与接口"
                action={
                  <Button
                    icon={Plus}
                    onClick={() => M([...modules, { name: '', level: '', domain: '', license: false }])}
                  >
                    添加
                  </Button>
                }
              >
                <div className="moduleChain">
                  {modules.map((m, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <ArrowLeftRight size={16} />}
                      <span>{m.name || '未命名'}</span>
                    </React.Fragment>
                  ))}
                </div>
                {modules.map((m, i) => (
                  <div className="moduleEdit" key={i}>
                    <div className="actions">
                      <input
                        aria-label={'模块 ' + (i + 1)}
                        placeholder="模块名称"
                        value={m.name}
                        onChange={(e) => edit(M, modules, i, { name: e.target.value })}
                      />
                      <Button
                        icon={X}
                        label="移除模块"
                        onClick={() => M(modules.filter((_, n) => n !== i))}
                      />
                    </div>
                    <div className="fields">
                      <Field
                        label="电源域"
                        value={m.domain}
                        onChange={(e) => edit(M, modules, i, { domain: e.target.value })}
                      />
                      <Field
                        label="电平"
                        value={m.level}
                        onChange={(e) => edit(M, modules, i, { level: e.target.value })}
                      />
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={m.license}
                        onChange={(e) => edit(M, modules, i, { license: e.target.checked })}
                      />
                      已确认模块授权
                    </label>
                  </div>
                ))}
                {missing.length > 0 && (
                  <Notice tone="warn">不能自动复用。待补 {missing.join('、')}。</Notice>
                )}
                <Field label="接口及端点，每行一组">
                  <textarea
                    rows={4}
                    value={it}
                    onChange={(e) => I(e.target.value)}
                    placeholder="控制器 SDA ↔ 传感器 SDA"
                  />
                </Field>
                <Field label="架构取舍与待办">
                  <textarea rows={3} value={notes} onChange={(e) => N(e.target.value)} />
                </Field>
                <p className="muted">草案可编辑。没有生成新原理图。</p>
                <Button onClick={() => go('signals')}>查看已导入的原理图网络</Button>
              </Sect>
            </div>
          </div>
        </>
      )}
    </>
  )
}
function NetChanges({ diff, select }) {
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const needle = query.trim().toLowerCase()
  const rows = needle
    ? diff.filter((v) =>
        [v.name, v.renamed, ...v.removed, ...v.added].join(' ').toLowerCase().includes(needle),
      )
    : diff
  const start = offset < rows.length ? offset : 0
  const count = 10
  return (
    <div className="signalChanges">
      <div className="heading">
        <Tag tone="warn">{diff.length} 项差异</Tag>
        <small>按网络名跳到端点，按位号回板图。</small>
      </div>
      {diff.length > count && (
        <input
          type="search"
          aria-label="在差异中查找"
          placeholder="网络名、位号或引脚"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOffset(0)
          }}
        />
      )}
      {!rows.length ? (
        <p>没有匹配的差异，试试清空搜索。</p>
      ) : (
        <Table heads={['网络', '原理图独有', 'PCB 独有']}>
          {rows.slice(start, start + count).map((v) => (
            <tr key={v.name}>
              <td>
                <button className="link" onClick={() => select(v.name)}>
                  {v.name}
                </button>
              </td>
              {v.renamed ? (
                <td colSpan={2}>
                  端点相同，PCB 名为{' '}
                  <button className="link" onClick={() => select(v.renamed)}>
                    {v.renamed}
                  </button>
                </td>
              ) : (
                <>
                  <td>{v.removed.length ? v.removed.join('、') : '—'}
                    {v.multiplicity?.map(t=><small key={t.endpoint} className="sourceLine" title={t.sch.join('、')}>{t.endpoint} × {t.sch.length}</small>)}</td>
                  <td>{v.added.length ? v.added.join('、') : '—'}
                    {v.multiplicity?.map(t=><small key={t.endpoint} className="sourceLine" title={t.pcb.join('、')}>{t.endpoint} × {t.pcb.length}</small>)}
                    {v.multiplicity?.length>0&&<small>同号数量不同，请查封装</small>}</td>
                </>
              )}
            </tr>
          ))}
        </Table>
      )}
      {rows.length > count && (
        <div className="actions wrap">
          <Button disabled={!start} onClick={() => setOffset(start - count)}>
            上一页
          </Button>
          <span>
            {start + 1}–{Math.min(start + count, rows.length)} / {rows.length}
          </span>
          <Button disabled={start + count >= rows.length} onClick={() => setOffset(start + count)}>
            下一页
          </Button>
        </div>
      )}
    </div>
  )
}
export function Signals() {
  const { p, nav, go, run, analysis, open } = useApp()
  const [target, T] = useState(p.fw.target),
    [q, Q] = useState('')
  useEffect(() => T(p.fw.target), [p.fw.target])
  const focusSignal = (name) => {
    Q('')
    go('signals', { signal: name })
    document.querySelector('.signalTrace')?.scrollIntoView({ block: 'start' })
  }
  const rows = analysis.trace.filter((t) =>
    (t.name + ' ' + [...(t.sch || []), ...(t.pcb || [])].map((r) => r.ref + '.' + r.pin).join(' '))
      .toLowerCase()
      .includes(q.toLowerCase()),
  )
  const active = rows.find((t) => t.name === nav.signal) || rows[0]
  const tabRows = rows.slice(0, 35)
  if (active && !tabRows.includes(active)) tabRows[34] = active
  const mismatch = analysis.trace.filter((x) => x.mismatch),
    keep = p.keep === 'pcb'
  const issue = p.sch.filter((r) => r.board === p.board && r.state !== 'connected')
  return (
    <>
      <Toolbar title="原理图与固件" detail="核对原理图、PCB 网表与代码定义。">
        {p.index?.mode !== 'board' && <Import kind="sch">原理图网表</Import>}
        {!p.index && <Import kind="pcb">PCB 网表</Import>}
        <Import kind="fw">固件头文件</Import>
      </Toolbar>
      {p.index && (
        <div className="agendaInbox">
          <FileDown size={16} />
          <span>
            {p.index.boardName} · {p.index.pcbName} ·{' '}
            {p.index.enet
              ? '器件按原理图 ID 关联，仍需核对导出时间和网络作用域。'
              : '缺原理图网表，当前只显示已有板图资料。'}
          </span>
          <Button onClick={() => go('tools')}>查看工程来源</Button>
        </div>
      )}
      <ArmBuild/>
      <ModulePanel />
      <div className="flowgrid">
        <div>
          <Sect
            title="信号追踪"
            action={<Tag tone={mismatch.length ? 'warn' : 'blue'}>{mismatch.length} 项引脚冲突</Tag>}
          >
            <input
              className="signalTrace"
              type="search"
              aria-label="查找信号"
              value={q}
              onChange={(e) => Q(e.target.value)}
              placeholder="按网络、引脚、测试点查找"
            />
            <div className="tabs">
              {tabRows.map((t) => (
                <button
                  aria-pressed={active === t}
                  key={t.name}
                  onClick={() => go('signals', { signal: t.name })}
                >
                  {t.name}
                </button>
              ))}
            </div>
            {rows.length > 35 && (
              <p className="muted">已显示 35 / {rows.length} 个网络，输入位号或引脚可缩小范围。</p>
            )}
            {active ? (
              <>
                <div className="netDiagram">
                  {active.ends.map((r) => (
                    <button
                      key={r.line + r.ref + r.pin}
                      onClick={() => go('board', { selected: r.ref, signal: active.name })}
                    >
                      <Microchip size={21} />
                      <b>{r.ref}</b>
                      <code>{r.pin}</code>
                    </button>
                  ))}
                </div>
                <KeyVal k="当前网络">
                  {active.name} · {active.tests.join(' / ') || '无唯一测试点'}
                </KeyVal>
                {active.reason && <Notice tone="warn">{active.reason}。不生成该信号的自动修改。</Notice>}
                <Table heads={['来源', '端点', '板卡 / 图页']}>
                  {[
                    ...(active.sch || []).map((x) => ['原理图', x]),
                    ...(active.pcb || []).map((x) => ['PCB', x]),
                  ].map(([label, r], i) => (
                    <tr key={i}>
                      <td>{label}</td>
                      <td>
                        <button
                          className="link"
                          onClick={() => go('board', { selected: r.ref, signal: active.name })}
                        >
                          {r.ref.includes('.') || String(r.pin).includes('.')
                            ? '位号「' + r.ref + '」 引脚「' + r.pin + '」'
                            : r.ref + '.' + r.pin}
                        </button>
                      </td>
                      <td title={r.line}>
                        {p.index?.boardName || r.board} / {r.page}
                        {r.unit&&<small className="sourceLine">单元 {r.unit} · {r.symbolPin||r.logicalPin} → 焊盘 {r.pin}{r.pinLine?' · 库 L'+r.pinLine:''}</small>}
                        {r.sourceDocument && (
                          <small className="sourceLine">
                            {r.sourceDocument} · L{r.sourceLine}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
                <Button icon={FlaskConical} onClick={() => go('bench', { signal: active.name })}>
                  查看样机记录
                </Button>
              </>
            ) : (
              <Empty title="没有匹配的端点" detail="先导入两侧网表，或清空搜索。" />
            )}
          </Sect>
          <Sect title="两侧差异" action={<Evidence kind="sch" />}>
            {issue.some(t=>t.issue)&&<Notice tone="warn">有 {issue.filter(t=>t.issue).length} 个端点无法映射。下方仅比较可确认的端点，不能据此认定新增或移除。</Notice>}
            {analysis.diff === null ? (
              <Notice>缺可读网表或非空端点，无法判断。</Notice>
            ) : analysis.diff.length ? (
              <NetChanges
                key={p.id + (p.files.sch?.hash || '') + (p.files.pcb?.hash || '')}
                diff={analysis.diff}
                select={focusSignal}
              />
            ) : (
              <p>已导入的有网端点一致。完整电气规则还需独立核验。</p>
            )}
            <PinIssues key={p.id+p.files.sch?.hash} rows={issue}/>
            <Evidence kind="pcb" />
          </Sect>
        </div>
        <div>
          <Sect title="固件目标" action={<Evidence kind="fw" />}>
            <div className="actions">
              <input
                aria-label="固件目标"
                value={target}
                onChange={(e) => T(e.target.value)}
                placeholder="选择已展开的构建目标"
              />
              <Button onClick={() => run('firmware', { keep: p.keep, target }, '已记录目标')}>
                确认目标
              </Button>
            </div>
            <div className="codeView">
              {p.fw.text
                .split(/\r?\n/)
                .slice(0, 400)
                .map((line, i) => {
                  const r = analysis.trace.find((t) => t.line === i + 1)
                  return (
                    <button
                      key={i}
                      className={active && active === r ? 'current' : ''}
                      disabled={!r}
                      onClick={() => go('signals', { signal: r.name })}
                    >
                      <span>{i + 1}</span>
                      {line}
                    </button>
                  )
                })}
            </div>
            <div className="tabs">
              {[
                ['pcb', '保留硬件'],
                ['firmware', '保留固件'],
              ].map(([k, n]) => (
                <button
                  key={k}
                  aria-pressed={p.keep === k}
                  onClick={() => run('firmware', { keep: k, target })}
                >
                  {n}
                </button>
              ))}
            </div>
            {mismatch.map((t) => (
              <div key={t.name} className="codeDiff">
                <button onClick={() => go('signals', { signal: t.name })} className="link">
                  {t.name} · {p.fw.name} L{t.line}
                </button>
                {keep ? (
                  <>
                    <code className="minus">− {t.source}</code>
                    <code className="plus">+ {t.proposed}</code>
                  </>
                ) : (
                  <p>
                    复核 {t.name} 的 {pinText(t.pin)} → {pinText(t.value)}，检查电平、复用、原理图同步和重布。
                  </p>
                )}
              </div>
            ))}
            {!mismatch.length && <p className="muted">没有可生成的差异。请核对目标板和单一宏定义。</p>}
            {mismatch.length > 0 && (
              <Download type="patch" name={keep ? 'firmware.patch' : 'reroute.txt'} tone="primary">
                {keep ? '导出最小补丁' : '导出硬件改线清单'}
              </Download>
            )}
          </Sect>
          <Sect
            title="构建与通信"
            action={
              <Tag>
                {analysis.probe.state === 'bound'
                  ? '已关联参考构建'
                  : analysis.probe.state === 'stale'
                    ? '旧关联待复核'
                    : '未关联'}
              </Tag>
            }
          >
            <Notice>本板原件保持不变。可核对 K3 的独立 RP2040 参考构建。板上通信未实测。</Notice>
            <Button icon={FlaskConical} onClick={() => open('probe')}>
              核对固件构建
            </Button>
          </Sect>
        </div>
      </div>
    </>
  )
}
export function Parts() {
  const { p, run, analysis, go, inspectUsage } = useApp()
  const deadline=analysis.procurement.recheck
  const [expired,X]=useState(false)
  useEffect(()=>{
    let timer
    const tick=()=>{
       const left=deadline==null?null:deadline-Date.now()
       X(left!=null&&left<=0)
       if(left>0)timer=setTimeout(tick,Math.min(left+25,60000))
    }
    tick();return()=>clearTimeout(timer)
  },[deadline])
  const [lot, L] = useState(p.lot),
    [ref, R] = useState(p.ref),
    [dnp, D] = useState(p.dnp)
  useEffect(() => {
    R(p.ref)
    L(p.lot)
    D(p.dnp)
  }, [p.ref, p.lot, p.dnp, p.files.parts?.hash])
  const change = () =>
    run('quote', { ref, lot, dnp, candidate: p.ref === ref ? p.candidate : null }, '已重新核算采购范围')
  return (
    <>
      <Toolbar title="物料与采购" detail="以第一条报价作目录参考，按全批换料比较。">
        <Import kind="manual">手册摘录</Import>
        <Import kind="parts">物料与报价</Import>
      </Toolbar>
      <Supply minimal />
      {p.parts.length ? (
        <>
          <OrderReview key={p.id+p.seq} expired={expired}/>
          <Sect title="批量核算" action={<Evidence kind="parts" />}>
            <div className="actions wrap bottom">
              <Field label="位号">
                <select value={ref} onChange={(e) => {R(e.target.value);D(omitted(p,e.target.value))}}>
                  {[...new Set(p.parts.map((r) => r.ref))].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="生产数量（套）"
                value={lot}
                type="number"
                min="1"
                onChange={(e) => L(e.target.value)}
              />
              <label className="check">
                <input type="checkbox" checked={dnp||!!p.parts.find(r=>r.ref===ref)?.dnp} disabled={!!p.parts.find(r=>r.ref===ref)?.dnp} onChange={(e) => D(e.target.checked)} />
                此位号不装
              </label>
              <Button tone="primary" icon={RefreshCw} onClick={change}>
                重新核算
              </Button>
            </div>
            <div className="heading">
              <h3>
                {p.ref} · {p.lot} 套 · 单独试算
              </h3>
              <span className="muted">本位号独立占用库存，合并订单请看上方</span>
            </div>
            {!analysis.prices.length&&<Notice tone="warn">先核对装配关系和批量，再进行位号试算。</Notice>}
            <Table
              heads={[
                '料号 / 来源',
                '规格',
                '净需 / 采购',
                '供应库存',
                '可贴库存',
                '采购单价',
                '采购金额',
                '比原料',
                '供应缺口',
                '操作',
              ]}
            >
              {!expired&&analysis.prices.map((r, i) => (
                <tr key={r.line}>
                  <td>
                    <button className="link" onClick={() => inspectUsage(r.part)}>
                      {r.part}
                    </button>
                    <small>
                      L{r.line} · {r.source || p.files.parts.name} {r.date}
                    </small>
                  </td>
                  <td>
                    {r.nominal} / {r.pack}
                  </td>
                  <td>
                    {r.demand} / {r.order}
                    <small>
                      损耗 +{r.extra} · {r.moq ?? 1} 起 · × {r.multiple ?? 1}
                    </small>
                  </td>
                  <td>{r.stock ?? '未知'}</td>
                  <td>
                    {r.assembly ?? '未知'}
                    {r.assemblyGap > 0 && <small>缺 {r.assemblyGap}</small>}
                  </td>
                  <td>
                    {r.unitCNY?"¥ "+r.unitCNY:money(r.fen)}
                    <small>{r.tier} 件起</small>
                  </td>
                  <td>{money(r.cost)}{r.exactCNY&&r.exactCNY!==(r.cost/100).toFixed(2)&&<small>未取整 {r.exactCNY}</small>}</td>
                  <td>{i ? (r.delta > 0 ? '+' : '') + money(r.delta) : '目录参考'}</td>
                  <td>
                    <Tag tone={r.gap !== 0 || r.expired ? 'warn' : 'ok'}>{r.availability}</Tag>
                  </td>
                  <td>
                    {i ? (
                      <Button
                        onClick={() =>
                          run(
                            'quote',
                            {
                              ref: p.ref,
                              lot: p.lot,
                              dnp: p.dnp,
                              candidate: p.candidate === r.part ? null : r.part,
                            },
                            '采购候选已更新',
                          )
                        }
                      >
                        {p.candidate === r.part ? '撤下候选' : '存为候选'}
                      </Button>
                    ) : (
                      '原料'
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <Notice>
              按导入快照估算。可贴库存单独比较含损耗的需求。缺货时金额仅供参考。点击料号追查本机项目、评审包和样机。保存候选不会替换设计或实装。
            </Notice>
          </Sect>
          <CapacitorReview key={p.id+p.seq}/>
          <div className="flowgrid">
            <Sect title="替代依据">
              {analysis.prices.slice(1).map((r) => (
                <div key={r.line}>
                  <KeyVal k={r.part}>{analysis.electrical.items.find(t=>t.part===r.part)?.doc?analysis.electrical.items.find(t=>t.part===r.part).state:r.equivalence}</KeyVal>
                  <p>{analysis.electrical.items.find(t=>t.part===r.part)?.doc?'按上方电气证据核对，未改变设计。':r.bias || '同标称和封装不足以证明电气等价。补充工作条件与手册证据后再复核。'}</p>
                </div>
              ))}
              <Button onClick={() => go('board', { selected: p.ref })}>在 PCB 上定位 {p.ref}</Button>
            </Sect>
            <Sect title="设计与实装">
              <KeyVal k="采购候选">{p.candidate || '未选'}</KeyVal>
              {p.samples.map((s) => (
                <KeyVal key={s.id} k={s.id + ' · ' + s.ref}>
                  {s.part} · {s.build}
                </KeyVal>
              ))}
              <Button onClick={() => go('bench')}>核对样机差异</Button>
            </Sect>
          </div>
        </>
      ) : (
        <Empty title="尚无报价" detail="先导入报价表。没有的价格和库存保留未知。">
          <Import kind="parts">选择文件</Import>
        </Empty>
      )}
      {!!p.manual.length && (
        <Sect title="手册摘录" action={<Evidence kind="manual" />}>
          {p.manual.slice(0, 120).map((r) => (
            <p key={r.line}>
              L{r.line}　{r.text}
            </p>
          ))}
        </Sect>
      )}
    </>
  )
}
export function Bench() {
  const { p, run, analysis, go, open, nav, download } = useApp()
  const [sel, S] = useState(p.samples.find((s) => s.id === nav.sample)?.id || p.samples[0]?.id || ''),
    [sid, I] = useState(''),
    [ref, R] = useState(p.ref||''),
    [part, A] = useState(''),
    [build, B] = useState(''),
    [note, N] = useState(''),
    [test, C] = useState('')
  const sample = p.samples.find((s) => s.id === sel)
  const marked = new Set(analysis.flagged)
  const testKey = (r) => JSON.stringify([r.sample, r.point, r.channel, r.condition, r.unit])
  const currentTests = new Set(p.logs.filter((_, i) => analysis.logs[i] === '条件匹配').map(testKey))
  const rowLabel = (r, i) =>
    analysis.logs[i] === '需复测' && currentTests.has(testKey(r))
      ? '历史 · 本轮有同条件记录'
      : analysis.logs[i]
  const benchMap = new Map(analysis.bench.map((x) => [x.id, x]))
  useEffect(() => {
    if (nav.log) document.getElementById('line-' + nav.log)?.scrollIntoView({ block: 'center' })
  }, [nav.log])
  useEffect(() => {
    A(sample?.part || '')
    B(sample?.build || '')
    N('')
  }, [sel, sample?.epoch])
  async function save() {
    const v = await run(
      sample ? 'rework' : 'sample',
      { sample: sample ? sel : sid, ref, part, build, note },
      sample ? '已记录实物变化，检查相关旧记录' : '已登记样机',
    )
    if (v && !sample) {
      S(sid)
      I('')
    }
  }
  return (
    <>
      <Toolbar title="样机与验证" detail="每台实物独立留档。测试结论只跟随板号、实装、构建和条件。">
        <Button icon={FlaskConical} onClick={() => open('scope')}>
          测量与复测
        </Button>
        <Import kind="log">导入测试日志</Import>
        <Button icon={Plus} onClick={() => S('')}>
          新增样机
        </Button>
      </Toolbar>
      <div className="flowgrid">
        <div>
          <Sect title="样机对照">
            <Table heads={['板号', '硬件', '实装', '构建', '记录']}>
              {p.samples.map((s) => (
                <tr key={s.id} className={sel === s.id ? 'highlight' : ''}>
                  <td>
                    <button className="link" onClick={() => S(s.id)}>
                      {s.id}
                    </button>
                  </td>
                  <td>Rev.{s.rev}</td>
                  <td>
                    {s.ref} · {s.part}
                  </td>
                  <td>{s.build}</td>
                  <td>
                    {benchMap.get(s.id)?.attention > 0 && (
                      <Tag tone="warn">待判读 {benchMap.get(s.id).attention} 行</Tag>
                    )}
                    {benchMap.get(s.id)?.retest ? (
                      <Tag tone="warn">待补测</Tag>
                    ) : (
                      <Tag tone="blue">有匹配记录</Tag>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <p className="muted">点击板号选择样机。练习记录来自样例，不能作为真实测量证据。</p>
          </Sect>
          <Sect title="原始记录" action={<Evidence kind="log" />}>
            {p.logs.map((l, i) => (
              <div
                key={l.id}
                id={'line-' + l.id}
                className={'logline' + (nav.log === l.id ? ' targetLine' : '')}
              >
                <div className="heading">
                  <b>
                    {l.sample || '未指定'} · {l.build || '构建未知'}
                  </b>
                  <Tag
                    tone={
                      analysis.logs[i] === '条件匹配'
                        ? 'blue'
                        : rowLabel(l, i) === '历史 · 本轮有同条件记录'
                          ? ''
                          : 'warn'
                    }
                  >
                    {rowLabel(l, i)}
                  </Tag>
                </div>
                <p>
                  <button
                    className="link"
                    onClick={() =>
                      go('signals', {
                        signal: analysis.trace.find((r) => r.tests.includes(l.point))?.name || l.channel,
                      })
                    }
                  >
                    {l.point} / {l.channel}
                  </button>
                  {' · '}
                  <strong>{l.result}</strong> {l.unit} · {l.condition || '无条件'} · {l.time}
                </p>
                <button
                  className="rowSource"
                  onClick={() => download('object', l.hash, l.file)}
                  title="下载这条记录的原始文件"
                >
                  <FileDown size={13} />
                  &nbsp; {l.file} L{l.line} · {short(l.hash)}
                </button>
                {marked.has(l.id) && <LogOpinion row={l} active={analysis.logs[i] === '条件匹配'} />}
                {!l.linked && (
                  <div className="actions">
                    <input
                      placeholder="核对后填写测试条件"
                      aria-label="手动关联条件"
                      value={test}
                      onChange={(e) => C(e.target.value)}
                    />
                    <Button
                      disabled={!sel}
                      onClick={() =>
                        run('bindLog', { log: l.id, sample: sel, condition: test }, '已人工关联')
                      }
                    >
                      关联到 {sel || '指定样机'}
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {!p.logs.length && <p>请导入带原始板号与构建记录的 CSV，或手动关联。</p>}
          </Sect>
        </div>
        <div>
          <Sect title={sample ? '记录 ' + sel + ' 的变化' : '登记样机'}>
            {!sample && (
              <div className="fields">
                <Field label="板号" value={sid} onChange={(e) => I(e.target.value)} />
                <Field label="观察位号" value={ref} onChange={(e) => R(e.target.value)} />
              </div>
            )}
            <div className="fields">
              <Field
                label={(sample?.ref || ref) + ' 实装料号'}
                value={part}
                onChange={(e) => A(e.target.value)}
              />
              <Field label="固件构建" value={build} onChange={(e) => B(e.target.value)} />
            </div>
            <Field label="手改、飞线或实验记录">
              <textarea rows="3" value={note} onChange={(e) => N(e.target.value)} />
            </Field>
            <Button tone="primary" onClick={save}>
              {sample ? '保存实物变化' : '登记样机'}
            </Button>
            {sample?.changes.map((c, i) => (
              <div key={i} className="logline">
                <b>
                  {c.before.part} → {c.after.part} · {c.before.build} → {c.after.build}
                </b>
                <p>{c.note}</p>
                <small>{stamp(c.at)}</small>
              </div>
            ))}
          </Sect>
          <Retest selected={sel}/>
          <Sect title="下一步验证">
            <Notice tone="warn">
              根因未知。只改变一项条件，保留另一台作对照。换料与刷固件同时发生时，分别固定固件比较装配，再固定装配比较固件。
            </Notice>
            {sample && (
              <Button
                onClick={() =>
                  run(
                    'request',
                    { sample: sel, note: note || '记录问题并分开核对实装与固件影响，复现后复审设计' },
                    '已加入变更请求',
                  )
                }
              >
                创建变更请求
              </Button>
            )}
            {p.requests.map((r) => (
              <p key={r.at}>
                {r.sample} · {r.note} · {r.state}
              </p>
            ))}
          </Sect>
        </div>
      </div>
    </>
  )
}

function PinIssues({rows}){
 const [query,Q]=useState(''),[limit,L]=useState(50)
 const filtered=rows.filter(v=>[v.ref+'.'+v.pin,v.name,v.page,v.sourceDocument,v.unit,v.issue].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
   .sort((a,b)=>Number(!!b.issue)-Number(!!a.issue))
 const labels={nc:'明确未连接',missing:'缺器件库信息',suspect:'悬空嫌疑，需核对 NC 标记',unknown:'未知，需查原始资料'}
 return <details open={rows.some(v=>v.issue)}>
   <summary>其他引脚 · {rows.length}</summary>
   {rows.length>0&&<>
     <input aria-label="筛选其他引脚" placeholder="位号、引脚或图页" value={query} onChange={e=>{Q(e.target.value);L(50)}}/>
     <Table heads={['引脚','图页 / 单元','情况']}>
      {filtered.slice(0,limit).map((r,i)=><tr key={i}>
       <td><span>{r.ref}.{r.pin}</span><small className="sourceLine">{r.name}</small></td>
       <td>{r.sourceDocument?.split('/').at(-1)||r.page||'未定位'} {r.unit}{r.sourceLine?' · L'+r.sourceLine:''}</td>
       <td>{r.issue||labels[r.state]||'待核'}</td>
      </tr>)}
     </Table>
     {limit<filtered.length&&<Button onClick={()=>L(limit+50)}>显示更多，剩余 {filtered.length-limit} 条</Button>}
     {!filtered.length&&<p>没有匹配的引脚</p>}
   </>}
 </details>
}
