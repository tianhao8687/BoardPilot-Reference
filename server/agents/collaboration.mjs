// Explicit invitations use independent one-use child dialogs. A group has
// no attempt, external session or worker of its own. A suggestion is data.
import {createHmac,randomBytes} from 'node:crypto'
import {check} from '../../core/sources.mjs'
import {id,now} from '../store.mjs'
import {comparisonFor} from '../native/candidates.mjs'
import {workEpoch} from '../native/silk.mjs'
import {snapshot,jsonHash as hash} from './facts.mjs'
import {body,acyclic,event,findReq,findAttempt} from './ledger.mjs'
import {ownerStatus} from './handoff.mjs'
import {activePart,branchId,branches,dependency,denied,freshGroup,reduction,settle,wrong} from './branch-guard.mjs'
import {dialogStatus,startDialog} from './dialog.mjs'
import {canSeeJob,identities,publicAttempt} from './account-view.mjs'
import {receiver,sessionReceipt} from './sessions.mjs'
import {projectSelection} from './attachments.mjs'
import {toolNames} from './read-tools.mjs'
import {assess} from './evidence.mjs'
import {allows} from './adapter.mjs'

const ownerKey=randomBytes(32)
const receipt=data=>createHmac('sha256',ownerKey).update(hash(data)).digest('hex')
const busy='CALL_UNKNOWN · 请先等这组结束，或在原记录核对未确认的项目。'
const selected=(db,p,thread)=>db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread)
const labels={routeBoard:'板端线路',routeConfig:'对应固件定义',position:'丝印坐标',text:'仅本次问题',net:'板端',line:'固件行',usage:'物料用量',stock:'报价库存',both:'两侧摘录'}
const same=(a,b)=>hash(a)===hash(b)
const valid=x=>['codex','claude'].includes(x)
const grantSide=(db,p,thread,ref,field)=>{
 if(field==='text')return null
 const refs=[ref],selection=[{proof:ref.proof,mode:field}]
 return {...projectSelection(db,p,thread,refs,selection),refs,selection}
}
function division(kind,items,ref){
  check(Array.isArray(items)&&items.length>0&&items.length<=5,denied)
  check(kind==='ask'?items.length===1:kind==='suggest'?items.length===2&&ref?.type==='silk':kind==='check'&&(items.length>=2&&ref?.type==='pin'||items.length===2&&ref?.type==='anchor'),denied)
  const rows=items.map(x=>{
    check(x&&Object.keys(x).every(k=>['provider','key','dependencies','via','field'].includes(k))&&
      valid(x.provider)&&typeof x.key==='string'&&/^[a-z][a-z0-9_-]{0,23}$/.test(x.key)&&x.key!=='explain'&&
      ['attached','query'].includes(x.via)&&Array.isArray(x.dependencies)&&x.dependencies.length<5&&
      new Set(x.dependencies).size===x.dependencies.length&&x.dependencies.every(k=>typeof k==='string'),denied)
    const {key,provider,dependencies,via,field}=x
    check(kind==='ask'&&field==='text'?via==='attached':
      ref?.type==='anchor'?kind==='check'&&['routeBoard','routeConfig'].includes(field)&&via==='query'&&!dependencies.length:
      ref?.type==='silk'?field==='position'&&via==='attached'&&!dependencies.length:ref?.type==='pin'?['net','line'].includes(field):ref?.type==='quote'&&['usage','stock'].includes(field),denied)
    return {key,provider,field,via,dependencies:[...dependencies].sort()}
  })
  if(kind==='check')check(new Set(rows.map(x=>x.provider)).size===2&&new Set(rows.map(x=>x.field)).size===2,denied)
  if(kind==='suggest')check(new Set(rows.map(x=>x.provider)).size===2,denied)
  acyclic(rows)
  check(new Set(rows.map(x=>hash([x.provider,x.field,x.dependencies]))).size===rows.length,denied)
  return rows
}
// Only structured suggestions on the owner's completed main turn may be
// opened. The source in the editor still has to match the proposed object.
export function suggestion(db,p,j){
 if(!j?.answer||j.answer.length>2200||j.state!=='returned'||!j.accept||j.branch||j.recoveredAt||
    j.dialog?.target?.purpose!=='main'||!j.sources||j.sources.length!==1||j.sources[0].ref.type!=='pin'||
    j.receiveHash!==hash(j.answer)||j.baseline!==snapshot(p).id)return
 try{
   const o=ownerStatus(db,p,j.thread)
   if(o.provider!==j.provider||o.epoch!==(j.handoff?.receipt?.epoch??j.dialog.owner?.epoch??0)||!canSeeJob(j,identities(db)))return
   const a=JSON.parse(j.answer)
   if(a.suggest!=='check'||Object.keys(a).length!==2)return
   return {from:j.id,proof:j.sources[0].ref.proof,parts:division('check',a.parts,j.sources[0].ref)}
 }catch{}
}
function previous(w,p,d){
  const db=w.db,r=findReq(db,p.id,d.group)
  check(r.group&&r.thread===d.thread&&freshGroup(db,p,r),wrong)
  const {jobs,current,extra}=branches(db,r)
  const access=identities(db)
  if(d.kind==='retry'){
    const j=current.get(d.key)
    check(j&&d.key!=='explain'&&(['failed','rejected'].includes(j.state)||j.sources?.[0]?.ref.type==='anchor'&&['cancelled','interrupted'].includes(j.state))&&!j.recoveredAt&&
      canSeeJob(j,access)&&dependency(j,current)==='ready'&&!extra,wrong)
    const spec=r.group.items.find(x=>x.key===d.key)
    return {r,parts:[spec],ref:j.sources?.[0].ref,text:j.context.text,round:j.epoch+1,prior:j.id}
  }
  const summary=reduction(r,jobs)
  check(d.kind==='explain'&&!d.key&&r.group.kind==='check'&&!extra&&summary&&!summary.route&&jobs.every(j=>canSeeJob(j,access)),wrong)
  return {r,parts:[{key:'explain',provider:r.group.owner,field:'both',via:'attached',dependencies:[]}],
    result:summary.key,ref:jobs[0].sources[0].ref,text:'只解释本次板端与固件行的资料对照，说明还需核实什么。不要推断编译或样机结果。',round:1}
}
function project(w,p,d,confirm=false){
 const db=w.db,{kind,thread}=d
 check(w.groupEnabled&&selected(db,p,thread),denied)
 const t=db.data.threads.read(p.id,thread),ui=JSON.parse(t.ui)
 const o=ownerStatus(db,p,thread),owner=o.provider||w.routeFor(p,thread).provider
 check(!o.pending&&valid(owner),busy)
 const existing=db.data.requests.groupBusy(p.id,thread)
 let data
 if(['check','ask','suggest'].includes(kind)){
   check(!existing,busy)
   check(!d.group&&!d.key&&ui.refs.length<=1&&ui.draft.trim(),'请留下这次问题，最多选择一处原件。')
   const parts=division(kind,d.parts,ui.refs[0])
   const ref=parts[0].field==='text'?null:ui.refs[0]
   if(d.from){
     const src=findAttempt(db,p.id,d.from)
     const s=suggestion(db,p,src)
     check(src.thread===thread&&s&&kind==='check'&&s.proof===ref.proof&&same(s.parts,parts),wrong)
   }
   data={text:ui.draft,ref,parts,round:1}
 }else{
   check(!d.parts&&!d.from&&typeof d.group==='string'&&(!existing||existing.parent===d.group),wrong)
   data=previous(w,p,d)
 }
 const {r,parts,ref,text,round,prior,result}=data
 const rows=parts.map(task=>{
   const status=w.dialogStatus(p,thread,receiver(task.provider))
   const {name,alias,model,capabilities:c,session}=status
   check(status.ready&&c.start&&!c.readOnly,'AUTH_REQUIRED · '+name+' 暂不可用。可取消后只问已连接的一位。')
   if(ref?.type==='anchor'){
     check(task.via==='query',denied)
     checkSelection(db,p,status,[ref],true)
   }
   const selection=grantSide(db,p,thread,ref,task.field)
   const tools=task.via==='query'
   check(tools?selection&&c.tools:!selection||c.attach,denied)
   const names=tools?toolNames(selection.refs,selection.selection):[]
   const view={...task,name,alias,model,label:labels[task.field],fact:selection?.facts[0]||null,names,
     limitUSD:c.budgetUSD??null,dispatches:1}
   return {task,view,selection,identity:hash([session,c]),names}
 })
 const expires=confirm?d.expires:Date.now()+120000
 check(Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+120000,wrong)
 const format=kind==='suggest'?'请只建议这一处的相对位移。能给出依据时仅回复含 move 的 JSON 对象，可在 reason 字段简述依据。move 含 dx、dy 两个数和 unit 字符串 mm。正值向右、向上。依据不足可直接说明缺什么。不要执行改动。':''
 const view={kind,...format?{format}:{},owner,thread,epoch:o.epoch,group:r?.id||null,version:t.version,round,text,
   object:ref?.label||null,items:rows.map(x=>x.view),count:rows.length,grantSeconds:300,share:kind==='explain',
   simulated:process.env.BOARDPILOT_OFFLINE==='1',expires}
 const base=snapshot(p),basis=workEpoch(db,p.id)
 view.digest=receipt([view,rows.map(x=>x.identity),d.from||null,prior||null,result||null,ref?.proof||null,p.id,p.seq,base.id,basis])
 if(confirm)check(d.digest===view.digest&&d.consent===true&&d.share===view.share&&d.count===view.count&&
   d.version===t.version&&d.text===text,wrong)
 return {view,rows,ref,base,basis,prior,result,r}
}
import {checkSelection,verifySelection} from './selection-policy.mjs'
export const previewGroup=(w,p,d)=>project(w,p,d).view
export async function preflightGroup(w,p,d){
 const {rows,ref}=project(w,p,d,true)
 if(ref)await verifySelection(w.db,p,[ref])
 for(const row of rows)if(row.names.length)await w.confirmTools(row.names,row.task.provider)
}
export function confirmGroup(w,p,d){
 const db=w.db,{view,rows,ref,base,basis,r,prior,result}=project(w,p,d,true)
 const {kind,thread,digest,owner,epoch,round,text,version}=view
 const group=r?.id||id(),at=now()
 const label=kind==='ask'?'单独问一次':kind==='suggest'?'比较丝印建议':'一起核对'
 const plan=r?.group.plan||hash([group,digest,rows.map(x=>x.task)])
 if(!r){
   const header={v:1,kind,owner,epoch,basis,...view.format?{format:view.format}:{},proof:ref?.proof||null,from:d.from||null,
     ...ref?.type==='anchor'?{routeTarget:p.fw?.target||null,
       routeFiles:{pcb:ref.fileHash,enet:p.files.sch.hash,firmware:p.files.fw.hash}}:{},
     plan,items:rows.map(x=>x.task),count:rows.length,share:false,expires:view.expires}
   db.data.requests.create(group,p.id,thread,base.id,at,{id:group,project:p.id,thread,seq:p.seq,at,baseline:base,
     refs:[],scope:{},selected:'',plan:{source:label,requirements:[],constraints:[],unknown:[],preview:true},group:header})
 }
 const message=view.format?text+'\n\n'+view.format:text
 const jobs=rows.map(({task,selection})=>{
   const {key,provider,field,dependencies,via}=task
   const record={group,key,round,plan,owner,epoch,field,via,dependencies,prior:prior||null,
     fact:selection?hash(selection.facts[0]):null,intent:hash(message),allowed:1,allowUntil:Date.parse(at)+300000,share:view.share,
     result:result||null,consent:digest,until:view.expires}
   const part={record,selection,request:branchId(group,key,round),wait:!r&&dependencies.length>0}
   const target={provider,participant:provider,purpose:'joint',lane:group+'.'+key}
   const enabled=w.enabled(provider),caps=w.capabilities(provider)
   const s=dialogStatus(db,p,thread,enabled,caps,target)
   const a=startDialog(db,p,{thread,provider,text:message,version,consent:true,fresh:true,session:s.session,alias:s.alias,
       previous:s.previous,requestId:d.requestId,...via==='query'?{tools:true}:{}},
     enabled,caps.tools,caps,null,target,null,part)
   return {...a,key,provider}
 })
 if(!r){
   const ui=JSON.parse(db.data.threads.read(p.id,thread).ui)
   check(db.data.threads.saveDraft({...ui,draft:'',refs:[]},thread,version).changes===1,wrong)
 }
 event(db,p.id,group,jobs[0].attempt,'group.confirmed',{plan,digest,kind,count:jobs.length,share:view.share,epoch},'confirm')
 return {thread,request:group,group,jobs,version:r?version:version+1}
}

