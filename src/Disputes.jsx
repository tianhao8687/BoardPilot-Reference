import React,{useState,useEffect,useRef}from'react'
import{ArrowRight,GitCompareArrows,FileCheck2,RefreshCw}from'lucide-react'
import{useApp,Button,short,stamp}from'./shared'
import './disputes.css'
function Receipt({v}){
 if(v.restricted)return <p>{v.source}　{v.model} {v.effort==='medium'?'中档':v.effort}　{stamp(v.at)}<br/>本机核对记录 {short(v.attempt)}。请检测原账号后查看宿主编号。</p>
 return <p>{v.source}　{v.model} {v.effort==='medium'?'中档':v.effort}　{stamp(v.at)}<br/>宿主 {v.remote}　轮次 {v.turn}<br/>本地运行 {v.attempt}　消息摘要 {v.received}</p>
}
function Decision({v,save,busy}){
 const {go}=useApp()
 const [reason,R]=useState(''),[choice,C]=useState('')
 const {recent,reference:ref}=v
 return <article tabIndex={-1} id={'pin-review-'+v.digest}>
  <div className="dpHeading"><GitCompareArrows size={18}/><b>{v.external?'手册意见与板端不符':'板端和固件引脚不一致'}</b>
   <span className="dpStatus">{recent?recent.choice==='pcb'?'已留固件候选':'已暂缓':'待工程师决定'}</span></div>
  <div className="dpHint">{ref?ref.device+' · '+ref.package+' · '+ref.controller+' 默认映射　':''}Codex 已返回，逐端点复算通过。{!v.others.length?'暂无同一委托的 WorkBuddy 云回执。':'云端手册意见需人工查原页。'}</div>
  <div className="dpColumns">
   {v.pins.map(k=>{
    const x=ref?.pins.find(i=>i.net===k.net)
    const claims=v.others.flatMap(t=>t.claims).filter(i=>i.signal===k.signal)
    return <div className="dpNet" key={k.net}>
       <div className="dpHeading"><b>{k.net}</b><button type="button" onClick={()=>go('signals',{signal:k.net})}>定位网络 <ArrowRight size={13}/></button></div>
       <dl>
        <dt>PCB</dt><dd>{x?<><strong>{x.port}</strong>　{x.ref}.{x.pin} · 第 {x.pcbLine} 行</>:k.boardPin||'需查封装'}</dd>
        <dt>固件</dt><dd><strong className={k.state==='conflict'?'dpWarn':''}>{k.firmwarePin}</strong>　{k.source} · 第 {k.line} 行</dd>
        {x&&<><dt>原理图</dt><dd title={x.sheet}>{x.sheet.split('/').at(-1)} · 第 {x.sourceLine} 行</dd>
          <dt>原厂</dt><dd><a href={ref.datasheet+'#page='+x.page} target="_blank" rel="noreferrer">{ref.revision} · 第 {x.page} 页</a></dd></>}
        <dt>Codex</dt><dd>{k.state==='conflict'?'两侧配置冲突':'两侧配置相符'}</dd>
        {v.others.length>0&&<><dt>WorkBuddy</dt><dd>{claims.length?claims.map((i,n)=><div key={n} className={i.conflict?'dpWarn':''}>{i.port} · {i.revision} 第 {i.page} 页（待核）</div>):'无可定位的默认引脚'}</dd></>}
       </dl>
     </div>
   })}
  </div>
  <details><summary>查看宿主回执与引用</summary><Receipt v={v.receipt}/>{v.others.map(t=><Receipt key={t.receipt.attempt} v={t.receipt}/>)}{ref&&<p>网表凭据 {ref.receipt}</p>}</details>
  {v.repair?<details open={choice==='pcb'}><summary>候选差异 · {v.repair.files.join('、')} · {v.repair.changes.length} 行</summary><pre>{v.repair.patch}</pre></details>:<p>{v.why}</p>}
  {recent&&<div className="dpResult"><FileCheck2 size={15}/> {recent.choice==='pcb'?'已保留 PCB，下一步可单独申请构建。':'本轮暂缓。'}　{recent.reason}　{stamp(recent.at)}</div>}
  {choice?<form onSubmit={e=>{e.preventDefault();if(reason.trim().length>=2)save(v,choice,reason.trim())}}>
    <label>{choice==='pcb'?'仅记录固件候选，不触发写板、编译和烧录。':'停止这次处理，保留证据。'}<input autoFocus type="text" placeholder="写下决定原因，至少两个字" aria-label="决定原因" value={reason} maxLength={240} onChange={e=>R(e.target.value)}/></label>
    <div className="actions wrap">
     <Button tone="primary" disabled={busy||reason.trim().length<2} type="submit">{choice==='pcb'?'确认保留候选':'确认暂缓'}</Button>
     <Button type="button" onClick={()=>C('')} disabled={busy}>返回</Button>
    </div>
  </form>:<div className="actions wrap">
    {v.repair&&(recent?.choice==='pcb'?<Button onClick={()=>go('signals')}>核对固件与构建目标</Button>:<Button disabled={busy} onClick={()=>C('pcb')}>保留 PCB，预览固件候选</Button>)}
    {recent?.choice!=='hold'&&<Button disabled={busy} onClick={()=>C('hold')}>暂缓处理</Button>}
  </div>}
 </article>
}
export function Disputes(){
 const {api,p,nav,refreshAgenda}=useApp()
 const [data,D]=useState(null),[busy,B]=useState(false),[fault,F]=useState('')
 const ticket=useRef(0)
 const call=(op,extras)=>api('conflict',p.id,p.seq,{v:1,op,requestId:crypto.randomUUID(),...extras})
 async function refresh(v,choice,reason){
    const token=++ticket.current
    B(true);F('')
    try{
      if(v)await call('resolve',{digest:v.digest,choice,reason,confirm:true})
      const result=await call('list')
      if(token===ticket.current){
        D(result)
        if(v)refreshAgenda()
      }
    }catch(e){if(token===ticket.current){F(e.message);D(null)}}
    finally{if(token===ticket.current)B(false)}
 }
 useEffect(()=>{
    D(null);refresh()
    const notice=e=>{if(e.key==='boardpilot.access.changed'){D(null);refresh()}}
    window.addEventListener('storage',notice)
    return()=>{ticket.current++;window.removeEventListener('storage',notice)}
 },[p.id,p.seq])
 useEffect(()=>{
    if(nav.conflict&&data?.items.some(t=>t.digest===nav.conflict)){
       const el=document.getElementById('pin-review-'+nav.conflict)
       el?.focus({preventScroll:true})
       el?.scrollIntoView({block:'center'})
    }
 },[nav.conflict,data])
 if(!fault&&!data?.items.length&&!data?.history.length)return null
 return <section className="dpCenter" aria-label="引脚冲突">
  <div className="dpHeading"><h2>引脚冲突</h2><Button disabled={busy} icon={RefreshCw} onClick={()=>refresh()}>重核证据</Button></div>
  {fault&&<p role="alert">{fault}</p>}
  {data?.paused&&<p>当前工程已接管，请重新核对已保存版本。以下为历史记录。</p>}
  {data?.items.map(v=><Decision key={v.digest} v={v} busy={busy} save={refresh}/>)}
  {!!data?.history.length&&<details className="dpHistory"><summary>决定记录 · {data.history.length}</summary>{data.history.map(d=><div key={d.id}>
    <b>{d.choice==='pcb'?'仅保留固件候选':'暂缓'}</b>　{stamp(d.at)}　{d.version} / {d.variant}　{short(d.fingerprint)}<p>{d.reason}</p>
    {d.candidate&&<pre>{d.candidate.patch}</pre>}</div>)}</details>}
 </section>
}
