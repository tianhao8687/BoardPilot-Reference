import {resolveEvidence} from './evidence.mjs'
import {sideView,saveSide,previewSide,confirmSide,sideAction,chooseSentence,withdrawShare} from './side-dialog.mjs'
import {comparisonFor} from '../native/candidates.mjs'
import {shareView} from './shared.mjs'
import {questionStates} from './side-guard.mjs'
import {previewGroup,confirmGroup,preflightGroup,groupView,groupAction,suggestion} from './collaboration.mjs'
import {settle,certify} from './branch-guard.mjs'
import {ClaudeCliAdapter} from './claude-adapter.mjs'
import {receiver,activeReceiver,inheritSessions,identifySession,sessionReceipt,attached} from './sessions.mjs'
import {CodexAdapter,allows} from './adapter.mjs'
import {previewHandoff,confirmHandoff,markHistory,received,returnHandoff,ownerStatus} from './handoff.mjs'
import {pauseFollow,promoteAfter,followCommand} from './live-dialog.mjs'
import {connection,policy} from './connection.mjs'
import {callTool,toolNames} from './read-tools.mjs'
import {verifySelection,queryOrigin} from './selection-policy.mjs'
import {previewSelection,attachmentRecord,resolveSelection} from './attachments.mjs'
import {dialogKey,dialogStatus,startDialog,authorizedDialog,finishDialog} from './dialog.mjs'
import {review,livePhase} from '../../core/findings.mjs'
import {readSource} from '../references.mjs'
import {previewPin,startPin,reviewRecord,assertReviewSource,localPinEngine} from './pin-review.mjs'
import{busInputs,stageInputs,commitInputs}from'./materials.mjs'
import {attachmentLinks,currentCodex,currentAgent,identities,canSeeJob,publicAttempt,localOnly,identityNote,visibleEvent} from './account-view.mjs'
import {summary,briefReport,confirmedPins}from'./report.mjs'
import{portableExport,describePortable,mapPortable,availability}from'./portable.mjs'
import{deriveRequest,fromEstimate}from'./revise.mjs'
import{BuddyGateway,BuddyRun,buddyFields,prepareBuddy,reviewDatasheet}from'./workbuddy.mjs'
import {answerFacts,selectQuestion,answerCheck,answerPointer}from'./question.mjs'
import {PermissionProbe,probeText}from'./permission-probe.mjs'
import {localModels,isPlanner,includePlanners,plannerInput,plannerEngine,validatePlanner}from'./planners.mjs'
import {attach}from'./bind.mjs'
import {command,scopedRead,logRefusal}from'./permissions.mjs'
import {check,clean,trace}from'../../core/sources.mjs'
import {planWarning,literalTrial}from'../estimates.mjs'
import {requirements,estimateIntent}from'../../core/request.mjs'
import {id,now}from'../store.mjs'
import {readThreads,assertThreadRefs,threadStamp,trialEstimate}from'../threads.mjs'
import {extractFacts,verifyPins,snapshot,inputKey,jsonHash,inspectPins}from'./facts.mjs'
import {install,successor,unique,acyclic,event,publicError,body,findItem,findReq,findAttempt,storeItem,storeAttempt}from'./ledger.mjs'
import {probeCodex,probeQuery,CodexRun,verifyCodexAccount}from'./codex-run.mjs'

const closedScope=r=>!r.plan.constraints.length||!!r.nativeOrder||
   (r.workflow?.mode==='preview-only'&&r.plan.preview&&r.plan.constraints.every(c=>c.key==='preview')&&r.plan.requirements.every(t=>['signal','datasheet','procurement'].includes(t.role)))
