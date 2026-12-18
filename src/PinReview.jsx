import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowRight,History,ShieldCheck,Square} from 'lucide-react'
import {useApp,short,stamp} from './shared'
import {useDesk,HeaderRow} from './Studio'
import './pinReview.css'

const actor=id=>id==='local'?'本机规则':id==='codex'?'Codex':'未识别的执行方'
const live=s=>['queued','sending','paused','running','stopping'].includes(s)
const round=(req,t,j)=>({thread:req.thread,request:req.id,item:t.id,attempt:j.id,epoch:j.epoch})
const stateName={
  queued:'排队中',sending:'准备发送',paused:'已暂停',running:'正在复核',stopping:'正在停止',
  interrupted:'已停止',cancelled:'已停止 · 未发送',unknown:'结果未知 · 未重新发送',returned:'复核完成',
  superseded:'未采纳 · 仅归档',failed:'复核失败',rejected:'未通过回执核验'
}

function Status({j,stale=false}){
  const {assignments:a}=useDesk()
  const state=a.stopping===j.id?'stopping':j.state
  const f=j.finding
  const issue=stale?'原资料已变化，请重新核对。':j.restricted?'需原账号核对记录。':
    state==='returned'&&f?(f.state==='conflict'?'引脚冲突仍在':'两侧声明一致，实物未测'):'工程问题未确认解决'
  return <div className="prStatus" role="status" data-phase={state}>
    <b>{stateName[state]||'等待核对'}</b>
    <span className={stale||f?.state==='conflict'||state==='unknown'?'prRisk':''}>{issue}</span>
    {state==='returned'&&f&&!stale&&!j.restricted&&<span>板端 {f.boardPin} · 固件 {f.firmwarePin}</span>}
  </div>
}
function Controls({r,t,j,onChange}){
  const {assignments:a}=useDesk()
  const scope={thread:r.thread,item:t.id,attempt:j.id,epoch:j.epoch}
  const act=async op=>{
    const answer=await a.act(op,scope)
    onChange?.(answer)
  }
  const stopping=a.stopping===j.id||j.state==='stopping'
  return <>
    {live(j.state)&&!stopping&&<button type="button" disabled={!!a.busy} className="dOutline" onClick={()=>act('interrupt')}><Square size={13}/>停止复核</button>}
    {j.state==='unknown'&&!j.restricted&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>act('reconcile')}>核对原任务</button>}
    {(j.restricted||j.state==='unknown'||stopping)&&<small>{j.restricted?'请在连接与资料中重新检测原账号。':stopping?'等待本轮确认，记录会保留。':'只查本轮回执，不会再次派发。'}</small>}
  </>
}
function Consent({selection,close}){
  const {assignments:a,inspection,pop}=useDesk()
  const {toast}=useApp()
  const el=useRef(),iteration=useRef(0),submitting=useRef(false)
  const [preview,P]=useState(null),[error,E]=useState(''),[sending,S]=useState(false)
  async function describe(provider){
    const i=++iteration.current
    E('');P(null)
    try{
      const x=await a.remote('previewPin',{provider,ref:selection})
      if(i===iteration.current)P(x)
    }catch(e){if(i===iteration.current)E(e.message)}
  }
  useLayoutEffect(()=>{
    const node=el.current
    node.showModal()
    describe('local')
    return ()=>{iteration.current++;node.close()}
  },[])
  const x=preview,external=x?.provider==='codex',net=x?.scope.networks[0],line=x?.scope.lines[0]
  async function confirm(){
    if(!x||x.blocked||submitting.current)return
    submitting.current=true
    S(true)
    const {epoch,provider,ticket,alias,digest}=x
    const result=await a.act('runPin',{provider,ref:selection,ticket,epoch,alias,digest,consent:true,confirm:true})
    if(result){
      inspection.track(result)
      close()
      toast(actor(provider)+' · 已登记第 '+result.epoch+' 轮。')
    }else{
      P(null)
      E('未确认本轮是否受理。先查看原任务，工作台不会自动重发。')
    }
    S(false)
    submitting.current=false
  }
  return <dialog ref={el} className="deskDialog prConsent" aria-label="复核范围"
    onCancel={e=>{e.preventDefault();if(!sending)close()}}>
    <div>
      <HeaderRow title="复核这一脚" close={()=>{if(!sending)close()}}/>
      {error?<div className="dCaution" role="alert">{error}<p>{a.warn}</p>
        <button type="button" className="dLink" onClick={()=>{a.refresh();close()}}>核对任务记录</button></div>:
        !x?<p role="status">正在核对原消息和工程版本…</p>:<>
        <h3>{x.label}</h3>
        <p className="dFine">Rev.{x.revision} · 第 {x.epoch} 轮 · {x.source.turn?'原消息 '+short(x.source.turn):x.source.attempt?'来源轮次 '+short(x.source.attempt):'本对话初始检查'}</p>
        <div className="prScope" aria-label="本轮资料">
          <b>{external?'仅发送以下工程资料':'在本机核对，不外发'}</b>
          <div>板端　{net.confirmedPin.id}　{net.net}　{net.confirmedPin.port}</div>
          <code>{x.scope.source} · {line.line}　{line.text}</code>
          <small>{x.rights} 不含草稿、整板或其他引脚。</small>
          <details><summary>核对字段与内容摘要</summary>
            <pre>{JSON.stringify(x.scope,null,2)}</pre><code>{x.digest}</code>
            <p>查整条总线还需要其他端点和声明，请另外选择并确认范围。本次许可不能沿用。</p>
          </details>
        </div>
        <div className="prActor">
          <ShieldCheck size={18}/><b>{actor(x.provider)}</b>{external&&<span>账号 {x.alias} · {x.connection.model||'宿主默认型号'} {x.connection.effort||''}</span>}
          <span>{x.cost}</span>
        </div>
        {external&&<p>仅向该 Codex 账号发出本轮只读文本请求。包含核对规则和随机运行编号。禁用文件工具与联网操作，回执会在本机复算。</p>}
        {!x.connection.ready&&<p className="dFine">{x.connection.reason} 可继续在本机只读核对。 <button type="button" className="dLink" disabled={sending} onClick={()=>{close();pop('settings')}}>查看连接</button></p>}
        {x.blocked&&<p className="dCaution" role="status">{x.blocked}</p>}
        <div className="dActions">
          {x.blocked?<button type="button" className="dOutline" onClick={()=>{a.refresh();close()}}>返回原任务</button>:
            <button type="button" className="dPrimary" disabled={sending||!!a.busy} onClick={confirm}>
              {sending?'正在核对本轮授权…':external?'授权本轮并发给 Codex':'确认本机复核'}</button>}
          {x.connection.ready&&<button type="button" className="dOutline" disabled={sending} onClick={()=>describe(external?'local':'codex')}>{external?'改用本机':'查看 Codex 授权范围'}</button>}
          <button type="button" disabled={sending} className="dLink" onClick={close}>取消</button>
        </div>
      </>}
    </div>
  </dialog>
}

