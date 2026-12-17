import React,{useEffect,useState} from 'react'
import {ArrowRight,Square} from 'lucide-react'
import {useDesk} from './Studio'
import {useApp} from './shared'
import {EvidenceLink,PinLink} from './Inspection'
import {nextQuoteChange,quoteTime} from '../core/pricing.mjs'
import './outcomes.css'

const external=t=>['codex','workbuddy'].includes(t.provider)
const conflict=row=>!row.reason&&(row.state==='conflict'||row.mismatch)
const owner={local:'本机',human:'人工',codex:'Codex',workbuddy:'WorkBuddy',eda:'专业版'}
const isLive=j=>['queued','paused','running','sending','stopping'].includes(j?.state)
const isStale=t=>['stale','superseded'].includes(t.state)
const pinRows=t=>t.role==='signal'?t.result?.checks||t.result?.evidence||[]:[]
const valid=t=>!isStale(t)&&!t.restricted&&!t.attempts?.[0]?.restricted&&['verified','checking'].includes(t.state)&&
  (!t.attempts?.length||t.attempts[0].state==='returned')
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
  if(t.state==='verified'&&t.role==='procurement'&&t.result?.rows?.some(g=>g.rows.some(v=>!quoteTime(v).known)))
    return {label:'报价失效',why:'请补入当前有效的报价。',level:'warn'}
  if(t.state==='verified')return {label:'已核对'}
  if(t.state==='checking')return {label:'待复核',why:'检查证据和适用范围。',level:'warn'}
  if(t.provider==='human')return {label:'等人工意见',why:'请工程师复核。',level:'warn'}
  if(external(t)||t.role==='model')return {label:'待授权',why:'未执行，先检查本轮资料范围。',level:'warn'}
  return {label:'尚未执行'}
}
function usePriceClock(offers){
  const [now,set]=useState(Date.now)
  const next=nextQuoteChange(offers.flatMap(g=>g.rows||[]),now)
  useEffect(()=>{
    if(!next)return
    const timer=setTimeout(()=>set(Date.now()),Math.max(20,Math.min(60000,next-Date.now()+30)))
    return ()=>clearTimeout(timer)
  },[now,next])
}
function Findings({items=[],turn}){
  const {p}=useApp()
  const signals=turn?[{rows:turn.reply.trace||[]}]:items.filter(valid).map(task=>({task,rows:pinRows(task)}))
  const grouped=turn?[{result:turn.reply.purchase}]:items.filter(t=>valid(t)&&t.role==='procurement')
  const offers=grouped.flatMap(t=>(t.result?.rows||[]).map(offer=>({task:turn?null:t,offer})))
  usePriceClock(offers.map(v=>v.offer))
  const pairs=signals.filter(v=>v.rows.some(conflict))
  if(!pairs.length&&!offers.length)return null
  return <div className="bpFindings">
    {pairs.map(({task,rows},i)=><div key={i}>
      <PinLink rows={rows} task={task} turn={turn}/>，固件未改。
      <div className="bpSources">{rows.filter(conflict).map(r=><React.Fragment key={r.net||r.name}>
        <EvidenceLink kind="net" target={r.net||r.name} {...{turn,task}}/>
        {r.line&&<PinLink rows={rows} turn={turn} task={task} net={r.net||r.name}>{p.files.fw?.name||'固件'} 第 {r.line} 行</PinLink>}
      </React.Fragment>)}</div>
    </div>)}
    {offers.slice(0,4).map(({task,offer},i)=>{
      const row=offer.rows[0]
      if(!row)return null
      const time=quoteTime(row)
      const props={kind:'price',target:offer.ref,row,offer,turn,task}
      return <div key={i}>
        <EvidenceLink kind="part" target={offer.ref} {...{task,turn}}/> {!time.known?time.issue:
          offer.group?'按合并库存核对':!row.demand?'不装':row.stock==null?'库存未知':row.gap?
          <>缺 <EvidenceLink {...props}>{row.gap}</EvidenceLink> 颗</>:'账面缺口 0 颗'}
        <span className="bpCaption">{offer.lot} 块板 · {/练习|教学|示例/.test(row.source)?'教学库存':'报价快照'}</span>
        {time.known&&<div className="bpSources"><EvidenceLink {...props}>{row.part}</EvidenceLink>
          <EvidenceLink {...props}>报价记录 {row.line}</EvidenceLink></div>}
      </div>
    })}
    {offers.length>4&&<small>共 {offers.length} 项估算，其余见采购明细。</small>}
  </div>
}
export function LocalOutcome({turn}){
  const r=turn.reply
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
  const warning=states.filter(v=>v.level==='warn')
  const first=warning.find(v=>v.uncertain)||warning.find(v=>pinRows(v.t).some(conflict)&&valid(v.t))||warning[0]
  const live=items.filter(t=>isLive(t.attempts?.[0]))
  const checked=items.filter(t=>valid(t)&&!(t.role==='procurement'&&t.result?.rows?.some(g=>g.rows.some(v=>!quoteTime(v).known))))
  const point=(e,t)=>focusTask(e.currentTarget.closest('[data-request]'),t.id)
  return <section className="bpOutcome" aria-label="本轮结论">
    {live.map(t=><Running t={t} key={t.id}/>)}
    <div className="bpCount"><b>本轮 {items.length} 项</b>
      <span>{checked.length} 项有核对结果{warning.length?' · '+warning.length+' 项需处理':''}</span></div>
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
  const current=taskStatus(t)
  if(!current.why)return null
  return <div className="bpCause"><b>{current.label}</b>　{current.why}</div>
}
