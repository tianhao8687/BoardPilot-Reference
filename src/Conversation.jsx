import {BatchReview} from './Batches'
import {RouteReview} from './Routes'
import {LotReview} from './Lots'
import {AnchorPicker,AnchorOutcome} from './Anchor'
import {Crosshair} from 'lucide-react'
import {suggestion} from '../core/object-key.mjs'
import {Invitations} from './Collaboration'
import {DialogMenu} from './DialogTurn'
import {LocalOutcome,ExplicitTotal} from './Outcomes'
import {Materials} from './Materials'
import {engineeringText} from '../core/request.mjs'
import {PinLink,EvidenceLink,Citation} from './Inspection'
import{quoteTime,nextQuoteChange}from'../core/pricing.mjs'
import {pinText}from'../core/sources.mjs'
import {Assignment}from'./Assignments'
import React,{useState,useEffect,useRef,useLayoutEffect} from 'react'
import {ArrowRight,ArrowDown,Plus,ChevronRight,ChevronDown,Copy,Check,CircleCheck,FileText,ArrowUp,Square,LoaderCircle,LockKeyhole,ShieldCheck,Link2,X,Cpu,SquarePen,History,ClipboardList,ScanLine,NotebookPen,FileInput,Hand,OctagonAlert,PlayCircle,Paperclip,RotateCcw,Clock3,Eye,Menu,FileDown,TriangleAlert,FileSearch2,ScrollText} from 'lucide-react'
import {useApp,short,stamp,mm,money,stateLabel} from './shared'
import {useDesk,Icon,Ref,names,fmt} from './Studio'
import {Delta,RecordDownload} from './StudioTools'
import {Replan} from './Replan'
function Tasks({items,caption}){
  const {open,go}=useApp()
  if(!items.length)return null
  return <details className="dReceipt">
    <summary><CircleCheck size={15}/>{caption||items.length+' 项工具记录'} <ChevronRight className="dCaret" size={14}/></summary>
    <div className="dJobs">{items.map(j=><button key={j.id} onClick={()=>open('task',{id:j.id})}>
      <span>{names[j.role]} <small>第 {j.run} 轮</small></span>
      <span>{j.reason||j.result?.summary||j.goal}</span><small>{stateLabel[j.state]||j.state}</small>
    </button>)}
      <button className="dLink" onClick={()=>go('tasks')}>进入 Agent 协作 <ArrowRight size={14}/></button></div>
  </details>
}
function Trace({rows=[],turn}){
  const {p,go}=useApp()
  const {group}=useDesk()
  const old=turn&&turn.basis!==group.stamp
  const scoped=rows.filter(r=>r.bound)
  const omitted=rows.length-scoped.length
  if(scoped.length)rows=scoped
  const errors=rows.filter(t=>t.mismatch&&!t.reason),missing=rows.filter(t=>t.reason)
  const sensor=p.g?.parts.find(c=>c.kind==='sensor')?.ref || rows.flatMap(t=>t.sch||[]).find(r=>r.pin===r.name)?.ref
  if(p.viewerBase&&!p.index||p.index&&(!p.files.sch||!p.index.enet||p.files.sch.hash!==p.index.enet||p.index.mode!=='sheets'))return <div className="waPending">
    <h3>原理图电气连接待核实</h3>
    <p>当前有 {new Set(p.pcb.map(r=>r.name)).size} 条 PCB 网络。缺少配套原理图网表，可以定位图页和器件，暂时不能判断两侧连线是否一致。</p>
    <button className="dLink" onClick={()=>go('signals')}>查看连接与固件资料 <ArrowRight size={15}/></button>
  </div>
  if(!rows.length)return <p>连接资料不足。请补齐当前版本的原理图网表、PCB 网表和固件目标，再核对引脚。</p>
  return <>
    {!!scoped.length&&<p>当前配置 {scoped[0].bound} · 以导入的 board.h 为准，评审补丁尚未写回原件。{omitted>0?'另有 '+omitted+' 个网络不属于本次配置。':''}</p>}
    <p>{sensor&&!old?<><Ref v={sensor} tab="sch"/> 的</>:null}{rows.length} 条信号里，{errors.length?<><PinLink rows={errors} turn={turn}/>，固件未改。</>:'现有资料没有发现确定的引脚冲突。'}{missing.length?'还有 '+missing.length+' 项证据需要补齐。':''}</p>
    <Delta label="信号对照" head={['信号','板上连接','固件定义']} rows={rows.map(r=>[
      <EvidenceLink kind="net" target={r.name} turn={turn}/>,pinText(r.pin),
      r.value==null?'待补充':<PinLink rows={rows} turn={turn} net={r.name}>{pinText(r.value)}{r.line?' · '+(p.files.fw?.name||'固件')+' 第 '+r.line+' 行':''}</PinLink>])}/>
    <h3>在板上确认</h3>
    <p>{rows.map((r,i)=><React.Fragment key={i}>{i?'，':''}{r.name} {r.tests?.length?r.tests.map(v=>turn?<EvidenceLink key={v} kind="part" target={v} turn={turn}/>:<Ref key={v} v={v}/>):'缺测试点'}</React.Fragment>)}。请核对目标板和固件版本，保留实板复测记录。</p>
    <button className="dLink" onClick={()=>go('signals')}>查看网表与固件补丁 <ArrowRight size={15}/></button>
  </>
}
function PurchaseResult({value,turn,task,stale}){
  const {go,run,p,busy}=useApp()
  const [idx,I]=useState(0),[boards,B]=useState(String(p.assembly?.boards||'')),[panel,P]=useState(String(p.assembly?.panel||''))
  const [historic,Mark]=useState(false),[revealed,Show]=useState(false)
  useEffect(()=>{
    let timer
    const prices=value.rows.flatMap(r=>r.rows)
    function tick(){
      const stale=prices.some(x=>!x.expired&&quoteTime(x).expired||x.issue==='报价时间尚未到达'&&!quoteTime(x).future)
      Mark(stale)
      const next=nextQuoteChange(prices)
      if(next&&!stale)timer=setTimeout(tick,Math.max(10,Math.min(next-Date.now()+30,60000)))
    }
    tick()
    return()=>clearTimeout(timer)
  },[value])
  const rows=value.rows.slice(idx*5,idx*5+5)
  const caution=historic&&<div className="dCaution">报价已过有效期或时间条件已改变。历史金额不能用于新订单。 <button className="dLink" onClick={()=>Show(!revealed)}>{revealed?'收起历史报价':'展开历史报价'}</button></div>
  if(historic&&!revealed)return caution
  return <div className="dPurchase">{caution}
    {value.total>0&&<><p>{value.mode==='paired'?'按位号逐一配对':value.mode==='cross'?'每种物料分批估算':'按所选装配估算'}，共 {value.total} 项。{value.total>1?'各批独立估算，同批共用料会先合并。':''}</p>
      {value.combined?.map((g,i)=><div key={'pool-'+i} className="dAdvice">
        <b>合并 {i+1} · {g.part} · {g.boards} 块板</b>
        <p>{g.rows.map(r=>r.ref).join('、')} 合计净需 {g.demand}，采购 {g.order??'待核'}，供货缺 {g.gap??'未知'}，供贴缺 {g.assemblyGap??'未知'}。{g.issue}</p>
      </div>)}
      {rows.map((v,i)=><div key={idx+'-'+i}>{v.group?<p><EvidenceLink kind="part" target={v.ref} {...{turn,task,stale}}/> · 纳入合并 {v.group}。实装可分配 {v.assigned.supply??'待核'}，缺 {v.assigned.supplyGap??'未知'} 颗。</p>:<Supply supply={v} {...{turn,task,stale:stale||historic}}/>}
        <div className="dFine">{v.binding} · {v.quantity} {v.unit}{v.default?'（当前项目批量）':''} × {v.factor} 板 × 每板 {v.use} 颗。实装 {v.rows[0].demand} 颗，{v.source} · <EvidenceLink kind="price" target={v.ref} offer={v} row={v.rows[0]} {...{turn,task,stale:stale||historic}}>报价记录 {v.rows[0].line}</EvidenceLink></div>
      </div>)}
      {value.total>5&&<div className="dActions"><button disabled={!idx} onClick={()=>I(idx-1)}>上一页</button>{idx+1} / {Math.ceil(value.total/5)}<button disabled={(idx+1)*5>=value.total} onClick={()=>I(idx+1)}>下一页</button></div>}
    </>}
    <details className="dReceipt"><summary>核对装配关系</summary>
      <p>{p.variant} · 保存后重新提问，旧结论保留原参数。</p>
      <div className="dActions"><label>每套 <input type="number" min="1" max="10000" value={boards} onChange={e=>B(e.target.value)} placeholder="待定"/> 板</label>
        <label>每拼 <input type="number" min="1" max="10000" value={panel} onChange={e=>P(e.target.value)} placeholder="选填"/> 板</label>
        <button disabled={!boards||!!busy} className="dOutline" onClick={()=>run('assembly',{confirm:true,boards:+boards,panel:+panel},'装配关系已记录，请重新核算')}>确认装配</button>
        <button disabled={!!busy} onClick={()=>run('assembly',{confirm:true,unknown:true},'装配关系待确认')}>清除关系</button>
      </div></details>
  </div>
}
function Supply({supply,turn,task,stale}){
  const {go}=useApp()
  const {rows,ref,lot}=supply
  if(!rows?.length)return <p>缺少可用报价。请先导入同版报价表，再确认套数和装配变体。</p>
  const row=rows[0],time=quoteTime(row)
  const training=/练习|教学|示例/.test(row.source)
  const link=(r,children)=><EvidenceLink kind="price" target={ref} offer={supply} row={r} {...{turn,task,stale}}>{children}</EvidenceLink>
  return <>
    <p><EvidenceLink kind="part" target={ref} {...{turn,task,stale}}/> {!time.known?time.issue:row.stock==null?'库存未知':row.gap>0?<>缺 {link(row,row.gap)} 颗</>:row.availability}　· {lot} {supply.unit?'块板':'套'}{training?' · 教学库存':''}。
        {rows[1]?.delta!=null&&<>换用 {rows[1].part} 料，整批{rows[1].delta>=0?'增加':'减少'} <strong>{Math.abs(rows[1].delta/100).toFixed(2)} 元</strong>。</>}</p>
    <Delta label="报价对照" head={['物料','单价','库存']} rows={rows.slice(0,10).map(r=>[link(r,r.part),r.unitCNY?'¥ '+r.unitCNY:money(r.fen),!quoteTime(r).known||r.stock==null?'未知':r.stock+' 颗'])}/>
    {rows.some(r=>r.date||r.expiresAt)&&<small>按当时快照核算，有效期以原单为准。{rows[0].expiresAt||rows[0].date}</small>}
    <p>{row.extra>0?'已按报价计入损耗 '+row.extra+' 颗。':'本次未计额外损耗。'}来源为{rows[0].source||'导入报价'}。账面库存不能证明可贴数量。替换前请核对封装、偏压和有效容量。</p>
    <button className="dLink" onClick={()=>go('parts')}>查看报价依据与装配选项 <ArrowRight size={14}/></button>
  </>
}
function LayoutResult(){
  const {p,analysis,go,open}=useApp()
  const {group,viewTab,source,showAdjust}=useDesk()
  const g=p.g
  if(!g||g.readOnly)return <p>当前板卡仅供定位。请先核对资料与板卡身份。</p>
  const part=g.parts.find(c=>c.ref===g.ref)
  if(!part)return <p>需要重新绑定目标器件。</p>
  const pending=p.pending, proposed=pending?.action,layout=proposed?.kind==='layout',silk=proposed?.kind==='silk'
  const next=layout?proposed.to:part.x
  const follow=silk||layout&&(pending.needsSilk||p.tasks.some(j=>pending.taskIds.includes(j.id)&&j.role==='silk'))
  const nextSilk=silk?proposed.to:follow?next+g.silk.delta:g.silk.x
  const sensor=g.parts.find(q=>q.kind==='sensor')
  const rat=source?.ratlines
  const first=p.undo?.[0]?.g
  const changed=first&&!!(first.parts.find(o=>o.ref===g.ref)?.x!==part.x||first.silk.x!==g.silk.x)
  const sameDrill=first&&JSON.stringify(first.holes)===JSON.stringify(g.holes)
  const initialX=first?.parts.find(o=>o.ref===g.ref)?.x??part.x
  return <>
    <p><Ref v={g.ref}/> {g.fixed?'已固定在':'当前位于'} <strong>{fmt(part.x)}</strong>。{layout?
      <>按 {g.drawings.find(d=>d.x===proposed.requested)?.name||'所选'} 开孔，建议{proposed.delta===0?'保持原位':(proposed.delta>0?'向右':'向左')+'移动 '+mm(Math.abs(proposed.delta))+' mm'}。</>:
      silk?<>{g.silk.text} 丝印建议移至 <strong>{fmt(proposed.to)}</strong>，需要单独确认。</>:
      <>{g.silk.text} 丝印在 {fmt(g.silk.x)}。</>}
      {g.holes?.length?(!changed?g.holes.length+' 个安装孔保持不动。':sameDrill?g.holes.length+' 个安装孔没有变化。':'请核对孔位变化。'):''}</p>
    {analysis.nativeReady?<p>嘉立创专业版已重开练习副本并核对器件、孔位和端点。<RecordDownload/></p>:
      <p>{changed?'位置已记在工作台，还需生成专业版副本并重开核验。':follow?'位置和丝印分开确认。目前只做了计算，原工程保持不变。':'请对照右侧原图核对位置和装配空间。'}</p>}
    <Delta head={['对象',changed&&!layout&&!silk?'初始 X':'当前 X',layout||silk?'建议 X':'工作台 X']} rows={[
      [g.ref+' 接口',fmt(changed&&!layout&&!silk?initialX:part.x),fmt(next)],
      [g.silk.text+' 丝印',fmt(changed&&!layout&&!silk?first.silk.x:g.silk.x),fmt(nextSilk)]
    ]}/>
    <h3>投板前还要检查什么</h3>
    <p>{Number.isFinite(rat)?<>图纸记录有 <b>{rat} 条未布线连接</b>，</>:null}设计规则检查{analysis.review.rule.replace('未过 · ','未通过，共 ')}。{sensor&&<>建议先核对 <Ref v={sensor.ref} tab="sch"/> 附近的网络和测试点。</>}改动后需复核布线和机械间隙。</p>
    <button className="dLink" onClick={()=>viewTab('changes')}>查看副本变更与检查记录 <ArrowRight size={15}/></button>
  </>
}
function SuggestedStart(){
  const {p}=useApp(),{ui,edit,focusInput}=useDesk()
  const part=p.parts.find(r=>r.ref===p.ref&&r.qty>0)||p.parts.find(r=>r.qty>0)
  const selected=p.g?.parts?.find(r=>r.ref===p.g.ref)||p.g?.parts?.find(r=>r.ref)
  const question=part&&p.files.parts?
    (quoteTime(part).known&&Number.isSafeInteger(part.stock)&&p.lot>0?'按 '+p.lot+' 块板核算 '+part.ref+' 缺料':part.ref+' 每板用量是多少？'):
    selected?selected.ref+' 在板上什么位置？':null
  return <div className="dWelcome">
    <img src="/logo.svg" width="30" height="30" alt=""/><h2>{p.name}</h2>
    {question?<><p>可以从这份工程里的资料问起。</p>
      <button className="dOutline" onClick={()=>{edit({draft:ui.draft+(ui.draft?'\n':'')+question});focusInput()}}>{question}</button>
    </>:<p>写下装配要求，或添加工程资料后再核对。</p>}
  </div>
}

