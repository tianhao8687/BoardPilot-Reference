import {importSource} from '../project.mjs'
import {invalidate} from '../tasks.mjs'
import {requirements} from '../../core/request.mjs'
import {check} from '../../core/sources.mjs'
import {pinConfig,resolvePorts,activeConfig} from '../../core/pin-config.mjs'
import {requestedBus} from '../../core/signal-scope.mjs'
import {assertThreadRefs,threadStamp,recheckQuestion} from '../threads.mjs'
import {sha} from '../eda.mjs'
import {snapshot,extractFacts,jsonHash} from './facts.mjs'
import {assertLatest,findReq,body} from './ledger.mjs'

const plain=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
const allowed=('未声明字段或材料范围不符')
const unique=xs=>[...new Set(xs)]
const same=(a,b)=>jsonHash(a)===jsonHash(b)
export function busInputs(p){
 const choices=unique(p.pcb.filter(n=>/(?:^|[^A-Z])(?:SDA|SCL)(?=$|[^A-Z])/i.test(n.name)).map(t=>t.name))
 const branches=[]
 if(p.fw.name==='board.h')try{
   for(const branch of pinConfig(p.fw.text)){
     const controller=branch.key.slice(3)
     let nets=[],issue=null
     try{nets=resolvePorts(p,branch).pins.map(t=>t.net)}
     catch(e){issue=e.message}
     branches.push({key:branch.key,controller,nets,issue,lines:branch.pins.map(v=>v.line)})
   }
 }catch{}
 const controllers=unique([...branches.map(t=>t.controller),...(p.fw.text||'').matchAll(/\.Signal=(I2C\d*)_(?:SDA|SCL)/gi)].map(t=>typeof t==='string'?t:t[1].toUpperCase()))
 return {controllers,choices,branches,target:p.fw.target}
}
function decode(file,kind){
 check(plain(file,['name','base64'])&&typeof file.name==='string'&&typeof file.base64==='string','SCOPE_DENIED · '+allowed)
 check((kind==='fw'?/\.(?:h|ioc|txt)$/i:/\.csv$/i).test(file.name),'MISSING_INPUT · 仅允许报价 CSV 和纯文本引脚配置 .h、.ioc 或 .txt')
 check(file.base64.length>0&&file.base64.length<=(kind==='fw'?850000:5600000),'MISSING_INPUT · 请使用 600 KB 以内的配置和 4 MB 以内的报价')
 const data=Buffer.from(file.base64,'base64')
 check(data.toString('base64')===file.base64&&data.length<=(kind==='fw'?600000:4000000),'MISSING_INPUT · 文件编码或大小不符合要求')
 return data
}
function stageFile(p,kind,file,pending){
 const bytes=decode(file,kind)
 const before=p.files[kind]
 const old={ref:p.ref,omitted:p.omitted,dnp:p.dnp,candidate:p.candidate}
 const memory={put:value=>sha(value)}
 const next=importSource(memory,p,kind,file.name,bytes)
 check(before?.hash!==next.hash,'DUPLICATE_INPUT · '+file.name+' 已是当前资料，不必再次导入')
 if(kind==='parts'){
   const refs=new Set(p.parts.map(x=>x.ref))
   const protectedRefs=[...(old.omitted||[]),...(old.dnp&&old.ref?[old.ref]:[])]
   check(protectedRefs.every(x=>refs.has(x)),'SCOPE_DENIED · 新表无法对应已有不装位号，请先在物料工具中核对装配')
   if(old.ref&&refs.has(old.ref))p.ref=old.ref
   p.dnp=old.dnp
   p.omitted=old.omitted||[]
   if(old.candidate&&p.parts.some(x=>x.ref===old.ref&&x.part===old.candidate))p.candidate=old.candidate
 }
 invalidate(p,kind,'委托补充资料，原核验需重新比较')
 pending.push({kind,bytes,hash:next.hash,name:next.name,prior:before?.hash||null})
}
function bindSignals(p,req,m){
 const scope={...req.scope}
 if(m.target!==undefined){
   check(typeof m.target==='string'&&/^[A-Za-z0-9][A-Za-z0-9_+\- .]{0,89}$/.test(m.target),'MISSING_INPUT · 请选择构建目标或填写配置中的目标名')
   if(m.target!==p.fw.target){
     p.fw.target=m.target
     invalidate(p,'fw','委托更新构建目标')
   }
 }
 const active=activeConfig(p)
 const inputs=busInputs(p)
 if(inputs.branches.length)check(active,'MISSING_INPUT · 请选择配置中实际存在的分支')
 if(m.controller!==undefined)check(m.controller===''||inputs.controllers.includes(m.controller),'SCOPE_DENIED · 只能选择当前配置中出现的控制器')
 if(m.nets!==undefined)check(Array.isArray(m.nets)&&m.nets.length===2&&unique(m.nets).length===2&&m.nets.every(v=>inputs.choices.includes(v)),'SCOPE_DENIED · 只能绑定当前 PCB 的两个不同网络')
 let nets=m.nets,controller=m.controller
 if(active){
   const resolved=resolvePorts(p,active).pins.map(t=>t.net)
   nets??=resolved
   controller??=active.key.slice(3)
 }else{
   nets??=scope.nets
   controller??=scope.controller
 }
 scope.nets=nets||[]
 scope.controller=controller||''
 const f=extractFacts(p,scope,req.plan)
 check(!f.missing.length,'MISSING_INPUT · '+f.missing.join('、'))
 scope.nets=f.labels
 if(!scope.controller)scope.controller=f.firmware[0]?.controller||''
 return scope
}

