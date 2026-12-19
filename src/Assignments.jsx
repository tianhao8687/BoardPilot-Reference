import {review,progress,livePhase} from '../core/findings.mjs'
import {ExplicitTotal,AssignmentOutcome,Concern,taskStatus,focusTask,StockLines,Findings,usePriceClock} from './Outcomes'
import {requirements,engineeringText} from '../core/request.mjs'
import {PinLink,EvidenceLink,ObjectDetail} from './Inspection'
import {Materials} from './Materials'
import {requestedBus} from '../core/signal-scope.mjs'
import{ImportTemplate,ExportTemplate}from'./Portable'
import{BuddyGrant,BuddyConnection,BuddyForm,BuddyStatus}from'./WorkBuddy'
import React,{useEffect,useLayoutEffect,useState,useRef}from'react'
import{ArrowRight,CalendarCheck2,Check,CircleCheck,Clock,Copy,FileCode2,History,Link2,LoaderCircle,Pause,Play,RefreshCw,ScanLine,ShieldCheck,Square,UserRound,Workflow,X}from'lucide-react'
import{useDesk,HeaderRow,Icon,Ref}from'./Studio'
import {CandidateLinks} from './Candidate'
import{useApp,stamp,short}from'./shared'
import './assignments.css'
import {DialogTurn,DialogQueue} from './DialogTurn'
import {PinAssignment,PinQueueRow} from './PinReview'