function refreshAvailability(t,req,services,buddy){
 if(t.provider==='workbuddy')prepareBuddy(t,req.scope,buddy)
 if(req.workflow&&t.provider==='codex'&&t.state!=='blocked'){
    const service=availability(services,'codex',req.scope.channel)
    if(service.status!=='ready'){t.state='blocked';t.reason=service.note}
 }
}
const terminal=new Set(['failed','returned','interrupted','cancelled','rejected','superseded'])
const netScope=(p,d={})=>{
 const nets=d.nets??[]
 check(Array.isArray(nets)&&nets.length<=10&&nets.every(n=>typeof n==='string'&&p.pcb.some(r=>r.name===n)),'SCOPE_DENIED · 不能查询本工程外的网络')
 const controller=d.controller?clean(d.controller,'控制器',40):''
 check(!controller||/^I2C\d{0,2}$/.test(controller),'未确认 I2C 控制器')
 return {nets:[...new Set(nets)],controller,...buddyFields(d)}
}
function available(db,buddy){
 const items=db.data.providers.list().map(body)
 return [...items.filter(i=>!i.provider.startsWith("workbuddy-")).map(({account,seal,...v})=>{
   if(v.provider==='codex'&&v.status==='ready'&&currentCodex(db)!==account)return {provider:'codex',status:'unchecked',at:v.at,note:'上次检测已过期，请重新检测账号。'}
   return v
 }),...buddy.list()]
}
const approveNote={
 separate:'请分开列出 SDA 与 SCL，分别给出对应固件行号和构建限制。不要改变任务范围。',
 caution:'请把网络名标注和已证明的电气事实分开，未知信息请明确列出。不要使用工具。'
}
function localResult(db,p,req,item){
 if(item.role==='question')return {state:'checking',result:answerCheck(db,p,req),note:'仅按当前材料列事实，未调用对话模型。'}
 const r=req.plan
 if(item.role==='procurement'){
   const s=r.supply
   const missing=s?.rows.some(g=>g.rows.some(x=>x.demand&&(x.stock==null||x.cost==null||x.expired)))
   const state=!s?.total||s.error?'blocked':missing?'checking':'verified'
   return {state,result:s,note:s?.error||(missing?'部分报价过期、受限或缺数据，请补证后再核对。':'已按物料行与数量复算，仅用于本版的独立估算。')}
 }
 if(item.role==='signal'){
   const result=inspectPins(p,req.scope,req.plan)
   if(req.pinReview)check(result.checks.length===1&&result.checks[0].state!=='unknown','VERIFY_FAILED · 本轮原件不再唯一对应')
   return {state:result.missing.length?'blocked':req.pinReview?'verified':'checking',result,note:result.missing.join('、')||result.scope}
 }
 if(item.role==='layout'||item.role==='silk'){
   const valid=r.move&&!r.move.error&&!r.move.overlaps?.length
   return {state:valid?'checking':'blocked',result:item.role==='layout'?r.move:r.move?.silk,note:r.move?.error||(valid?'只读几何建议，尚未改板。':'请核对物理冲突与开孔依据。')}
 }
 if(item.role==='bench')return {state:'checking',result:{samples:p.samples.length,logs:p.logs.length},note:'请从样机工具核实实装、测量条件与复测记录。'}
 if(item.role==='plan')return {state:'checking',result:{requirements:p.reqs},note:'已有需求草案，请核对预算与缺项。'}
 return {state:'blocked',note:'MISSING_INPUT · 需要工程师补充资料。'}
}
function initialize(db,p,request,row,buddy){
    const {plan,scope,id:rid}=request
    const data={...row,id:id(),request:rid,project:p.id,epoch:0,input:inputKey(p,row.role,scope,plan),budget:1,provider:row.provider}
    if(row.role==='question'&&['local','codex'].includes(row.provider)){
       const f=answerFacts(db,p,request)
       if(f.missing.length){data.state='blocked';data.reason=f.missing.join('、')}
       else if(row.provider==='codex')data.context=f.context
    }
    else if(row.provider==='local'&&row.role==='signal'){
       const f=extractFacts(p,scope,plan)
       if(f.missing.length){data.state='blocked';data.reason='MISSING_INPUT · '+f.missing.join('、')}
    }
    else if(row.provider==='workbuddy')prepareBuddy(data,scope,buddy)
    else if(row.provider==='codex'){
       if(row.role==='signal'){
          const f=extractFacts(p,scope,plan)
          if(!f.missing.length)data.context=f.context
          if(f.missing.length){data.state='blocked';data.reason='MISSING_INPUT · '+f.missing.join('、')}
       }else {data.state='blocked';data.reason='UNSUPPORTED_PROVIDER · 当前只提供受控的引脚静态核对。'}
    }
    else if(row.provider==='human'){data.state='blocked';data.reason='需要人工提供可追溯材料'}
    return data
}
function prepare(db,p,d,buddy) {
 const group=readThreads(db,p,{thread:d.thread})
 const t=group.thread
 check(t.id===d.thread&&Number.isInteger(d.version)&&t.version===d.version,'STALE_BASE · 草稿已改变，未创建委托')
 const text=t.ui.draft.trim()
 check(text.length>0&&text.length<=2500,'请填写 1 至 2500 字的委托')
 assertThreadRefs(db,p,t.ui.refs,t.id)
 check(!t.ui.refs.some(r=>r.type==='quote'||r.type==='silk'),'SCOPE_DENIED · 报价和丝印摘录仅供提问。请从原核算确认数量再准备计划。')
 check(!t.ui.refs.some(r=>r.type==='pin'),'SCOPE_DENIED · 请从精确焊盘引用点“请复核”，仅授权这一脚。检查整条总线前需另行选择范围。')
 const scope=netScope(p,d.scope)
 const plan=requirements(p,text,t.ui.refs,t.ui.target)
 const intent=estimateIntent(text,t.ui.refs)
 if(plan.requirements.some(t=>t.role==='procurement')&&(!literalTrial(text,intent)||intent?.amounts.length&&!intent.mentions.length&&!intent.cited.length))
   throw Error('AMBIGUOUS_TARGET · 请在报价旁明确输入总数再生成本机计划。')
 if(intent?.invalid||intent?.pieces||intent?.amounts.some(a=>a.operation!=='total')||
   /每批数量须|请先在原对话|数量的单位|换算后超出/.test(plan.supply?.error||''))
   throw Error('AMBIGUOUS_TARGET · 请在对话中先核对增减量与单位，再按确认的总批量生成计划。')
 if(!plan.requirements.length)throw Error('MISSING_INPUT · 暂时不能确定目标，请指定查料、引脚、布局或手册。')
 if(d.provider&&d.provider!=='auto'){
    check(['codex','local','workbuddy','human'].includes(d.provider),'UNSUPPORTED_PROVIDER · 未接入该执行者')
    for(const row of plan.requirements){
      if(['signal','question','review'].includes(row.role)){
        if(row.provider==='codex'||row.provider==='workbuddy')check(row.provider===d.provider,'AMBIGUOUS_TARGET · 点名执行者与选项不一致')
        row.provider=d.provider
      }
    }
 }
 includePlanners(plan,d.planners)
 acyclic(plan.requirements)
 const base=snapshot(p),rid=id(),at=now()
 const request={id:rid,project:p.id,thread:t.id,plan,scope,baseline:base,at,refs:t.ui.refs,seq:p.seq,selected:t.ui.target}
 if(plan.requirements.some(v=>v.role==='question'))request.question=selectQuestion(db,p,request)
 db.data.requests.create(rid,p.id,t.id,base.id,at,request)
 for(const row of plan.requirements){
    const data=initialize(db,p,request,row,buddy)
    storeItem(db,data)
 }
 event(db,p.id,rid,null,'request.created',{baseline:base.id,count:plan.requirements.length,preview:plan.preview,thread:t.id})
 const updated=db.data.threads.finishPlan(at,text.slice(0,28),t.id,d.version)
 check(updated.changes===1,'STALE_BASE · 提交时草稿发生变化')
 return {request:rid,version:d.version+1}
}
const stateKey=(db,p,q,r)=>{
  if(r.dialog)return dialogKey(p,r)
  try{
     if(['signal','layout','silk','question','review','bench'].includes(q.role)&&db.option('desktop-drift:'+p.id,null))return null
     if(r.pinReview&&r.refs[0]?.pointer?.stamp!==threadStamp(p))return null
     if(q.role==='question')assertThreadRefs(db,p,r.refs)
     if(['layout','silk'].includes(q.role)&&r.baseline.id!==snapshot(p).id)return null
     return inputKey(p,q.role,r.scope,r.plan)
  }catch{return null}
}
export class Work{
 constructor(db,desktop,opts={}){
   this.db=db;this.desktop=desktop;this.closed=false
   check(!opts.factory||process.env.BOARDPILOT_OFFLINE==='1','SCOPE_DENIED · 仅隔离测试进程允许注入适配器。')
   this.adapters=new Map([['codex',new CodexAdapter(this)]])
   this.adapters.set('claude',new ClaudeCliAdapter(this))
   this.sideEnabled=process.env.BOARDPILOT_OFFLINE!=='1'&&process.env.BOARDPILOT_SIDE==='preview'
   this.groupEnabled=process.env.BOARDPILOT_OFFLINE!=='1'&&process.env.BOARDPILOT_COLLABORATION==='preview'
   this.handoffEnabled=process.env.BOARDPILOT_OFFLINE!=='1'&&process.env.BOARDPILOT_HANDOFF==='preview'
   this.routeFor=(project,thread)=>activeReceiver(db,project,thread)
   this.pinOffline=process.env.BOARDPILOT_OFFLINE==='1'&&!opts.factory
   this.dialogCapabilities={resume:process.env.BOARDPILOT_CODEX_RESUME==='preview',
     steer:process.env.BOARDPILOT_CODEX_STEER==='preview',questions:process.env.BOARDPILOT_CODEX_QUESTIONS==='preview',
     history:process.env.BOARDPILOT_CODEX_HISTORY==='preview'}
   this.settings=()=>opts.factory?{allowed:true,enabled:opts.dialog===true,canProbe:false,resume:false}:policy(db)
   this.measureTools=names=>probeQuery(db,names)
   this.measureText=()=>probeCodex(db)
   this.applyPolicy()
   this.executors=new Map();this.concurrency=2;this.factory=opts.factory||((j,c)=>new CodexRun(db,j,c))
   install(db)
   this.buddy=opts.buddy||new BuddyGateway(process.env.BOARDPILOT_OFFLINE==='1'?'':process.env.BOARDPILOT_WB_GATEWAY)
   this.permission=new PermissionProbe(db)
   // Last session's identity is historical. A new host process must be probed before use.
   db.data.providers.clearRemote()
   db.transaction(()=>{
     inheritSessions(db)
     for(const row of db.data.attempts.interrupted()){
       const j=body(row)
       j.accept=false
       if(j.dialog){pauseFollow(j);delete j.live}
       if(j.review||j.dialog)this.retire(j)
       j.state=((j.review||j.dialog)&&j.state==='queued'||j.branch&&j.state==='paused')?'cancelled':j.state==='queued'?'paused':'unknown'
       if(j.state==='cancelled')j.ended=now()
       returnHandoff(db,j)
       j.reason=j.state==='cancelled'?'重启时尚未发送，队列已取消。':'重启后待对账，不自动重发'
       storeAttempt(db,j)
       const t=findItem(db,j.project,j.requirement)
       if(t.epoch===j.epoch)storeItem(db,{...t,state:'blocked',reason:j.reason})
       event(db,j.project,j.request,j.id,'restart.review',{state:j.state})
     }
   })
 }
 adapter(provider='codex'){
   return check(this.adapters.get(provider),'SCOPE_DENIED · 该连接未登记。')
 }
 capabilities(provider='codex'){
   return this.adapter(provider).capabilities(this.diagnosis(provider))
 }
 dialogStatus(p,thread,target=this.routeFor(p,thread)){
   const diagnosis=this.diagnosis(target.provider),caps=this.adapter(target.provider).capabilities(diagnosis)
   const status=dialogStatus(this.db,p,thread,diagnosis.enabled,caps,target)
   return {...diagnosis,...status,connectionState:diagnosis.status,tools:!!caps.tools,reason:diagnosis.ready&&!caps.start?'此连接仅可查看原记录，不能发送。':diagnosis.reason||status.reason}
 }
 applyPolicy(){
   const settings=this.settings()
   this.dialogEnabled=settings.enabled
   this.dialogCapabilities.resume=settings.resume
   return settings
 }
 enabled(provider){return this.diagnosis(provider).enabled}
 diagnosis(provider='codex'){
   if(provider!=='codex')return this.adapter(provider).diagnosis()
   return connection(this.db,this.applyPolicy(),this.toolCheck)
 }
 get toolsEnabled(){return this.diagnosis().tools}
 async confirmTools(names,provider='codex'){
   if(provider!=='codex')return this.adapter(provider).confirmTools(names)
   const before=this.diagnosis(),account=currentCodex(this.db)
   check(before.tools,'SCOPE_DENIED · '+before.queryReason)
   // For a dynamic-only host the initial capability probe is short-lived.
   // The exact subset is independently attested on the actual empty thread
   // before turn/start. Do not start another host during every checkbox edit.
   if(before.dynamic){
     check(names.every(n=>before.inventory.includes(n)),'SCOPE_DENIED · 已核实的工具清单不含此项。')
     return
   }
   const probe=await this.adapter().probe(names)
   check(!this.closed&&account===currentCodex(this.db),'AUTH_REQUIRED · 账号已变化。')
   const next=connection(this.db,this.settings(),probe)
   if(!next.tools)this.toolCheck=probe
   check(next.tools&&names.every(n=>next.inventory.includes(n)),'SCOPE_DENIED · '+next.queryReason)
 }
 close(){
   this.closed=true;this.permission.close();this.buddy.close()
   for(const {engine,timer,adapter}of this.executors.values()){clearTimeout(timer);if(adapter)adapter.close(engine);else engine.close()}
   this.executors.clear()
 }
 async handle(key,seq,d){
   const db=this.db
   check(d?.v===1,'不支持的委托协议')
   const p=db.read(key)
   try{
     command(db,key,d)
     return await this.dispatch(p,seq,d)
   }catch(e){
     if(!this.closed)logRefusal(db,p,d,e)
     throw e
   }
 }
 async dispatch(p,seq,d){
   const db=this.db,key=p.id
   this.applyPolicy()
   if(d.op==='connectClaude'){
     check(p.seq===seq&&d.consent===true&&db.option('current')===p.id,'SCOPE_DENIED · 只可为当前工程检查连接。')
     const adapter=this.adapter('claude')
     return {connection:await adapter.probe()}
   }
   if(d.op==='connectCodex'){
     check(p.seq===seq&&d.consent===true&&typeof d.enable==='boolean','STALE_BASE · 请先确认启用范围。')
     check(!d.enable||this.settings().allowed,'SCOPE_DENIED · 当前策略禁止外发。')
     this.probing=null;this.toolCheck=null
     db.set('codex.text.enabled',d.enable)
     db.data.providers.clearCodex()
     db.audit(key,'codex-preference',d.enable?'允许用户主动发送文字。未发送任何消息。':'已关闭本机对话连接。')
     if(!this.applyPolicy().enabled)return {enabled:false}
     const token=this.probing=id()
     const r=await this.adapter().probe()
     check(!this.closed&&this.probing===token&&this.applyPolicy().enabled,'STALE_ATTEMPT · 连接状态已改变。')
     db.data.providers.save(r)
     return {connection:this.diagnosis()}
   }
   if(d.op==='probeTools'){
     const state=this.diagnosis(),account=currentCodex(db)
     check(p.seq===seq&&state.ready&&state.canProbe,'SCOPE_DENIED · 查板检测未开放。')
     const token=this.probing=id()
     this.toolCheck=null
     const info=await this.adapter().probe(undefined,true)
     check(!this.closed&&this.probing===token&&account===currentCodex(db),'AUTH_REQUIRED · 连接状态已改变。')
     this.toolCheck=info
     return {connection:this.diagnosis()}
   }
   if(['exportWorkflow','describeWorkflow','mapWorkflow'].includes(d.op)){
      check(p.seq===seq,'STALE_BASE · 请先刷新当前项目')
      if(d.op==='exportWorkflow')return portableExport(db,p,d,stateKey)
      if(d.op==='describeWorkflow')return describePortable(p,d)
      return this.workflow(p,d,false)
   }
   if(d.op==='wbAuth'){
     check(p.seq===seq,'STALE_BASE · 请先刷新当前项目')
     const response=await this.buddy.auth(d)
     if(d.step==='revoke'){
        for(const {engine} of this.executors.values())if(engine instanceof BuddyRun&&engine.j.context.channel===d.channel)await engine.interrupt().catch(()=>{})
     }
     return response
   }
   if(d.op==='wbDecision'){
     const j=findAttempt(db,p.id,d.attempt),t=findItem(db,p.id,d.item)
     const engine=this.executors.get(j.id)?.engine
     check(p.seq===seq&&j.provider==='workbuddy'&&j.accept&&j.state==='running'&&j.epoch===d.epoch&&t.epoch===d.epoch&&j.requirement===t.id&&engine instanceof BuddyRun&&this.granted(j)&&t.input===stateKey(db,p,t,findReq(db,p.id,t.request)),'STALE_ATTEMPT · 此轮已不再接纳确认')
     await engine.decide(d)
     if(!this.closed)event(db,p.id,t.request,j.id,'workbuddy.confirmed',{action:d.action,epoch:d.epoch})
     return {handled:true}
   }
   if(d.op==='lockCodex'){
     const current=currentCodex(db)
     check(d.confirm===true&&current&&current.slice(0,9)===d.alias&&p.seq===seq,'STALE_BASE · 账号或当前项目已变化，请刷新')
     this.probing=null;this.toolCheck=null
     for(const {engine} of this.executors.values()){
       if(!engine.job?.dialog||engine.job.account!==current)continue
       const j=findAttempt(db,engine.job.project,engine.job.id)
       if(!['running','sending'].includes(j.state))continue
       j.accept=false;j.state='stopping';pauseFollow(j);delete j.live
       db.transaction(()=>{this.retire(j);storeAttempt(db,j)})
       if(allows(this.capabilities(j.provider),j,'interrupt')){
         Promise.resolve().then(()=>this.adapter(j.provider).interrupt(engine,j)).catch(()=>{})
       }else{
         this.finish(j,'unknown','','本机已停止接纳，连接不支持中断。')
         this.adapter(j.provider).close(engine)
       }
     }
     db.data.providers.clearCodex()
     this.permission.pending?.complete('decline')
     db.audit(p.id,'provider-lock','隐藏本机 Codex 记录。未操作外部账号或原生客户端。')
     return {locked:true}
   }
   if(['sideView','previewShare','previewSide','evidenceRecord'].includes(d.op)){
     check(p.seq===seq,'STALE_BASE · 原件有变化，请重新确认。')
     if(d.op==='sideView')return sideView(this,p,d)
     if(d.op==='previewShare')return chooseSentence(this,p,d)
     if(d.op==='previewSide')return previewSide(this,p,d)
     return resolveEvidence(db,p,d)
   }
   if(d.op==='previewGroup'||d.op==='confirmGroup'){
     check(p.seq===seq,'STALE_BASE · 工程已变化，请重新分工。')
     if(d.op==='previewGroup')return previewGroup(this,p,d)
     const prior=db.data.commands.record(d.requestId)
     if(prior)check(prior.project===key&&body(prior).thread===d.thread&&body(prior).jobs?.every(j=>
       canSeeJob(findAttempt(db,key,j.attempt),identities(db))),identityNote)
     else await preflightGroup(this,p,d)
   }
   if(d.op==='previewHandoff'){
     check(p.seq===seq,'STALE_BASE · 工程已变化，请重新预览。')
     return previewHandoff(this,p,d)
   }
   if(d.op==='previewDialog'||d.op==='dialogRecord'){
     check(p.seq===seq,'STALE_BASE · 版本有变化，请刷新。')
     if(d.op==='dialogRecord')return attachmentRecord(db,p,d)
     const status=this.dialogStatus(p,d.thread,d.provider?receiver(d.provider):this.routeFor(p,d.thread))
     check(!d.provider||d.provider===status.provider,'SCOPE_DENIED · 无此接收者。')
     check(d.tools?status.capabilities.tools:status.capabilities.attach,'SCOPE_DENIED · 当前连接不允许此资料范围。')
     const {refs,...preview}=previewSelection(db,p,d,status)
     if(d.tools){
       check(d.tools===true&&status.tools,'SCOPE_DENIED · 独立工具未启用。可改为附选中资料。')
       preview.tools=toolNames(refs,d.selection)
       await this.confirmTools(preview.tools,status.provider)
     }
     return preview
   }
   if(d.op==='dialogReceipt'){
     const memo=typeof d.command==='string'&&db.data.commands.record(d.command)
     if(!memo||memo.project!==key)return {pending:true}
     const r=body(memo)
     if(r.group&&r.jobs){
       check(!r.retiredOnRestore&&r.thread===d.thread&&r.jobs.every(x=>{
         const j=findAttempt(db,key,x.attempt)
         return j.branch?.group===r.group&&j.dialog.command===d.command&&canSeeJob(j,identities(db))
       }),identityNote)
       return {...r,replay:true}
     }
     check(r.attempt&&!r.retiredOnRestore&&r.thread===d.thread,'SCOPE_DENIED · 原消息不匹配。')
     const j=findAttempt(db,key,r.attempt)
     check(!j.side&&(j.dialog?.command===d.command||r.entry&&j.followUps?.some(f=>f.id===r.entry&&f.command===d.command))&&canSeeJob(j,identities(db),this.buddy),identityNote)
     return {...r,replay:true}
   }
   if(d.op==='previewPin'||d.op==='pinRecord'){
     check(p.seq===seq,'STALE_BASE · 请刷新工程，核对原件。')
     return d.op==='pinRecord'?reviewRecord(db,p,d):previewPin(db,p,d,this.pinOffline)
   }
   if(d.op==='permissions')return {probe:this.permission.latest(key),text:probeText}
   if(d.op==='attach')return attach(this,p,seq,d)
   if(d.op==='history'){
      const a=findAttempt(db,key,d.attempt)
      const identity=identities(db)
      check(canSeeJob(a,identity,this.buddy),identityNote)
      if(a.dialog){
        const records=db.data.events.attemptHistory(key,a.id).map(v=>({...v,body:body(v)}))
        const adapter=this.adapter(a.provider)
        return {attempt:publicAttempt(a,identity,this.buddy),events:records,
          trace:adapter.events(a,records),receipt:sessionReceipt(db,a),message:null}
      }
      if(a.provider==='codex'){
        const valid=await verifyCodexAccount(db,identity.codex)
        check(!this.closed,'连接中止')
        if(!valid&&identity.codex===currentCodex(db))db.data.providers.clearCodex()
        check(valid&&identity.codex===currentCodex(db),identityNote)
      }
      const records=db.data.events.attemptHistory(key,a.id).map(v=>({...v,body:body(v)}))
      return {attempt:publicAttempt(a,identity,this.buddy),events:records,message:a.state==='returned'&&a.message?{...a.message,text:a.raw}:null}
   }
   if(d.op==='transfer'){
      const t=findItem(db,key,d.item)
      return {document:check(t.transfers?.find(v=>v.id===d.transfer),'SCOPE_DENIED · 找不到本项交接')}
   }
   if(d.op==='inbox')return this.inbox(p,d)
   if(d.op==='list')return this.list(p,d)
   if(d.op==='report'){
     const req=findReq(db,key,d.request)
     check(!req.side&&!req.branch&&!req.shared&&!req.group&&!req.comparison&&req.thread===d.thread,'SCOPE_DENIED · 对账表仅限所在对话')
     check(p.seq===seq&&!this.desktop?.summary(p.id)?.drift,'STALE_BASE · 请先刷新当前工程')
     const r=this.list(p,{thread:d.thread,anchor:req.id,limit:1}).list.find(t=>t.id===req.id)
     return briefReport(db,p,r)
   }
   if(d.op==='inputs'){
      check(p.seq===seq,'STALE_BASE · 工程已变化，请重新选择')
      return {...busInputs(p),planners:localModels(),providers:available(db,this.buddy)}
   }
   if(d.op==='reviewInputs'||d.op==='reviewQuestion'){
      check(p.seq===seq,'STALE_BASE · 工程已变化，请重新选择')
      const {review,ticket}=stageInputs(db,p,d)
      return {review,ticket}
   }
   if(d.op==='probe'){
     check(p.seq===seq,'STALE_BASE · 请确认工程')
     const probing=id()
     this.probing=probing;this.toolCheck=null
     db.data.providers.clearCodex()
     const [r]=await Promise.all([process.env.BOARDPILOT_OFFLINE==='1'?{provider:'codex',at:now(),status:'offline',note:'OFFLINE · 本机模式关闭对外连接'}:probeCodex(db),this.buddy.probe('local'),this.buddy.probe('cloud')])
     check(!this.closed,'连接中止')
     check(this.probing===probing,'STALE_ATTEMPT · 连接状态已经更新，请刷新')
     const records=[r]
     for(const v of records)db.data.providers.save(v)
     db.audit(key,'provider-probe',available(db,this.buddy).map(i=>i.provider+' '+i.status).join(' · '))
     return {providers:available(db,this.buddy)}
   }
   if(d.op==='source')return this.source(p,d)
   if(d.op==='plan'&&!db.data.threads.find(d.thread,key))throw Error('SCOPE_DENIED · 请先打开本项目对话')
   if(d.op==='confirmHandoff'){
     const memo=db.data.commands.record(d.requestId)
     if(memo)check(memo.project===key&&body(memo).attempt&&canSeeJob(findAttempt(db,key,body(memo).attempt),identities(db),this.buddy),identityNote)
   }
   if(d.op==='sendDialog'){
     const route=this.routeFor(p,d.thread)
     check(d.provider===route.provider&&this.adapters.has(route.provider),'SCOPE_DENIED · 接收者不匹配。')
     const memo=db.data.commands.record(d.requestId)
     if(memo?.project===key&&body(memo).attempt){
        const prior=findAttempt(db,key,body(memo).attempt)
        check(prior.dialog&&canSeeJob(prior,identities(db),this.buddy)&&
          (!prior.dialog.target||jsonHash(prior.dialog.target)===jsonHash(route)),identityNote)
     }
   }
   if(d.op==='sendDialog'&&d.tools&&!db.data.commands.record(d.requestId)){
     check(p.seq===seq&&d.tools===true,'STALE_BASE · 请重新核对。')
     const {refs}=previewSelection(db,p,d,this.dialogStatus(p,d.thread))
     await this.confirmTools(toolNames(refs,d.selection),d.provider)
     await verifySelection(db,p,refs)
   }
   let action=null
   const result=unique(db,key,seq,d,cur=>{
     if(d.item)check(!findItem(db,key,d.item).native,'SCOPE_DENIED · 原生变更必须使用同一份审批单，不能转给模型或直接执行')
     if(d.op==='permissionProbe')return this.permission.open(cur,d)
     if(d.op==='permissionDecision')return this.permission.decide(key,d)
     if(d.op==='newWorkflow')return this.workflow(cur,d,true)
     if(d.op==='commitInputs'||d.op==='commitQuestion')return commitInputs(db,cur,d,(next,row,req)=>initialize(db,next,req,row,this.buddy),stateKey,deriveRequest)
     if(['followDialog','changeFollow','answerDialog'].includes(d.op))return followCommand(this,cur,d,fn=>{action=fn})
     if(d.op==='saveSide')return saveSide(this,cur,d)
     if(d.op==='shareSentence')return chooseSentence(this,cur,d,true)
     if(d.op==='withdrawShare')return withdrawShare(this,cur,d)
     if(d.op==='confirmSide')return confirmSide(this,cur,d)
     if(d.op==='sideAction')return sideAction(this,cur,d,fn=>{action=fn})
     if(d.op==='reviewEvidence')return resolveEvidence(db,cur,d,true)
     if(d.op==='confirmGroup')return confirmGroup(this,cur,d)
     if(d.op==='groupAction')return groupAction(this,cur,d,fn=>{action=fn})
     if(d.op==='markHistory')return markHistory(db,cur,d)
     if(d.op==='confirmHandoff'){
       const {entry,move}=confirmHandoff(this,cur,d)
       return startDialog(db,cur,entry,this.enabled(d.provider),false,this.capabilities(d.provider),null,receiver(d.provider),move)
     }
     if(d.op==='sendDialog')return startDialog(db,cur,d,this.enabled(d.provider),this.diagnosis(d.provider).tools,this.capabilities(d.provider),null,this.routeFor(cur,d.thread))
     if(d.op==='planTrial'){
       const turn=trialEstimate(db,cur,d)
       const result=fromEstimate(db,cur,{thread:d.thread,turn,confirm:true},(row,req)=>initialize(db,cur,req,row,this.buddy))
       return {...result,addedTurn:turn}
     }
     if(d.op==='continueEstimate')return fromEstimate(db,cur,d,(row,req)=>initialize(db,cur,req,row,this.buddy))
     if(d.op==='revise')return deriveRequest(db,cur,d,(row,req)=>initialize(db,cur,req,row,this.buddy),stateKey)
     if(d.op==='runPin')return startPin(db,cur,d,this.pinOffline,
       (row,req)=>initialize(db,cur,req,row,this.buddy),(input,approval)=>this.create(cur,input,approval))
     if(d.op==='plan')return prepare(db,cur,d,this.buddy)
     if(d.op==='start')return this.create(cur,d)
     return this.control(cur,d,fn=>{action=fn})
   })
   if(!result.replay&&!['continueEstimate','planTrial'].includes(d.op)){
     if(action)await action()
     this.pump()
   }
   return result
 }
 workflow(p,d,save){
   const db=this.db
   return mapPortable(db,p,d,{scope:netScope,services:available(db,this.buddy),init:(row,r)=>initialize(db,p,r,row,this.buddy)},save)
 }
 inbox(p,d){
   const db=this.db
   const offset=Number.isInteger(d.offset)&&d.offset>=0?d.offset:0
   const search=typeof d.search==='string'?d.search.trim().slice(0,80).toLowerCase():''
   const rows=db.data.requests.searchIndex(p.id)
   const counts={all:0,active:0,attention:0,closed:0,records:0,results:0,failed:0},services=available(db,this.buddy)
   const list=[],identity=identities(db),current=snapshot(p)
   let nextChange=null
   for(const r of rows){
      const v=findReq(db,p.id,r.id),later=successor(db,p.id,r.id)
      if(v.comparison){
        if(!search||[r.title,r.original,v.plan.source].some(x=>x?.toLowerCase().includes(search))){
          counts.all++;counts.records++
          if(['all','records','history',undefined].includes(d.filter))list.push({...r,comparison:true,group:'history',tasks:[]})
        }
        continue
      }
      if(v.shared){
        const {shared}=shareView(db,p,v)
        if(!search||[r.title,r.original,shared.text].some(x=>x?.toLowerCase().includes(search))){
          counts.all++;counts.records++
          if(['all','records','history',undefined].includes(d.filter))list.push({...r,shared:true,group:'history',tasks:[]})
        }
        continue
      }
      const issue=v.estimate&&planWarning(db,p,v,threadStamp(p))
      if(issue)r.estimateWarning=issue
      if(v.pinReview)r.pinReview=v.pinReview
      if(v.dialog)r.dialog=v.dialog
      const items=db.data.requirements.forRequest(r.id).map(body)
      const tasks=items.map(t=>{
        const row=db.data.attempts.byEpoch(t.id,t.epoch)
        const attempt=row?body(row):null
        const source=t.inherited?findAttempt(db,p.id,t.inherited.attempt):attempt
        const restricted=!!source&&!canSeeJob(source,identity,this.buddy)
        if(!attempt)refreshAvailability(t,v,services,this.buddy)
        if(t.input!==stateKey(db,p,t,v)||v.baseline.id!==current.id&&['layout','silk'].includes(t.role))t.state='stale'
        const {id,role,state,epoch,provider,title}=t
        const task={id,role,state,epoch,provider,title,phase:attempt?.state,attempt:attempt?.id,restricted}
        if(v.dialog&&!restricted){
          task.pending=attempt?.followUps?.filter(f=>['paused','uncertain','waiting'].includes(f.state)).length||0
          task.waitingForUser=this.executors.get(attempt?.id)?.engine?.questions?.visible().length||0
        }
        if(v.dialog&&!restricted&&attempt?.sources)task.links=attachmentLinks(attempt)
        if(v.pinReview&&attempt){
          task.finding=!restricted?attempt.finding:null
          task.rounds=db.data.attempts.forItem(id).map(row=>{
            const j=body(row)
            return {id:j.id,epoch:j.epoch,state:j.state,at:j.created}
          })
        }
        if(later)return task
        const result=review({...t,restricted,attempts:attempt?[attempt]:[]})
        for(const fact of result.stock){
          if(fact.validUntil&&(!nextChange||fact.validUntil<nextChange))nextChange=fact.validUntil
        }
        if(result.stock.some(f=>f.row)&&source&&!restricted){
          task.input=t.input
          task.attempt=source.id
        }
        return {...task,assessment:result,conflicts:result.conflicts}
      })
      if(v.group){
        const view=groupView(this,p,v)
        r.joint=view.group
        tasks.push(...view.items.map(({id,title,phase,provider,state,epoch,attempt,restricted})=>({id,title,phase,provider,state,epoch,attempt,restricted})))
      }
      if(search&&![r.title,r.original,r.id,...tasks.flatMap(a=>[a.provider,a.title,a.attempt,...(a.rounds||[]).map(j=>j.id),
        ...(a.assessment?.stock.flatMap(f=>[f.label,...(f.refs||[])])||[])])].some(x=>x?.toLowerCase().includes(search)))continue
      const view=!v.group&&summary(db,p,{...v,items:items.map((t,i)=>({...t,restricted:tasks[i].restricted})),successor:later})
      if(view?.verified)for(const t of tasks)if(['layout','silk'].includes(t.role))t.copy=true
      const active=tasks.some(q=>q.state==='active'||livePhase(q.phase))
      const complete=!v.group&&!issue&&!v.plan.unknown.length&&closedScope(v)&&tasks.length&&tasks.every(q=>q.state==='verified'&&!q.assessment?.open)
      const retired=v.group&&!active&&!tasks.some(t=>['unknown','failed','rejected'].includes(t.phase))||v.dialog&&!tasks.some(t=>t.pending)&&tasks.every(t=>['returned','interrupted','cancelled','superseded'].includes(t.phase))||v.pinReview&&tasks.every(t=>['cancelled','interrupted','superseded'].includes(t.phase))
      const group=active?'active':later||retired?'history':complete?'closed':'attention'
      if(group!=='history')counts[group]++
      counts.all++
      const tags=[]
      if(v.group||v.pinReview||tasks.some(t=>t.links?.length||t.pending))tags.push('records')
      if(tasks.some(t=>t.phase==='returned'&&!t.restricted&&t.state!=='stale'))tags.push('results')
      if(tasks.some(t=>t.state==='failed'||['rejected','failed','unknown'].includes(t.phase)))tags.push('failed')
      for(const tag of tags)counts[tag]++
      if(!Object.hasOwn(counts,d.filter)||d.filter==='all'||group===d.filter||tags.includes(d.filter))list.push({...r,tasks,group,successor:later})
   }
   if(d.filter==='attention')list.sort((a,b)=>priority(b)-priority(a))
   function priority(r){
     return r.tasks.some(t=>t.assessment?.open||['unknown','failed','rejected'].includes(t.phase))?2:
       r.tasks.some(t=>['blocked','stale','checking'].includes(t.state))?1:0
   }
   return {list:list.slice(offset,offset+30),more:offset+30<list.length,offset,counts,nextChange}
 }
 list(p,d){
   const db=this.db
   const limit=Number.isInteger(d.limit)?Math.max(1,Math.min(d.limit,300)):40
   const total=db.data.requests.countInThread(p.id,d.thread).n
   const requests=db.data.requests.inbox(p.id,d.thread,limit).map(body)
   if(d.anchor&&!requests.some(q=>q.id===d.anchor)){
      const req=findReq(db,p.id,d.anchor)
      check(req.thread===d.thread&&!req.branch&&!req.side,'SCOPE_DENIED · 请先回到该委托所在对话')
      requests.push(req)
   }
   const current=snapshot(p),services=available(db,this.buddy)
   const identity=identities(db),access=new Map()
   const hasAccess=attempt=>{
     if(!attempt)return true
     if(!access.has(attempt)){
       const j=body(db.data.attempts.byId(attempt))
       access.set(attempt,canSeeJob(j,identity,this.buddy))
     }
     return access.get(attempt)
   }
   const list=requests.map(req=>{
     if(req.comparison)return {...req,comparison:comparisonFor(db,p,req)||{unavailable:true},items:[],complete:false}
     if(req.shared)return shareView(db,p,req)
     if(req.group)return groupView(this,p,req)
     const rows=db.data.requirements.forRequest(req.id).map(body)
     const items=rows.map(t=>{
       const input=stateKey(db,p,t,req)
       const attempts=db.data.attempts.forItem(t.id).map(o=>{const raw=body(o),j=publicAttempt(raw,identity,this.buddy)
         if(raw.dialog){
           j.receipt=sessionReceipt(db,raw)
           if(j.restricted)j.receipt={state:raw.state,origin:j.receipt.origin,archived:j.receipt.archived}
           if(!j.restricted){
             if(raw.sources?.[0]?.ref.type==='silk')j.comparison=comparisonFor(db,p,req,[raw])
             if(this.groupEnabled)j.suggestion=suggestion(db,p,raw)
             const caps=this.capabilities(raw.provider)
             j.controls={interrupt:allows(caps,raw,'interrupt'),inspect:!!raw.remote&&allows(caps,raw,'inspect')&&!j.receipt.archived}
           }
         }
         access.set(j.id,!j.restricted);const engine=this.executors.get(j.id)?.engine;if(engine instanceof BuddyRun&&j.accept&&input===t.input)j.assist=engine.feedback()
         if(j.dialog&&!j.restricted&&j.accept&&j.state==='running'&&engine?.questions&&input===t.input)j.questions=engine.questions.visible()
         return j})
       if(!attempts.length)refreshAvailability(t,req,services,this.buddy)
       const kept=t.input===input
       const changed=req.baseline.id!==current.id
       const stale=!kept||changed&&['layout','silk'].includes(t.role)
       const hidden=t.inherited?!hasAccess(t.inherited.attempt):attempts[0]?.restricted&&attempts[0]?.provider===t.provider
       const view=hidden?{...t,restricted:true,result:localOnly(t),reason:identityNote}:t
       return {...view,digest:t.context?jsonHash(t.context):null,state:stale?'stale':t.state,reason:stale?'基线或相关资料已变化，请重新预览':view.reason,
         reused:!stale&&changed&&t.state==='verified',attempts}
     })
     const estimateWarning=req.estimate&&planWarning(db,p,req,threadStamp(p))
     const r={...req,estimateWarning,successor:successor(db,p.id,req.id),items,complete:!estimateWarning&&!req.plan.unknown.length&&items.length>0&&items.every(t=>t.state==='verified'&&!t.restricted&&
       !review(t).open)&&closedScope(req)}
     return {...r,summary:summary(db,p,r)}
   })
   questionStates(db,p,d.thread,list)
   for(const r of list){
     for(const run of r.shared?.replies||r.group?.evidence?.question?.runs||[]){
       const j=findAttempt(db,p.id,run.id),c=this.capabilities(j.provider)
       run.controls={interrupt:allows(c,j,'interrupt'),inspect:!!(j.remote&&allows(c,j,'inspect')&&!sessionReceipt(db,j).archived)}
     }
   }
   const events=db.data.events.since(p.id,d.thread,Number.isSafeInteger(d.lastSeq)?d.lastSeq:0).map(v=>visibleEvent(v,hasAccess(v.attempt)))
   const dialog=this.dialogStatus(p,d.thread)
   const connections=Object.fromEntries([...this.adapters.keys()].map(provider=>[provider,
     dialog.provider===provider?dialog:this.dialogStatus(p,d.thread,receiver(provider))]))
   const owner=ownerStatus(db,p,d.thread)
   return {list,total,dialog,connections,owner,delivering:db.data.requests.sideBusy(p.id,d.thread)?.state||null,sideEnabled:this.sideEnabled,groupEnabled:this.groupEnabled,groupBusy:db.data.requests.groupBusy(p.id,d.thread)?.parent||null,simulated:process.env.BOARDPILOT_OFFLINE==='1',handoffEnabled:this.handoffEnabled,testProfile:process.env.BOARDPILOT_CODEX_TEST==='6.3a-medium'&&process.env.BOARDPILOT_OFFLINE!=='1',more:total>list.length,events,lastSeq:events.at(-1)?.seq??d.lastSeq??0,providers:available(db,this.buddy),base:current.id}
 }
 create(p,d,approval){
   const db=this.db, t=findItem(db,p.id,d.item), req=findReq(db,p.id,t.request)
   check(!req.dialog,'SCOPE_DENIED · 普通对话不能转为工程任务。')
   if(req.pinReview){
     check(approval?.proof===req.pinReview.proof&&approval.epoch===t.epoch+1&&approval.readOnly&&
       approval.provider===t.provider&&approval.digest===d.digest,'SCOPE_DENIED · 需确认本轮精确复核。')
     assertReviewSource(db,p,req)
   }
   const issue=planWarning(db,p,req,threadStamp(p))
   check(!issue,issue)
   check(!t.inherited,'SCOPE_DENIED · 已沿用核验事实，原委托保留完整历史')
   check(t.state!=='stale'&&t.input===stateKey(db,p,t,req),'STALE_BASE · 请先重新核对输入')
   const last=body(db.data.attempts.latestForItem(t.id))
   if(d.epoch!=null)check(d.epoch===t.epoch,'STALE_ATTEMPT · 任务轮次已变化，请刷新')
   if(d.attempt!=null)check(last?.id===d.attempt,'STALE_ATTEMPT · 不是最新一轮')
   if(last)check(terminal.has(last.state),'CALL_UNKNOWN · 已有运行，先核对原任务')
   if(t.state==='blocked'&&!last&&t.provider==='local')throw Error(t.reason||'MISSING_INPUT · 需要补充资料')
   const buddy=t.provider==='workbuddy'?this.buddy.authorize(t,d):null
   check(isPlanner(t)||buddy||t.provider==='codex'||t.provider==='local','UNSUPPORTED_PROVIDER · 该要求需要人工处理')
   if(isPlanner(t)){
     check(d.consent===true,'SCOPE_DENIED · 需单独授权本轮本机拆分')
     check(localModels().some(v=>v.id===t.provider&&v.installed),'UNSUPPORTED_PROVIDER · 本机无此模型')
   }
   if(t.role==='signal'&&['local','codex'].includes(t.provider)){
     const f=extractFacts(p,req.scope,req.plan)
     check(!f.missing.length,'MISSING_INPUT · '+f.missing.join('、'))
     if(t.provider==='codex')check(jsonHash(t.context)===jsonHash(f.context),'SCOPE_DENIED · 待发片段与当前控制器不符')
   }
   const external=t.provider==='codex'
   let account=buddy?.account||null
   if(external){
     const connected=body(db.data.providers.profile('codex'))
     if(connected?.status==='forbidden')throw Error('SCOPE_DENIED · 当前账号缺少此项权限')
     if(connected?.status==='offline')throw Error('OFFLINE · 请先恢复宿主连接')
     if(connected?.status==='missing')throw Error('UNSUPPORTED_PROVIDER · 尚未安装 Codex')
     check(connected?.status==='ready'&&connected.account&&connected.account===currentCodex(db),'AUTH_REQUIRED · 请先检测 Codex 账号')
     check(d.consent===true&&t.context&&d.digest===jsonHash(t.context)&&d.alias===connected.alias,'SCOPE_DENIED · 请核对本轮账号与具体外发字段后再授权')
     if(t.role==='question'){
        const facts=answerFacts(db,p,req)
        check(!facts.missing.length&&jsonHash(facts.context)===d.digest,'MISSING_INPUT · 问题范围或引用已经变化')
     }else check(t.role==='signal'&&!extractFacts(p,req.scope,req.plan).missing.length,'MISSING_INPUT · 无法核对完整引脚')
     account=connected.account
   }
   check(t.epoch<t.budget,'轮次已用完。请单独增加授权预算。')
   if(d.resume)check(last?.remote&&!last.binding&&last.workspace&&last.turn&&last.account===account&&last.provider===t.provider&&last.input===t.input&&!t.transfers?.some(a=>a.prior===last.id),'STALE_ATTEMPT · 之前的线程不可接续')
   if(t.dependencies?.length){
     const items=db.data.requirements.forRequest(req.id).map(body)
     check(t.dependencies.every(key=>items.some(q=>q.key===key&&['checking','verified'].includes(q.state)&&stateKey(db,p,q,req)===q.input)),'MISSING_INPUT · 前置任务未通过检查。')
   }
   const job={id:id(),requirement:t.id,request:t.request,thread:req.thread,project:p.id,role:t.role,provider:t.provider,
     epoch:t.epoch+1,input:t.input,baseline:snapshot(p).id,account,accept:true,created:now(),state:d.pause?'paused':'queued',cost:null,
     context:t.context,contextHash:t.context&&jsonHash(t.context),workspace:d.resume?last.workspace:id(),
     remote:d.resume?last.remote:null,parentTurn:d.resume?last.turn:null,turn:null,timeout:150000}
   if(approval)job.review=approval
   if(buddy){
      if(d.resume)check(t.context.channel==='cloud'&&last.message?.stopReason==='end_turn'&&last.session===buddy.session&&last.state==='returned','STALE_ATTEMPT · 仅当前授权会话正常结束的云端轮次可追加')
      Object.assign(job,{session:buddy.session,lowRisk:t.context.channel==='local'&&d.lowRisk===true,timeout:230000,previous:d.resume?last.id:undefined})
   }
   if(isPlanner(t))job.plannerDigest=jsonHash(plannerInput(db,req,t,p))
   storeAttempt(db,job)
   storeItem(db,{...t,adopted:null,state:d.pause?'paused':'active',epoch:job.epoch,reason:null,result:null})
   db.data.queue.enqueue(job.id,job.state,now())
   db.data.grants.issue(id(),p.id,job.id,job.contextHash||job.input,new Date(Date.now()+300000).toISOString())
   event(db,p.id,t.request,job.id,'attempt.queued',{provider:t.provider,epoch:job.epoch,hash:job.input,budget:t.budget,paused:!!d.pause})
   return {attempt:job.id,request:t.request,epoch:job.epoch}
 }