const stateStamp=current=>hash([...current].map(([k,j])=>[k,j.id,j.epoch]))
export function groupAction(w,p,d,after){
 const {db}=w,r=findReq(db,p.id,d.group)
 check(d.confirm===true&&r.group&&r.thread===d.thread&&selected(db,p,d.thread),denied)
 const {current}=branches(db,r)
 check(d.stamp===stateStamp(current),wrong)
 const all=d.action==='stopGroup',op=all?'interrupt':d.action
 check(['interrupt','pause','continue','withdraw','reconcile'].includes(op),denied)
 const tasks=all?[...current.values()].filter(j=>['queued','paused','running','sending'].includes(j.state)):[current.get(d.key)]
 check(tasks.length&&tasks.every(j=>j&&!j.recoveredAt&&canSeeJob(j,identities(db))&&(all||j.id===d.runId)),wrong)
 const next=[]
 const results=tasks.map(j=>{
   if(op==='continue')check(w.groupEnabled&&freshGroup(db,p,r)&&dependency(j,current)==='ready',busy)
   return w.control(p,{op,thread:r.thread,attempt:j.id,item:j.requirement,epoch:j.epoch},fn=>next.push(fn),true)
 })
 for(const j of tasks)settle(w,j)
 event(db,p.id,r.id,tasks[0].id,'group.control',{action:d.action,count:tasks.length})
 if(next.length)after(()=>Promise.all(next.map(fn=>fn())))
 return {group:r.id,results}
}
export function groupView(w,p,r){
 const db=w.db,{current,all,jobs,extra}=branches(db,r)
 const ids=identities(db),g=r.group,fresh=freshGroup(db,p,r)
 const evidence=jobs.every(j=>canSeeJob(j,ids))
 const items=[...jobs,...extra?[extra]:[]].map(j=>{
   const b=j.branch,held=dependency(j,current),restricted=!canSeeJob(j,ids)
   const c=w.capabilities(j.provider),archived=sessionReceipt(db,j).archived
   const title=labels[b.field],state=activePart(j)?j.state==='unknown'?'blocked':j.state==='paused'?'paused':'active':
     j.state==='returned'?'answered':'blocked'
   const attempts=all.filter(t=>t.branch.key===b.key).reverse().map(t=>publicAttempt(t,ids))
   const canAct=!restricted&&!archived
   const controls={interrupt:canAct&&allows(c,j,'interrupt'),inspect:canAct&&!!j.remote&&allows(c,j,'inspect'),
     retry:canAct&&fresh&&w.groupEnabled&&(['failed','rejected'].includes(j.state)||j.sources?.[0]?.ref.type==='anchor'&&['cancelled','interrupted'].includes(j.state))&&b.key!=='explain'&&held==='ready'&&!extra}
   return {key:b.key,id:j.requirement,request:j.request,provider:j.provider,epoch:j.epoch,phase:j.state,state,
     title,attempt:j.id,restricted,attempts,wait:held!=='ready'&&activePart(j),controls,
     dependencies:b.dependencies,field:b.field,via:b.via,archived}
 })
 const active=items.some(t=>t.state==='active'||t.state==='paused')
 let summary=null,changed=!fresh||jobs.some(j=>j.recoveredAt)
 if(evidence&&!changed){
   try{
     // The receipt binds a historical observation. Recheck its source
     // separately before presenting it as a current comparison.
     for(const j of jobs)if(j.sources&&j.partProof){
       const s=j.sources[0],f=grantSide(db,p,r.thread,s.ref,s.mode)
       check(hash(f.facts[0])===j.partProof.fact,wrong)
     }
     summary=reduction(r,jobs)
   }catch{changed=true}
 }
 const assessment=evidence?assess(db,p,r,jobs)?.view:null
 if(assessment&&['unavailable','review','frozen'].includes(assessment.state)){changed=true;summary=null}
 const archived=changed&&evidence?reduction(r,jobs,true):null
 const frozen=archived&&db.data.events.attemptHistory(p.id,jobs[0].id)
   .some(e=>e.kind==='group.reduced'&&body(e).key===archived.key)?archived:null
 return {id:r.id,at:r.at,thread:r.thread,project:p.id,plan:r.plan,baseline:r.baseline,
   group:{kind:g.kind,format:g.format,epoch:g.epoch,owner:g.owner,count:g.count,stamp:stateStamp(current),
     complete:jobs.filter(j=>j.state==='returned'&&j.partProof).length,
     attempts:all.length,active,summary,frozen,changed,evidence:assessment,simulated:jobs.some(j=>j.dialog.host==='replay'),
     routeSource:summary?.route||frozen?.route?jobs[0].sources[0].ref:undefined,
     canExplain:!!(w.groupEnabled&&summary&&!summary.route&&g.kind==='check'&&!extra),restricted:!evidence},
   comparison:evidence&&jobs[0].sources?.[0]?.ref.type==='silk'?comparisonFor(db,p,r,jobs):undefined,items,complete:false}
}
