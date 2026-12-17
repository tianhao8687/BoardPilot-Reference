import React,{useEffect,useRef,useState}from'react'
import{BookOpenCheck,FileDown,RefreshCw,AlertTriangle}from'lucide-react'
import{useApp,stamp,short}from'./shared'
import{saveChecked}from'./transfer.mjs'
import './lessons.css'

const pinLabel=t=>t.ref+'.'+t.pin+' · '+t.net+(t.port?' · '+t.port:'')+(t.device?' · '+t.device:'')
const blank={token:'',basis:'',mv:''}
const railText=r=>pinLabel(r.pin)+' · '+r.mv+' mV'
const label={title:'经验标题',condition:'适用前提',action:'核对步骤',counter:'不适用的反例'}
function Supply({data,target,refName,value,set}){
 const options=refName?data.anchors.filter(t=>t.ref===refName):data.anchors
 const selected=options.find(t=>t.token===value.token)
 const prefix=target?'目标':'来源'
 return <div className="lsPower">
   <label>{prefix}供电引脚<select value={value.token} onChange={e=>set({...blank,token:e.target.value})}>
    <option value="">选择实际网络和引脚</option>
    {options.map(t=><option key={t.token} value={t.token}>{pinLabel(t)}</option>)}
   </select></label>
   {selected&&<small>PCB 第 {selected.line} 行{selected.sourceLine?' · 图页第 '+selected.sourceLine+' 行':' · 缺原生图页回执'}
   {selected.nominal?' · 网名提示 '+selected.nominal+' mV':''}。请按原图核实，未实测。</small>}
   <div className="lsPair">
     <label>{prefix}电压 mV<input inputMode="numeric" maxLength={7} value={value.mv} onChange={e=>set({...value,mv:e.target.value})} placeholder="标称值"/></label>
     <label>{prefix}依据<input maxLength={240} placeholder="原理图页、网络或手册" value={value.basis} onChange={e=>set({...value,basis:e.target.value})}/></label>
   </div>
 </div>
}
function Evidence({source}){
 const e=source.evidence
 return <div className="lsProof">
   <b>{e.kind==='log'?'已阅异常记录':'构建失败'} · {short(e.hash)}</b>
   <p>{e.kind==='log'?e.file+' 第 '+e.line+' 行 · '+e.sample+' · '+e.build+' · '+e.condition:e.compiler+' · '+e.target+' · 退出码 '+e.code}</p>
   <pre>{e.original}</pre>
   <small>{e.scope}</small>
 </div>
}
export function FaultLibrary(){
 const {api,p,go,showTools,desk}=useApp()
 const [data,D]=useState(),[record,L]=useState(),[selected,S]=useState(''),[err,F]=useState(''),[busy,B]=useState(false),[msg,M]=useState('')
 const [key,K]=useState(''),[origin,O]=useState(blank),[target,T]=useState(blank)
 const [draft,P]=useState(null),[entry,E]=useState({}),[ok,A]=useState(false)
 const [result,R]=useState(null),[approve,H]=useState(false),[note,N]=useState(''),[reason,W]=useState(''),[withdraw,V]=useState(false)
 const lock=useRef(false),alive=useRef(false),generation=useRef(0)
 const apiCall=(op,args={})=>api('faultLesson',p.id,p.seq,{op,v:1,requestId:crypto.randomUUID(),...args})
 const clearInput=()=>{A(false);P(null);E({});F('');M('')}
 const clearTarget=()=>{R(null);H(false);N('');V(false);W('');F('');M('')}
 async function refresh(next){
   const g=++generation.current
   const d=await apiCall('list'),id=next||d.cases[0]?.id
   const detail=id?await apiCall('detail',{id}):null
   if(!alive.current||g!==generation.current)return
   D(d);S(id||'');L(detail)
   clearTarget();T(blank)
   K(prev=>d.sources.find(t=>t.key===prev)?.key||d.sources[0]?.key||'')
 }
 useEffect(()=>{
   alive.current=true
   refresh().catch(e=>{if(alive.current)F(e.message)})
   return()=>{alive.current=false}
 },[])
 async function act(fn){
   if(lock.current)return
   try{lock.current=true;B(true);F('');M('');await fn()}
   catch(e){if(alive.current)F(e.message)}
   finally{lock.current=false;if(alive.current)B(false)}
 }
 const evidence=data?.sources.find(t=>t.key===key),summary=data?.cases.find(t=>t.id===selected)
 const c=record?.record.content
 const generate=()=>act(async()=>{
    clearInput()
    const d=await apiCall('draft',{key,...origin})
    P(d);E({...d.suggestion,counter:''})
 })
 const publish=()=>act(async()=>{
    const d=await apiCall('publish',{key,...origin,digest:draft.digest,entry,confirm:ok})
    clearInput();O(blank)
    await refresh(d.id)
    M(d.reused?'已有相同建议。':'经验已保存。引用前请按目标板核对。')
 })
 const check=()=>act(async()=>{clearTarget();R(await apiCall('check',{id:selected,...target}))})
 const commit=()=>act(async()=>{
   await apiCall('adopt',{id:selected,...target,digest:result.digest,confirm:approve,note})
   await refresh(selected)
   M('已记录本版的人工引用。设计、物料和固件均未改动。')
 })
 const revoke=()=>act(async()=>{
   await apiCall('withdraw',{id:selected,hash:record.record.hash,confirm:withdraw,note:reason})
   await refresh(selected)
   M('已撤回。原条目和引用时间线保留。')
 })
 return <section aria-label="故障经验" className="armBuild lsBook">
 <header><BookOpenCheck size={17}/><b>从故障历史复用经验</b>
   <button disabled={busy} aria-label="刷新故障经验" onClick={()=>act(async()=>{clearInput();await refresh(selected)})}><RefreshCw size={14}/></button></header>
 <p>只生成核对建议。引用前对照实际网络、料号与工况，不改写目标板。</p>
 {err&&<div className="armWarn" role="alert"><AlertTriangle size={15}/>{err}</div>}
 {msg&&<div className="armPass" role="status">{msg}</div>}
 {data?.warning&&<div className="armWarn">{data.warning}</div>}
 {data&&<fieldset disabled={busy} className="armInner">
  <div className="armControl">
   <b>本工程的故障证据</b>
   {evidence?<><label>故障来源<select value={key} onChange={e=>{K(e.target.value);O(blank);clearInput()}}>{data.sources.map(t=><option key={t.key} value={t.key}>{stamp(t.at)} · {t.title}</option>)}</select></label>
   <p>{evidence.device} · {evidence.scope}</p>
   <Supply data={data} refName={evidence.ref} value={origin} set={v=>{O(v);clearInput()}}/>
   <button onClick={generate} disabled={!origin.token||!origin.basis.trim()||!origin.mv}>从记录生成建议</button>
   {draft&&<>
     <details><summary>查看原始异常</summary><Evidence source={draft.content}/></details>
     {Object.keys(label).map(k=><label key={k}>{label[k]}<textarea aria-label={label[k]} rows={k==='title'?1:2} maxLength={k==='title'?180:500} value={entry[k]} onChange={e=>{A(false);E({...entry,[k]:e.target.value})}} placeholder={k==='counter'?'在哪些条件下这条经验不适用':''}/></label>)}
     <label className="lsAgree"><input type="checkbox" checked={ok} onChange={e=>A(e.target.checked)}/>已核对原证据、前提、复查步骤与反例。</label>
     <button disabled={!ok||Object.values(entry).some(t=>!t.trim())} className="armMain" onClick={publish}>保存故障经验</button>
   </>}</>:<>
    <p>可从失败的固件构建或本轮已阅的异常日志生成。发布前需有同版 PCB 与原生图页回执。</p>
    <div className="armRow"><button onClick={()=>go('bench')}>查看样机记录</button>
    <button onClick={()=>{showTools(false);desk.current.changes?.()}}>查看构建历史</button></div>
   </>}
  </div>
  <div className="armResult">
    <b>可追溯经验 · {data.cases.length} 条</b>
    {c&&summary?<>
     <select aria-label="选择故障经验" value={selected} onChange={e=>{const id=e.target.value;act(()=>refresh(id))}}>
       {data.cases.map(t=><option key={t.id} value={t.id}>{t.active?'':'已撤回 · '}{t.entry.title} · {t.origin.name} {t.origin.rev}</option>)}
     </select>
     <div className={record.active&&!record.problem?'armPass':'armWarn'}>
      <b>{!record.active?'已撤回 · 仅作历史':record.problem?'证据待重核':summary.current?'已人工引用':'待核对条件'} · v{summary.version}</b>
      {summary.adopted>0&&<span> · 本工程引用 {summary.adopted} 次</span>}
      <div>{railText(c.rail)}</div>
      {record.problem&&<p>{record.problem}</p>}
     </div>
     <div className="lsSummary"><b>{c.entry.title}</b><p>{c.entry.condition}</p><p>{c.entry.action}</p><p><b>反例</b>　{c.entry.counter}</p></div>
     <details><summary>依据与引用历史 · {record.record.events.length} 条</summary>
       <p>{c.origin.name} · {c.origin.rev} · {c.origin.variant} · {c.rail.basis}</p>
       <Evidence source={c}/>
       {summary.mine&&<button onClick={()=>act(async()=>saveChecked(await apiCall('evidence',{id:selected})))}><FileDown size={14}/>下载原日志</button>}
       <ol>{record.record.events.map(e=><li key={e.hash}>
         <b>{stamp(e.at)} · {{publish:'发布原条目',adopt:'人工引用',withdraw:'撤回'}[e.action]}</b>
         {e.hidden?<p>其他工程的引用</p>:<p>{e.target&&e.target.name+' '+e.target.rev+' · '+railText(e.target.rail)+' · '}{e.reason||e.note||short(e.hash)}</p>}
       </li>)}</ol>
     </details>
     {record.active&&!record.problem&&!summary.current&&<>
      <b>核对当前板 · {p.name} {p.rev}</b>
      <Supply data={data} target value={target} set={v=>{T(v);clearTarget()}}/>
      <button onClick={check}>比对适用前提</button>
      {result?.state==='blocked'&&<div className="armWarn" role="status"><b>不可引用</b>{result.reasons.map(t=><div key={t}>{t}</div>)}</div>}
      {result?.state==='review'&&<>
       <p>结构化条件一致。仍须逐项核对文字前提与反例。</p>
       <label>本版判断依据<textarea aria-label="本版判断依据" rows={2} maxLength={400} value={note} onChange={e=>{N(e.target.value);H(false)}}/></label>
       <label className="lsAgree"><input type="checkbox" checked={approve} onChange={e=>H(e.target.checked)}/>我已对照实物条件和例外，仅记录复核建议。</label>
       <button className="armMain" disabled={!approve||!note.trim()} onClick={commit}>确认引用建议</button>
      </>}
     </>}
     {record.active&&summary.mine&&<details><summary>撤回这条经验</summary>
       <div className="armControl">
        <label>撤回原因<textarea aria-label="撤回原因" rows={2} maxLength={400} value={reason} onChange={e=>{W(e.target.value);V(false)}}/></label>
        <label className="lsAgree"><input type="checkbox" checked={withdraw} onChange={e=>V(e.target.checked)}/>已知所有工程的引用都将改为历史记录。</label>
        <button disabled={!withdraw||!reason.trim()} onClick={revoke}>确认撤回经验</button>
       </div>
     </details>}
    </>:draft?<><b>本次草稿依据</b><p>{railText(draft.content.rail)}</p><Evidence source={draft.content}/><p>保存后才会进入经验库。请核对原始记录并填写反例。</p></>:<p>暂无故障经验。人工确认后，条目将保留来源版本和反例。其他工程可核对条件，原日志仅在来源工程下载。</p>}
  </div>
 </fieldset>}
 </section>
}