const names={eda:'嘉立创专业版',qwen:'Qwen3 · 本机',phi:'Phi4 · 本机',auto:'按原文分工',local:'本机规则',codex:'Codex',workbuddy:'WorkBuddy',human:'工程师本人','workbuddy-cloud':'WorkBuddy 云端','workbuddy-local':'WorkBuddy 本机'}
const status={planned:'待执行',paused:'已暂停',queued:'排队中',active:'运行中',verified:'核验通过',checking:'待复核',blocked:'待处理',stale:'已失效',returned:'已返回',superseded:'仅归档',cancelled:'已取消',stopping:'等待中断回执',unknown:'主机状态未知',sending:'正在连接',running:'执行中',interrupted:'已中断',failed:'执行失败',rejected:'核验未过'}
import {SharedTurn} from './Participant'
import {GroupTurn,Progress} from './Collaboration'
const empty={list:[],events:[],lastSeq:0,providers:[]}
export function useAssignments(store,active){
 const {p,api,toast,load,refreshAgenda,desk}=useApp()
 const [stopping,stop]=useState(null)
 const [value,V]=useState(empty),[busy,B]=useState(''),[warn,W]=useState('')
 const thread=store.group?.thread.id, key=[p.id,thread,p.seq].join('/')
 const ref=useRef({}),lock=useRef(false),jump=useRef(null)
 const remote=(op,args={})=>api('work',p.id,p.seq,{v:1,thread,requestId:crypto.randomUUID(),op,...args})
 async function refresh(ctx=ref.current){
   if(!ctx.key||ctx.key!==key||!ctx.active)return
   const serial=++ctx.serial
   try{
     const anchor=jump.current?.thread===thread?jump.current.request:null
     const state=await remote('list',{lastSeq:ctx.cursor,limit:ctx.limit,anchor})
     if(!ctx.active||ctx.serial!==serial)return
     const session=state.providers.map(v=>[v.provider,v.status,v.alias].join('/')).join('|')
     if(ctx.offline){ctx.offline=false;W('')}
     if(ctx.session&&ctx.session!==session)ctx.events=[]
     ctx.session=session
     const attention=state.list.flatMap(r=>r.items.filter(t=>t.role==='signal'||t.role==='procurement'||t.native||t.attempts[0]?.state==='unknown')
        .map(t=>[r.id,r.successor,t.id,t.epoch,t.state,t.attempts[0]?.state,t.result?.proof].join('/'))).join('|')
     if(ctx.attention!==undefined&&ctx.attention!==attention)refreshAgenda()
     ctx.attention=attention
     ctx.cursor=state.lastSeq
     if(state.events.some(e=>e.kind==='dialog.draft.returned'||e.kind==='handoff.received'||e.kind==='handoff.returned')&&store.getCurrent()===thread)void store.refresh()
     ctx.events=[...ctx.events,...state.events].slice(-2500)
     V({...state,events:ctx.events,key})
     if(anchor&&!jump.current?.seen){
        const selected=jump.current
        selected.seen=true
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
           if(!ctx.active||jump.current!==selected)return
           const card=Array.from(document.querySelectorAll('.waAssignment[data-request]')).find(el=>el.dataset.request===anchor)
           if(!card)return
           if(selected.item&&Array.from(card.querySelectorAll('[data-item]')).some(el=>el.dataset.item===selected.item)){
              focusTask(card,selected.item)
              if(selected.record&&selected.record.thread===thread){
                const trigger=card.querySelector(selected.record.link?'[data-source-index="'+selected.record.link.index+'"]':'.ixLink')
                desk.current.pinRecord?.(trigger,selected.record)
              }
           }else{
             card.scrollIntoView({block:'start'})
             card.querySelector('button')?.focus({preventScroll:true})
           }
        }))
     }
     const running=state.list.some(r=>[...r.shared?.replies||[],...r.group?.evidence?.question?.runs||[]]
       .some(j=>['queued','sending','running','stopping'].includes(j.state))||r.items.some(t=>t.state==='active'||['sending','running','queued','stopping'].includes(t.attempts[0]?.state)))
     clearTimeout(ctx.timer)
     clearTimeout(ctx.expires)
     const codex=state.providers.filter(s=>['codex','claude'].includes(s.provider)&&s.status==='ready').sort((l,r)=>l.at.localeCompare(r.at))[0]
     if(codex)ctx.expires=setTimeout(()=>refresh(ctx),Math.min(1801000,Math.max(2000,Date.parse(codex.at)+1800500-Date.now())))
     if(running||state.events.length===400)ctx.timer=setTimeout(()=>refresh(ctx),state.events.length===400?50:state.dialog?.active?350:650)
   }catch(e){
     if(ctx.active&&ctx.serial===serial){
       W('状态未确认，正在重连。未重发消息。')
       ctx.offline=true
       clearTimeout(ctx.timer)
       ctx.timer=setTimeout(()=>refresh(ctx),1500)
     }
   }
 }
 useEffect(()=>{
    if(!thread||!active)return
    const ctx=ref.current={key,serial:0,active:true,events:[],cursor:0,limit:40}
    W('');refresh(ctx)
    const visible=()=>{if(!document.hidden)refresh(ctx)}
    const notice=e=>{if(e.key==='boardpilot.access.changed'){ctx.events=[];ctx.cursor=0;V(empty);refresh(ctx)}}
    const online=()=>refresh(ctx)
    window.addEventListener('online',online)
    document.addEventListener('visibilitychange',visible)
    window.addEventListener('storage',notice)
    return()=>{window.removeEventListener('online',online);ctx.active=false;clearTimeout(ctx.timer);clearTimeout(ctx.expires);document.removeEventListener('visibilitychange',visible);window.removeEventListener('storage',notice)}
 },[key,active])
 async function act(op,fields={}){
    if(lock.current)return
    lock.current=true;B(op);W('')
    if(op==='interrupt'||op==='withdraw')stop(fields.attempt)
    const ctx=ref.current
    try{
      const consume=op==='confirmGroup'&&['ask','check','suggest'].includes(fields.kind)
      const answer=consume||['plan','sendDialog','followDialog','confirmHandoff'].includes(op)?await store.send(op,{v:1,requestId:crypto.randomUUID(),...fields}):await remote(op,fields)
      if(!ctx.active)return
      if(['probe','wbAuth','lockCodex','connectCodex','connectClaude'].includes(op)){
         ctx.cursor=0;ctx.events=[]
         try{localStorage.setItem('boardpilot.access.changed',crypto.randomUUID())}catch{}
      }
      if(op==='commitQuestion'){
        store.ownReply.current={thread,id:answer.turn}
        await load(p.id)
        toast('资料已保存，原问题已在本机重新核对。')
      }else if(op==='commitInputs'){
        jump.current={thread,request:answer.request}
        await load(p.id)
        toast('资料已保存，已接续原委托。没有外发或改板。')
      }else if(op!=='source')await refresh(ctx)
      return answer
    }catch(e){
      if(op==='history'&&e.message.includes('AUTH_REQUIRED')){
        ctx.events=[];ctx.cursor=0
        try{localStorage.setItem('boardpilot.access.changed',crypto.randomUUID())}catch{}
      }
      if(ctx.active){toast(e.message,true);W(e.message);if(e.message.includes('STALE_BASE'))await load(p.id);else await refresh(ctx)}
    }finally{lock.current=false;stop(null);B('')}
 }
 const data=value.key===key?value:empty
 function target(thread,request,item,record){
   jump.current={thread,request,item,record}
   if(ref.current.key===key)refresh()
 }
 function earlier(){ref.current.limit=Math.min(300,ref.current.limit+40);return refresh()}
 return {...data,target,earlier,act,busy,stopping,warn,remote,refresh:()=>refresh(),latest:data.events.findLast(e=>e.kind!=='delta')?.seq||0}
}
function channel(v){
 if(v?.status==='ready')return '检测通过 · '+(v.alias||'已登录')
 return ({missing:'未安装',offline:'离线',auth:'需授权',forbidden:'未获权限',unchecked:'待检测'})[v?.status]||'未检测'
}
function ToolPermission(){
 const {assignments:a}=useDesk()
 const [state,V]=useState(null),[failure,F]=useState(''),[count,C]=useState(0)
 const host=a.providers.find(p=>p.provider==='codex')
 useEffect(()=>{
   let valid=true,timer
   async function read(){
      try{
         const r=await a.remote('permissions')
         if(valid){V(r);if(r.probe?.state==='running')timer=setTimeout(read,850)}
      }catch(e){if(valid)F(e.message)}
   }
   read()
   return()=>{valid=false;clearTimeout(timer)}
 },[count])
 const r=state?.probe,q=r?.pending
 async function act(op,d){
    F('')
    if(!await a.act(op,d))F('未完成，请核对账号、请求编号或期限。')
    C(n=>n+1)
 }
 return <details className="waInfo" open={q?true:undefined}>
   <summary>独立验证 Codex 工具授权{q?' · 等待确认':''}</summary>
   <div className="waGrant">
     <p>此测试会使用一次真实 Codex 轮次，费用未知。工作目录为空，不含项目。只允许新增一次指定的测试文本，其他操作全部拒绝。</p>
     <details><summary>查看完整测试要求</summary><p>{state?.text}</p></details>
     {r&&<div>{r.note||'等待原生请求…'}　{r.files?.join('、')}</div>}
     {q&&<div className="waForm">
       <b>新增 {q.file}</b>
       <small>本机 permission-tests / {r.id}　内容仅一行 {q.content}</small>
       <small>请求 {q.request}　轮次 {short(q.turn)}　60 秒未确认自动拒绝。</small>
       <div className="dActions">{(q.permitted?['decline','accept']:['decline']).map(decision=>
        <button key={decision} className={decision==='accept'?'dOutline':'dPrimary'} disabled={!!a.busy}
         onClick={()=>act('permissionDecision',{id:r.id,ticket:q.ticket,digest:q.digest,decision,confirm:true})}>{decision==='accept'?'仅批准这一次':'拒绝本次请求'}</button>)}</div>
     </div>}
     {r?.events.filter(v=>v.kind==='native.decision').map(e=><small key={e.request}>原生请求 {e.request}　{e.decision==='accept'?'已批准一次':'已拒绝'}</small>)}
     {r?.state!=='running'&&<button className="dOutline" disabled={host?.status!=='ready'||!!a.busy} onClick={()=>act('permissionProbe',{alias:host?.alias,confirm:true,consent:true})}>授权一次隔离验证</button>}
     {failure&&<span className="dCaution" role="alert">{failure}</span>}
   </div>
 </details>
}
export function Providers(){
 const {assignments:a}=useDesk()
 const codex=a.providers.find(v=>v.provider==='codex'&&v.status==='ready')
 const connection=a.connections?.codex||a.dialog
 return <>
   {['codex','workbuddy-cloud','workbuddy-local'].map(id=>{
     const v=a.providers.find(r=>r.provider===id)
     return <div key={id} title={v?.note}><b>{names[id]}</b><span>{v?.version} {channel(v)}</span></div>
   })}
   <small>普通对话{connection?.ready?'已连接':'未连接'} · 工程工具{connection?.tools?'允许预览，每轮另行核对隔离与授权':'未启用'}</small>
   {connection?.ready&&<small>接续{connection.capabilities?.resume?'已启用':'未启用'} · 追加{connection.capabilities?.steer?'已启用':'未启用'} · 原生回问{connection.capabilities?.questions?'已启用':'未启用'}</small>}
   {a.testProfile&&<small>Codex 接入测试指定 6.3a · 中档。宿主未确认时停止。</small>}
   <button className="dSubtle" disabled={!!a.busy} onClick={()=>a.act('probe')}><RefreshCw size={14}/>{a.busy==='probe'?'正在检查授权…':'检测外部 Agent'}</button>
   {a.providers.filter(v=>v.provider.startsWith('workbuddy-')&&v.channel).map(v=><BuddyConnection key={v.channel} v={v}/>)}
   {codex&&<><button className="dSubtle" disabled={!!a.busy} onClick={()=>a.act('lockCodex',{alias:codex.alias,confirm:true})}>锁定本机 Codex 记录</button>
   <small>切换账号前可先锁定。将隐藏原始回信和宿主编号。已发出的任务不会自动中断。</small></>}
   <ToolPermission key={(codex?.at||'')+(codex?.alias||'')}/>
   <small>{a.providers[0]?.at?'上次检测 '+stamp(a.providers[0].at)+'。执行前会重新确认当前身份。':'检测只读取授权状态，不发送工程。'}</small>
   {a.warn&&<p role="alert" className="dCaution">{a.warn}</p>}
 </>
}
function PlanScope({p,ui,inputs,nets,controller,actor}){
 const text=engineeringText(ui.draft)
 const named=/codex/i.test(text)||actor==='codex'
 const sig=/引脚|管脚|固件|SDA|SCL|I[²2]C|线序|GPIO/i.test(text)
 const selected=inputs.branches?.find(v=>v.key===inputs.target)
 const host=inputs.providers?.find(v=>v.provider==='codex')
 let plan
 try{plan=requirements(p,ui.draft,ui.refs,ui.target)}catch(e){return <p role="alert">{e.message}</p>}
 const move=plan.move
 return <div className="bpScope" aria-label="本轮范围">
   <b>仅生成本机清单 · 未发送，未改板</b>
   <div>{plan.requirements.map(v=>(names[v.provider]||v.provider)+' · '+v.title).join('，')||'尚未识别可执行的项目，先写明对象和动作。'}</div>
   {named&&<>
     <strong>Codex · {host?.status==='ready'?'待逐项授权':'未接通或待检测，不会改派'}</strong>
     {sig?<div>待核对片段　{controller||'未选控制器'} · {nets.join('、')||'未选网络'} · {p.fw.name||'缺配置'}
       {selected?.controller===controller?' 第 '+selected.lines.join('、')+' 行':'，需核对构建目标'}。仅在另行授权后，才可发送匹配的端点和定义行。</div>:
       <div>仅支持授权范围内的工程问答和引脚核对。具体片段会在执行前列出。</div>}
     <small>外部服务可能计费。未授权前不发送任何内容，不提供整份工程。</small>
   </>}
   {move&&(move.error?<div>{move.error}</div>:move.actions?.length?move.actions.map(v=><div key={v.id}>{v.name}　X {(v.from/1000).toFixed(3)} → {((v.from+v.x)/1000).toFixed(3)} mm</div>):
     <div>{move.ref}　X {move.center} → {move.target} mm</div>)}
   {ui.refs.length>0&&<div>本地引用　{ui.refs.map(v=>v.label).join('、')}</div>}
   {/外发|发给|上传|转给|发往/.test(text)&&<div>本次不会上传附件或转给收件人。清单不能代替外发授权。</div>}
   {/改板|写入|移动|[上下左右平]移|烧录|下单/.test(text)&&<div>本轮只看预览。图纸变更须到副本逐项复核，不能自动写入、烧录或下单。</div>}
 </div>
}

