import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {RecheckRoute,RouteReview} from './Routes'
import {CandidateLinks} from './Candidate'
import {Evidence,ParticipantLink} from './Participant'
import {ChevronDown} from 'lucide-react'
import {useDesk} from './Studio'
import {Fields} from './DialogTurn'
import './collaboration.css'

const names={codex:'Codex',claude:'Claude Code'}
const labels={suggest:'各提一种位移',ask:'只问这一次',check:'一起核对',explain:'请负责人解释',retry:'只重试这一项'}
const fields={position:'丝印文字和原坐标',text:'只发这次问题',net:'板端',line:'固件行',usage:'每板用量',stock:'报价与库存'}
const states={queued:'排队中',paused:'已暂停',running:'正在查',sending:'正在连接',stopping:'等待停止回执',
  failed:'未完成',unknown:'结果未知，未重发',returned:'已回复',rejected:'回执未通过',cancelled:'已取消',
  superseded:'仅作记录',interrupted:'已停止'}
const job=(provider,field)=>({key:provider,provider,field,via:'attached',dependencies:[]})
const channel=x=>x==='query'?'限本项工具':'只附摘录'
function Preview({spec,leave,back,disabled=false}){
 const {assignments:a,ui,flush,group}=useDesk()
 const [result,set]=useState(null),[error,fail]=useState(''),[revision,refresh]=useState(0)
 const lock=useRef(false)
 const watch=JSON.stringify([group.thread.id,spec,ui.draft,ui.refs.map(x=>x.proof),a.owner,a.latest,revision])
 const data=result?.watch===watch?result.value:null
 useEffect(()=>{
   let live=true
   async function read(){
     set(null);fail('')
     try{
       await flush()
       if(!live)return
       const value=await a.remote('previewGroup',spec)
       if(live)set({value,watch})
     }catch(e){if(live)fail(e.message)}
   }
   void read()
   return ()=>{live=false}
 },[watch])
 async function submit(){
   if(!data||lock.current||disabled||a.busy)return
   lock.current=true
   try{
     const {digest,share,count,expires,text,version}=data
     const ok=await a.act('confirmGroup',{...spec,digest,share,count,expires,version,text,consent:true})
     if(ok)leave()
     else{set(null);fail('未确认派发。先看原记录，系统不会补发。')}
   }finally{lock.current=false}
 }
 return <div className="bpGroupPreview" role="group" aria-label="确认分工" onKeyDown={e=>{
    if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();leave()}
 }}>
   {error?<><p role="alert">{error}</p><button onClick={()=>refresh(revision+1)}>重新核对</button></>:!data?
    <small role="status">正在核对原件和连接…</small>:<>
     <b>{data.simulated?'模拟 · ':''}{labels[data.kind]} · {data.count} 项</b>
     <div className="bpConfirmText">{data.text}</div>
     {data.format&&<details><summary>两位都只提建议，不执行改动</summary><small>{data.format}</small></details>}
     {data.items.map(x=><div className="bpDivision" key={x.key}>
       <b>{x.name}　{x.label}</b>
       <small>{x.fact?channel(x.via)+' · ':''}{x.model} · {x.alias}{x.limitUSD?' · 估算限额 $'+x.limitUSD:''}</small>
       {x.fact&&<Fields fact={x.fact}/>}
       {x.fact?.controller&&<details><summary>允许查询的全部字段</summary><code>{JSON.stringify(x.fact)}</code></details>}
       {x.dependencies.length>0&&<small>前置项 {x.dependencies.join('、')}</small>}
     </div>)}
     <small>{data.share?'额外 1 次，只给负责人以上摘录。':'每项独立发送 1 次，不转发给负责人。'}
       {data.simulated?'协议回放，不产生费用。':'分别计费，金额未知。'}只读，许可 5 分钟。</small>
     <button type="button" className="bpGroupSend" disabled={disabled||!!a.busy} onClick={submit}>
       {a.busy==='confirmGroup'?'正在确认…':['check','suggest'].includes(data.kind)?'确认并启动 '+data.count+' 项':data.kind==='ask'?'仅发给 '+data.items[0].name:data.kind==='explain'?'确认额外发送 1 次':'确认重试 1 次'}
     </button>
    </>}
    <div className="bpGroupActions">{back&&<button disabled={!!a.busy} onClick={back}>更改分工</button>}
    <button disabled={!!a.busy} onClick={leave}>取消</button></div>
 </div>
}
export function Invitations({leave,composing}){
 const {assignments:a,ui,pop,edit}=useDesk()
 const [spec,set]=useState(null),[skip,ignore]=useState(false)
 const root=useRef()
 const ref=ui.refs.length===1?ui.refs[0]:null
 const both=Object.keys(names).every(k=>a.connections?.[k]?.ready)
 const reason=!a.groupEnabled?'真实协作未启用。普通对话和本机核对仍可用。':a.groupBusy?'原组还在进行或有状态未知的任务，请先核对记录。':
    a.owner?.pending?'交接尚未收到回执。':ui.refs.length>1?'请只留一处需要核对的引用。':''
 const hint=!skip&&ref?.type==='pin'&&a.list.flatMap(r=>r.dialog?r.items.flatMap(t=>t.attempts):[])
    .find(j=>j.suggestion?.proof===ref.proof)?.suggestion
 const one=id=>set({kind:'ask',parts:[job(id,ref?.type==='pin'?'net':ref?.type==='quote'?'usage':ref?.type==='silk'?'position':'text')]})
 const change=(i,op)=>set({kind:spec.kind,parts:spec.parts.map((x,k)=>i===k?{...x,...op}:x)})
 useLayoutEffect(()=>{
    const el=root.current?.querySelector('button:not(:disabled),select')
    el?.focus({preventScroll:true})
 },[!!spec])
 return <div className="bpInvites" ref={root} role="group" aria-label="邀请助手">
  {reason?<><p role="status">{reason}</p>{!a.groupEnabled&&<>
      <button onClick={()=>{edit({model:''});leave()}}>改用本机核对 · 保留草稿</button>
      <button onClick={()=>{leave();pop('settings')}}>查看连接与资料</button>
    </>}<button onClick={leave}>返回草稿</button></>:!spec?<>
    <b>{a.simulated?'模拟 · ':''}只问一次，不换负责人</b>
    {Object.entries(names).map(([id,name])=><button key={id} disabled={!a.connections?.[id]?.ready} onClick={()=>one(id)}>
       @ {name}{!a.connections?.[id]?.ready?' · 未连接':''}
    </button>)}
    {ref?.type==='anchor'&&(a.simulated||['codex','claude'].every(k=>a.connections?.[k]?.capabilities?.selection))&&<button className="bpTogether" disabled={!both}
       onClick={()=>set({kind:'check',parts:[{...job('codex','routeBoard'),via:'query'},{...job('claude','routeConfig'),via:'query'}]})}>
       分别查 {ref.ref} 线路和固件</button>}
    {ref?.type==='pin'?<>
      <button className="bpTogether" disabled={!both} onClick={()=>set({kind:'check',parts:[job('codex','net'),job('claude','line')]})}>
        一起核对 {ref.ref}.{ref.number}
      </button>
      {hint&&<div className="bpGroupActions"><button disabled={!both} onClick={()=>set({kind:'check',from:hint.from,parts:hint.parts})}>查看负责人的分工建议</button>
        <button onClick={()=>ignore(true)}>不采纳</button></div>}
    </>:ref?.type==='silk'?<button className="bpTogether" disabled={!both}
       onClick={()=>set({kind:'suggest',parts:[job('codex','position'),job('claude','position')]})}>
       各提一种 {ref.ref} 位移</button>:ref?.type==='anchor'?<small>{a.simulated||['codex','claude'].every(k=>a.connections?.[k]?.capabilities?.selection)?'两人分别查原件，拿到两份回执才对照。':'还缺双方的只读权限，暂不对外发送。'}</small>:<small>从原件引用一个引脚，就能分别核对板端和固件。</small>}
    {!both&&<button onClick={()=>{leave();pop('settings')}}>查看连接</button>}
    <button onClick={leave}>取消邀请</button>
  </>:<>
     {spec.kind==='ask'&&ref&&['pin','quote','silk'].includes(ref.type)&&<label>允许查看
       <select value={spec.parts[0].field} onChange={e=>change(0,{field:e.target.value,via:'attached'})}>
         {(ref.type==='pin'?['net','line','text']:ref.type==='silk'?['position','text']:['usage','stock','text']).map(k=><option key={k} value={k}>{fields[k]}</option>)}
       </select></label>}
     {spec.kind==='check'&&ref?.type==='anchor'&&<button onClick={()=>set({...spec,parts:spec.parts.map(x=>({...x,field:x.field==='routeBoard'?'routeConfig':'routeBoard'}))})}>互换线路与固件分工</button>}
     {spec.kind==='check'&&ref?.type!=='anchor'&&!spec.from&&<button onClick={()=>set({...spec,parts:spec.parts.map(x=>job(x.provider,x.field==='net'?'line':'net'))})}>互换板端与固件分工</button>}
     {ref?.type!=='anchor'&&!spec.from&&spec.parts.map((x,i)=>!['text','position'].includes(x.field)&&a.connections?.[x.provider]?.tools&&
       <label key={x.key}>{names[x.provider]}<select aria-label={names[x.provider]+' 读取方式'} value={x.via} onChange={e=>change(i,{via:e.target.value})}>
          <option value="attached">只附摘录</option><option value="query">让它只查这一项</option></select></label>)}
     {!ui.draft.trim()?<><p>先写下要问的问题，再点 @。</p><button onClick={leave}>返回草稿</button></>:
       <Preview spec={spec} leave={leave} back={()=>set(null)} disabled={composing}/>}
  </>}
 </div>
}

