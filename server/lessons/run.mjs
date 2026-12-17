import{check,clean,int}from'../../core/sources.mjs'
import{checkedFields}from'../native/proposal.mjs'
import{jsonHash}from'../agents/facts.mjs'
import{unique,publicError}from'../agents/ledger.mjs'
import{now,id}from'../store.mjs'
import{sha}from'../eda.mjs'
import{anchors,candidates,original,context,proofIssues}from'./evidence.mjs'

const index='fault-lessons:1'
const key=id=>'fault-lesson:'+id
const fields=(d,extra=[])=>checkedFields(d,['op','v','requestId',...extra])
const items=db=>db.option(index,[])
const load=(db,id)=>{
 check(typeof id==='string'&&items(db).includes(id),'MISSING_INPUT · 找不到经验条目')
 const r=check(db.option(key(id),null),'MISSING_INPUT · 未保存经验条目')
 check(r.id===id&&r.hash===jsonHash(r.content)&&r.events[0].source===r.hash,'VERIFY_FAILED · 条目内容与创建记录不符')
 let previous=r.hash
 for(const e of r.events){
   const {hash,...entry}=e
   check(hash===jsonHash([previous,entry]),'VERIFY_FAILED · 经验事件记录不完整')
   previous=hash
 }
 return r
}
function append(r,data){
 const e={at:now(),...data}
 e.hash=jsonHash([r.events.at(-1)?.hash||r.hash,e])
 r.events.push(e)
 return e
}
const active=r=>!r.events.some(t=>t.action==='withdraw')
const numberMV=v=>int(v,'供电设计值 mV',1,1000000)
function relevant(db,p){
 check(p.g?.doc&&p.files.geometry?.hash,'MISSING_INPUT · 需要导入 PCB 和完整器件端点')
 check(!db.option('desktop-drift:'+p.id,null),'STALE_BASE · 专业版编辑后须先核对工程差异')
 db.get(p.files.geometry.hash)
}
const locate=(db,p,token)=>anchors(db,p).rows.find(t=>token===t.token)
function rail(db,p,d){
 relevant(db,p)
 const pin=check(locate(db,p,d.token),'MISSING_INPUT · 请选择本版供电引脚')
 check(pin.device&&pin.pack&&pin.port,'MISSING_INPUT · 须核对原生图页中的器件身份、封装与引脚')
 const mv=numberMV(d.mv)
 check(pin.nominal===null||pin.nominal===mv,'SUPPLY_CONFLICT · 标称电压与网络名矛盾，请先澄清工程')
 return {pin,mv,basis:clean(d.basis,'供电条件依据',240),measurement:false}
}
function inspect(db,p,d){
 const {info:evidence,raw,format}=original(db,p,d.key)
 const a=rail(db,p,d)
 check(a.pin.ref===evidence.ref&&a.pin.device===evidence.device,'WRONG_SCOPE · 必须选择故障器件本身对应的引脚和料号')
 const content={schema:'boardpilot.fault.1',origin:context(p),rail:a,evidence,format,file:sha(raw)}
 const issues=proofIssues(db,p,content,a.pin)
 check(!issues.length,'MISSING_INPUT · '+issues.join('、'))
 return {content,raw}
}
function draft(db,p,d){
 const {content,raw}=inspect(db,p,d)
 const {pin,mv}=content.rail
 const e=content.evidence
 const suggestion=e.kind==='compile'?{
   title:e.controller+' 构建失败时复核实际引脚分配',
   condition:[pin.device,pin.pack,e.target,mv+' mV',...e.pins.map(v=>v.signal+' '+v.port+' / 配置 '+v.fw)].join(' · '),
   action:'对照原生图页、PCB 和当前目标的配置行。确认选用的外设和复用模式，单独批准固件副本后重新编译。'
 }:{
   title:e.channel+' '+e.result+' 复测前先核对实装与构建',
   condition:[pin.device,pin.pack,e.build,mv+' mV',e.point,e.condition].join(' · '),
   action:'先核对原始记录与测试预期。保持工况一致，每次只改变一个因素，另存原件后复测。'
 }
 return {content,raw,suggestion,digest:jsonHash(content)}
}
function integrity(db,r){
 try{
   const v=r.content
   db.get(v.file)
   const src=db.read(v.origin.id)
   const {content}=inspect(db,src,{key:v.evidence.key,token:v.rail.pin.token,mv:v.rail.mv,basis:v.rail.basis})
   const {origin,...rest}=content,{origin:old,entry,...source}=v
   const scope=c=>[c.id,c.board,c.doc,c.rev,c.variant,c.pcb,c.sch,c.receipt,c.fw]
   if(jsonHash(scope(origin))!==jsonHash(scope(old))||jsonHash(rest)!==jsonHash(source))return '原工程证据、器件或故障条件已变化'
   return ''
 }catch(e){return '原工程当前无法核实 · '+publicError(e)}
}
function evaluate(db,p,r,d){
 const reasons=[]
 if(!active(r))reasons.push('经验已撤回，仅供回查')
 const stale=integrity(db,r)
 if(stale)reasons.push(stale)
 try{relevant(db,p)}catch(e){reasons.push(publicError(e))}
 const pin=locate(db,p,d.token)||null
 if(!pin)reasons.push('缺少当前板的供电引脚')
 let mv=null,basis=''
 if(!['',null,undefined].includes(d.mv))mv=numberMV(d.mv)
 if(d.basis?.trim())basis=clean(d.basis,'目标供电依据',240)
 if(!mv||!basis)reasons.push('请提供供电设计值和依据，不能仅凭网络名')
 if(mv&&pin?.nominal&&pin.nominal!==mv)reasons.push('填写的电压与网络名矛盾')
 if(mv&&mv!==r.content.rail.mv)reasons.push('供电等级不同 · 来源 '+r.content.rail.mv+' mV，目标 '+mv+' mV')
 if(pin)reasons.push(...proofIssues(db,p,r.content,pin))
 const target={...context(p),rail:{pin,mv,basis,measurement:false}}
 const state=reasons.length?'blocked':'review'
 const digest=jsonHash([r.id,r.hash,r.events.at(-1).hash,target,state,reasons])
 return {id:r.id,digest,source:r.hash,target,state,reasons,automatic:false,changedDesign:false,authority:false}
}
function summarize(r,p){
 const {entry,origin,rail,evidence}=r.content
 const uses=r.events.filter(t=>t.action==='adopt'&&t.target.id===p.id)
 return {id:r.id,hash:r.hash,origin,entry,rail,kind:evidence.kind,active:active(r),version:active(r)?1:2,
    mine:origin.id===p.id,adopted:uses.length,last:uses.at(-1)?.at||null,current:uses.some(t=>t.target.seq===p.seq)&&active(r)}
}
const originFields=['key','token','mv','basis']
const targetFields=['id','token','mv','basis']
const confirm=d=>check(d.confirm===true,'SCOPE_DENIED · 需要明确人工确认')
export function lessonAction(db,project,seq,d){
 check(d.v===1,'经验库协议不匹配')
 const p=db.read(project)
 check(p.seq===seq,'STALE_BASE · 工作版本改变，请重新核对')
 if(d.op==='list'){
    fields(d)
    const {rows,warning}=anchors(db,p)
    return {sources:candidates(db,p),anchors:rows,warning,cases:items(db).map(id=>summarize(load(db,id),p)),automatic:false}
 }
 if(d.op==='draft'){
    fields(d,originFields)
    const {raw,...data}=draft(db,p,d)
    return data
 }
 if(d.op==='publish'){
    fields(d,[...originFields,'digest','entry','confirm'])
    return unique(db,project,seq,d,cur=>{
       confirm(d)
       const {content,digest,raw}=draft(db,cur,d)
       check(d.digest===digest,'STALE_BASE · 故障证据或供电条件改变，请重新生成建议')
       checkedFields(d.entry,['title','condition','action','counter'])
       const entry={title:clean(d.entry.title,'建议标题',180),condition:clean(d.entry.condition,'适用前提',500),action:clean(d.entry.action,'核对步骤',600),counter:clean(d.entry.counter,'反例',500)}
       check(entry.condition!==entry.counter&&entry.counter!==entry.action,'请区分反例、适用条件和核对步骤')
       check(db.put(raw)===content.file,'VERIFY_FAILED · 证据归档校验失败')
       content.entry=entry
       const hash=jsonHash(content)
       const ids=items(db)
       const exists=ids.map(v=>load(db,v)).find(t=>t.hash===hash)
       if(exists){
          check(active(exists),'REVOKED · 已撤回内容不能重复发布，请重新核对条件和反例')
          return {id:exists.id,hash,reused:true}
       }
       const r={id:id(),content,hash,events:[]}
       append(r,{action:'publish',source:hash,version:1,project:cur.id})
       db.set(key(r.id),r);db.set(index,[r.id,...ids]);db.audit(project,'lesson.publish',r.id+' · '+entry.title,r.hash)
       return {id:r.id,hash}
    })
 }
 const r=load(db,d.id)
 if(d.op==='detail'||d.op==='evidence'){
    fields(d,['id'])
    if(d.op==='evidence'){
       check(project===r.content.origin.id,'SCOPE_DENIED · 仅可在来源工程取回原始日志')
       const bytes=db.get(r.content.file)
       return {sha256:r.content.file,base64:bytes.toString('base64'),name:r.content.format}
    }
    const events=r.events.map(t=>t.action==='adopt'&&t.target.id!==project&&r.content.origin.id!==project?
       {action:t.action,at:t.at,hash:t.hash,hidden:true}:t)
    return {record:{...r,events},active:active(r),problem:integrity(db,r),automatic:false}
 }
 if(d.op==='check'){
    fields(d,targetFields)
    const result=evaluate(db,p,r,d)
    db.audit(project,'lesson.'+result.state,r.id+' · '+(result.reasons.join('、')||'仅供人工复核'),result.digest)
    return result
 }
 check(d.op==='adopt'||d.op==='withdraw','未知经验操作')
 return unique(db,project,seq,d,cur=>{
    confirm(d)
    const r=load(db,d.id)
    check(active(r),'REVOKED · 此建议已撤回，旧引用仅作历史')
    let event
    if(d.op==='withdraw'){
       fields(d,['confirm','id','hash','note'])
       check(cur.id===r.content.origin.id&&d.hash===r.hash,'SCOPE_DENIED · 请回来源工程核对撤回范围')
       event=append(r,{action:'withdraw',version:2,source:r.hash,project:project,reason:clean(d.note,'撤回原因或新增反例',400)})
    }else{
       fields(d,[...targetFields,'digest','confirm','note'])
       const v=evaluate(db,cur,r,d)
       check(v.state==='review','MISSING_INPUT · '+v.reasons.join('、'))
       check(v.digest===d.digest,'STALE_BASE · 已有操作或条件改变，请重新核对')
       check(!r.events.some(t=>t.action==='adopt'&&t.target.id===cur.id&&t.target.seq===cur.seq&&t.target.rail.pin.token===v.target.rail.pin.token),'DUPLICATE · 当前版本已经引用过此建议')
       event=append(r,{action:'adopt',version:1,source:r.hash,target:v.target,comparison:v.digest,
         note:clean(d.note,'人工判断依据',400),automatic:false,changedDesign:false,authority:false})
    }
    db.set(key(r.id),r)
    db.audit(project,'lesson.'+d.op,r.id+' · '+(event.note||event.reason),event.hash)
    if(d.op==='withdraw')for(const target of new Set(r.events.filter(t=>t.action==='adopt').map(t=>t.target.id))){
       if(target!==project)db.audit(target,'lesson.withdrawn',r.id+' · 经验已撤回，本版引用仅作历史',event.hash)
    }
    return {event,active:active(r),automatic:false,changedDesign:false,authority:false}
 })
}