 control(p,d,after,group=false){
   const db=this.db
   const t=findItem(db,p.id,d.item),req=findReq(db,p.id,t.request)
   check(!!req.branch===group,'SCOPE_DENIED · 协作操作必须绑定原组。')
   check(Number.isInteger(d.epoch)&&d.epoch===t.epoch,'STALE_ATTEMPT · 这不是当前轮次，请刷新')
   const log=(kind,what={},run=d.attempt)=>event(db,p.id,t.request,run,kind,what)
   if(req.estimate&&!['interrupt','withdraw','pause','reconcile'].includes(d.op)){
     const issue=planWarning(db,p,req,threadStamp(p))
     check(!issue,issue)
   }
   if(d.op==='budget'){
     check(d.confirm===true&&t.budget===d.budget&&t.budget<10,'SCOPE_DENIED · 需按当前总轮数单独确认，最多 10 轮')
     t.budget++
     storeItem(db,t)
     log('budget.added',{item:t.id,budget:t.budget,cost:null},null)
     return {budget:t.budget}
   }
   if(d.op==='handoff'){
     check(!isPlanner(t)&&d.confirm===true&&['human','local','codex','workbuddy'].includes(d.provider)&&d.provider!==t.provider,'请选择新的执行者并确认')
     check(!db.data.requirements.byRole(req.id,t.role,d.provider),'相同责任人已存在，请在原条目中操作')
     const prior=body(db.data.attempts.latestForItem(t.id))
     if(prior){
       check(terminal.has(prior.state)||prior.state==='paused','必须先停止旧任务并确认终态')
       if(prior.state==='paused'){prior.state='superseded';prior.accept=false;storeAttempt(db,prior);this.retire(prior)}
     }
     check(t.input===stateKey(db,p,t,req),'STALE_BASE · 资料已经变化')
     const note=publicError(clean(d.reason,'转交原因',240))
     const rows=db.data.requirements.forRequest(req.id).map(body)
     const remaining=rows.filter(v=>v.id===t.id||v.state!=='verified'||review(v).open||v.input!==stateKey(db,p,v,req)).map(v=>v.key)
     const summary={id:id(),from:t.provider,to:d.provider,at:now(),note,original:publicError(req.plan.source,2500),remaining,
       refusal:t.reason?publicError(t.reason):null,evidence:req.refs.map(v=>({type:v.type,docId:publicError(v.docId||''),objectId:v.objectId,hash:v.fileHash})),
       epoch:t.epoch,request:req.id,material:t.context?jsonHash(t.context):null,adoption:false,grant:false,scope:'local',
       restrictions:req.plan.constraints,baseline:req.baseline.id,input:t.input,prior:prior?.id||null}
     t.transfers=[...(t.transfers||[]),summary]; t.provider=d.provider
     t.result=null;t.state='planned';t.reason=null;t.adopted=null;t.context=null;t.inherited=null
     if(t.provider==='codex'&&t.role==='question'){
       const facts=answerFacts(db,p,req)
       if(!facts.missing.length)t.context=facts.context
       else{t.state='blocked';t.reason=facts.missing.join('、')}
     }else if(t.provider==='codex'&&t.role==='signal'){
       const f=extractFacts(p,req.scope,req.plan)
       if(!f.missing.length)t.context=f.context
       else {t.state='blocked';t.reason=f.missing.join('、')}
     }else if(t.provider==='workbuddy')prepareBuddy(t,req.scope,this.buddy)
     else if(t.provider!=='local'){t.state='blocked';t.reason=t.provider==='human'?'等待人工提交证据':t.provider==='workbuddy'?'AUTH_REQUIRED · 未检测到获准应用':'UNSUPPORTED_PROVIDER · 当前不支持该角色'}
     storeItem(db,t)
     log('requirement.handoff',{id:summary.id,from:summary.from,to:summary.to,reason:note},prior?.id||null)
     return {handoff:summary}
   }
   if(d.op==='human'){
     check(t.provider==='human'&&d.confirm===true,'SCOPE_DENIED · 需要先转交本人')
     check(t.input===stateKey(db,p,t,req),'STALE_BASE · 相关资料已变化')
     const ref=check(Object.values(p.files).find(f=>f.hash===d.hash),'请先导入并选择当前工程资料')
     db.get(ref.hash)
     const evidence={file:ref.name,hash:ref.hash,note:clean(d.note,'人工意见',1000),by:'工程师本人',at:now(),verified:false}
     const run={id:id(),requirement:t.id,request:t.request,thread:req.thread,project:p.id,role:t.role,provider:t.provider,epoch:t.epoch+1,input:t.input,baseline:snapshot(p).id,created:now(),ended:now(),state:'returned',cost:null}
     storeAttempt(db,run)
     storeItem(db,{...t,epoch:run.epoch,result:evidence,state:'checking',reason:'人工记录，仍待独立核验'})
     log('human.submitted',{hash:ref.hash},run.id)
     return {attempt:run.id}
   }
   if(d.op==='adopt'&&t.inherited){
     check(!t.adopted&&t.state==='verified'&&!t.inherited.adopted&&t.role==='signal'&&t.provider==='codex'&&
       t.result?.proof&&d.proof===t.inherited.proof&&t.input===stateKey(db,p,t,req),'STALE_BASE · 沿用证据已变或已采纳')
     const result=confirmedPins(db,p,req,t)
     check(result.proof===d.proof,'STALE_BASE · 签收依据有变化')
     t.adopted={at:now(),proof:d.proof,base:snapshot(p).id,attempt:t.inherited.attempt,inherited:true}
     storeItem(db,t);log('evidence.adopted',t.adopted,null)
     return {adopted:t.adopted}
   }
   const j=findAttempt(db,p.id,d.attempt)
   check(j.requirement===t.id&&j.epoch===t.epoch,'STALE_ATTEMPT · 旧任务不能控制新轮次')
   const handle=this.executors.get(j.id)
   if(d.op==='adopt'){
     check(j.state==='returned'&&t.state==='verified'&&j.accept&&d.proof===t.result.proof&&d.proof,'SCOPE_DENIED · 未通过工程核验')
     check(t.input===stateKey(db,p,t,req)&&j.input===t.input,'STALE_BASE · 相关资料已变化，不可采纳旧结论')
     check(!t.adopted,'已采纳，请刷新')
     t.adopted={at:now(),proof:d.proof,base:snapshot(p).id,attempt:j.id}
     storeItem(db,t);log('evidence.adopted',t.adopted)
     return {adopted:t.adopted}
   }
   if(['steer','continue'].includes(d.op))check(canSeeJob(j,identities(db),this.buddy),identityNote)
   if(d.op==='steer'){
     check(j.role==='signal'&&j.state==='running'&&j.accept&&j.turn&&j.turn===d.expectedTurn&&handle?.engine?.steer,'STALE_ATTEMPT · 无法追加到已结束或不匹配的轮次')
     check(t.input===stateKey(db,p,t,req)&&d.confirm===true&&Object.hasOwn(approveNote,d.note),'SCOPE_DENIED · 仅允许本轮已确认的追加语句')
     const note=approveNote[d.note]
     log('turn.steer.requested',{turn:j.turn,note})
     after(async()=>{try{await handle.engine.steer(note,j.turn)}catch(e){
       if(!this.closed)log('turn.steer.rejected',{why:publicError(e)})
       throw Error(publicError(e))
     }})
     return {pending:true}
   }
   if(d.op==='reconcile'){
     if(j.dialog)check(j.remote&&allows(this.capabilities(j.provider),j,'inspect')&&!sessionReceipt(db,j).archived,'SCOPE_DENIED · 该历史记录不能从外部恢复。')
     if(j.review&&j.provider==='local'){
       check(j.state==='unknown'&&!handle,'STALE_ATTEMPT · 只能核对本机已退出的原轮次。')
       j.accept=false;j.state='superseded';j.ended=now()
       j.reason='本机执行已退出，未找到完成回执。未重新运行。'
       this.retire(j);storeAttempt(db,j);storeItem(db,{...t,state:'blocked',reason:j.reason})
       log('reconcile.local',{epoch:j.epoch,state:j.state})
       return {state:j.state}
     }
     if(j.review||j.dialog)check(canSeeJob(j,identities(db),this.buddy)&&!this.pinOffline&&(!j.dialog||this.enabled(j.provider)),identityNote)
     check(j.state==='unknown'&&!handle&&['codex','workbuddy'].includes(j.provider),'STALE_ATTEMPT · 仅核对结果未知的原生任务')
     log('reconcile.requested',{turn:j.turn})
     after(()=>this.reconcile(j))
     return {checking:true}
   }
   if(d.op==='pause'&&isPlanner(t)&&j.state==='running'&&handle){
     j.accept=false;j.state='stopping';j.pausing=true
     this.retire(j);storeAttempt(db,j)
     log('planner.pausing',{epoch:j.epoch})
     after(()=>handle.engine.interrupt())
     return {state:'stopping'}
   }
   if(d.op==='pause'||d.op==='continue'){
     check(j.state===(d.op==='pause'?'queued':'paused'),'仅允许对尚未发送的任务暂停或继续。已发出的任务请中断。')
     check(j.accept&&this.granted(j)&&t.input===stateKey(db,p,t,req),'SCOPE_DENIED · 许可过期、已撤回或工程已变化，请取消后重新授权')
     j.state=d.op==='pause'?'paused':'queued'
     t.state=j.state==='paused'?'paused':'active'
     storeAttempt(db,j);storeItem(db,t)
     db.data.queue.changeStatus(j.state,j.id)
     log('queue.'+d.op)
     return {state:j.state}
   }
   check(d.op==='interrupt'||d.op==='withdraw','SCOPE_DENIED · 不支持工具自授权、跨工程读取或直接写板')
   check(['queued','paused','running','sending','unknown'].includes(j.state),'STALE_ATTEMPT · 该轮次不能再次中断')
   const canStop=!j.dialog||allows(this.capabilities(j.provider),j,'interrupt')
   if(j.dialog){
     check(canSeeJob(j,identities(db),this.buddy),identityNote)
     check(canStop||d.op==='withdraw'||['queued','paused'].includes(j.state),'SCOPE_DENIED · 连接不支持中断。可单独撤回接纳许可。')
   }
   j.accept=false
   if(j.dialog){pauseFollow(j);delete j.live}
   const unsent=['queued','paused'].includes(j.state)
   j.state=unsent?'cancelled':j.state==='unknown'||!canStop?'unknown':'stopping'
   if(!unsent&&!canStop){
     j.reason='本机已停止接纳。连接不支持中断，远端结果未知。'
     if(handle)after(()=>{clearTimeout(handle.timer);this.executors.delete(j.id);this.adapter(j.provider).close(handle.engine)})
   }
   if(unsent)j.ended=now()
   if(unsent||j.state==='unknown')returnHandoff(db,j)
   t.state='blocked'
   t.reason=unsent?'未发送，已取消':j.state==='unknown'?'已停止本地采纳，主机终态未知':'已停止本地采纳，等待主机确认中断'
   this.retire(j);storeAttempt(db,j);storeItem(db,t)
   log('acceptance.withdrawn',{op:d.op,state:j.state,turn:j.turn})
   if(handle&&canStop)after(async()=>{try{await (j.dialog?this.adapter(j.provider).interrupt(handle.engine,j):handle.engine.interrupt())}catch(e){
       if(!this.closed)log('interrupt.unconfirmed',{why:publicError(e)})
   }})
   return {state:j.state}
 }
 retire(j){
   this.db.data.grants.withdraw(now(),j.id)
   this.db.data.queue.close(j.id)
 }
 granted(j){
   return !!this.db.data.grants.valid(j.id,j.project,now(),j.contextHash||j.input)
 }
 source(p,d){
   const db=this.db
   const j=findAttempt(this.db,p.id,d.attempt)
   const t=findItem(this.db,p.id,j.requirement)
   const req=findReq(this.db,p.id,t.request)
   check(j.state==='returned'&&t.epoch===j.epoch&&t.input===stateKey(db,p,t,req)&&j.input===t.input,'STALE_BASE · 必须重新核对当前工程')
   if(t.role==='question')return answerPointer(db,p,req,t,d.pointer)
   const r=check(t.result?.evidence?.find(r=>r.net===d.net&&r.line===d.line),'VERIFY_FAILED · 无有效源码指针')
   check(r.firmwareHash===p.files.fw?.hash&&r.doc===p.g.doc&&r.board===p.board,'STALE_BASE · 当前板或源码已变化')
   const lines=readSource(db,p,r.firmwareHash,r.line,r.at)
   return {project:p.id,doc:r.doc,file:r.source,hash:r.firmwareHash,line:r.line,net:r.net,lines}
 }