function questionContext(db,p,d){
 const row=db.one('SELECT body FROM bp_turns WHERE id=? AND thread=?',d.previous,d.thread)
 const turn=row&&body(row)
 check(turn?.kind==='check'&&turn.projectId===p.id&&turn.id===d.previous,'SCOPE_DENIED · 需要本对话中的本机核对结果')
 check(turn.basis===threadStamp(p),'STALE_BASE · 工程输入已变化，请重新提问')
 const plan=requirements(p,turn.text,turn.refs,turn.selected)
 return {id:turn.id,thread:d.thread,plan,scope:{},refs:turn.refs,selected:turn.selected,baseline:{id:d.base},turn}
}
// Prepare on a detached project. Preview must never retain uploaded bytes or grant a task.
export function stageInputs(db,p,d){
 const question=d.op==='reviewQuestion'||d.op==='commitQuestion'
 const old=question?questionContext(db,p,d):findReq(db,p.id,d.previous)
 check(d.thread===old.thread&&!old.nativeOrder&&!old.workflow,'SCOPE_DENIED · 仅可从原委托补资料，固定执行单或模板请另行重绑')
 if(!question)assertLatest(db,p.id,old.id)
 const thread=db.one('SELECT archived FROM bp_threads WHERE project=? AND id=?',p.id,old.thread)
 check(thread?.archived===0,'STALE_ATTEMPT · 请先恢复原对话')
 check(!db.option('desktop-drift:'+p.id,null)&&d.base===snapshot(p).id,'STALE_BASE · 工作区已变化，先核对当前版本')
 const pending=[],m=d.materials
 const items=question?old.plan.requirements:db.all('SELECT body FROM bp_requirements WHERE request=? ORDER BY rowid',old.id).map(body)
 const has=role=>items.some(v=>v.role===role)
 check(plain(m,['parts','target','fw','nets','controller'])&&Object.keys(m).length,'SCOPE_DENIED · '+allowed)
 const signal=['target','fw','nets','controller'].some(k=>Object.hasOwn(m,k))
 check(!signal||has('signal'),'SCOPE_DENIED · 原委托没有引脚任务')
 check(!Object.hasOwn(m,'parts')||has('procurement'),'SCOPE_DENIED · 原委托没有采购任务')
 if(question){
   check(!signal||old.turn.reply.needSignals,'SCOPE_DENIED · 这个问题无需补固件')
   check(!m.parts||old.turn.reply.needQuote,'SCOPE_DENIED · 这个问题无需补报价')
 }
 const project=structuredClone(p)
 for(const k of ['parts','fw'])if(Object.hasOwn(m,k))stageFile(project,k,m[k],pending)
 const scope=signal?bindSignals(project,old,m):old.scope
 const next=snapshot(project).id
 check(next!==d.base||!question&&(!same(old.scope,scope)||old.baseline.id!==d.base),'DUPLICATE_INPUT · 与原委托相同，请继续已有工作')
 assertThreadRefs(db,project,old.refs)
 const plan=requirements(project,old.plan.source,old.refs,old.selected)
 const supply=plan.supply
 if(m.parts){
    check(!supply?.error&&supply?.total,'MISSING_INPUT · '+(supply?.error||'补入报价后仍无法确定采购范围'))
    const prior=old.plan.supply
    if(prior?.targets?.length)check(same(prior.targets,supply.targets),'SCOPE_DENIED · 采购对象改变，请另建委托')
    if(prior?.quantities?.length)check(same(prior.quantities,supply.quantities),'SCOPE_DENIED · 补资料不能更改批量')
 }
 check(same(plan.requirements.map(v=>v.key),items.filter(t=>t.role!=='model').map(t=>t.key)),'AMBIGUOUS_TARGET · 任务分组已变化，请重新核对原文')
 const impact=items.map(t=>({id:t.id,epoch:t.epoch,role:t.role,state:t.state,provider:t.provider,input:t.input}))
 const fact=has('signal')&&signal?extractFacts(project,scope,plan):null
 const review={
    project:p.id,previous:old.id,seq:p.seq,base:d.base,next,source:jsonHash(old.plan.source),mode:question?'question':'local',
    priorTarget:p.fw.target||null,target:project.fw.target||null,
    selection:signal?{controller:scope.controller,nets:scope.nets,lines:fact.firmware.map(r=>r.line)}:null,
    requested:requestedBus(old.plan.source),files:pending.map(({bytes,...f})=>f),
    quote:m.parts?supply.rows.map(v=>({ref:v.ref,lot:v.lot,unit:v.unit,rows:v.rows.map(t=>({part:t.part,line:t.line,source:t.source,demand:t.demand,stock:t.stock,gap:t.gap,availability:t.availability,expired:t.expired}))})):[],
    candidateCleared:!!p.candidate&&!project.candidate,requiresReview:plan.requirements.filter(x=>x.state==='blocked').map(x=>x.title),
    previousRun:jsonHash(impact),changed:next!==d.base
 }
 return {project,scope,pending,review,ticket:jsonHash(review),turn:old.turn}
}
export function commitInputs(db,p,d,init,key,derive){
 check(d.confirm===true,'SCOPE_DENIED · 确认保存并重新核对，不包含任何执行权限')
 const {project,scope,pending,review,ticket,turn}=stageInputs(db,p,d)
 check(typeof d.ticket==='string'&&ticket===d.ticket,'STALE_BASE · 预览或原任务已变化，请重新比较')
 if(turn){
   for(const part of pending)check(db.put(part.bytes)===part.hash,'资料摘要不一致')
   db.save(project,'work-inputs','本机核对补充资料 · '+turn.id.slice(0,10)+' · 未外发或写板')
   const fresh=recheckQuestion(db,project,d.thread,turn)
   return {turn:fresh,seq:project.seq,review,ticket}
 }
 // Keep the new request, project and command receipt in one SQLite transaction.
 const change={...d,change:'refresh',base:review.next}
 if(review.changed)project.seq++
 const fresh=derive(db,project,change,(row,req)=>init(project,row,req),key,{scope,review})
 if(review.changed){
   project.seq--
   for(const part of pending)check(db.put(part.bytes)===part.hash,'资料摘要不一致')
   db.save(project,'work-inputs','原委托补充资料 · '+d.previous.slice(0,10)+' · 未外发或写板')
 }
 return {...fresh,seq:project.seq,review,ticket}
}