function Intro(){
  const {p,analysis,go,open,toast}=useApp(),{group,showAdjust,viewTab,source,pop}=useDesk()
  const kind=group.thread.kind
  if(kind==='general'&&group.starter&&!group.turns.length)return <SuggestedStart/>
  if(kind==='general')return group.turns.length?null:<div className="dWelcome">
    <img src="/logo.svg" width="30" height="30" alt=""/><h2>{p.name}</h2><p>{p.g?'查一个位号、引脚或库存，也可以直接提问。':'先写下问题，或打开一份工程资料。'}</p>
    <div className="dActions"><button className="dOutline" onClick={()=>open('intake')}>读入工程</button><button className="dOutline" onClick={()=>pop('teaching')}>试用示例</button></div></div>
  const jobs=p.tasks.filter(t=>kind==='layout'||kind==='signal'||kind==='procurement'?(kind==='layout'?!t.params?.model:t.role===kind):t.role===kind).slice(-4)
  const initial=jobs.find(j=>j.role===kind)
  const sensor=p.g?.parts.find(c=>c.kind==='sensor')
  const prompt=kind==='layout'?initial?.goal||p.pending?.source
    :kind==='signal'?(p.index?'核对所选图页和器件对应关系':(sensor?'核对 '+sensor.ref+' 的信号、测试点与固件引脚':'对照当前图页上的网络和测试点'))
    :kind==='procurement'?'按 '+p.lot+' 套核算 '+p.ref+' 的缺料和替代成本'
    :p.plan.source
  return <section className="dTurn" data-summary={group.thread.id}>
    {prompt&&<div className="dRequest" title={kind==='layout'?'工程任务原文':'依据当前工程整理的任务范围'}>{prompt}</div>}
    <Tasks items={jobs} caption={jobs.length+' 项工程任务 · '+jobs.filter(t=>t.result&&!['superseded','failed'].includes(t.state)).length+' 项有结果'}/>
    <div className="dProse">
      {kind==='layout'?<LayoutResult/>:kind==='signal'?<>
        {p.index&&<p>已读取 {p.index.pages.length} 张图页、{p.g.parts.length} 个器件，保留 {p.index.files.length} 份源文件。板图为只读。<button className="dLink" onClick={()=>go('tools')}>查看来源索引</button></p>}
        <Trace rows={analysis.trace}/>
      </>:kind==='procurement'?<Supply supply={{rows:analysis.prices,ref:p.ref,lot:p.lot}}/>:
      <><h3>{p.name} · Rev.{p.rev}</h3>
        <p>{p.reqs.length?'已记录 '+p.reqs.length+' 条需求，补齐电源、接口和验证方法后再比较方案。':'新工程可以从一条需求开始。也可以直接读入嘉立创工程目录或 ZIP。'}</p>
        <div className="dActions"><button className="dOutline" onClick={()=>go('plan')}>编辑需求与方案</button><button className="dOutline" onClick={()=>open('intake')}>读取嘉立创工程</button></div></>}
    </div>
  </section>
}