 claim(){
   const db=this.db
   return db.transaction(()=>{
     const claim=db.data.queue.claimNext()
     if(!claim.claimed)return null
     const j=claim.job
     const t=findItem(db,j.project,j.requirement),req=findReq(db,j.project,t.request)
     const project=db.read(j.project)
     const authorized=(!j.side||this.sideEnabled)&&(!j.branch||this.groupEnabled)&&(!j.handoff||this.handoffEnabled)&&canSeeJob(j,identities(db),this.buddy)&&!successor(db,j.project,j.request)&&j.accept&&t.epoch===j.epoch&&this.granted(j)&&
       (!j.dialog||allows(this.capabilities(j.provider),j,'start')&&(!j.tools||this.diagnosis(j.provider).tools)&&authorizedDialog(db,project,j,this.enabled(j.provider)))&&
       (!req.estimate||!planWarning(db,project,req,threadStamp(project)))&&stateKey(db,project,t,req)===j.input
     if(!authorized){
       if(j.dialog)pauseFollow(j)
       j.state='cancelled';j.accept=false;j.ended=now()
       j.reason='STALE_BASE · 范围、许可或工程已变化，未发送'
       returnHandoff(db,j)
       this.retire(j);storeAttempt(db,j)
       if(t.epoch===j.epoch)storeItem(db,{...t,state:'blocked',reason:j.reason})
       settle(this,j)
       event(db,j.project,j.request,j.id,'dispatch.refused',{reason:j.reason})
       return false
     }
     j.state=j.review&&j.provider==='local'?'running':'sending';j.started=now()
     storeAttempt(db,j)
     event(db,j.project,j.request,j.id,'dispatch.start',{provider:j.provider,epoch:j.epoch})
     return j
   })
 }
 pump(){
   if(this.closed||this.pumping)return
   this.pumping=true
   queueMicrotask(()=>{
     this.pumping=false
     if(this.closed)return
     while(this.executors.size<this.concurrency){
       const job=this.claim()
       if(job===null)break
       if(job)this.run(job)
     }
   })
 }
 run(j){
   const db=this.db
   const control={
     usage:usage=>{
       if(this.closed||!j.dialog)return
       db.transaction(()=>{
         const cur=findAttempt(db,j.project,j.id)
         if(cur.state!=='running'||!cur.accept||!this.granted(cur)||!attached(db,cur)||cur.epoch!==j.epoch||
           usage.turn!==cur.turn||usage.remote!==cur.remote||cur.dialog.instance!==j.dialog.instance||
           !(Number.isSafeInteger(usage.totalTokens)&&usage.totalTokens>=0||cur.provider==='claude'&&usage.totalTokens===null)||!canSeeJob(cur,identities(db),this.buddy))return
         cur.usage={totalTokens:usage.totalTokens}
         if(cur.provider==='claude'&&Number.isFinite(usage.cost)&&usage.cost>=0)cur.cost=usage.cost
         storeAttempt(db,cur)
         event(db,j.project,j.request,j.id,'dialog.usage',cur.usage)
       })
     },
     frame:frame=>{
       if(this.closed)return
       db.transaction(()=>{
         const cur=findAttempt(db,j.project,j.id)
         if(!cur.dialog||!cur.accept||cur.state!=='running'||cur.epoch!==j.epoch||!attached(db,cur)||!this.granted(cur)||frame.instance!==cur.dialog.instance||
           frame.remote!==cur.remote||frame.turn!==cur.turn||frame.progress<=(cur.live?.progress||0)||cur.account!==currentAgent(db,cur.provider))return
         cur.live={item:frame.item,progress:frame.progress,text:frame.text,turn:frame.turn}
         storeAttempt(db,cur)
         event(db,cur.project,cur.request,cur.id,'dialog.snapshot',{progress:frame.progress,length:frame.text.length,turn:frame.turn})
       })
     },
     verifySources:async()=>{
       const verify=()=>{
         const p=db.read(j.project),cur=findAttempt(db,j.project,j.id),caps=this.capabilities(j.provider)
         check(!this.closed&&this.executors.has(cur.id)&&['sending','running'].includes(cur.state)&&cur.accept&&
           cur.remote&&cur.dialog.instance===j.dialog.instance&&cur.provider===j.provider&&
           (cur.provider==='codex'?caps.dynamic&&cur.isolated?.remote===cur.remote:cur.provider==='claude'&&caps.checkedCli)&&
           cur.contextHash===j.contextHash&&caps.tools&&this.granted(cur)&&
           (!cur.dialog.readSelection||queryOrigin(cur)&&caps.selection)&&
           db.option('current')===p.id&&db.option('thread:'+p.id)===cur.thread&&
           authorizedDialog(db,p,cur,this.enabled(cur.provider)),'SCOPE_DENIED · 本轮查询已撤销或来源变化。')
         return p
       }
       await verifySelection(db,verify(),j.sources.map(s=>s.ref))
       verify()
     },
     query:(binding,call)=>callTool(db,j,binding,call,(p,cur)=>{
       const t=findItem(db,cur.project,cur.requirement)
       return this.diagnosis(cur.provider).tools&&!this.closed&&this.executors.has(cur.id)&&this.granted(cur)&&
         db.option('current')===cur.project&&db.option('thread:'+cur.project)===cur.thread&&t.epoch===cur.epoch&&
         stateKey(db,p,t,findReq(db,p.id,cur.request))===cur.input&&authorizedDialog(db,p,cur,this.enabled(cur.provider))
     }),
     read:q=>{
        const t=findItem(db,j.project,j.requirement)
        check(!this.closed&&t.epoch===j.epoch&&stateKey(db,db.read(j.project),t,findReq(db,j.project,t.request))===j.input,'STALE_BASE · 运行已结束或材料已变化')
        check(canSeeJob(j,identities(db),this.buddy)&&!successor(db,j.project,j.request),identityNote)
        if(j.tools)check(this.diagnosis(j.provider).tools,'SCOPE_DENIED · 工具已关闭。')
        if(j.dialog)check((!j.side||this.sideEnabled)&&this.diagnosis(j.provider).ready&&authorizedDialog(db,db.read(j.project),findAttempt(db,j.project,j.id),this.enabled(j.provider)),'SCOPE_DENIED · 已撤权或连接发生改变。')
        if(j.review){
          const p=db.read(j.project),req=findReq(db,j.project,j.request)
          assertReviewSource(db,p,req)
          const facts=extractFacts(p,req.scope)
          check(!facts.unsafe&&!facts.missing.length&&jsonHash(facts.context)===j.review.digest&&
            j.contextHash===j.review.digest,'SCOPE_DENIED · 复核原件或本轮授权已经失效。')
        }
        return scopedRead(db,j,q)
     },
     audit:(kind,data,key)=>{
       if(this.closed)return
       const current=findAttempt(db,j.project,j.id)
       if(kind==='delta'&&j.dialog)return
       if(kind==='dialog.isolation'){
         check(current.provider==='codex'&&current.dialog?.dynamic&&current.remote&&current.accept&&
           current.state==='sending'&&!current.turn&&data.ephemeral===true&&data.network===false&&
           data.inherited===false&&jsonHash(data.tools)===jsonHash(current.tools.names),'SCOPE_DENIED · 只读会话未确认。')
         current.isolated={attested:true,remote:current.remote,mode:'dynamic'}
         storeAttempt(db,current)
       }
       if(kind==='dialog.question'&&j.dialog){current.dialog.interactive=true;storeAttempt(db,current)}
       if(kind==='turn.sending'){
         if(current.branch||current.side)check((current.side?this.sideEnabled:this.groupEnabled)&&authorizedDialog(db,db.read(j.project),current,this.enabled(j.provider)),'SCOPE_DENIED · 协作权限已变化。')
         check((!current.dialog||attached(db,current)&&current.dialog.instance===j.dialog.instance&&current.epoch===j.epoch)&&current.accept&&this.granted(current)&&current.state==='sending','SCOPE_DENIED · 本轮授权已失效')
         const t=findItem(db,j.project,j.requirement)
         check(t.epoch===j.epoch&&stateKey(db,db.read(j.project),t,findReq(db,j.project,t.request))===j.input,'STALE_BASE · 外发前资料已变化')
       }
       if(!terminal.has(current.state)&&current.state!=='unknown'){
         if(kind==='delta'){
            // Deltas can arrive out of order or split a credential. Store progress, never assemble the answer from them.
            data={item:data.item,length:data.length??data.text?.length??0,provisional:true}
         }
         event(db,j.project,j.request,j.id,kind,data,key)
       }
     },
     bind:patch=>{
       if(this.closed)throw Error('已退出工作台')
       db.transaction(()=>{
         const cur=findAttempt(db,j.project,j.id)
         check(['sending','stopping','running'].includes(cur.state),'接收通道已关闭')
         if(patch.remote)check(!cur.remote||cur.remote===patch.remote,'线程不匹配')
         if(cur.dialog){
           check(cur.epoch===j.epoch&&cur.dialog.instance===j.dialog?.instance&&attached(db,cur),'STALE_ATTEMPT · 已关闭该会话的回执通道。')
           if(patch.remote)identifySession(db,cur,patch.remote)
         }
         if(patch.turn)check(!cur.turn||cur.turn===patch.turn,'轮次不匹配')
         check(Object.keys(patch).every(k=>['remote','turn','hostVersion','model','reasoningEffort','message'].includes(k)),'SCOPE_DENIED · 拒绝未知的回执字段')
         Object.assign(cur,patch)
         if(patch.turn&&cur.state!=='stopping')cur.state='running'
         storeAttempt(db,cur)
         event(db,j.project,j.request,j.id,'host.bound',patch)
       })
     },
     end:(state,raw,reason)=>this.finish(j,state,raw,reason)
   }
   const adapter=j.dialog?this.adapter(j.provider):null
   const engine=adapter?adapter.prepare(j,control):j.review&&j.provider==='local'?localPinEngine(db,j,control,localResult):
   isPlanner(j)?plannerEngine(db,j,control):j.provider==='local'?{
     close(){},interrupt(){},
     start:async()=>{
       const p=db.read(j.project),r=findReq(db,j.project,j.request),t=findItem(db,j.project,j.requirement)
       control.audit('local.rules',{role:t.role,version:'BP6.1'})
       control.end('returned',localResult(db,p,r,t),'')
     }
   }:j.provider==='workbuddy'?new BuddyRun(this.buddy,j,control):this.factory(j,control)
   const timer=setTimeout(()=>{
      if(!this.closed&&this.executors.has(j.id)){
        this.finish(j,'unknown','','TIMEOUT · 远端状态不确定，禁止自动重发。')
        engine.close()
      }
   },j.timeout)
   timer.unref()
   this.executors.set(j.id,{engine,timer,adapter})
   Promise.resolve().then(()=>adapter?adapter.run(engine,j):engine.start()).catch(e=>{
     if(this.closed||!this.executors.has(j.id))return
     const uncertain=engine.sent||engine.opening||/CALL_UNKNOWN/.test(e.message)
     this.finish(j,uncertain?'unknown':'failed','',publicError(e))
     engine.close()
   })
 }
 async reconcile(j){
   this.reconciling??=new Set()
   check(!this.reconciling.has(j.id),'CALL_UNKNOWN · 原轮次正在对账')
   this.reconciling.add(j.id)
   const adapter=j.dialog?this.adapter(j.provider):null
   const engine=adapter?adapter.prepare(j,{}):j.provider==='workbuddy'?new BuddyRun(this.buddy,j,{}):this.factory(j,{})
   try{
     const r=await (adapter?adapter.inspect(engine,j):engine.reconcile())
     if(this.closed)return
     const current=findAttempt(this.db,j.project,j.id)
     if(current.state!=='unknown')return
     if(j.review||j.dialog){
       check(canSeeJob(current,identities(this.db),this.buddy),identityNote)
       check(!r.remote||r.remote===current.remote,'SCOPE_DENIED · 对账线程不一致')
       if(r.state!=='unknown')check(!!current.remote&&!!r.turn&&(!current.turn||current.turn===r.turn)&&
         (!r.message||r.message.thread===current.remote&&r.message.turn===r.turn),'SCOPE_DENIED · 缺少对应轮次的回执。')
     }
     if(r.remote&&j.provider==='workbuddy'&&!current.remote){current.remote=r.remote;storeAttempt(this.db,current)}
     if(r.turn&&current.turn&&current.turn!==r.turn)throw Error('SCOPE_DENIED · 对账轮次不一致')
     if(r.turn&&(!current.turn||current.turn===r.turn)){
       current.turn=r.turn;storeAttempt(this.db,current)
     }
     event(this.db,j.project,j.request,j.id,'reconcile.history',{turn:r.turn,state:r.state,artifacts:r.artifacts})
     if(r.message){current.message=r.message;storeAttempt(this.db,current)}
     this.finish(j,r.state,r.raw||'',r.reason||'',true)
   }catch(e){
     if(!this.closed)event(this.db,j.project,j.request,j.id,'reconcile.blocked',{reason:publicError(e)})
     throw Error(publicError(e))
   }finally{if(adapter)adapter.close(engine);else engine.close();this.reconciling.delete(j.id)}
 }
 finish(job,state,raw,reason='',reconciled=false){
   if(this.closed)return
   const db=this.db,jid=job.id
   const stored=findAttempt(db,job.project,jid)
   if(stored.dialog&&(stored.dialog.instance!==job.dialog?.instance||stored.epoch!==job.epoch||stored.requirement!==job.requirement)){
     event(db,stored.project,stored.request,jid,'generation.ignored',{epoch:job.epoch},'generation:'+job.epoch)
     return
   }
   const active=this.executors.get(jid)
   if(active){clearTimeout(active.timer);this.executors.delete(jid)}
   db.transaction(()=>{
     const j=findAttempt(db,job.project,jid)
     if(terminal.has(j.state)||j.state==='unknown'&&!reconciled){
       event(db,j.project,j.request,jid,'late.ignored',{state,hash:jsonHash(raw||'')},'late:'+jsonHash(raw||''))
       return
     }
     const p=db.read(j.project),t=findItem(db,j.project,j.requirement),r=findReq(db,j.project,j.request)
     const current=!successor(db,j.project,j.request)&&t.epoch===j.epoch&&t.input===j.input&&stateKey(db,p,t,r)===j.input
     j.ended=now()
     j.state=terminal.has(state)?state:'unknown'
     j.reason=publicError(String(reason||''))
     j.receiveHash=jsonHash(raw||'')
     if(j.state==='returned'){
        if(!j.accept||!current||!this.granted(j)||j.dialog&&(!attached(db,j)||!this.diagnosis(j.provider).ready||j.tools&&!this.diagnosis(j.provider).tools)){
          j.state='superseded';j.reason='仅归档。已撤回、过期或相关资料已改变。'
          if(j.dialog&&reconciled&&j.message?.turn===j.turn&&j.turn&&j.message.thread===j.remote&&typeof raw==='string'&&raw.length<=160000)j.archivedAnswer=raw
        }else try{
          if(j.review){
             assertReviewSource(db,p,r)
             check(j.review.epoch===j.epoch&&j.review.proof===r.pinReview.proof&&j.review.digest===jsonHash(extractFacts(p,r.scope).context)&&
               canSeeJob(j,identities(db),this.buddy),'SCOPE_DENIED · 返回时账号、授权或复核依据已变化。')
          }
          if(j.dialog){
             check(canSeeJob(j,identities(db),this.buddy),identityNote)
             if(j.handoff)check(this.handoffEnabled,'SCOPE_DENIED · 交接入口已关闭。')
             if(j.side)check(this.sideEnabled&&authorizedDialog(db,p,j,this.enabled(j.provider)),'SCOPE_DENIED · 本轮来源或授权已变更。')
             if(j.dialog.readSelection||j.dialog.dynamic)check(authorizedDialog(db,p,j,this.enabled(j.provider))&&
               (!j.dialog.readSelection||queryOrigin(j)),'SCOPE_DENIED · 返回时本轮范围已改变。')
             const source=j.dialog.readSelection?j.sources[0]:null
             finishDialog(j,t,raw,source&&resolveSelection(db,p,j.thread,source.ref,source.mode).fact)
             if(j.branch){
               check(this.groupEnabled,'SCOPE_DENIED · 协作已关闭。')
               certify(db,p,j)
             }
             received(db,p,j)
          }else if(isPlanner(j)){
             const value=validatePlanner(j,r,raw)
             check(jsonHash(plannerInput(db,r,t,p))===j.plannerDigest,'STALE_BASE · 复核期间上游模型已变更')
             t.result=value;t.state='verified';t.reason=value.notice
             event(db,j.project,j.request,j.id,'planner.receipt',{model:value.observed.model,digest:value.observed.digest,tool:value.transport.tool,missing:value.coverage.filter(v=>!v.present).map(v=>v.role)})
          }else if(j.provider==='local'){
             t.state=raw.state;t.reason=raw.note;t.result=raw.result
          }else{
             check(typeof raw==='string'&&raw.length<=48000&&raw.length>2,'VERIFY_FAILED · 空白或超限')
             const question=j.role==='question'
             const checked=j.provider==='workbuddy'?reviewDatasheet(j,raw):question?answerCheck(db,p,r,raw):verifyPins(p,r.scope,raw,r.plan)
             t.state=checked.verified?'verified':'checking';t.reason=question?'原始事实已绑定。模型推测仍待工程师核实。':checked.limits;t.result=checked
             if(j.provider==='codex')check(j.message?.item&&j.message.thread===j.remote&&j.message.turn===j.turn,'VERIFY_FAILED · 缺少可确认的原生消息标识')
             j.raw=raw
             if(j.message)j.message={...j.message,hash:j.receiveHash,verified:checked.verified}
             event(db,j.project,j.request,jid,'evidence.checked',{proof:checked.proof,verified:checked.verified})
          }
        }catch(e){
           if(j.branch||j.side){delete j.answer;delete j.partProof}
           if(j.handoff){delete j.answer;delete j.handoff.receipt}
           t.result=null;j.state='rejected'
           j.reason=e instanceof SyntaxError?'VERIFY_FAILED · 主机未返回规定的结构':publicError(e)
        }
     }
     if(j.state!=='returned'){
       j.accept=false
       if(current||j.epoch===t.epoch){
         t.state=j.pausing&&j.state==='interrupted'?'paused':'blocked';t.reason=j.reason||({interrupted:'主机已确认中断',failed:'主机执行失败',unknown:'主机状态未知，请对账'})[j.state]||'该次未采纳'
       }
     }
     if(j.dialog){
       if(j.handoff&&j.state!=='returned')returnHandoff(db,j)
       if(!j.handoff&&(j.provider==='claude'||j.dialog.dynamic)&&j.dialog.draftVersion&&!j.draftReturned&&
         ['unknown','failed','rejected'].includes(j.state)&&!reconciled&&stored.state!=='stopping'&&
         canSeeJob(j,identities(db),this.buddy)){
         const row=db.data.threads.read(j.project,j.thread),ui=row&&JSON.parse(row.ui)
         if(row?.version===j.dialog.draftVersion&&!ui.draft&&!ui.refs.length&&ui.model===j.provider){
           if(db.data.threads.saveDraft({...ui,draft:j.context.text,refs:j.sources?.map(s=>s.ref)||[]},j.thread,row.version).changes===1){
             j.draftReturned=true
             event(db,j.project,j.request,j.id,'dialog.draft.returned',{version:row.version+1})
           }
         }
       }
       delete j.live
       if(j.state!=='returned')pauseFollow(j)
       else for(const f of j.followUps||[])if(f.state==='sending'){f.state='uncertain';f.revision++}
     }
     if(j.review&&j.state==='returned'){
       const [row]=t.result?.checks||t.result?.evidence||[]
       if(row)j.finding={net:row.net,line:row.line,state:row.state,boardPin:row.boardPin,firmwarePin:row.firmwarePin}
     }
     if(t.epoch===j.epoch)storeItem(db,t)
     this.retire(j);storeAttempt(db,j)
     settle(this,j)
     if(j.side?.kind!=='private')db.data.threads.notify(now(),db.option('thread:'+p.id,''),r.thread)
     event(db,j.project,j.request,jid,'attempt.'+j.state,{state:j.state,turn:j.turn,receiveHash:j.receiveHash,reason:j.reason},'terminal:'+j.state)
   })
   if(job.dialog&&state==='returned'&&!reconciled)promoteAfter(this,jid,job.project)
   this.pump()
 }
}