export function Progress({group:g,items}){
 const problem=items.find(t=>['failed','rejected','unknown','interrupted','cancelled','superseded'].includes(t.phase))
 const waiting=items.find(t=>t.phase==='paused')
 const name=g.kind==='ask'?'@ '+names[items[0]?.provider]:g.kind==='suggest'?'比较位移':'一起核对'
 const info=problem?problem.title+' '+states[problem.phase]:waiting?waiting.title+'已暂停':
   g.evidence?.reviewed?'变动项已复核':g.evidence?.state==='unavailable'?'暂不可比':g.changed?'原记录，需重新核对':g.restricted?'原账号受限':g.active&&g.complete===g.count?'正在等待解释':
   g.complete===g.count?'已回复':items.some(t=>t.wait)?'等待前置项':'进行中'
 return <span role="status">{g.simulated?'模拟 · ':''}{name} · {g.complete}/{g.count} · {info}</span>
}
function Source({t,children}){
 const {inspection}=useDesk()
 const j=t.attempts[0],link=j.links?.[0]
 if(!link)return null
 return <button className="ixLink" type="button" data-source-index="0" onClick={e=>inspection.record(e.currentTarget,{
   request:j.request,thread:j.thread,item:t.id,epoch:j.epoch,attempt:j.id,link
 })}>{children||link.label}</button>
}
function Part({r,t,onAction,onRetry}){
 const {assignments:a}=useDesk()
 const j=t.attempts[0],phase=t.phase
 const queued=phase==='queued'||phase==='paused',running=phase==='running'||phase==='sending'
 const act=(op,text)=><button type="button" disabled={!!a.busy} onClick={()=>onAction(op,t)}>{text}</button>
 return <section tabIndex={-1} data-item={t.id} data-attempt={j.id} data-phase={phase} className="bpGroupPart">
   {phase==='returned'&&!t.restricted&&t.key!=='explain'?<ParticipantLink r={r} t={t}/>:<b>{names[t.provider]} · {t.title}</b>}　{t.wait&&phase==='queued'?'等待前置项':states[phase]}
   {j.restricted?<p>请用原账号查看。</p>:<>
     <small>第 {j.epoch} 次 · {t.field==='text'?'仅文字':t.via==='query'?'工具调用 '+(j.tools?.calls.length||0)+' 次':'随附摘录，未自主查板'}
       {j.dialog?.host==='replay'?' · 模拟':(j.usage?.totalTokens!=null?' · '+j.usage.totalTokens+' token':' · 用量未知')+
        (j.cost!=null?' · 估算 $'+j.cost:' · 费用未知')}</small>
     <Source t={t}/>
     {j.answer&&<div className="bdAnswer">{j.answer}</div>}
     {j.context?.facts&&<details><summary>当时的摘录</summary>{j.context.facts.map((f,i)=><Fields fact={f} key={i}/>)}</details>}
     {j.reason&&<div className="dFine">{j.reason}</div>}
     {phase==='unknown'&&<small>请核对原记录。状态确认前不再派发。</small>}
     {t.attempts.length>1&&<details><summary>前次记录</summary>
       {t.attempts.slice(1).map(old=><p key={old.id}>第 {old.epoch} 次 · {states[old.state]}　{old.reason}</p>)}</details>}
     {!t.archived&&<div className="bpGroupActions">
       {queued&&(phase==='queued'?act('pause','暂停排队'):!t.wait&&act('continue','继续排队'))}
       {queued&&act('interrupt','取消这一项')}
       {running&&t.controls.interrupt&&act('interrupt','停止这一项')}
       {running&&act('withdraw','撤回接纳许可')}
       {phase==='unknown'&&t.controls.inspect&&act('reconcile','核对原轮')}
       {t.controls.retry&&<button type="button" onClick={()=>onRetry(t)}>只重试这一项</button>}
     </div>}
   </>}
 </section>
}
export function GroupTurn({r}){
 const {assignments:a,focusInput}=useDesk()
 const g=r.group,s=g.summary,items=r.items
 const [spec,set]=useState(null),[open,toggle]=useState(false)
 const sent=items.find(t=>!t.restricted&&t.key!=='explain')?.attempts[0]?.context?.text
 const prompt=g.format&&sent?.endsWith('\n\n'+g.format)?sent.slice(0,-g.format.length-2):sent
 const act=(action,t)=>a.act('groupAction',{action,group:r.id,key:t?.key,runId:t?.attempt,stamp:g.stamp,confirm:true})
 const explain=items.find(x=>x.key==='explain')?.attempts[0]
 const canStop=items.filter(x=>['sending','running','queued','paused'].includes(x.phase))
 const confirm=useRef()
 useEffect(()=>{if(spec)confirm.current?.focus({preventScroll:false})},[spec])
 return <article className="dTurn waAssignment bdTurn bpGroup" data-request={r.id}>
    {prompt&&<div className="dRequest bdQuestion">{prompt}</div>}
    <button type="button" className="bpGroupLine" aria-expanded={open} onClick={()=>toggle(!open)}>
      <Progress group={g} items={items}/><ChevronDown size={15}/>
    </button>
    {open&&<div className="bpParts">
      {g.format&&<details><summary>已附的回复要求</summary><small>{g.format}</small></details>}
      {items.map(t=><Part r={r} t={t} key={t.id} onAction={act} onRetry={x=>set({kind:'retry',group:r.id,key:x.key})}/>)}
      {canStop.length>1&&canStop.every(t=>!t.restricted&&(['queued','paused'].includes(t.phase)||t.controls.interrupt))&&
       <button type="button" disabled={!!a.busy} className="dLink" onClick={()=>act('stopGroup')}>停止整组</button>}
    </div>}
    {!open&&items.some(t=>t.phase==='returned'&&t.key!=='explain'&&!t.restricted)&&<div className="bpPeople">
       {items.filter(t=>t.phase==='returned'&&t.key!=='explain'&&!t.restricted).map(t=><ParticipantLink r={r} t={t} key={t.id}/>)}
    </div>}
    {g.frozen&&<p className="dFine">原组记录 · {g.frozen.route?g.frozen.route.ref+' · '+g.frozen.route.controller+' 旧线路':g.frozen.state==='answered'?'已收到回复':g.frozen.pad+' 板端 '+g.frozen.board+'，固件 '+g.frozen.firmware} · 仅供追溯</p>}
    {g.frozen?.route&&g.routeSource&&<RecheckRoute turn={r} citation={g.routeSource}>用当前资料复核这组线路</RecheckRoute>}
    {s?.route&&<RouteReview value={{...s.route,state:s.state}} citation={g.routeSource}/>}
    <CandidateLinks data={r.comparison}/>
    {!open&&s?.state==='answered'&&!r.comparison&&items.map(t=><div key={t.key} className="bdAnswer">{t.attempts[0].answer}</div>)}
    <Evidence r={r}/>
    {explain?.answer&&s&&<><small>{names[explain.provider]} 的补充解释 · 仅供参考</small>
       <div className="bdAnswer">{explain.answer}</div></>}
    {spec?<div tabIndex={-1} ref={confirm} className="bpConfirmAgain">
       <Preview spec={spec} leave={()=>{set(null);focusInput()}}/></div>:
       g.canExplain&&<button type="button" className="dLink" onClick={()=>set({kind:'explain',group:r.id})}>请 {names[g.owner]} 解释 · 另发 1 次</button>}
 </article>
}
