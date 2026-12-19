import {conflict,pinRows,reviewing as valid,review,progress,stockFindings,livePhase} from '../core/findings.mjs'
import React,{useEffect,useState} from 'react'
import {ArrowRight,Square} from 'lucide-react'
import {useDesk} from './Studio'
import {useApp} from './shared'
import {EvidenceLink,PinLink} from './Inspection'
import {nextQuoteChange} from '../core/pricing.mjs'
import './outcomes.css'

const external=t=>['codex','workbuddy'].includes(t.provider)
const owner={local:'本机',human:'人工',codex:'Codex',workbuddy:'WorkBuddy',eda:'专业版'}
const isLive=j=>livePhase(j?.state)
const isStale=t=>['stale','superseded'].includes(t.state)
export function taskStatus(t){
  const j=t.attempts?.[0]
  const reason=t.reason||j?.reason||''
  if(j?.state==='unknown'||/TIMEOUT|超时|终态未知/.test(reason)&&!['returned','cancelled','interrupted'].includes(j?.state))
    return {label:'状态未知',why:'先核对执行记录，未确认结果前不要重发。',level:'warn',uncertain:true}
  if(j?.state==='stopping')return {label:'等待停止回执',why:'已停止本地接纳，远端是否停止尚未确认。',level:'warn'}
  if(isLive(j))return {label:({queued:'排队中',paused:'已暂停',running:'运行中',sending:'正在派发'})[j.state],level:'live'}
  if(isStale(t))return {label:'已失效',why:'输入已变化，先检查新版资料。',level:'warn'}
  if(t.restricted||j?.restricted)return {label:'无权查看',why:'请核对本机身份。受限结果不会用于结论。',level:'warn'}
  if(['failed','rejected'].includes(t.state)||['failed','rejected'].includes(j?.state))
    return {label:'执行失败',why:'检查失败原因和执行记录。',level:'warn'}
  if(['interrupted','cancelled'].includes(j?.state))return {label:j.state==='cancelled'?'已取消':'已中断',why:'没有新的核对结果。',level:'warn'}
  if(t.state==='blocked')return {label:/AUTH_REQUIRED|未授权|需授权|未登录|未连接|未接通|OFFLINE/.test(reason)?'未授权或未接通':'受阻',
    why:external(t)&&!j?'尚未发送，先核对所需资料和授权。':'先核对原因，再补资料或转交。',level:'warn'}
  if(valid(t)&&pinRows(t).some(conflict))return {label:'冲突待处理',why:'查看冲突位置，固件未改。',level:'warn'}
  const first=review(t).stock[0]
  if(first?.open)return {label:first.gap>0?'已核对 · 缺料待处理':first.label,
    why:first.gap>0?'核算已完成，仍需确认补货和交期。':'补齐有效资料后重新核算。',level:'warn'}
  if(t.state==='verified')return {label:'已核对'}
  if(t.state==='checking')return {label:'待复核',why:'检查证据和适用范围。',level:'warn'}
  if(t.provider==='human')return {label:'等人工意见',why:'请工程师复核。',level:'warn'}
  if(external(t)||t.role==='model')return {label:'待授权',why:'未执行，先检查本轮资料范围。',level:'warn'}
  return {label:'尚未执行'}
}
export function usePriceClock(offers){
  const [now,set]=useState(Date.now)
  const next=nextQuoteChange(offers.flatMap(g=>g.rows||[]),now)
  useEffect(()=>{
    if(!next)return
    const timer=setTimeout(()=>set(Date.now()),Math.max(20,Math.min(60000,next-Date.now()+30)))
    return ()=>clearTimeout(timer)
  },[now,next])
}
export function StockLine({fact:f,task,turn,peek}){
  const {row,offer}=f
  const props={kind:'price',target:offer?.ref,row,offer,turn,task}
  const link=label=>peek?<button className="ixLink" type="button" onClick={e=>peek(e.currentTarget,task,f)}>{label}</button>:
    <EvidenceLink {...props}>{label}</EvidenceLink>
  return <div className={'bpStock'+(f.open?' bpNeeds':'')} data-supply={f.gap>0?'short':f.open?'review':'known'}>
    {f.refs?.map((ref,i)=><React.Fragment key={ref}>{i?'、':''}
      {peek||!row?ref:<EvidenceLink kind="part" target={ref} {...{task,turn}}/>}</React.Fragment>)}
    {f.pooled?' 合并库存 ':f.refs?' ':''}
    {f.gap>0?<>缺 {link(f.gap)} 颗</>:f.label}
    {f.lot&&<span className="bpCaption">{f.lot} 块板{row?(f.training?' · 教学库存':' · 报价快照'):''}</span>}
    {row&&!peek&&<div className="bpSources">{link('报价记录 '+row.line)}</div>}
    {row&&peek&&!f.gap&&<>　{link('查看依据')}</>}
  </div>
}
export function StockLines({facts,turn,task,peek}){
  const render=(fact,i)=><StockLine key={i} {...{fact,turn,task,peek}}/>
  return <>{facts.slice(0,4).map(render)}
    {facts.length>4&&<details><summary>另有 {facts.length-4} 项，含 {facts.slice(4).filter(v=>v.open).length} 项待处理</summary>
      {facts.slice(4).map(render)}</details>}</>
}
export function Findings({items=[],turn}){
  const {p}=useApp()
  const signals=turn?[{rows:turn.reply.trace||[]}]:items.filter(valid).map(task=>({task,rows:pinRows(task)}))
  const grouped=turn?[{facts:stockFindings(turn.reply.purchase)}]:items.filter(t=>t.role==='procurement')
    .map(task=>({task,facts:review(task).stock}))
  usePriceClock(turn?turn.reply.purchase?.rows||[]:items.flatMap(t=>t.result?.rows||[]))
  const pairs=signals.filter(v=>v.rows.some(conflict))
  if(!pairs.length&&!grouped.some(t=>t.facts.length))return null
  return <div className="bpFindings">
    {pairs.map(({task,rows},i)=><div key={i}>
      <PinLink rows={rows} task={task} turn={turn}/>，固件未改。
      <div className="bpSources">{rows.filter(conflict).map(r=><React.Fragment key={r.net||r.name}>
        <EvidenceLink kind="net" target={r.net||r.name} {...{turn,task}}/>
        {r.line&&<PinLink rows={rows} turn={turn} task={task} net={r.net||r.name}>{p.files.fw?.name||'固件'} 第 {r.line} 行</PinLink>}
      </React.Fragment>)}</div>
    </div>)}
    {grouped.map(({task,facts},i)=><StockLines key={i} {...{facts,turn,task}}/>)}
  </div>
}
export function ExplicitTotal({turn}){
  const {manage}=useDesk()
  const [quantity,Q]=useState(''),[busy,B]=useState(false)
  if(!turn?.reply?.calculation||turn.reply.calculation.unit!=='块板')return null
  const use=async()=>{
    if(busy)return
    B(true)
    try{await manage('recalculateEstimate',{turn:turn.id,quantity,confirm:true})}finally{B(false)}
  }
  return <div className="dActions">
    <label>{turn.reply.calculation.ref} 总板数 <input style={{width:98}} aria-label="重算总板数" value={quantity} onChange={e=>Q(e.target.value)} inputMode="numeric" maxLength={16}/></label>
    <button type="button" className="dOutline" disabled={busy||!quantity.trim()} onClick={use}>按 {quantity||'新总数'} 块重算并采用</button>
    <small>未计损耗，不执行采购。</small>
  </div>
}
import {LotFromPrice} from './Lots'
function EstimateSummary({turn}){
  const {assignments,group}=useDesk()
  const {toast}=useApp()
  const {calculation:c,purchase}=turn.reply
  const [created,setCreated]=useState(null)
  usePriceClock(purchase.rows)
  const offer=purchase.rows[0],row=offer.rows[0]
  const fact=stockFindings(purchase)[0]
  const planned=created||assignments.list.find(v=>v.estimate?.turn===turn.id)?.id
  if(!fact?.row||fact.gap==null)return <p role="status" className="dCaution">{fact?.label||'库存待确认'}，请更新报价后再算。</p>
  const price=(number,label)=><EvidenceLink kind="price" target={c.ref} {...{turn,offer,row,label}}>{number}</EvidenceLink>
  async function continueWork(){
    if(planned)return assignments.target(group.thread.id,planned)
    const result=await assignments.act('continueEstimate',{turn:turn.id,confirm:true})
    if(!result?.request)return
    setCreated(result.request)
    assignments.target(group.thread.id,result.request)
    toast(result.replay?'已打开这笔试算生成的委托。':'已创建本机核算委托，尚未执行。')
  }
  return <section className="bpOutcome bpEstimate" aria-label="核对结论">
    <div className="bpFindings">
      <StockLine fact={fact} turn={turn}/>
      <div className="bpEstimateMath">
        {!turn.adoption&&<span>本次试算 {c.quantity} {c.unit}。{!c.quotedAt&&!c.date&&!c.expiresAt?'教学快照，未联网查价。':''}</span>}
        {turn.adoption&&<b>已采用 {c.quantity} {c.unit}，后续追问从这里起算。</b>}
        {turn.correctionOf&&<b>按确认的总数重算，旧委托保留。</b>}
        {!!c.step&&c.prior&&<b>{c.prior.quantity} {c.step>0?'加':'减'} {Math.abs(c.step)}，共 {c.quantity} {c.unit}。</b>}
        {c.prior&&<span>与上次 {c.prior.quantity} {c.prior.unit} 相比，{c.delta===0?'缺口不变':<>{c.delta>0?'多缺':'少缺'} {price(Math.abs(c.delta),'查看差额 '+Math.abs(c.delta)+' 颗的依据')} 颗</>}。</span>}
        {c.unit!=='块板'&&<span>{c.quantity} {c.unit}，折合 {offer.lot} 块板。</span>}
        <span>每板 {offer.use} 颗，库存 {price(row.stock,'查看库存 '+row.stock+' 颗的原行')} 颗。</span>
        {offer.use*offer.lot!==row.order&&<span>按实际采购量 {row.order} 颗计算。</span>}
        <span>{turn.reply.lots?.currentLot&&turn.reply.lots.currentLot!==offer.lot?'工程批量仍为 '+turn.reply.lots.currentLot+' 块。':'原批量未改。'}</span>
      </div>
    </div>
    <LotFromPrice turn={turn} offer={offer}/>
    {turn.adoption?<div className="dActions"><button type="button" className="dOutline" disabled={!!assignments.busy}
      onClick={continueWork}>{planned?'打开后续委托':'按 '+c.quantity+' '+c.unit+' 生成本机计划'}</button>
      <span className="dFine">不下单</span>
    </div>:<span className="dFine">仅试算，未计损耗。{price('确认总数或换批量','确认总数或换批量')}</span>}
  </section>
}
function EstimateChoice({turn}){
  const {manage}=useDesk()
  const [busy,setBusy]=useState(false)
  const q=turn.reply.estimateQuestion
  if(turn.resolution)return <p className="dFine">已确认，计算结果见下方。</p>
  async function choose(index){
    setBusy(true)
    try{await manage('resolveEstimate',{turn:turn.id,index})}
    finally{setBusy(false)}
  }
  return <section className="bpOutcome" aria-label="确认核算条件">
    <b>{q.message}</b>
    {q.pair&&<p>也可直接回复“合起来算”或“只算这批”。</p>}
    <div className="dActions">{q.labels.map((label,i)=>
      <button type="button" key={i} className="dOutline" disabled={busy} onClick={()=>choose(i)}>{label}</button>)}</div>
  </section>
}
export function LocalOutcome({turn}){
  const r=turn.reply
  if(r.usage)return <section className="bpOutcome" aria-label="核对结论"><b>{r.usage.ref} 每板实装 {r.usage.count} 颗</b>
    <p>物料表第 {r.usage.line} 行。仅核对用量，库存和报价待确认。</p></section>
  if(r.estimateQuestion)return <EstimateChoice turn={turn}/>
  if(r.estimateIssue&&r.needQuote)return null
  if(r.estimateIssue)return <p role="status" className="dCaution">{r.estimateIssue.message}</p>
  if(r.calculation)return <EstimateSummary turn={turn}/>
  const found=r.trace?.some(conflict)||r.purchase?.rows?.length
  if(!found)return null
  return <section className="bpOutcome" aria-label="核对结论">
    <Findings turn={turn}/>
    <div className="bpNext">下一步　{r.trace?.some(conflict)?'对照板端与配置行，确认目标分支。':'确认装配用量与供货时间，再决定是否采购。'}</div>
  </section>
}
export function focusTask(node,id){
  const row=Array.from(node.querySelectorAll('[data-item]')).find(v=>v.dataset.item===id)
  if(!row)return
  for(let el=row.parentElement;el&&el!==node;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true
  row.focus({preventScroll:true})
  row.scrollIntoView({block:'start'})
}
function Running({t}){
  const {assignments:a}=useDesk()
  const j=t.attempts[0]
  const queued=['queued','paused'].includes(j.state)
  return <div className="bpRunning">
    <span>{t.title} · {taskStatus(t).label}</span>
    {j.state!=='stopping'&&<button type="button" className="dOutline" disabled={!!a.busy}
      onClick={()=>a.act('interrupt',{item:t.id,attempt:j.id,epoch:t.epoch})}><Square size={13}/>
      {queued?'取消派发':external(t)?'停止本地接纳':'中断任务'}</button>}
    {external(t)&&!queued&&<small>{j.state==='stopping'?'等待确认，远端状态未知。':'停止接纳后仍需核对远端状态。'}</small>}
  </div>
}
export function AssignmentOutcome({r}){
  const items=r.items,states=items.map(t=>({t,...taskStatus(t)}))
  usePriceClock(items.flatMap(t=>t.result?.rows||[]))
  const warning=states.filter(v=>v.level==='warn')
  const first=warning.find(v=>v.uncertain)||warning.find(v=>pinRows(v.t).some(conflict)&&valid(v.t))||warning[0]
  const live=items.filter(t=>isLive(t.attempts?.[0]))
  const point=(e,t)=>focusTask(e.currentTarget.closest('[data-request]'),t.id)
  return <section className="bpOutcome" aria-label="本轮结论">
    {live.map(t=><Running t={t} key={t.id}/>)}
    <div className="bpCount"><b>本轮 {items.length} 项</b>
      <span>{progress(items.map(t=>review(t)))}</span></div>
    <Findings items={items}/>
    <div className="bpTasks" aria-label="逐项状态">
      {states.map(({t,label,level,uncertain})=><button key={t.id} className={'bpState '+(level||'')} type="button"
        data-task={t.id} onClick={e=>point(e,t)}><span>{t.title}</span><small>{owner[t.provider]||t.provider}</small>
        <span>{uncertain?'先核对执行记录':label}</span><ArrowRight size={13}/></button>)}
    </div>
    <div className="bpNext">下一步　{first?.why||(live.length?'等待执行回执。':r.complete?'复核结果和适用范围。':'选择未执行的一项，核对范围后再启动。')}</div>
  </section>
}
export function Concern({t}){
  const current=taskStatus(t),facts=review(t).stock
  if(!current.why&&!facts.length)return null
  return <div className={facts.length?'bpFindings':'bpCause'}>
    {facts.length?<StockLines facts={facts} task={t}/>:<b>{current.label}</b>}
    {current.why&&<span>　{current.why}</span>}
  </div>
}