export function PinAction({selection}){
  const [open,set]=useState(false)
  return <>
    <button type="button" className="dPrimary" onClick={()=>set(true)}>请复核</button>
    {open&&<Consent selection={selection} close={()=>set(false)}/>}
  </>
}

function Original({source}){
  const {inspection,reader}=useDesk()
  const {toast}=useApp()
  function reveal(){
    const key=source.turn?'turn':source.request?'request':null
    const node=key?Array.from(reader.current?.querySelectorAll('[data-'+key+']')||[])
      .find(t=>t.dataset[key]===source[key]):reader.current?.querySelector('[data-summary]')
    if(!node)return toast('原消息未载入。请回到原对话读取完整记录。',true)
    const focus=()=>{
      const detail=node.closest('details')
      if(detail)detail.open=true
      node.tabIndex=-1
      node.scrollIntoView({block:'start'})
      node.focus({preventScroll:true})
    }
    if(inspection.entry)inspection.dismiss(true,focus)
    else focus()
  }
  return <button className="dLink" type="button" onClick={reveal}>回到原消息</button>
}
export function PinProgress({selection}){
  const {assignments:a,inspection}=useDesk()
  const record=inspection.entry?.record
  const hits=a.list.filter(r=>r.pinReview?.proof===selection.proof&&(!record||record.request===r.id))
  if(!hits.length&&!record)return null
  return <div className="prProgress">
    {!hits.length&&<small>正在核对第 {record.epoch} 轮记录。<button type="button" className="dLink" onClick={()=>a.refresh()}>刷新</button></small>}
    {hits.map(r=>{
      const t=r.items[0]
      const j=record?t.attempts.find(j=>j.id===record.attempt&&j.epoch===record.epoch&&record.item===t.id):
        t.attempts.find(j=>j.epoch===t.epoch)
      if(!j)return <small key={r.id}>未找到对应轮次，请刷新记录。</small>
      return <div className="prActivity" key={j.id} data-attempt={j.id} data-request-id={r.id}>
        <small>{actor(t.provider)} · 第 {j.epoch} 轮</small>
        <Status j={j} stale={t.state==='stale'}/>
        {j.epoch===t.epoch&&<Controls r={r} t={t} j={j}/>}
        <button className="dLink" type="button" onClick={()=>{
          inspection.dismiss(false)
          a.target(r.thread,r.id,t.id)
        }}><History size={14}/>查看复核记录</button>
      </div>
    })}
    {record&&<Original source={selection.message}/>}
    {a.warn&&<span role="alert">{a.warn}</span>}
  </div>
}
function ReviewRows({r,t,open}){
  return <div className="prRows">
    {(t.attempts||t.rounds).map(j=><button key={j.id} data-round={j.epoch} data-attempt={j.id}
      type="button" className="dSubtle" onClick={e=>open(e.currentTarget,round(r,t,j))}>
      <span>第 {j.epoch} 轮 · {stateName[j.state]||'待核对'}</span>
      <small>{stamp(j.created||j.at)} · {short(j.id)}</small><ArrowRight size={14}/>
    </button>)}
  </div>
}
export function PinAssignment({r,HistoryLog}){
  const {assignments:a,inspection}=useDesk()
  const t=r.items[0],j=t.attempts.find(x=>x.epoch===t.epoch)
  const mark=r.pinReview
  if(!j)return <p className="dCaution">未找到复核记录，请刷新原任务。</p>
  return <article className="dTurn waAssignment prTurn" data-request={r.id}>
    <section aria-label="焊盘复核" tabIndex={-1} data-item={t.id} data-epoch={j.epoch} data-source={mark.source.turn||mark.source.attempt||mark.source.summary}>
      <div className="prBy">{actor(t.provider)} · 第 {j.epoch} 轮 · Rev.{mark.revision} · {stamp(j.created)}</div>
      <button className="ixLink" type="button" onClick={e=>inspection.record(e.currentTarget,round(r,t,j))}>{mark.label}</button>
      <Status j={j} stale={t.state==='stale'}/>
      {j.reason&&<p className="dFine">{j.reason}</p>}
      <div className="dActions">
        <Controls r={r} t={t} j={j}/>
        <Original source={mark.source}/>
        <button type="button" className="dLink" onClick={a.refresh}>刷新状态</button>
      </div>
      <details className="bpRecords prHistory">
        <summary>复核记录 · {t.attempts.length} 轮</summary>
        <ReviewRows r={r} t={t} open={inspection.record}/>
        <HistoryLog t={t}/>
        <small>任务 {short(t.id)} · 仅核对原行，未改动工程</small>
        {j.review&&<details><summary>本轮授权与依据</summary>
          <p>仅 {actor(j.provider)} · 只读 · {stamp(j.review.at)}<br/>授权内容摘要 {j.review.digest}</p>
          <pre>{JSON.stringify(t.context||j.finding,null,2)}</pre>
        </details>}
      </details>
      {a.warn&&<small role="alert">{a.warn}</small>}
    </section>
  </article>
}
export function PinQueueRow({r,locate,onChange}){
  const t=r.tasks[0]
  const j={id:t.attempt,epoch:t.epoch,state:t.phase,finding:t.finding,restricted:t.restricted}
  return <div className="prInbox">
    <div className="prBy">{actor(t.provider)} · 第 {t.epoch} 轮 · 任务 {short(t.id)} · 对话 {short(r.thread)}</div>
    <Status j={j} stale={t.state==='stale'}/>
    <div className="dActions">
      <button type="button" className="dLink" data-queue-item={t.id} onClick={()=>locate(r,t.id,round(r,t,j))}>
        {r.archived?'恢复对话并查看原处':'查看原处'}<ArrowRight size={15}/></button>
      {!r.archived&&<Controls r={r} t={t} j={j} onChange={onChange}/>}
    </div>
    <details className="bpRecords"><summary>复核记录 · {t.rounds.length} 轮</summary>
      <ReviewRows r={r} t={t} open={(_,target)=>locate(r,t.id,target)}/>
    </details>
  </div>
}