export function PlanDialog(){
 const {pop,ui,edit,assignments:a,focusInput,group}=useDesk()
 const {p}=useApp()
 const [wbChannel,WC]=useState('cloud'),[parts,WP]=useState('')
 const buddy=/workbuddy/i.test(ui.draft)&&/手册|数据表|规格书|替代料|等效替换|datasheet/i.test(ui.draft)
 const modal=useRef(),[inputs,I]=useState({choices:[],controllers:[]}),[actor,A]=useState('auto'),[planners,L]=useState([]),[nets,N]=useState([]),[controller,C]=useState(''),[fault,F]=useState('')
 function close(){pop('');focusInput()}
 useLayoutEffect(()=>{
   const el=modal.current;el.showModal()
   let valid=true
   a.remote('inputs').then(data=>{
      if(!valid)return
      I({...data,loaded:true})
      const match=data.branches?.find(v=>v.key===data.target)
      const desired=requestedBus(ui.draft).controllers
      if(match)C(match.controller)
      else if(data.controllers.length===1)C(data.controllers[0])
      else if(desired.length===1&&data.controllers.includes(desired[0]))C(desired[0])
      const cited=ui.refs.filter(r=>r.type==='net').map(r=>r.ref)
      N(cited.length?data.choices.filter(n=>cited.includes(n)):match?.nets?.length===2?match.nets:data.choices.length===2?data.choices:[])
   }).catch(e=>{if(valid)F(e.message)})
   return()=>{valid=false;el.close()}
 },[])
 async function plan(){
   const ok=await a.act('plan',{provider:/codex|workbuddy/i.test(engineeringText(ui.draft))?'auto':actor,planners,scope:{nets,controller,...(buddy?{channel:wbChannel,parts:parts.split(/[\s,，、;；]+/).filter(Boolean)}:{})}})
   if(ok)close()
   else F('创建未完成。请检查原文、引用和本次选区。')
 }
 const signal=/引脚|管脚|固件|SDA|SCL|I[²2]C|线序|GPIO/i.test(ui.draft)
 return <dialog ref={modal} className="deskDialog waDialog" aria-label="新建委托" onCancel={e=>{e.preventDefault();close()}}>
  <div><HeaderRow title="新建委托" close={close}/>
    <div className="waForm">
      <small>{p.name}　/　{p.rev}　/　{group.thread.title}</small>
      <label>本轮原文<textarea aria-label="委托原文" rows={3} value={ui.draft} onChange={e=>edit({draft:e.target.value},100)} placeholder="例如，请 Codex 核对 I2C2 固件引脚，再查 C8 库存。"/></label>
      <PlanScope {...{ui,inputs,nets,controller,actor,p}}/>
      <label>引脚核对与工程问答<select disabled={/codex|workbuddy/i.test(engineeringText(ui.draft))} value={/codex|workbuddy/i.test(engineeringText(ui.draft))?'auto':actor} aria-label="委托执行者" onChange={e=>A(e.target.value)}>{['auto','codex','workbuddy','local','human'].map(k=><option key={k} value={k}>{names[k]}</option>)}</select></label>
      {buddy&&<BuddyForm p={p} channel={wbChannel} setChannel={WC} parts={parts} setParts={WP}/>}
      {signal&&<>
         {!!inputs.controllers.length&&<label>固件控制器<select aria-label="固件控制器" value={controller} onChange={e=>C(e.target.value)}><option value="">请指定</option>{inputs.controllers.map(c=><option key={c}>{c}</option>)}</select></label>}
         {!!inputs.branches?.length&&!inputs.target&&<small>配置包含多个目标。可先记录委托，再点“补固件配置”选择分支。</small>}
         {!inputs.loaded?<small>正在读取工程选区…</small>:inputs.choices.length>0?<fieldset><legend>选取同一总线的 SDA 和 SCL</legend><div>{inputs.choices.map(n=><label key={n}><input type="checkbox" checked={nets.includes(n)} onChange={e=>N(e.target.checked?[...nets,n]:nets.filter(v=>v!==n))}/>{n}</label>)}</div></fieldset>:<small>缺 PCB 网络，先保存要求，再补齐资料。</small>}
      </>}
      <details className="waInfo">
         <summary>本机模型协助拆分 {planners.length?' · 已选 '+planners.length+' 个':''}</summary>
         <div className="waGrant">
         {inputs.planners?.map(v=><label className="dRow" key={v.id}><input type="checkbox" disabled={!v.installed} checked={planners.includes(v.id)} onChange={e=>L(e.target.checked?[...planners,v.id]:planners.filter(x=>x!==v.id))}/>{v.name}　{v.installed?(planners.indexOf(v.id)===0?'先拆分':planners.includes(v.id)?'再复核':'可用'):'未安装'}</label>)}
         <small>按勾选顺序执行。仅处理本机原话和上一步的拆分结果，各自需要确认。原文最多 500 字。</small>
         </div>
      </details>
      <small>这一步只拆分任务。发送给外部 Agent 前，可逐项检查资料范围并授权。未点名的可计算任务由本机处理。</small>
      {(fault||a.warn)&&<div className="dCaution" role="alert">{a.warn||fault}</div>}
      <div className="dActions"><button className="dLink" onClick={close}>返回草稿</button><span className="dGrow"/>
       <button className="dPrimary" disabled={!!a.busy||!inputs.loaded||!ui.draft.trim()||ui.draft.length>2500} onClick={plan}>生成分工清单 <ArrowRight size={15}/></button></div>
    </div>
  </div>
 </dialog>
}

