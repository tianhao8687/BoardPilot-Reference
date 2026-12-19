import React,{useEffect,useLayoutEffect,useState,useRef} from 'react'
import {ArrowLeft,MessageCircle} from 'lucide-react'
import {useDesk} from './Studio'
import {Fields} from './DialogTurn'
import './participant.css'

const names={codex:'Codex',claude:'Claude Code'}
const phase={queued:'排队中',paused:'暂停',sending:'连接中',running:'正在回复',stopping:'等待停止回执',
  failed:'未完成',rejected:'回执未通过',unknown:'结果未知，未重发',cancelled:'已取消',returned:'已回复',
  interrupted:'已停止',superseded:'仅归档'}
const labels={routeBoard:'板端线路',routeConfig:'对应固件定义',position:'丝印坐标',net:'板端',line:'固件行',stock:'报价与库存',usage:'用量'}
const working=j=>['queued','sending','running','stopping','unknown'].includes(j.state)
const deliver=({digest,expires})=>({digest,expires,consent:true})
function Consent({view,send,cancel,busy}){
 const first=useRef()
 useLayoutEffect(()=>{first.current?.focus({preventScroll:true})},[])
 return <section tabIndex={-1} ref={first} className="bpReview" role="group" aria-label="确认接收范围" onKeyDown={e=>{
    if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();cancel()}
 }}>
   <b>{view.local?'只带回以下原句':(view.simulated?'模拟 · ':'')+'发给 '+view.recipients.map(x=>x.name).join('、')}</b>
   <div className="bpSays">{view.text}</div>
   {view.excerpt&&<blockquote>{view.excerpt}</blockquote>}
   {view.fact&&<Fields fact={view.fact}/>}
   {view.recipients?.map(x=><small key={x.provider}>{x.name} · {x.alias} · {x.model}{x.limitUSD?' · 估算限额 $'+x.limitUSD:''}</small>)}
   <small>{view.local?'保存到本机主对话。其余内容留在私聊，不会发送。':
       '每位独立发送 1 次，只读，有效期 5 分钟。'+(view.simulated?'离线回放，无费用。':'费用未知。')}</small>
   <div className="bpInline"><button className="bpPrimary" disabled={busy} onClick={send}>
     {view.local?'确认带回主对话':view.kind==='private'?'只发给 '+view.recipients[0].name:'确认发送 '+view.count+' 次'}
   </button><button disabled={busy} onClick={cancel}>取消</button></div>
 </section>
}
function Receipt({job,body={},onDone}){
 const {assignments:a}=useDesk()
 const control=async action=>{
   await a.act('sideAction',{...body,action,runId:job.id,confirm:true})
   onDone?.()
 }
 return <div className="bpSideReceipt" data-phase={job.state}>
    <small>{names[job.provider]} · {phase[job.state]||'请查看原记录'}{job.archived?' · 已归档':''}</small>
    {job.answer&&<div className="bpSays">{job.answer}</div>}
    {job.reason&&<small>{job.reason}</small>}
    {!job.archived&&working(job)&&<div className="bpInline">
       {job.state==='unknown'?job.controls?.inspect?<button disabled={!!a.busy} onClick={()=>control('reconcile')}>核对原轮</button>:<small>暂无可确认的回执</small>:
        job.state!=='stopping'&&<>
         {(job.controls?.interrupt||job.state==='queued')&&<button disabled={!!a.busy} onClick={()=>control('interrupt')}>停止这次发送</button>}
         <button disabled={!!a.busy} onClick={()=>control('withdraw')}>撤回接纳许可</button>
       </>}
    </div>}
 </div>
}
function SendLine({line,q,group}){
 const {assignments:a}=useDesk()
 const [text,type]=useState(''),[to,select]=useState([]),[view,show]=useState(null),[busy,lock]=useState(false)
 const [issue,fail]=useState('')
 const runs=q?.runs||line?.replies||[]
 const options=q?.pending||Object.keys(names)
 const toggle=k=>select(q?to.includes(k)?to.filter(x=>x!==k):[...to,k]:[k])
 const change=async()=>{
   lock(true);fail('')
   try{
     if(view){
       const ok=await a.act('confirmSide',{...view.spec,...deliver(view.data),count:view.data.count})
       if(ok){type('');select([])}
       else fail('未确认送达。请先核对原记录。')
       show(null)
     }else{
       const spec={...q?{kind:'answer',question:q.id,group}:{kind:'forward',line:line.id},receivers:to,text}
       show({spec,data:await a.remote('previewSide',spec)})
     }
   }catch(e){fail(e.message)}finally{lock(false)}
 }
 return <>
   {runs.map(job=><Receipt job={job} key={job.id} body={q?{question:q.id}:{line:line.id}}/>)}
   {!!q?.delivered.length&&<small>已送达 {q.delivered.map(k=>names[k]).join('、')}{q.pending.length?' · 仍待确认 '+q.pending.map(k=>names[k]).join('、'):''}</small>}
   {a.sideEnabled&&options.length>0&&<details className="bpSendLine">
     <summary>{q?'指定谁接收回答':'请一位助手解释这句'}</summary>
     {view?<Consent view={view.data} send={change} cancel={()=>show(null)} busy={busy||!!a.busy}/>:<>
       <div className="bpInline">{options.map(k=><label key={k}><input type={q?'checkbox':'radio'} checked={to.includes(k)}
         disabled={busy||!a.connections[k]?.ready||runs.some(j=>j.provider===k&&working(j))} onChange={()=>toggle(k)}/>{names[k]}</label>)}</div>
       <textarea rows={2} aria-label={q?'实际烧录版本':'关于这句的提问'} value={text} maxLength={4000}
          placeholder={q?'填写你确认的固件版本':'想让它解释什么？'} onChange={e=>type(e.target.value)} disabled={busy}/>
       <button disabled={busy||!to.length||!text.trim()} className="dLink" onClick={change}>查看发送内容</button>
     </>}
     {issue&&<small role="alert">{issue}</small>}
   </details>}
 </>
}
export function SharedTurn({r}){
 const {assignments:a}=useDesk(),line=r.shared
 return <article className="dTurn waAssignment bdTurn bpShared" data-request={r.id}>
   {line.blocked?<><p>{line.withdrawn?'已撤回原句。已发出的内容无法收回。':'原件、版本或账号已变。已隐藏这条分享。'}</p>
     {line.replies.map(job=><Receipt key={job.id} job={job} body={{line:r.id}}/>)}</>:<>
     <small>{names[line.provider]} · 带回的原句 · 待核实</small>
     <blockquote>{line.text}</blockquote>
     <SendLine line={line}/>
     <button className="dLink" disabled={!!a.busy} onClick={()=>a.act('withdrawShare',{line:r.id,confirm:true})}>撤回原句</button>
   </>}
 </article>
}
const coordinates=(r,e)=>({group:r.id,digest:e.id,proof:e.proof})
function Sources({r,ev:e}){
 const {inspection}=useDesk()
 const s=e.comparison
 const label=field=>field==='net'&&s?'板端 '+s.board:field==='line'&&s?s.file+' 第 '+s.line+' 行 '+s.firmware:labels[field]+'原件'
 const items=e.fields.map(field=>({kind:'evidence',key:label(field),target:{...coordinates(r,e),field,review:e.needs.includes(field)}}))
 return <div className="bpSources">
   {items.map((x,i)=><button className="ixLink" key={x.target.field} onClick={ev=>inspection.inspect(ev.currentTarget,items,i,'open',null,true)}>{x.key}</button>)}
 </div>
}
export function Evidence({r}){
 const {assignments:a}=useDesk()
 const e=r.group.evidence,s=e?.comparison,q=e?.question
 if(!e)return null
 return <div className="bpEvidence">
   {e.state==='unavailable'?<>
     <small role="status">暂不可比 · {e.reason}。请核实原件。</small>
     {e.archive&&<><small>只读回看原记录 {e.oldVersion} · 固件 {e.oldFirmware}</small><Sources r={r} ev={e}/></>}
   </>:<>
     {e.versions&&<small>原记录 {e.oldVersion} #{e.oldSeq} · 当前 {e.currentVersion} #{e.currentSeq}
       {e.rebound.length>0&&' · '+e.rebound.map(k=>labels[k]).join('、')+'未变，已重读原件'}
       {e.reviewed&&' · 变动项已复核'}</small>}
     {e.state==='review'&&<>
       <small>待复核 {e.needs.map(k=>labels[k]).join('、')}，旧授权已停用。</small>
       <button className="dLink" disabled={!!a.busy} onClick={()=>a.act('reviewEvidence',{...coordinates(r,e),fields:e.needs,confirm:true})}>
          在本机重查{e.needs.map(k=>labels[k]).join('、')}</button>
     </>}
     {s?<div className="bpComparison">
       <b>{s.pad} · {s.net}　{s.state==='match'?'本项两份资料一致':'两份资料对不上'}</b>
       <Sources r={r} ev={e}/>
       <small>Rev.{e.currentVersion} · {s.target} · 固件 {e.firmware} · 未验证编译配置或样机。</small>
     </div>:e.state!=='frozen'&&(e.versions||e.type==='quote')?<Sources r={r} ev={e}/>:null}
     {e.claims.map(x=><small key={x.key}>{names[x.provider]} · {x.status==='unbound'?'引用对不上原件，不采信。':
        '记录为 '+x.reported+'，当时原件为 '+x.actual+'，以本机核对值为准。'}</small>)}
     {q&&<div className="bpFactQuestion"><span>{q.text}</span><SendLine q={q} group={r.id} key={q.id}/></div>}
   </>}
 </div>
}
export function ParticipantLink({r,t}){
 const {inspection}=useDesk()
 const slot={group:r.id,key:t.key,origin:t.attempt}
 return <button type="button" className="bpWho" onClick={e=>inspection.inspect(e.currentTarget,
    [{kind:'participant',provider:t.provider,title:t.title,slot}],0,'open',null,true)}>
     <MessageCircle aria-hidden size={15}/>{names[t.provider]} · {t.title}</button>
}