function Review(){
  const {p,busy,run,open,go}=useApp()
  const {group,showAdjust,viewTab}=useDesk()
  const [reason,R]=useState(''),[reject,Q]=useState(false)
  const r=p.pending
  if(!r||group.owner!==group.thread.id)return null
  const a=r.action
  const choose=choice=>run('decide',{choice,reason:reason.trim()||('对话内复核 '+a.ref+' · '+r.source).slice(0,300)})
  const apply=()=>run('apply',{token:r.approval},'已应用到工作台副本，请在变更中核验原生文件')
  return <section className="dApproval" aria-label="变更确认">
    <div className="dRow"><ShieldCheck size={16}/><b>{r.state==='approved'?'已批准，等待应用':r.state==='deferred'?'已延后':'待你确认'}</b>
      <button className="dInline" onClick={()=>viewTab('changes')}>{a.ref} {mm(a.from)} → {fmt(a.to)}</button></div>
    {a.overlaps?.length>0&&<div className="dCaution">与 {a.overlaps.join('、')} 冲突，请调整后再批准。</div>}
    {a.warning&&<p className="dFine">{a.warning}</p>}
    {reject?<div className="dRow"><input autoFocus maxLength={280} value={reason} aria-label="退回理由" placeholder="请写退回理由" onChange={e=>R(e.target.value)}/>
      <button className="dOutline" onClick={()=>choose('reject')} disabled={!reason.trim()||!!busy}>确认退回</button><button onClick={()=>Q(false)}>取消</button></div>:
    <div className="dActions">
      {r.state==='approved'?<button className="dPrimary" disabled={!!busy} onClick={apply}>应用到工作副本</button>:
       <button className="dPrimary" disabled={!!busy||!!a.overlaps.length} onClick={()=>choose('approve')}>{a.kind==='silk'?'批准丝印':'批准此项'}</button>}
      <button className="dOutline" disabled={!!busy} onClick={()=>a.kind==='layout'?showAdjust(a.requested):open('position',{kind:a.kind,mode:'preview'})}>我来调整</button>
      <button className="dSmall" onClick={()=>Q(true)}>退回</button>
      {r.state!=='deferred'&&<button className="dSmall" disabled={!!busy} onClick={()=>choose('defer')}>稍后处理</button>}
    </div>}
  </section>
}
function TaskResult({j,turn}){
  const {p,open,run,go}=useApp()
  const {group}=useDesk()
  if(!j)return <p className="dFine">找不到该轮任务，请从操作记录核对。</p>
  const old=j.run!==turn.round||j.input!==turn.input
  const record=old?j.trials.find(x=>x.run===turn.round):j
  const result=record?.result
  const stale=group.stamp!==turn.basis||j.state==='superseded'||old
  const model=j.role==='model'
  const proofId='proof-'+turn.id+'-'+j.id
  function reveal(){
    const item=document.getElementById(proofId)
    if(item){item.open=true;item.scrollIntoView({block:'nearest'})}
  }
  return <div className="dResult">
    <small>{stateLabel[record?.state]||'旧记录'} {stale&&' · 依据已变化'}</small>
    {result&&(stale?<details><summary>查看历史结论</summary><p>{result.summary}</p></details>:<p>{result.summary}</p>)}
    {record?.reason&&<p>{record.reason}</p>}
    {model&&result&&<>
      {turn.coverage?.length>0&&<div><p>原要求 {turn.coverage.length} 项，已拆出 {turn.coverage.filter(i=>i.present).length} 项。尚未执行。</p>
        {turn.coverage.map((v,k)=><div className={v.present?'dFine':'dCaution'} key={k}>{v.title} · {v.state} · {v.source.join('，')}</div>)}</div>}
      {!!result.missing?.length&&<p>尚需确认{result.missing.join('、')}。</p>}
      {result.warnings?.map((s,i)=><p className="dCaution" key={i}>{s}</p>)}
      <div className="dActions">{result.x!=null&&<button className="dLink" onClick={reveal}>建议 X {fmt(result.x)}</button>}
      {result.lot!=null&&<button className="dLink" onClick={reveal}>核算 {result.lot} 套</button>}
      {!stale&&!turn.coverage?.some(t=>!t.present)&&!turn.plan?.preview&&<button className="dOutline" onClick={()=>open('dispatch',{goal:turn.text,plan:result})}>核对后派发</button>}</div>
    </>}
    <div className="dActions">
      {record?.state==='running'&&!old&&<button className="dOutline" onClick={()=>run('task',{op:'cancel',id:j.id})}><Square size={12}/>取消本轮</button>}
      <button className="dLink" onClick={()=>open('task',{id:j.id})}>查看任务回执 <ArrowRight size={14}/></button>
      {model&&(!result||stale||turn.coverage?.some(t=>!t.present))&&<button className="dLink" onClick={()=>open('dispatch',{goal:turn.text})}>手动分工</button>}
    </div>
    <details id={proofId}><summary>证据 · {short(turn.input)}</summary>
        <small>{turn.revision} · {j.worker} · 第 {turn.round} 轮 · 原说明与工具返回</small>
        <pre>{JSON.stringify({id:j.id,round:turn.round,goal:turn.text||j.goal,input:turn.input,baseline:turn.basis,result},null,2)}</pre></details>
  </div>
}
function ResultDetails({r,stale,children}){
  const hasSummary=r.trace?.some(t=>t.mismatch&&!t.reason)||r.purchase?.rows?.length
  if(!hasSummary&&!stale)return children
  return <details className="bpRecords">
    <summary>{stale?'查看历史结果':'核对明细'} · {[r.trace&&'引脚',r.purchase&&'报价',r.layout&&'位置',r.samples&&'样机'].filter(Boolean).join('、')}</summary>
    {children}
  </details>
}
function Turn({t}){
  const {p,open,go,nativeJob}=useApp()
  const {group,follow,viewTab,locate,manage,ui,edit,assignments,receiver,focusInput,pop}=useDesk()
  const r=t.reply,stale=group.stamp!==t.basis
  const job=p.tasks.find(j=>j.id===t.runId)
  return <article className="dTurn" data-turn={t.id}>
    {t.refs?.length>0&&<div className="dTurnRefs">{t.refs.map((v,i)=><Citation key={i} turn={t} value={v}/>)}</div>}
    {t.text&&<div className="dRequest">{t.text.split(/((?:https?:\/\/|www\.)[^\s<>"'，；。！？、）】]+)/gi).map((v,i)=>i%2?<span key={i} title="普通外部网址，不作为工程引用">{v} ↗ <small>外部网址</small></span>:v)}</div>}
    {t.kind==='note'&&<div className="dFine dEnd">本机笔记 · {stamp(t.at)}</div>}
    {t.estimateWarning?<div className="dCaution" role="status">
      <b>历史核算已暂停</b> · {t.estimateWarning}
      <p>原记录为 {r.calculation.quantity} {r.calculation.unit}，仅供核查。</p>
      {group.turns.some(v=>v.correctionOf===t.id)?'已另存重算结果。':<ExplicitTotal turn={t}/>}
    </div>:r&&<div className="dProse">
      {stale?<p className="bpOutdated">历史核对结果，工程输入已变化。请重新核对。</p>:<LocalOutcome turn={t}/>}
      {r.routes?.map(row=><RouteReview key={row.proof} turn={t} value={row} citation={t.refs.find(x=>x.proof===row.proof)} stale={stale}/>)}
      {r.batch&&<BatchReview turn={t}/>}
      {r.lotReview&&<LotReview turn={t}/>}
      {!stale&&r.anchors?.length>0&&<AnchorOutcome turn={t}/>}
      {!stale&&(r.needSignals||r.needQuote)&&<Materials r={{id:t.id,plan:{...r.plan,source:t.text,supply:r.purchase},turn:t}}/>}
      {!stale&&r.samples&&<><p>本版登记了 {r.samples.length} 台样机。复测请核对每台的实装和固件。</p><div className="dActions">{r.samples.map(s=><EvidenceLink key={s.id} kind="sample" target={s.id} turn={t}>{s.id} · {s.build}</EvidenceLink>)}</div></>}
      {r.unanswered&&!stale&&<div className="bpReplyHelp">
        <p>{r.error}</p>
        <div className="dActions">
          <button type="button" className="dOutline" disabled={!!ui.draft&&ui.draft!==t.text} onClick={()=>{
            edit({draft:t.text});focusInput()
            receiver.current?.()
          }}>{assignments.dialog?.ready?'用 '+assignments.dialog.name+' 继续':'带回问题并查看连接'}</button>
          <button type="button" className="dLink" onClick={()=>pop('search')}>本机查资料</button>
        </div>
        {!!ui.draft&&ui.draft!==t.text&&<small>输入框已有其他草稿，保留原文。</small>}
      </div>}
      <ResultDetails r={r} stale={stale}>
      {r.purchase?<PurchaseResult value={r.purchase} turn={t} stale={stale}/>:r.supply&&<Supply supply={r.supply} turn={t} stale={stale}/>}
      {r.trace&&<Trace rows={r.trace} turn={t}/>}
      {r.layout&&<><p><EvidenceLink kind="part" target={r.layout.ref} turn={t}/> 的工作位置为 {fmt(r.layout.x)}。{r.layout.locked?'工程师已固定。':''}{r.layout.silkText&&<>丝印 {r.layout.silkText} 在 {fmt(r.layout.silk)}。</>}没有改动工程。</p><button className="dLink" onClick={()=>viewTab('changes')}>查看变更与待办 <ArrowRight size={14}/></button></>}
      {r.components?.length>0&&!r.layout&&!r.supply&&<Delta head={['位号','X','Y']} rows={r.components.map(c=>[<EvidenceLink kind="part" target={c.ref} turn={t}/>,fmt(c.x),fmt(c.y)])}/>}
      {stale&&r.samples&&<><p>本版登记了 {r.samples.length} 台样机。复测请核对每台的实装和固件。</p><div className="dActions">{r.samples.map(s=><EvidenceLink key={s.id} kind="sample" target={s.id} turn={t}>{s.id} · {s.build}</EvidenceLink>)}</div></>}
      {r.reqs&&<p>{r.reqs.length?'记录了 '+r.reqs.length+' 条需求。':'还没有登记需求。'}<button className="dLink" onClick={()=>go('plan')}>核对方案和待补条件</button></p>}
      {r.plan?.move&&<p className="dAdvice">{r.plan.move.error||('只读预览 · '+r.plan.move.ref+' 中心 X 从 '+fmt(r.plan.move.center)+' 到 '+fmt(r.plan.move.target)+'。没有调用专业版修改。')}</p>}
      {r.plan?.constraints?.length>0&&<p>约束 · {r.plan.constraints.map(s=>s.text).join(' · ')}</p>}
      {r.plan?.requirements?.some(t=>t.provider!=='local')&&<p className="dCaution">只读核对不会派单。{r.plan.requirements.filter(t=>t.provider!=='local').map(i=>i.provider+' · '+i.title).join('，')} 尚未执行。</p>}
      {r.error&&(!r.unanswered||stale)&&(!r.estimateIssue||stale)&&(!r.needQuote||stale)&&<p className="dCaution">{r.error}</p>}
      </ResultDetails>
      <details className="dReceipt"><summary><CircleCheck size={15}/>本机只读核对 · {stamp(t.at)} <ChevronRight size={14} className="dCaret"/></summary>
        <div>Rev.{t.revision} / #{t.seq} · 输入 {short(t.basis)}</div>
        {r.evidence.map(f=><span className="dEvidence" key={f.kind}><EvidenceLink kind="file" target={f.kind} turn={t}>{f.name}</EvidenceLink> · {short(f.hash)}</span>)}
      </details>
    </div>}
    {t.kind==='model'&&<TaskResult j={job} turn={t}/>}
    {t.kind==='action'&&<div className="dLog">
      <button onClick={()=>open('history')} title={stamp(t.at)+' · #'+t.seq}><CircleCheck size={14}/>{t.event?.note||t.cmd}<ChevronRight size={14}/></button>
      {t.jobs?.map(x=><TaskResult key={x.id} turn={{...t,round:x.round,input:x.input}} j={p.tasks.find(j=>j.id===x.id)}/>)}
      {t.uid&&nativeJob?.id===t.uid&&<button onClick={()=>viewTab('changes')}>{nativeJob.message}</button>}
    </div>}
  </article>
}
export function Conversation(){
  const {p,open,replan,go,toast,nativeJob,analysis}=useApp()
  const {group,assignments,pop,reader,ui,edit,showReading,active,viewTab,ownReply,inspection}=useDesk()
  const [newer,N]=useState(false),[revise,R]=useState(false)
  const bottom=useRef(false), restored=useRef(false),last=useRef(''), scroll=useRef(ui.scroll)
  const key=group.turns.at(-1)?.id||''
  const entries=[...group.turns,...assignments.list].sort((x,y)=>x.at.localeCompare(y.at))
  const marker=[key,p.seq,nativeJob?.state,assignments.list[0]?.id,assignments.latest].join('/')
  const toEnd=()=>{
    const el=reader.current
    if(!el)return
    const newest=el.querySelectorAll('[data-turn],[data-request]')
    const item=newest[newest.length-1]
    if(item&&item.offsetHeight>el.clientHeight){
      const first=item.querySelector('.bpOutcome')||item
      el.scrollTop+=first.getBoundingClientRect().top-el.getBoundingClientRect().top-12
    }else el.scrollTop=el.scrollHeight
    bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<56
    N(false)
  }
  useLayoutEffect(()=>{
    if(!active||!showReading||!reader.current)return
    if(!restored.current){reader.current.scrollTop=scroll.current;restored.current=true;bottom.current=reader.current.scrollHeight-reader.current.scrollTop-reader.current.clientHeight<65}
    else if(last.current!==marker){
      const sent=ownReply.current
      const mine=sent&&sent.thread===group.thread.id&&(sent.id===key||sent.id===assignments.list[0]?.id)
      if(mine)ownReply.current=null
      const typing=document.activeElement?.matches('textarea,input,select,[contenteditable=true]')
      if(mine||bottom.current&&!typing&&!inspection.entry&&reader.current.scrollHeight-reader.current.clientHeight>0)toEnd()
      else N(true)
    }
    last.current=marker
  },[marker,showReading,active])
  const onScroll=e=>{
    if(!showReading||!active)return
    const el=e.currentTarget
    bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<56
    if(bottom.current)N(false)
    scroll.current=el.scrollTop
    if(restored.current&&!assignments.owner?.pending&&!['confirmHandoff','confirmGroup'].includes(assignments.busy)&&Math.abs(ui.scroll-el.scrollTop)>1)edit({scroll:el.scrollTop},180)
  }
  const showReview=group.owner===group.thread.id
  return <div className="dConversation">
    <main aria-label="工程任务对话" tabIndex={-1} className="dScroll" ref={reader} onScroll={onScroll}>
      <div className="dText">
        {group.turns.length&&group.thread.kind!=='general'&&group.thread.kind!=='layout'?
          <details className="bpRecords" open={!!ui.introOpen} onToggle={e=>{
            if(e.target===e.currentTarget&&e.currentTarget.open!==!!ui.introOpen)edit({introOpen:e.currentTarget.open},80)
          }}><summary>查看工程初始检查</summary><Intro/></details>:group.thread.kind==='general'&&entries.length?null:<Intro/>}
        {assignments.more&&<button className="dLink" onClick={assignments.list.length>=300?()=>pop('queue'):assignments.earlier}>{assignments.list.length>=300?'在待处理中查找早期委托':'读取较早的委托'}</button>}
        {entries.map(t=>t.items?<Assignment r={t} Purchase={PurchaseResult} key={t.id}/>:<Turn t={t} key={t.id}/>)}
        {showReview&&<Review key={p.pending?.id||'none'}/>}
        {replan&&showReview&&<div className="dReplanEntry">
          <button className="dLink" onClick={()=>R(!revise)}><ClipboardList size={15}/>{revise?'收起重新分工':'接管后重新分工'}</button>
          {revise&&<Replan inline/>}</div>}
        {(!p.pending ||!showReview)&&group.thread.kind==='layout'&&p.undo?.length>0&&<div className="dActions">
          <button className="dOutline" onClick={()=>viewTab('changes')}>{analysis.nativeReady?'查看重开核验':'核对专业版副本'}<ArrowRight size={15}/></button>
          <button className="dLink" onClick={()=>go('board')}>检查工作位置</button></div>}
        <div className="dAfter" hidden={!entries.length}>
          <Icon icon={Copy} label="复制对话正文" onClick={async()=>{try{await navigator.clipboard.writeText(reader.current.innerText);toast('已复制正文')}catch{toast('请选中正文手动复制。',true)}}}/>
        </div>
      </div>
    </main>
    {newer&&<button className="dNewer" onClick={toEnd}>有新结果 <ArrowDown size={14}/></button>}
  </div>
}

export function Composer(){
  const {p,planners,open,go,busy,toast,desk,api,desktop}=useApp()
  const {picked,receipt}=useDesk()
  const chipTitle=r=>r.origin==='editor'&&desktop?.canSelect&&desktop.handle===picked?.handle&&picked.proof===r.proof&&picked.expires>Date.now()?
    r.ref+' · 当前窗口 · '+r.revision:
    r.type==='anchor'&&group.turns.some(t=>t.reply?.batch&&!t.batchStale&&t.refs?.[0]?.proof===r.proof)?r.ref+' · 装配对照 · '+r.revision:r.label
  const {cite,latestUi,getCurrent}=useDesk()
  const {ui,group,edit,send,pop,receiver,showSilk,stage,composer,follow,flush,focusInput}=useDesk()
  const [menu,M]=useState(''),[waiting,W]=useState(false),[composing,C]=useState(false)
  const root=useRef(),sending=useRef(false)
  const {assignments:a}=useDesk()
  useLayoutEffect(()=>{
    receiver.current=()=>{permit(null);M('dialog')}
    return()=>{receiver.current=null}
  },[receiver])
  const remote=['codex','claude'].includes(ui.model)
  const provider=remote?ui.model:'codex',c=a.connections?.[provider]||(provider==='codex'?a.dialog:null)
  const who=provider==='claude'?'Claude Code':'Codex'
  const [authorization,permit]=useState(null)
  const activeTurn=remote&&c?.control&&['running','sending','queued'].includes(c.status)
  const waitingLabel=c?.lastScope==='text'&&c.capabilities?.resume&&c.capabilities?.autoQueue!==false?'等这轮结束再发':'先排队，稍后确认'
  const readyForFollow=activeTurn&&c.ready&&authorization?.session===c.session
  const sourceKey=JSON.stringify([ui.draft,ui.refs.map(r=>r.proof)])
  const chooseReceiver=(connection,fresh,attached=null)=>{
    edit({model:connection.provider})
    permit({session:connection.session,fresh,previous:connection.previous,attached,sourceKey})
    M('');focusInput()
  }
  const localMenu=menu.startsWith('review-')
  const menuProvider=menu==='dialog'?provider:localMenu?menu.slice(7):menu
  const handTarget=['claude','codex'].includes(menuProvider)&&(localMenu||a.owner?.provider&&menuProvider!==a.owner.provider)?menuProvider:''
  const receiving=handTarget==='claude'?'Claude Code':'Codex'
  const hint=remote&&c?.ready&&!c.active&&!ui.refs.length&&!composing&&suggestion(p,ui.draft)
  const [hintError,setHintError]=useState('')
  useEffect(()=>setHintError(''),[sourceKey,group.thread.id,c?.session])
  async function oneQuestion(mode){
    if(!hint||sending.current||waiting||composing||busy)return
    const thread=group.thread.id
    const same=()=>getCurrent()===thread&&latestUi()?.draft===ui.draft&&latestUi().model===provider
    sending.current=true;W(true)
    try{
      await flush()
      if(!same()||latestUi().refs.length)return
      const payload={session:c.session,provider,previous:c.previous,alias:c.alias,consent:true,
        fresh:mode!=='text'||c.needsNew||!!c.lastScope&&c.lastScope!=='text'}
      if(mode!=='text'){
        const r=await api('inspectReference',p.id,p.seq,{...hint.pointer,thread,project:p.id,board:p.board,revision:p.rev,
          variant:p.variant,stamp:group.stamp,doc:p.g?.doc??null,pick:true})
        if(!same()||!r.citation||latestUi().refs.length||!await cite(r.citation,thread))return
        await flush()
        if(!same()||latestUi().refs.length!==1||latestUi().refs[0].proof!==r.citation.proof)return
        if(mode==='attach'){permit(null);M('dialog');return}
        const selection=[{proof:r.citation.proof,mode:'both'}]
        const preview=await a.remote('previewDialog',{session:c.session,selection,tools:true})
        if(!same())return
        Object.assign(payload,{selection,digest:preview.digest,tools:true})
      }
      if(await a.act('sendDialog',payload))permit({session:c.session,fresh:false})
      else{permit(null);M('dialog')}
    }catch(e){setHintError(e.message);permit(null)}
    finally{W(false);sending.current=false;if(getCurrent()===thread)focusInput()}
  }
  const selectionKey=JSON.stringify([p.id,group.thread.id])
  const cursors=desk.current.draftCursors??=new Map()
  useLayoutEffect(()=>{
    const el=composer.current
    const range=cursors.get(selectionKey)
    if(range&&el?.value.length===range.length)el.setSelectionRange(range.start,range.end,range.direction)
    return ()=>{
      if(!el)return
      cursors.delete(selectionKey)
      cursors.set(selectionKey,{length:el.value.length,start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection})
      if(cursors.size>48)cursors.delete(cursors.keys().next().value)
    }
  },[selectionKey])
  const text=remote?'':engineeringText(ui.draft).replace(/(?:不要|不得|禁止|不准|无需|不用|不|别)(?:再)?(?:改板|改固件|外发|发送|写入|上传|下单|烧录|移动|申请改板)/g,'')
  const protectedRequest=/(?:请|让|委托)\s*(?:codex|workbuddy)\b|外发|发给|发往|转给|上传|对外|外部\s*(?:agent|模型)|调用.+模型|(?:修改|写入|改动|保存|布局|申请改|写回).{0,12}(?:板|PCB|原理图|工程|固件)|改板|烧录|下单|移动|左移|右移|上移|下移|平移|挪动|改丝印|重铺/i.test(text)
  const installed=planners.filter(x=>x.installed)
  const model=installed.find(x=>x.id===ui.model)
  const outdated=r=>r.source&&r.source!==group.source||['pin','quote','silk','anchor'].includes(r.type)&&(r.pointer?.stamp!==group.stamp||r.thread!==group.thread.id)
  const missing=ui.refs.some(outdated)
  const active=p.tasks.find(t=>t.role==='model'&&t.state==='running')
  useEffect(()=>{
    if(!menu)return
    const outside=e=>{if(!root.current?.contains(e.target))M('')}
    const escape=e=>{if(e.key==='Escape'&&!e.isComposing){M('');e.preventDefault();composer.current?.focus({preventScroll:true})}}
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',escape,true)
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true)}
  },[menu])
  useLayoutEffect(()=>{
    const e=composer.current
    if(e&&e.offsetWidth){e.style.height='auto';e.style.height=Math.min(135,Math.max(42,e.scrollHeight))+'px'}
  },[ui.draft])
  async function issue(op){
    if(waiting||busy||sending.current||!ui.draft.trim()||composing)return
    if(menu==='invite'||menu==='anchor')return
    if(handTarget)return
    if(remote&&op==='send'&&a.owner?.pending)return toast('交接待核对。没有发送新消息。',true)
    if(op!=='note'&&missing)return toast('引用属于旧图纸，请移除后重新选择。',true)
    if((activeTurn&&op==='send'||op==='steer')&&remote){
      if(!readyForFollow)return M('dialog')
      if(ui.refs.length)return toast('补充和排队只发送文字。请移除新引用，或等本轮结束后另行授权。',true)
      M('');sending.current=true;W(true)
      try{
        const ok=await a.act('followDialog',{...c.control,session:c.session,mode:op==='steer'?'steer':'queue',consent:true})
        if(ok)focusInput()
        else toast('原轮已变化。请查看草稿和原消息，未自动另发。',true)
      }finally{sending.current=false;W(false)}
      return
    }
    if(op==='send'&&remote){
      const attached=authorization?.attached
      if(!c?.ready||authorization?.session!==c.session||c.active&&!(c.status==='unknown'&&authorization.fresh)||c.needsNew&&!authorization.fresh)return M('dialog')
      if(attached?(authorization.sourceKey!==sourceKey||authorization.previous!==c.previous):
        (ui.refs.length||c.lastScope&&c.lastScope!=='text'&&!authorization.fresh))return M('dialog')
      if(authorization.fresh&&authorization.previous!==c.previous)return M('dialog')
      M('');sending.current=true;W(true)
      try{
        const ok=await a.act('sendDialog',{session:c.session,provider,previous:c.previous,alias:c.alias,fresh:authorization.fresh,consent:true,...(c.status==='unknown'?{separate:true}:{}),...attached})
        if(ok){permit({session:c.session,fresh:false});focusInput()}
        else{toast('未确认发送。请查看原记录或连接，工作台不会自动重发。',true);M('dialog')}
      }finally{sending.current=false;W(false)}
      return
    }
    if(op==='send'){
      if(protectedRequest){M('');return pop('assignment')}
      if(model)return M('grant')
      if(ui.model)return M('model')
      op='check'
    }
    M('');sending.current=true;W(true)
    try{
      if(await send(op,op==='model'?{model:model.id,consent:true}:{}))focusInput()
    }finally{sending.current=false;W(false)}
  }
  function pick(k){M(menu===k?'':k)}
  return <div className="dComposerWrap"><div ref={root} className="dComposer">
    {menu&&<div className="dPop" role="group">
      {menu==='anchor'&&<AnchorPicker report={receipt} close={()=>{M('');focusInput()}}/>}
      {menu==='invite'&&<Invitations composing={composing} leave={()=>{M('');focusInput()}}/>}
      {menu==='add'&&<>
        <button onClick={()=>{M('');pop('add')}}><Link2 size={16}/>引用位号、网络、文件或样机</button>
        {p.files.geometry&&<button onClick={()=>{M('');showSilk()}}><ScanLine size={16}/>移动丝印 · 先预览</button>}
        <button onClick={()=>{M('');open('import',{kind:'parts'})}}><Paperclip size={16}/>导入资料</button>
        <button onClick={()=>{M('');open('intake')}}><FileInput size={16}/>读取嘉立创工程</button>
        <button onClick={()=>{M('');open('dispatch',{goal:ui.draft})}}><ClipboardList size={16}/>手动派发任务</button>
      </>}
      {(localMenu||['dialog','codex','claude'].includes(menu))&&<DialogMenu composing={composing} local={localMenu} review={()=>M('review-'+menuProvider)} provider={menuProvider} choose={chooseReceiver} close={()=>M('')}/>}
      {menu==='model'&&<>
        <strong>本轮处理方式</strong>
        <button onClick={()=>M('codex')}>Codex 对话 · 预览 {ui.model==='codex'&&<Check size={14}/>}</button>
        <button onClick={()=>M('claude')}>Claude Code · 预览 {ui.model==='claude'&&<Check size={14}/>}</button>
        <button onClick={()=>{permit(null);edit({model:''});M('');focusInput()}}>本机核对 · 回车即查 {!ui.model&&<Check size={14}/>}</button>
        <button disabled={missing} onClick={()=>{M('');pop('assignment')}}><ClipboardList size={15}/>委托</button>
        <button disabled={!ui.draft.trim()} onClick={()=>issue('note')}><NotebookPen size={15}/>保存为本机笔记</button>
        <button onClick={()=>M('safety')}><ShieldCheck size={14}/>写入前确认</button>
        {ui.model&&!model&&!remote&&<p role="alert">原选模型不可用。请明确选择处理方式，未改派。</p>}
        {planners.map(m=><button key={m.id} disabled={!m.installed} onClick={()=>{M('');edit({model:m.id})}}>{m.name} · {m.installed?'只读拆分':'未安装'}{model?.id===m.id&&<Check size={14}/>}</button>)}
        <button onClick={()=>{M('');pop('settings')}}>连接与资料 <ChevronRight size={14}/></button>
      </>}
      {menu==='safety'&&<>
        <strong>写入前确认</strong>
        <p>本机核对只读。模型建议不能改板。先审查具体位置，再应用到练习副本。导入的外部工程保持只读。</p>
        <button onClick={()=>{M('');pop('queue')}}>查看待处理</button>
      </>}
      {menu==='grant'&&model&&<>
        <strong>本次授权 {model.name} 拆分说明</strong>
        <p>只向本地模型传递这条文字。引用供核对使用，原始图纸和附件不传给模型。任务建议仍需确认。</p>
        <button className="dLink" disabled={!!active||missing||ui.draft.length>500} onClick={()=>issue('model')}>{active?'本机规划器正忙':ui.draft.length>500?'请缩短到 500 字以内':'授权本次拆分'}</button>
        <button onClick={()=>issue('note')}>仅记为本机笔记</button>
      </>}
    </div>}
    {ui.refs.length>0&&<div className="dCitations">
      {ui.refs.map((r,i)=><span key={i} className={outdated(r)?'outdated':''}>
        <button onClick={e=>follow(r,e.currentTarget)} title={r.label+' · '+short(r.fileHash)}><Link2 size={13}/>{outdated(r)?'旧版 · ':''}{chipTitle(r)}</button>
        <button aria-label={'移除引用 '+r.label} onClick={()=>edit({refs:ui.refs.filter((_,j)=>j!==i)})}><X size={13}/></button>
      </span>)}
    </div>}
    {hint&&!menu&&<div className="bpQuestionHint">
      <span>{c.version==='replay'?'模拟 · ':''}{provider==='claude'?'Claude Code · ':''}{hintError||((c.tools?'本轮可查 ':'可选资料 · ')+hint.label)}</span>
      {!hintError&&(c.tools||c.capabilities?.attach!==false)&&<button type="button" disabled={waiting} className="dLink" onClick={()=>oneQuestion(c.tools?'tools':'attach')}>{c.tools?'允许并提问':'只附这一条'}</button>}
      <button type="button" disabled={waiting} className="dLink" onClick={()=>oneQuestion('text')}>仅发文字</button>
      {!c.tools&&<button type="button" disabled={waiting} className="dLink" onClick={()=>{permit(null);edit({model:''});focusInput()}}>本机核对</button>}
    </div>}
    {remote&&a.warn?.startsWith('状态未确认')&&<small className="bdWait" role="status">{a.warn}</small>}
    {a.owner?.pending&&<div className="bdWait" role="status">{a.owner.state==='unknown'?'交接结果未知，请核对原消息。没有重发。':'已登记交接，等待接手回执。'}</div>}
    {activeTurn&&!a.owner?.pending&&!handTarget&&<div className="bdWait">
      <span>{waitingLabel} · 回车</span>
      {c.status==='running'&&c.capabilities?.steer&&c.control.turn&&<button type="button" className="dLink" disabled={!ui.draft.trim()||waiting||ui.refs.length>0} onClick={()=>issue('steer')}>现在补充</button>}
    </div>}
    <textarea ref={composer} aria-label="对话草稿" rows={1} maxLength={4000} value={ui.draft} disabled={waiting||a.busy==='confirmGroup'}
      placeholder={handTarget?'给 '+receiving+' 的新问题…':remote?c?.ready?'写下要发给 '+who+' 的问题…':'未连接 '+who+'，可先写草稿…':"问工程资料，或选择 Codex 提问…"} onCompositionStart={()=>C(true)} onCompositionEnd={()=>C(false)}
      onBlur={()=>flush()} onChange={e=>edit({draft:e.target.value},80)} onKeyDown={e=>{
        if(e.key!=='Enter'||e.nativeEvent.isComposing||e.keyCode===229)return
        // Some keyboards omit the composition flag during candidate confirmation.
        if(composing){e.preventDefault();return}
        if(!e.shiftKey){e.preventDefault();issue('send')}
      }}/>
    <div className="dBar">
      {handTarget?<span className="bpIncoming">接收者 · {receiving}</span>:<><Icon icon={Plus} label="添加引用或资料" active={menu==='add'} onClick={()=>pick('add')}/>
      {group.source&&p.g?.parts?.length>0&&<Icon icon={Crosshair} label="引用 EDA 选中项" active={menu==='anchor'} aria-expanded={menu==='anchor'} onClick={()=>pick('anchor')}/>}
      <button className="bpAt" aria-label="@ 单问或一起核对" aria-expanded={menu==='invite'} title="@ 单问或一起核对" disabled={waiting||!!busy} onClick={()=>pick('invite')}>@</button>
      <span className="dGrow"/>
      <button className="bpMode" aria-label={remote?'切换接收者，当前为 '+who:undefined} title="选择本轮处理方式" aria-expanded={menu==='model'} onClick={()=>pick('model')}>
        {a.owner?.pending?'交接待核对':remote?(c?.ready?(c.version==='replay'?'模拟 · 发给 ':'发给 ')+who:who+' 未连接'):protectedRequest?'先预览':model?.name||(ui.model?'模型不可用':'本机核对')}<ChevronDown size={13}/></button>
      <button className="dSend" aria-label={activeTurn?waitingLabel:remote?(c?.ready?'发给 '+who:'查看 '+who+' 连接'):protectedRequest?'预览委托':model?'预览本机拆分':'发送'} disabled={menu==='invite'||!ui.draft.trim()||waiting||!!busy||!!(remote&&a.owner?.pending)} onClick={()=>issue('send')}>{waiting?<LoaderCircle size={18}/>:<ArrowUp size={18}/>}</button></>}
    </div>
  </div>
  <div className="dUnder"><span><LockKeyhole size={12}/>{handTarget?'预览中 · 尚未发送': ['保存冲突','未保存','已保存在本机'].includes(stage)?stage:stage==='保存中'?'正在保存…':remote?(c?.ready&&authorization?.session===c.session?ui.refs.length?(authorization.attached&&authorization.sourceKey===sourceKey?authorization.attached.tools?who+' · 仅本轮查询 · 可能耗费额度':who+' · 附所选资料 · 可能耗费额度':who+' · 需核对摘录'):who+' · 只发正文 · 可能耗费额度':(c?.ready?who+' · 发送前确认范围':c?.enabled?who+' · 账号待核对，未外发':who+' · 未连接，未外发')) :protectedRequest?'尚未发送 · 先预览范围':model?'本地模型 · 逐次授权':'本机查资料 · 不外发'}{!handTarget&&!remote&&!ui.model&&!protectedRequest&&<button type="button" className="bpReceiver" onClick={()=>pick('dialog')}>{c?.ready?'选择 Codex':'连接 Codex'}</button>}</span>
    <span>{p.slot||p.board} / Rev.{p.rev} · {p.kit?'练习板':p.g?.readOnly?'只读':p.variant}</span></div>
  </div>
}