function Answer({t,j,stale}){
 const {assignments:a,locate}=useDesk()
 const [doc,D]=useState(null)
 const result=t.result
 async function jump(f){
    const d=await a.act('source',{attempt:j.id,pointer:f.id})
    if(!d)return
    D(d)
    locate(d.part,d.type,{sheet:d.type==='sch'?'schematic:'+d.doc:''})
 }
 return <div className="waGrant" aria-label="工程问答结果">
    <b>可定位的工程事实</b>
    {result.facts.map(f=><div key={f.id} className="waFact">
      <span>{f.text}</span>
      <button disabled={stale} className="dLink" onClick={()=>jump(f)}><Link2 size={13}/>{f.origin.type==='sch'?f.origin.page:'PCB'} L{f.origin.line}</button>
    </div>)}
    {!stale&&doc&&<div className="waCode" aria-label="原始图纸行">
       <div className="dRow"><b>{doc.file} L{doc.line}</b><small>{short(doc.fileHash)}</small><span className="dGrow"/><Icon icon={X} label="收起图纸原行" onClick={()=>D(null)}/></div>
       <pre>{doc.excerpt}</pre>
    </div>}
    {result.difference?.info&&<small>{result.difference.from} → {result.difference.to}　对照分支快照 {short(result.difference.hash)}</small>}
    {!!result.hypotheses.length&&<><b>模型推测 · 未证实</b>{result.hypotheses.map((v,i)=><div key={i}>{v}</div>)}</>}
    <b>仍然未知</b>
    {result.limits.map(v=><div key={v}>{v}</div>)}
    <b>下一步可补充</b>
    {result.next.map((v,i)=><div key={i}>{v}</div>)}
 </div>
}
function PinEvidence({t,stale}){
 const {locate}=useDesk()
 const {p}=useApp()
 const r=t.result
 return <>
   {r.evidence.map(row=><div className="waEvidence" key={row.net}>
     <div className="dRow"><b><EvidenceLink kind="net" target={row.net} task={t} stale={stale}/></b><span className="dGrow"/><span className={row.state==='match'?'waGreen':'waAlert'}>{row.firmwarePin} · {({match:'标注一致',conflict:'冲突',unknown:'未知'})[row.state]}</span></div>
     <div className="dActions">{row.targets.map(v=><button className="dLink" disabled={stale||!v.id||p.g?.parts.find(c=>c.ref===v.ref)?.id!==v.id} title={'PCB 原件第 '+v.line+' 行 · '+v.id}
       key={v.ref+'.'+v.pin} onClick={()=>locate(v.ref,'pcb')}><ScanLine size={14}/>{v.ref}.{v.pin}</button>)}
       <PinLink rows={r.evidence} task={t} net={row.net} stale={stale}>{row.source} 第 {row.line} 行</PinLink></div>
   </div>)}
   {!!r.unknowns?.length&&<details className="waInfo"><summary>主机提出的待核实事项 · {r.unknowns.length}</summary>{r.unknowns.map((v,i)=><div key={i}>{v}</div>)}</details>}
 </>
}
function Handoff({t,run}){
 const [actor,A]=useState(t.provider==='human'?'local':'human'),[note,N]=useState('')
 return <div className="waForm">
    <label>转交给<select aria-label="转交给" value={actor} onChange={e=>A(e.target.value)}>{['human','local','codex','workbuddy'].filter(k=>k!==t.provider).map(k=><option key={k} value={k}>{names[k]}</option>)}</select></label>
    <label>转交原因<input value={note} onChange={e=>N(e.target.value)} maxLength={240}/></label>
    <small>保留旧记录。原授权随转交撤销，不转移登录信息。再次发出需另行授权。</small>
    <button className="dOutline" disabled={!note.trim()} onClick={()=>run('handoff',{provider:actor,reason:note,confirm:true})}>确认转交</button>
 </div>
}
function Human({run}){
 const {p}=useApp()
 const [hash,H]=useState(''),[note,N]=useState('')
 return <div className="waForm">
   <label>依据资料<select value={hash} onChange={e=>H(e.target.value)}><option value="">请指定本版资料</option>{Object.entries(p.files).map(([k,v])=><option key={k} value={v.hash}>{v.name}</option>)}</select></label>
   <label>工程师意见<textarea value={note} onChange={e=>N(e.target.value)} rows={3} maxLength={1000}/></label>
   <button className="dOutline" disabled={!hash||!note.trim()} onClick={()=>run('human',{note,hash,confirm:true})}>保存人工复核记录</button>
 </div>
}
function Authorize({t,run,prior}){
 const {assignments:a}=useDesk()
 const [pause,P]=useState(false),[remote,M]=useState('')
 const host=a.providers.find(p=>p.provider==='codex')
 const ready=host?.status==='ready'&&Date.now()-Date.parse(host.at)<1800000
 const consent={digest:t.digest,consent:true,alias:host?.alias,pause}
 return <div className="waGrant">
   <div className="dRow"><ShieldCheck size={16}/><b>本次只发送以下工程片段</b></div>
   {t.role==='question'?<>
      <p>{t.context.question}</p>
      {t.context.facts.map(f=><div key={f.id}>{f.id}　{f.text}</div>)}
      {t.context.limits.map(s=><small key={s}>{s}</small>)}
   </>:<>
   {t.context.networks.map(n=><div key={n.net}>{n.net}　{n.pads.join(' · ')}{n.needsPinConfirmation?' · 引脚待确认':''}</div>)}
   <div>{t.context.source}　{t.context.lines.length} 行</div>
   <pre>{t.context.lines.map(s=>'L'+s.line+'  '+s.text).join('\n')}</pre>
   </>}
   <small>同时发送固定核对规则和随机任务号。禁用命令、文件与联网工具。资料将交给 Codex 服务处理。单轮最长 150 秒，费用未知。</small>
   <div className="dRow"><span>{channel(host)} {host?.model}{host?.reasoningEffort==='medium'?' · 中档':host?.reasoningEffort?' · '+host.reasoningEffort:''}</span><span className="dGrow"/>
   <button className="dLink" onClick={()=>a.act('probe')} disabled={!!a.busy}><RefreshCw size={14}/>{a.busy==='probe'?'检测中…':'检测 Codex'}</button></div>
   {host&&<div className="dFine">{host.note}</div>}
   {ready&&<>
    {!t.epoch&&t.role==='signal'&&<details className="waInfo">
      <summary>只读关联已有的 Codex 结果</summary>
      <div className="waForm"><label>已授权线程编号<input aria-label="已授权线程编号" value={remote} maxLength={95} onChange={e=>M(e.target.value.trim())}/></label>
      <small>仅核对本工作台创建的、同一账号且 PCB 和固件摘要完全一致的已结束线程。不会显示其他聊天或发送本轮内容。</small>
      <button className="dOutline" disabled={!!a.busy||!remote} onClick={()=>run('attach',{remote,alias:host.alias,digest:t.digest,confirm:true})}>确认读取并核对</button></div>
    </details>}
    <label className="dRow"><input type="checkbox" checked={pause} onChange={e=>P(e.target.checked)}/>排队后暂停，5 分钟内可继续</label>
    <div className="dActions">
     {prior&&<button className="dPrimary" disabled={!!a.busy} onClick={()=>run('start',{...consent,resume:true})}>授权接续原线程</button>}
     <button className={prior?'dOutline':'dPrimary'} disabled={!!a.busy} onClick={()=>run('start',consent)}>{pause?'授权并暂停':prior?'另开新线程':'授权本轮并发送'}</button>
    </div></>}
 </div>
}
const eventNames={'pin.confirmed':'授权本轮焊盘复核','reconcile.local':'本机记录已核对','workbuddy.progress':'WorkBuddy 状态更新','workbuddy.acp.permission':'云端请求权限','workbuddy.confirmed':'处理外部确认','workbuddy.pc.sent':'消息已提交','workbuddy.acp.loaded':'云任务已加载','workbuddy.acp.end':'云任务结束','attempt.queued':'加入队列','dispatch.start':'开始派发','host.bound':'主机绑定','turn/started':'轮次开始','turn.sending':'发送最小资料','item/started':'主机开始处理','item/completed':'主机已处理','turn/completed':'主机结束','turn.steer.confirmed':'主机确认追加','turn.steer.requested':'发起追加','turn.steer.rejected':'追加被拒','acceptance.withdrawn':'撤回采纳权','evidence.checked':'复算原件','local.rules':'本机规则','restart.review':'重启待核','reconcile.history':'读取主机历史','interrupt.queued':'等待主机就绪后中断'}
function downloadTransfer(doc,kind='交接'){
 const file=new Blob([JSON.stringify(doc,null,2)],{type:'application/json'})
 const a=document.createElement('a')
 a.href=URL.createObjectURL(file)
 a.download='BoardPilot-'+kind+'-'+doc.id+'.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
function Receipt({j}){
 const {assignments:a}=useDesk()
 const [value,V]=useState(null)
 useEffect(()=>{
   const clear=()=>{if(document.hidden)V(null)}
   document.addEventListener('visibilitychange',clear)
   return()=>document.removeEventListener('visibilitychange',clear)
 },[])
 if(j.restricted)return <button className="dLink" disabled={!!a.busy} onClick={()=>a.act('probe')}>检测原账号后查看历史</button>
 return <>
  <button className="dLink" onClick={async()=>V(value?null:await a.act('history',{attempt:j.id}))}>{value?'收起完整记录':'完整记录与最终消息'}</button>
  {value&&<div className="waCode">
    {value.events.map(e=><div key={e.seq}>#{e.seq}　{stamp(e.at)}　{eventNames[e.kind]||e.kind} {e.body.type||e.body.status||e.body.note||e.body.why}</div>)}
    {value.message&&<><p>{value.message.correlation==='local'&&j.context?.channel==='cloud'?'本地关联':'宿主消息'} {value.message.item} · {short(value.message.hash)}</p><pre>{value.message.text}</pre></>}
  </div>}
 </>
}
function HistoryLog({t}){
 const {assignments:a}=useDesk()
 return <details className="waInfo"><summary>运行记录 · {t.attempts.length} 轮</summary>
    {t.attempts.map(j=><div className="waHistory" key={j.id}>
      <b>{names[j.provider]}　#{j.epoch}　{status[j.state]}　{j.model}{j.reasoningEffort==='medium'?' · 中档':j.reasoningEffort?' · '+j.reasoningEffort:''}</b>
      <div>本地 {j.id}</div>
      {j.remote&&<div>{j.provider==='workbuddy'?(j.context?.channel==='local'?'消息':'云任务'):'线程'} {j.remote}</div>}{j.turn&&<div>{j.provider==='workbuddy'?'本地关联':'轮次'} {j.turn}</div>}
      <div>输入 {short(j.input)} · {stamp(j.created)} · {j.binding?'只读绑定，未新建轮次':['codex','workbuddy'].includes(j.provider)?'费用未知':'本机'}</div>
      {j.reason&&<div>{j.reason}</div>}
      {!j.restricted&&a.events.filter(e=>e.attempt===j.id&&e.kind!=='delta'&&e.kind!=='provider.restricted').slice(-3).map(e=><div key={e.seq}>{e.at.slice(11,19)} UTC　{eventNames[e.kind]||e.kind} {e.body.type||e.body.status||e.body.note||e.body.why}</div>)}
      <Receipt j={j} key={j.id+!!j.restricted}/>
    </div>)}
 </details>
}

function Requirement({t,Purchase,archived}){
 const {go}=useApp()
 const {assignments:a}=useDesk()
 const [open,O]=useState(''),[note,N]=useState('caution')
 const j=t.attempts[0]
 usePriceClock(t.role==='procurement'?t.result?.rows||[]:[])
 const outcome=review(t)
 const fresh=t.state!=='stale'&&!archived&&!t.restricted&&!j?.restricted
 const live=j&&['queued','stopping','sending','running','unknown','paused'].includes(j.state)
 const active=j&&['queued','sending','running','stopping'].includes(j.state)
 const last=j&&a.events.filter(e=>e.attempt===j.id).at(-1)
 const model=t.role==='model'
 const canRun=!t.inherited&&!t.restricted&&!j?.restricted&&!taskStatus(t).uncertain&&fresh&&!live&&t.provider!=='human'&&(t.state!=='blocked'||j||t.provider==='workbuddy'&&t.context)&&(
    ['codex','workbuddy'].includes(t.provider)&&!!t.context||t.provider==='local'||model)
 const budget=t.epoch<t.budget
 const result=t.result
 async function run(op,opts={}){
    const ok=await a.act(op,{item:t.id,epoch:t.epoch,...(j?{attempt:j.id}:{}),...opts})
    if(ok)O('')
 }
 function flip(k){O(k===open?'':k)}
 const pinRows=t.role==='signal'?(result?.evidence||result?.checks):null
 const conflicts=outcome.conflicts
 const jLabel=archived?'历史记录':t.restricted||j?.restricted?'无权查看':!fresh?'已失效':outcome.stock.length&&outcome.checked?'已核对':conflicts?'已核对 · '+conflicts+' 处冲突':t.adopted||t.inherited?.adopted?'已采纳':status[live?j.state:t.state]
 const prior=j?.provider==='codex'&&!j.binding&&j.turn&&j.remote&&!t.transfers?.some(k=>k.prior===j.id)
 return <section className="waItem" tabIndex={-1} data-item={t.id} aria-label={t.title} data-state={t.state} data-attempt={j?.state}>
    <div className="dRow">
      {active?<LoaderCircle className="dSpin" size={16}/>:t.state==='verified'&&!outcome.open&&fresh?<CircleCheck className="waGreen" size={16}/>:<Clock size={15}/>}
      <b>{t.title}</b><span className="dFine">{names[t.provider]}</span><span className="dGrow"/>
      <span className={outcome.open?'waAlert':!fresh?'dFine':t.state==='verified'?'waGreen':['blocked','stale'].includes(t.state)?'waAlert':'dFine'}>{conflicts&&fresh?<PinLink rows={pinRows} task={t}/>:jLabel}</span>
    </div>
    {!archived&&(fresh||outcome.stock.length>0)&&<Concern t={t}/>}
    {(t.reason||j?.reason)&&<div className="dFine">{t.reason||j.reason}</div>}
    {t.inherited&&<small>沿用原核验 {short(t.inherited.proof)}　{t.inherited.adopted?'原记录已采纳':'未授予写入权'}　原运行 {short(t.inherited.attempt)}</small>}
    {t.reused&&<div className="dFine">依赖资料未变，保留以上复算结果。</div>}
    {t.transfers?.map(k=><details className="waInfo" key={k.id}><summary>{names[k.from]} → {names[k.to]}　{k.note}</summary>
       <p>{k.original}</p><p>还需核对　{k.remaining.join('、')}</p>
       <div>原始范围　{short(k.baseline)}　引用 {k.evidence?.length||0} 项</div>
       <button className="dLink" onClick={()=>downloadTransfer(k)}>保存本机交接记录</button></details>)}
    {active&&last&&<div className="waLive" role="status">{last.kind==='delta'?'正在返回结构化结果…':eventNames[last.kind]||last.kind} · #{last.seq}</div>}
    {!fresh&&result&&<div className="dCaution">历史记录，不能作为本版结论。</div>}
    {t.provider==='workbuddy'&&<BuddyStatus j={fresh?j:null} run={run} result={result}/>}
    {result?.mode==='question'&&<Answer t={t} j={j} stale={!fresh}/>}
    {result?.evidence&&<PinEvidence t={t} stale={!fresh}/>}
    {fresh&&t.provider==='codex'&&result?.verified&&result.evidence?.some(k=>k.state==='conflict')&&<button className="dLink" onClick={()=>go('decisions')}>到决策中心核对引脚</button>}
    {result?.rows&&t.role==='procurement'&&<Purchase value={result} task={t} stale={!fresh}/>}
    {result?.checks?.map(r=><div key={r.net}><EvidenceLink kind="net" target={r.net} task={t} stale={!fresh}/>　{r.firmwarePin||'未知'}　{r.line?<PinLink rows={result.checks} net={r.net} task={t} stale={!fresh}>第 {r.line} 行</PinLink>:''}　{({match:'标注一致',unknown:'待核对',conflict:'冲突'})[r.state]}</div>)}
    {result?.advice&&<details className="waInfo"><summary>固件建议 · 只读{!fresh?' · 旧版本':''}</summary>
       {result.advice.map(v=><p key={v.net}>{v.net} {v.line?'L'+v.line:''}　{v.note}</p>)}
    </details>}
    {result?.by&&<p>{result.by}　{result.note}　{result.file} · {short(result.hash)}</p>}
    {result?.coverage&&<div className="waGrant">
       {result.coverage.map((v,i)=><div key={i} className="dRow"><b>{v.title}</b><span className="dGrow"/><span className={v.present?'':'waAlert'}>{v.present?'已识别':'漏项，原任务保留'}</span></div>)}
       <small>{result.observed.provider} · {result.transport.tool} · {short(result.observed.digest)}</small>
       <details className="waInfo"><summary>查看本机模型原文</summary><pre>{result.observed.raw}</pre></details>
    </div>}
    {result&&result.mode!=='question'&&!result.coverage&&!result.evidence&&!result.rows&&!result.checks&&!result.by&&<details className="waInfo"><summary>本机计算明细</summary><pre>{JSON.stringify(result,null,2)}</pre></details>}
    <div className="dActions">
     {canRun&&budget&&<button className="dOutline" disabled={!!a.busy} onClick={()=>model?run('start',{consent:true}):t.provider==='local'?run('start'):flip('grant')}><Play size={14}/>{model?'授权本轮本机'+t.title:t.provider==='local'?'本机复算':open==='grant'?'收起外发范围':'核对外发范围'}</button>}
     {canRun&&!budget&&<button className="dLink" disabled={!!a.busy||t.budget>=10} onClick={()=>flip('budget')}>增加 1 轮预算</button>}
     {fresh&&t.provider==='human'&&<button className="dLink" onClick={()=>flip('human')}>填写人工意见</button>}
     {fresh&&t.state==='verified'&&result?.proof&&!t.adopted&&!t.inherited?.adopted&&<button className="dOutline" disabled={!!a.busy} onClick={()=>run('adopt',{proof:result.proof})}><Check size={14}/>采纳静态核对</button>}
     {j?.state==='queued'&&<button className="dLink" onClick={()=>run('pause')}>暂停排队</button>}
     {j?.state==='paused'&&!j.restricted&&fresh&&<button className="dOutline" onClick={()=>run('continue')}>继续执行</button>}
     {model&&j?.state==='running'&&<button className="dLink" onClick={()=>run('pause')}>暂停本机模型</button>}
     {j?.provider==='codex'&&j.role==='signal'&&j?.state==='running'&&!j.restricted&&fresh&&<button className="dLink" onClick={()=>flip('steer')}>追加要求</button>}
     {j?.state==='unknown'&&<button className="dOutline" disabled={!!a.busy} onClick={()=>run('reconcile')}>核对原生历史</button>}
     {live&&!['unknown','stopping'].includes(j.state)&&<button className="dOutline" onClick={()=>run('interrupt')}><Square size={12}/>{['queued','paused'].includes(j.state)?'取消派发':['codex','workbuddy'].includes(j.provider)?'停止本地接纳':'中断任务'}</button>}
     {fresh&&!model&&(!live||j.state==='paused')&&<button className="dLink" onClick={()=>flip('handoff')}><UserRound size={14}/>转交</button>}
     <span className="dGrow"/><small>轮次 {t.epoch} / {t.budget}</small>
    </div>
    {open==='grant'&&canRun&&budget&&(t.provider==='workbuddy'?<BuddyGrant t={t} j={j} run={run}/>:<Authorize t={t} prior={prior} run={run}/>)}
    {open==='budget'&&canRun&&!budget&&<div className="waGrant">只增加可用轮次。费用未知，每次发送仍需授权。
      <button className="dOutline" disabled={!!a.busy} onClick={()=>run('budget',{budget:t.budget,confirm:true})}>确认增加至 {t.budget+1} 轮</button></div>}
    {fresh&&open==='human'&&<Human run={run}/>}
    {fresh&&open==='handoff'&&<Handoff t={t} run={run}/>}
    {fresh&&open==='steer'&&j?.state==='running'&&<div className="waForm">
       <label>只向当前轮次追加<select value={note} onChange={e=>N(e.target.value)}><option value="caution">区分引脚标注与电气事实</option><option value="separate">分列 SDA 与 SCL 及源码行号</option></select></label>
       <button className="dOutline" onClick={()=>run('steer',{expectedTurn:j.turn,confirm:true,note})}>确认追加至 {short(j.turn)}</button>
    </div>}
    {!!t.attempts.length&&<HistoryLog t={t}/>}
 </section>
}
function ContinueRequest({r}){
 const {assignments:a,ui,savedVersion}=useDesk()
 const qty=r.plan.supply?.quantities
 const one=qty?.length===1&&r.plan.supply.total>0
 const [lot,L]=useState(one?String(qty[0].n):'')
 const ready=Number.isSafeInteger(Number(lot))&&Number(lot)>0&&Number(lot)<=1000000&&Number(lot)!==qty?.[0]?.n
 async function revise(change){
    const current=change==='refs'?await savedVersion():null
    const v=await a.act('revise',{previous:r.id,base:a.base,confirm:true,change,...(change==='batch'?{lot:Number(lot)}:change==='refs'?{version:current}:{})})
    if(v?.request)a.target(r.thread,v.request)
 }
 if(r.successor)return <button className="dLink" onClick={()=>a.target(r.thread,r.successor)}>查看后续委托 · {short(r.successor)}</button>
 return <details className="waInfo">
    <summary>接着核对 · 改批量或更新依据</summary>
    <div className="waForm">
      <small>保留原记录、约束和未完成项。只沿用可复核的独立证据。下一轮仍需另行授权。</small>
      {one&&<div className="dRow"><label>新批量（{qty[0].unit}）<input type="number" min="1" max="1000000" value={lot} onChange={e=>L(e.target.value)}/></label>
      <button className="dOutline" onClick={()=>revise('batch')} disabled={!ready||!!a.busy}>按新批量接续</button></div>}
      {r.baseline.id!==a.base&&<button className="dOutline" disabled={!!a.busy} onClick={()=>revise('refresh')}>按当前工程重新比较</button>}
      {!!ui.refs.length&&<button className="dOutline" disabled={!!a.busy} onClick={()=>revise('refs')}>改用草稿中的 {ui.refs.length} 处引用</button>}
    </div>
 </details>
}
function Brief({r}){
 const {assignments:a,locate}=useDesk()
 const v=r.summary,receipt=v.receipt
 const mm=n=>(n/1000).toFixed(3)
 async function download(){
   const res=await a.act('report',{request:r.id})
   if(res?.document)downloadTransfer(res.document,'工程对账')
 }
 return <section aria-label="工程对账表" className="waBrief">
    <div className="dRow"><b>工程对账表</b><span className="dGrow"/><small>{v.verified?'副本已重开核对':'尚未取得有效回执'}</small></div>
    {v.verified?<div className="waBriefTable">
       {receipt.positions.map(t=><div key={t.id}><b>{t.name}</b><span>{mm(t.from.x)} → {mm(t.readback.x)} mm</span><small>偏差 {t.error} µm</small></div>)}
       <div><b>新增问题</b><span>规则 {receipt.drc.added}　飞线 {receipt.rats.added}</span><small>副本 {short(receipt.result)}</small></div>
    </div>:<div className="waAlert">{v.note}</div>}
    {!r.successor&&<Findings items={r.items}/>}
    {(v.open.length>0||v.conflicts>0)&&<div className="waAlert">{[v.conflicts?v.conflicts+' 处引脚冲突未处理':'',...v.open.map(t=>names[t.provider]+' · '+t.title+' 未完成')].filter(Boolean).join('　')}</div>}
    <small>{v.verified?'原件、网络、安装孔与物料核对未变。':''}本单未改固件、未下单，未获生产许可。</small>
    <div className="dActions">
      {v.job&&<button className="dLink" onClick={()=>locate('order/'+v.job,'changes')}>打开副本回执</button>}
      <button className="dLink" onClick={()=>a.target(r.thread,v.order)}>查看执行单</button>
      {v.verified&&<button className="dOutline" disabled={!!a.busy} onClick={download}>{a.busy==='report'?'正在比对目录…':'复核文件并下载对账表'}</button>}
    </div>
 </section>
}
export function Assignment({r,Purchase}){
 const {assignments:a,follow,edit,ui,focusInput,locate,group,manage}=useDesk()
 if(r.comparison&&!r.group)return <article className="dTurn waAssignment bdTurn" data-request={r.id}><CandidateLinks data={r.comparison}/></article>
 if(r.shared)return <SharedTurn r={r}/>
 if(r.group)return <GroupTurn r={r}/>
 if(r.dialog)return <DialogTurn r={r}/>
 if(r.pinReview)return <PinAssignment r={r} HistoryLog={HistoryLog}/>
 if(r.estimateWarning){
   const prior=group.turns.find(t=>t.id===r.estimate.turn)
   return <article className="dTurn waAssignment" data-request={r.id}>
     <div className="dRequest">{r.plan.source}</div>
     <p className="dCaution">历史计划已拦截 · {r.estimateWarning}</p>
     <ExplicitTotal turn={prior}/>
     <details className="bpRecords"><summary>查看原记录</summary>
       <p>{prior?.text}</p>{r.items.map(t=><p key={t.id}>{t.title} · {t.attempts.length} 次运行记录 · {t.state}</p>)}
     </details>
   </article>
 }
 return <article className="dTurn waAssignment" data-request={r.id}>
    {r.refs?.length>0&&<div className="dTurnRefs">{r.refs.map((v,i)=><button key={i} onClick={()=>follow(v)}><Link2 size={13}/>{v.label}</button>)}</div>}
    {r.revision&&<button className="dLink" onClick={()=>a.target(r.thread,r.revision.parent)}>回看原委托 · 沿用 {r.revision.carried.length} 项，重核 {r.revision.renewed.length} 项，待处理 {r.revision.remaining.length} 项</button>}
    <div className="dRequest">{r.plan.source}</div>
    {r.successor?<div className="bpOutdated">历史委托 · 已由后续委托接替。<button className="dLink" onClick={()=>a.target(r.thread,r.successor)}>打开后续委托</button></div>:
      !r.nativeOrder&&!r.summary&&<AssignmentOutcome r={r}/>}
    {!r.successor&&r.summary&&<Brief r={r}/>}
    {!r.successor&&!!r.plan.unknown.length&&<div className="dCaution">未分配，需确认　{r.plan.unknown.join('、')}</div>}
    {r.items.some(t=>t.state==='checking'&&t.result?.checks?.length)&&!r.items.some(t=>t.state==='blocked'||t.state==='stale'||t.state==='failed')?
      <details className="waInfo"><summary>需要更换核对资料</summary><Materials r={r}/></details>:<Materials r={r}/>}
    <details className="bpRecords" open={r.nativeOrder?true:undefined}>
    <summary>{r.successor?'历史明细':'执行明细'} · {r.items.length} 项，含原文、转交与运行记录</summary>
    <div className="dRow waHeading"><Workflow size={16}/><b>{r.successor?'历史委托':'委托进度'}</b>{r.successor?<button className="dLink" onClick={()=>a.target(r.thread,r.successor)}>打开后续委托</button>:r.summary?<small>{r.summary.covered} / {r.summary.required} 项有核对结果</small>:<small>{r.items.filter(t=>t.required&&t.state==='verified').length} / {r.items.filter(t=>t.required).length} 项通过静态核对</small>}<span className="dGrow"/>
      <Icon label="刷新委托进度" icon={RefreshCw} onClick={a.refresh}/></div>
    {r.plan.constraints.length>0&&<div className="dCaution">本轮约束　{r.plan.constraints.map(t=>t.text).join(' · ')}</div>}
    {r.summary?(r.successor?<Brief r={r}/>:null):r.plan.move?.kind==='native-relative'?<div className="waForm">
      <b>原生锚点预览 · X 向右为正</b>
      {r.plan.move.actions.map(o=><div className="dRow" key={o.id}><b>{o.name}</b><small>{short(o.id)}</small>
        <span className="dGrow"/><span>{(o.from/1000).toFixed(3)} → {((o.from+o.x)/1000).toFixed(3)} mm</span></div>)}
      <small>基于当前 PCB 的相对位移。未校准开孔中心，未写板。原生副本仍需检查碰撞和重铺范围。</small>
      <button className="dOutline" disabled={!!r.successor} onClick={()=>locate('intent/'+r.id,'changes')}>{r.successor?'请从新版委托继续':'带入完整工程核对'}</button>
    </div>:r.plan.move&&!r.plan.move.error&&<div className="dFine">只读预览　{r.plan.move.center} → {r.plan.move.target} mm　未写板</div>}
    {r.nativeOrder?<div className="waForm">
       <button className="dLink" onClick={()=>a.target(r.thread,r.nativeOrder.previous)}>回看原预览与固件建议</button>
       {r.items.map(t=><div key={t.id}>{t.title}　{status[t.state]}</div>)}
       <div className="dFine">{r.items[0]?.reason}　执行单 {short(r.nativeOrder.job)}</div>
       <button className="dOutline" onClick={()=>locate('order/'+r.nativeOrder.job,'changes')}>前往变更核对副本</button>
    </div>:r.items.filter(t=>!r.summary||!['layout','silk'].includes(t.role)).map(t=><Requirement key={t.id} t={t} archived={!!r.successor} Purchase={Purchase}/>)}
    <details className="waInfo"><summary>原句和责任人 · 基线 {short(r.baseline.id)}</summary>
       {r.items.map(t=><div key={t.id}>{names[t.provider]}　{t.spans.map(s=>s.text).join('、')}</div>)}
       {r.plan.excluded.map((s,i)=><div key={i}>排除　{s.text}</div>)}
       <div>委托 {r.id} · {stamp(r.at)}</div>
       <button className="dLink" disabled={!!ui.draft} onClick={()=>{edit({draft:r.plan.source});focusInput()}}>复制原文到空白草稿</button>
    </details>
    {r.workflow&&<div className="dFine">来自委托模板 {short(r.workflow.digest)} · {r.workflow.changed?'已重绑不同输入':'已核对本机资料'} · 未继承批准</div>}
    {!r.nativeOrder&&<ExportTemplate r={r}/>}
    {!r.successor&&!r.nativeOrder&&<ContinueRequest r={r}/>}
    </details>
    {a.warn&&a.list[0]?.id===r.id&&<div role="alert" className="dCaution">{a.warn}</div>}
 </article>
}

const category={attention:'待我确认',active:'进行中',all:'全部',closed:'已核验',results:'有结果',failed:'失败或未知',records:'复核记录'}
function labelFor(t){
 if(t.phase==='stopping')return '等待停止回执'
 if(t.phase==='unknown')return '状态未知 · 先对账'
 if(['failed','rejected'].includes(t.phase))return status[t.phase]
 if(t.restricted)return '无权查看'
 if(t.state==='stale')return '已失效 · 待复核'
 if(t.conflicts)return '已核对 · '+t.conflicts+' 处冲突'
 if(t.copy)return '已核验副本'
 if(t.assessment?.checked&&t.role==='procurement')return t.assessment.open?'已核对 · 待处理':'已核对'
 if(t.state==='planned'&&['codex','workbuddy'].includes(t.provider))return '待授权'
 return status[t.state==='active'?t.phase:t.state]||status[t.state]||'需核对'
}
function QueueQuote({request,close}){
 const {api,p}=useApp(),{group}=useDesk()
 const dialog=useRef(),[value,V]=useState(),[error,E]=useState('')
 const {r,t,f,trigger}=request
 useLayoutEffect(()=>{
   let keep=true
   const el=dialog.current
   el.showModal()
   const pointer={project:p.id,board:p.board,doc:p.g?.doc??null,revision:p.rev,variant:p.variant,stamp:group.stamp,
      thread:r.thread,item:t.id,attempt:t.attempt,epoch:t.epoch,input:t.input,kind:'price',key:f.offer.ref,
      hash:f.offer.file,lot:f.lot,part:f.row.part,record:f.row.line}
   api('inspectReference',p.id,p.seq,pointer).then(data=>{
      if(!keep)return
      if(data.kind!=='price'||data.project!==p.id||data.thread!==r.thread||data.stamp!==group.stamp||data.gap!==f.gap)
        return E('报价条件已变，请刷新待办后复核。')
      V(data)
   }).catch(err=>{if(keep)E(err.message)})
   return()=>{keep=false;el.close();if(trigger.isConnected)trigger.focus({preventScroll:true})}
 },[])
 return <dialog ref={dialog} className="deskDialog waDialog bpQueueQuote" aria-label="缺口与报价原行"
   onCancel={e=>{e.preventDefault();close()}}><div>
   <button type="button" className="ixBack" aria-label="返回待处理" onClick={close}>← 返回待处理</button>
   <p>{r.original}</p>
   {error?<div role="alert">{error}</div>:value?<ObjectDetail r={value}/>:<p role="status">正在核对报价原行…</p>}
 </div></dialog>
}
function QueueTasks({r,filter,busy,locate,peek,interrupt}){
 const urgent=t=>t.assessment?.open||livePhase(t.phase)||['unknown','failed','rejected'].includes(t.phase)||
    ['failed','checking','blocked','stale'].includes(t.state)||t.state==='planned'&&['codex','workbuddy'].includes(t.provider)
 const primary=r.tasks.filter(urgent)
 const fold=filter==='attention'&&primary.length>0
 const render=t=>{
   const open=urgent(t)
   const stock=t.assessment?.stock||[]
   const facts=stock.map(f=>f.validUntil&&Date.now()>=f.validUntil?{label:'报价时间已变，待复核',open:true}:f)
   const stop=livePhase(t.phase)&&t.phase!=='stopping'&&!r.archived&&!r.successor
   return <React.Fragment key={t.id}>
     {facts.length>0&&<div className="bpQueueStock"><StockLines task={t} facts={facts}
       peek={(trigger,t,f)=>peek({trigger,t,f,r})}/></div>}
     <button type="button" className="dRow" disabled={!!busy} data-queue-item={t.id} onClick={()=>locate(r,t.id)}>
       <span>{t.title}</span><small>{names[t.provider]}</small><span className="dGrow"/>
       <span className={open?'waAlert':t.copy||t.state==='verified'?'waGreen':''}>{labelFor(t)}</span>
       <ArrowRight size={14}/>
     </button>
     {stop&&<button type="button" className="dOutline" disabled={!!busy} onClick={()=>interrupt(r,t)}>
       <Square size={13}/>{['paused','queued'].includes(t.phase)?'取消派发':['codex','workbuddy'].includes(t.provider)?'停止本地接纳':'中断任务'}</button>}
   </React.Fragment>
 }
 return <>
   {!r.successor&&<div className="bpQueueCount">{progress(r.tasks.map(t=>t.assessment))}</div>}
   <div className="waTaskLines">{(fold?primary:r.tasks).map(render)}</div>
   {fold&&primary.length<r.tasks.length&&<details className="bpRecords"><summary>其他 {r.tasks.length-primary.length} 项任务</summary>
     <div className="waTaskLines">{r.tasks.filter(t=>!urgent(t)).map(render)}</div></details>}
 </>
}
export function WorkQueue({records=false}){
 const {assignments:a,pop,choose,manage,savedVersion}=useDesk()
 const {p,run,desk,agenda,go,open,refreshAgenda,busy}=useApp(),modal=useRef()
 const initial=records?{filter:'records'}:desk.current.inbox?.project===p.id?desk.current.inbox:null
 const [filter,F]=useState(initial?.filter||'attention'),[search,S]=useState(initial?.search||''),[offset,O]=useState(initial?.offset||0)
 const [value,V]=useState(),[problem,P]=useState(''),[refresh,R]=useState(0)
 const restore=useRef(initial?.scroll||0)
 const [peek,showQuote]=useState(null)
 useEffect(()=>{V(undefined);showQuote(null)},[p.id,p.seq])
 async function interrupt(r,t){
   const done=await a.act('interrupt',{thread:r.thread,item:t.id,attempt:t.attempt,epoch:t.epoch})
   if(!done)P('未收到中断回执，请打开原委托核对。')
   R(n=>n+1)
 }
 const close=()=>{delete desk.current.batchReturn;pop('')}
 function save(){
   desk.current.inbox={project:p.id,filter,search,offset,scroll:modal.current?.firstElementChild?.scrollTop||0}
 }
 useLayoutEffect(()=>{
   const el=modal.current
   el.showModal()
   refreshAgenda()
   return()=>el.close()
 },[])
 useLayoutEffect(()=>{
   if(value&&restore.current){
     modal.current.firstElementChild.scrollTop=restore.current
     restore.current=0
   }
 },[value])
 useEffect(()=>{
   let active=true,timer
   async function read(){
     try{
       const r=await a.remote('inbox',{filter,search,offset})
       if(active){
         V(r);P('')
         const delay=Math.min(r.counts.active?2400:Infinity,r.nextChange?Math.max(30,r.nextChange-Date.now()+25):Infinity)
         if(Number.isFinite(delay))timer=setTimeout(read,Math.min(delay,2147483647))
       }
     }catch(e){if(active)P(e.message)}
   }
   timer=setTimeout(read,search?180:0)
   const notice=e=>{if(e.key==='boardpilot.access.changed'){V(undefined);showQuote(null);R(n=>n+1)}}
   window.addEventListener('storage',notice)
   return()=>{active=false;clearTimeout(timer);window.removeEventListener('storage',notice)}
 },[p.id,p.seq,filter,search,offset,refresh])
 function clear(){V(undefined);restore.current=0;O(0)}
 async function locate(r,item,record){
   if(!Number.isInteger(await savedVersion()))return P('请先处理草稿保存冲突。')
   if(r.archived&&!await manage('restore',{thread:r.thread}))return P('请先保存草稿，再恢复原对话。')
   save()
   delete desk.current.batchReturn
   a.target(r.thread,r.id,item,record)
   await choose(p.id,r.thread)
 }
 async function batch(page){
   save()
   desk.current.batchReturn=p.id
   if(!await go(page)){delete desk.current.batchReturn;P('完整视图未打开，请先核对工程。')}
 }
 async function follow(t){
   if(!Number.isInteger(await savedVersion()))return P('请先处理草稿保存冲突。')
   save()
   const next=await run('agendaOpen',{id:t.id,version:t.version,reply:false})
   if(!next||next.p.id!==t.project){
     P('工程版本或待办已变化，未继续处理。请刷新待办。')
     return
   }
   close()
   if(t.target.dialog)open(t.target.dialog,{tab:t.target.tab,lot:t.target.lot,ticket:t.target.ticket})
   const id=t.target.parked?'held-'+t.target.parked:t.target.conflict?'pin-review-'+t.target.conflict:null
   if(id)requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'center'}))
 }
 const hit=(...texts)=>texts.join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
 const decisions=['attention','all'].includes(filter)?agenda.rows.filter(t=>
    (filter==='all'||t.level!=='later')&&hit(t.name,t.board,t.rev,t.title,t.detail,t.label)&&
    !(t.project===p.id&&t.target.work?.request&&!t.target.work.job&&value?.list.some(v=>v.id===t.target.work.request))):[]
 const running=['active','all'].includes(filter)?p.tasks.filter(t=>['running','cancelling'].includes(t.state)&&hit(t.goal,t.worker)):[]
 return <dialog ref={modal} className="deskDialog waDialog waQueue" aria-label="待处理" onCancel={e=>{e.preventDefault();save();close()}}>
   <div><HeaderRow title="待处理" close={()=>{save();close()}}/>
    <div className="waForm">
      <div className="waFilters" role="group" aria-label="待办状态">{Object.entries(category).map(([k,name])=>
        <button key={k} aria-pressed={k===filter} onClick={()=>{if(k!==filter){clear();F(k)}}}>{name}
          {k==='active'&&value?.counts.active>0&&<span aria-hidden="true"> ({value.counts.active})</span>}</button>)}
        <span className="dGrow"/><Icon icon={RefreshCw} label="刷新待办" onClick={()=>{refreshAgenda();R(n=>n+1)}}/>
      </div>
      <input type="search" aria-label="搜索委托" placeholder="搜索原话、对话标题、执行者或任务编号" value={search} onChange={e=>{clear();S(e.target.value)}}/>
      <div className="bpBatch">
        <button className="dLink" onClick={()=>batch('tasks')}>批量分派</button>
        <button className="dLink" onClick={()=>batch('decisions')}>跨项目审批与会审</button>
        <button className="dLink" onClick={()=>{save();pop('settings')}}>连接与资料</button>
      </div>
      {problem&&<div role="alert" className="dCaution">{problem}</div>}
      <div className="dRow"><b>{p.name}</b><small>{p.slot||p.board} · {p.variant} · Rev.{p.rev} · {short(p.id)}</small>
        <span className="dGrow"/><small>{value?'委托 '+value.counts[filter]+' 条':'正在读取…'}</small></div>
      {running.map(t=><button className="dLink" key={t.id} onClick={()=>{save();close();open('task',{id:t.id})}}>{t.worker} · {t.goal} · 运行中</button>)}
      {value&&!value.list.length&&!running.length&&<p>{filter!=='all'||search?'当前筛选下没有委托。':'还没有委托。在输入框选择处理方式，再点“委托”。'}</p>}
      {value?.list.map(r=><div key={r.id} className="waQueueRow" data-queue={r.id}>
        <div className="dRow"><small>{r.title}　·　{stamp(r.at)}</small><span className="dGrow"/>{r.archived===1&&<small>已归档</small>}</div>
        <b>{r.original}</b>{r.successor&&<small>已接续 · 原委托保留历史</small>}
        {r.comparison?<small>仅位移预览，保留在本对话</small>:r.shared?<small>仅带回到本机，打开原句查看</small>:r.joint?<Progress group={r.joint} items={r.tasks}/>:r.dialog?<DialogQueue r={r} locate={locate}/>:r.pinReview?<PinQueueRow r={r} locate={locate} onChange={()=>R(n=>n+1)}/>:
          r.estimateWarning?<p className="dCaution">历史计划已拦截 · {r.estimateWarning}</p>:
          <QueueTasks {...{r,filter,locate,interrupt}} busy={busy||a.busy} peek={q=>showQuote({...q,seq:p.seq,project:p.id})}/>}
        {!r.dialog&&<button className="dLink" onClick={()=>locate(r,r.archived?r.tasks.find(v=>v.state!=='verified')?.id:null)}>{r.archived?'恢复对话并查看委托':'进入原委托'} <ArrowRight size={15}/></button>}
      </div>)}
      {(offset>0||value?.more)&&<div className="dActions">
        <button className="dLink" disabled={!offset} onClick={()=>O(n=>Math.max(0,n-30))}>上一页</button>
        <button className="dLink" disabled={!value?.more} onClick={()=>O(n=>n+30)}>下一页</button>
      </div>}
      {decisions.length>0&&<section className="bpApprovals" aria-label="跨项目待办">
        <h4>工程待办 · 所有项目</h4>
        {decisions.map(t=><button key={t.id} data-agenda={t.id} disabled={!!busy} onClick={()=>follow(t)}>
          <small>{t.name} · {t.board} / {t.rev} · {short(t.project)}</small>
          <b>{t.title}</b><span>{t.detail}　{t.action} →</span>
        </button>)}
      </section>}
      <ImportTemplate key={p.id+p.seq} close={close}/>
    </div>
   </div>
   {peek&&peek.seq===p.seq&&peek.project===p.id&&<QueueQuote request={peek} close={()=>showQuote(null)}/>}
 </dialog>
}