export function Participant({pointer}){
 const {inspection,assignments:a}=useDesk()
 const {slot,provider}=pointer
 const r=a.list.find(v=>v.id===slot.group)
 const t=r?.items.find(v=>v.attempt===slot.origin)
 const {evidence:e}=r?.group||{}
 const visible=!!(t&&!t.restricted)
 const [data,set]=useState(null),[text,type]=useState(''),[issue,fail]=useState(''),[busy,lock]=useState(false)
 const [prev,pick]=useState(null),[preview,show]=useState(null),[attach,toggle]=useState(false)
 const [notice,note]=useState('')
 const box=useRef(null),go=useRef(null),pane=useRef(null)
 const store=useRef({seq:0,recent:0,text:'',saved:'',loading:false})
 const state=store.current
 const ready=data?.enabled&&visible
 const heading=names[provider]+' · '+pointer.title
 async function read(reset=false){
   const seq=++state.recent
   try{
     const d=await a.remote('sideView',slot)
     if(!state.here||seq!==state.recent)return
     if(!state.initial||reset){
       state.initial=true
       state.saved=state.text=d.draft
       state.version=d.version
       type(d.draft)
     }
     set(d)
     if(!d.safe||!d.enabled)show(null)
   }catch(e){if(state.here&&seq===state.recent){set(null);fail(e.message)}}
 }
 async function save(){
   clearTimeout(state.timer)
   if(state.saving)return state.saving
   if(state.text===state.saved)return true
   if(state.ime)return false
   state.saving=(async()=>{
     try{
       while(state.text!==state.saved){
         const value=state.text
         const result=await a.remote('saveSide',{...slot,version:state.version,text:value})
         state.version=result.version
         state.saved=value
       }
       if(state.here){note('私聊草稿已保存');fail('')}
       return true
     }catch(e){
       if(state.here){fail('本次私聊草稿未保存。'+e.message);note('')}
       return false
     }finally{state.saving=null}
   })()
   return state.saving
 }
 function change(value){
   state.text=value
   type(value);note('')
   clearTimeout(state.timer)
   if(!state.ime)state.timer=setTimeout(save,260)
 }
 useLayoutEffect(()=>{
   state.here=true
   const check=async()=>{
     if(state.loading||state.ime)return false
     const field=box.current
     if(field)pointer.position={start:field.selectionStart,end:field.selectionEnd,scroll:pane.current?.scrollTop||0}
     return save()
   }
   inspection.guard.current=check
   const online=()=>{void save()}
   window.addEventListener('online',online)
   go.current?.focus({preventScroll:true})
   return ()=>{
     state.here=false
     window.removeEventListener('online',online)
     if(inspection.guard.current===check)inspection.guard.current=null
     clearTimeout(state.timer)
     if(!state.loading&&!state.ime&&visible)void save()
   }
 },[])
 useEffect(()=>{
   if(!visible){state.recent++;state.initial=false;set(null);type('');show(null);pick(null);return}
   void read()
 },[visible,a.sideEnabled,a.owner?.epoch,a.connections?.[provider]?.session])
 useEffect(()=>{
   if(!data?.busy||!visible)return
   const id=setTimeout(()=>read(),650)
   return ()=>clearTimeout(id)
 },[data,visible])
 useLayoutEffect(()=>{
   if(!data||state.focused)return
   state.focused=true
   const field=box.current,pos=pointer.position
   if(field){
     field.focus({preventScroll:true})
     if(pos){
       field.setSelectionRange(pos.start,pos.end)
       if(pane.current)pane.current.scrollTop=pos.scroll
     }else if(pane.current)pane.current.scrollTop=pane.current.scrollHeight
   }
 },[!!data])
 const prepare=async(job,sentence)=>{
   if(state.loading||state.ime||!await save()||state.loading||!state.here)return
   state.loading=true;lock(true);fail('');note('')
   try{
     const spec=sentence?{...slot,runId:job.id,sentence:sentence.id}:{kind:'private',...slot,
        attach,receivers:[provider],version:state.version,text:state.text,...prev?{previous:prev.job,sentence:prev.id}:{}}
     const view=await a.remote(sentence?'previewShare':'previewSide',spec)
     if(state.here)show({view,spec})
   }catch(e){fail(e.message)}finally{state.loading=false;lock(false)}
 }
 async function send(){
   if(!preview||state.loading)return
   state.loading=true;lock(true);fail('')
   try{
     const {spec,view}=preview
     const ok=await a.act(view.local?'shareSentence':'confirmSide',{...spec,...deliver(view),...view.local?{}:{count:1}})
     if(!ok){fail('未确认，请核对原记录。没有自动重发。');return}
     if(view.local)note(ok.existing?'原句已在主对话。':'已带回主对话。没有发送。')
     else{
       state.version=ok.version
       state.text=state.saved=''
       type('');pick(null);toggle(false);note('')
     }
     await read()
   }finally{state.loading=false;show(null);lock(false)}
 }
 const source=(job,options,original=false)=>options.length>0&&<details className="bpSentences">
   <summary>{original?'引用一句继续问':'选择原句'}</summary>
   {options.map(line=><div key={line.id}>
     <div className="bpSays">{line.text}</div>
     <div className="bpInline">
       {ready&&<button disabled={busy||!!preview} onClick={()=>{pick({...line,job:job.id});box.current?.focus()}}>引用这句</button>}
       {!original&&<button disabled={busy||!!preview} onClick={()=>prepare(job,line)}>带回主对话</button>}
     </div>
   </div>)}
 </details>
 return <section className="bpPrivate" aria-label="协作者记录">
   <header className="ixHead"><div className="dRow">
     <button type="button" ref={go} className="ixBack" onClick={()=>inspection.back()}><ArrowLeft size={16}/>返回主对话</button>
     <b>{heading}</b>
   </div>
   {visible&&e?.proof&&<Sources r={r} ev={e}/>}
   </header>
   <div className="bpPrivateRows" ref={pane}>
    {!visible?<p>请用原账号查看。</p>:data?<>
      <small>原回复 · {data.label||'仅文字'}</small>
      <div className="bpSays">{data.original.answer||phase[data.original.state]}</div>
      {ready&&source(data.original,data.options,true)}
      {data.records.map(j=><section key={j.id}>
         <div className="bpAsk">{j.text}</div>
         <Receipt job={j} body={slot} onDone={()=>read()}/>
         {source(j,j.options)}
      </section>)}
      {!ready&&<p className="dFine">{!data.safe?'原记录只读。请核实版本和原件。':'此记录仅供查看，当前连接未启用单独追问。'}</p>}
    </>:!issue&&<small role="status">正在核对记录…</small>}
   </div>
   {issue&&<div role="alert">{issue}<button className="dLink" onClick={()=>data?save():read()}>重试读取或保存</button></div>}
   {notice&&<small role="status">{notice}</small>}
   {preview&&visible?<Consent view={preview.view} send={send} cancel={()=>show(null)} busy={busy||!!a.busy}/>:ready&&
     <div className="bpPrivateInput">
       <small>{a.simulated?'模拟 · ':''}只问 {names[provider]}。不会带上主线草稿和其余私聊。</small>
       {prev&&<blockquote>{prev.text} <button className="dLink" onClick={()=>pick(null)}>移除</button></blockquote>}
       <textarea rows={3} aria-label="单独追问草稿" ref={box} maxLength={4000} disabled={busy}
         value={text} placeholder={'只问 '+names[provider]+'…'} onChange={ev=>change(ev.target.value)}
         onCompositionStart={()=>{state.ime=true;clearTimeout(state.timer)}}
         onCompositionEnd={ev=>{state.ime=false;change(ev.currentTarget.value)}}
         onKeyDown={ev=>{
           if(state.ime||ev.nativeEvent.isComposing){ev.stopPropagation();return}
           if(ev.key==='Enter'&&(ev.ctrlKey||ev.metaKey)&&!data.busy&&text.trim()){
             ev.preventDefault();ev.stopPropagation();void prepare()
           }
         }}/>
       <div className="bpInline">
         {data.label&&<label><input type="checkbox" checked={attach} onChange={e=>toggle(e.target.checked)}/>附上{labels[data.field]}摘录</label>}
         <button type="button" className="bpPrimary" disabled={data.busy||!text.trim()||busy} onClick={()=>prepare()}>预览追问</button>
       </div>
     </div>}
 </section>
}
