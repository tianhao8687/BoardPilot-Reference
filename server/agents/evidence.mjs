// Only a verified project object can supply a value or clickable locator.
// Provider claims and engineering observations have separate provenance.
import {check} from '../../core/sources.mjs'
import {quoteTime} from '../../core/pricing.mjs'
import {dependencyProof} from './source-proof.mjs'
import {threadStamp} from '../threads.mjs'
import {inspectReference,currentMaterial} from '../references.mjs'
import {workEpoch} from '../native/silk.mjs'
import {now} from '../store.mjs'
import {findReq,event,body} from './ledger.mjs'
import {jsonHash as hash,snapshot} from './facts.mjs'
import {resolveSelection} from './attachments.mjs'
import {canSeeJob,identities} from './account-view.mjs'
import {branches,reduction,wrong,denied} from './branch-guard.mjs'
import {ownerStatus} from './handoff.mjs'

const mark=id=>'evidence:'+id
const currentSlot=(db,p,thread)=>db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread)
function fresh(db,p,r,old){
 const thread=r.thread,stamp=threadStamp(p)
 const base={thread,project:p.id,board:p.board,revision:p.rev,variant:p.variant,doc:p.g?.doc??null,stamp,pick:true}
 check(currentSlot(db,p,thread)&&old.projectId===p.id&&old.thread===thread&&old.board===p.board&&old.variant===p.variant,wrong)
 if(old.type==='pin'){
   check(old.docId==='pcb:'+p.g?.doc&&p.fw.target,wrong)
   return inspectReference(db,p,p.seq,{...base,kind:'pins',geometry:p.files.geometry.hash,firmware:p.files.fw.hash,
      lookup:{ref:old.ref,pin:old.number}})
 }
 const m=currentMaterial(db,p,thread,stamp,old.ref)
 check(!m.issue,wrong)
 return inspectReference(db,p,p.seq,{...base,kind:'price',key:old.ref,hash:m.hash,record:m.row.line,part:m.row.part,lookup:true})
}
function claim(j,proof){
 if(typeof j.answer!=='string'||j.answer.length>4096)return null
 try{
   const d=JSON.parse(j.answer)
   if(!d||typeof d!=='object'||Array.isArray(d))return null
   const x=d.observation
   if(!x)return d.question==='firmwareVersion'?{ask:true}:null
   const valid=Object.keys(x).sort().join()==='field,sourceId,value'&&x.field===proof.field&&x.sourceId==='source-1'&&
     typeof x.value==='string'&&/^P[A-Z]\d{1,2}$/.test(x.value)
   return {ask:d.question==='firmwareVersion',status:!valid?'unbound':x.value===proof.port?'agrees':'differs',
     ...(valid?{reported:x.value}:{}),actual:proof.port}
 }catch{return null}
}
const issueFor=(ref,p)=>{
 if(ref.type==='quote'){
   const row=p.parts.find(t=>t.ref===ref.ref)
   return row&&quoteTime(row).issue||'报价原行或适用条件无法确认'
 }
 return !p.fw?.target?'固件版本或构建目标未知':'原件不可用，或无法证明是同一块板、同一文档和引脚'
}
// A missing active build target is not a reason to guess one. Only expose
// a historical link if the complete *old* snapshot can be proven again.
function archivedPin(db,p,r,jobs,ref,base){
 if(ref.type!=='pin'||p.fw?.target||!p.fw||db.option('desktop-drift:'+p.id,null)||r.group.basis!==workEpoch(db,p.id))return
 const prior=previous(r,jobs)
 if(!prior?.target)return
 const history={...p,seq:r.seq,fw:{...p.fw,target:prior.target}}
 if(snapshot(history).id!==r.baseline.id)return
 const {value}=resolveSelection(db,history,r.thread,ref,jobs[0].sources[0].mode)
 if(hash(dependencyProof(db,history,ref,value))!==hash(prior))return
 const id=hash(['archive',r.id,p.seq,r.baseline.id,ref.proof,threadStamp(p)])
 return {view:{...base,id,proof:ref.proof,archive:true,fields:[...new Set(jobs.map(j=>j.partProof.field))]},
    value:{...value,archive:true,stamp:threadStamp(p),priorTarget:prior.target}}
}
function previous(r,jobs){
 const ref=jobs[0].sources[0].ref
 const before=jobs[0].partProof.source
 for(const j of jobs){
   const proof=j.partProof,s=j.sources?.[0],record=s?.ref||{}
   const {proof:key,...identity}=record
   check(key===r.group.proof&&key===ref.proof&&hash(identity)===key&&s.mode===proof.field&&proof.object===key&&
      proof.fact===j.branch.fact&&j.request&&j.baseline===r.baseline.id&&
      (j.tools?j.tools.calls.some(c=>c.callKey===proof.call&&c.hash===hash(c.output)&&c.proof===key&&
        c.factHash===proof.fact&&c.turn===j.turn):hash(j.context.facts?.[0])===proof.fact),wrong)
   check((!before&&!proof.source)||before&&hash(proof.source)===hash(before),wrong)
 }
 return before
}
export function assess(db,p,r,jobs,{transfer=false}={}){
 const first=jobs[0],ref=first?.sources?.[0]?.ref
 if(!ref||!['pin','quote'].includes(ref.type)||!jobs.every(j=>j.partProof&&j.state==='returned'))return
 const recorded=reduction(r,jobs,true)
 const base={type:ref.type,oldVersion:ref.revision,currentVersion:p.rev,oldSeq:r.seq,currentSeq:p.seq,oldLabel:ref.label,oldLine:ref.line,
    oldFirmware:ref.firmware?.slice(0,12),groups:jobs.length}
 const unknown=()=>({...base,state:'unavailable',reason:issueFor(ref,p),needs:[],rebound:[]})
 if(!recorded)return {view:unknown()}
 if(!currentSlot(db,p,r.thread))return
 try{
   let before=previous(r,jobs)
   check(!db.option('desktop-drift:'+p.id,null)&&r.group.basis===workEpoch(db,p.id),wrong)
   const same=p.seq===r.seq&&snapshot(p).id===r.baseline.id
   const value=same?resolveSelection(db,p,r.thread,ref,first.sources[0].mode).value:fresh(db,p,r,ref)
   const cur=value.citation
   check(cur?.proof&&cur.type===ref.type,wrong)
   const after=dependencyProof(db,p,cur,value)
   if(!before&&same)before=after
   check(before&&after.object===before.object&&!after.issue,wrong)
   if(!same)resolveSelection(db,p,r.thread,cur,first.sources[0].mode)
   const fields=[...new Set(jobs.map(j=>j.partProof.field))].filter(f=>['net','line','stock','usage'].includes(f))
   check(fields.length,wrong)
   // A second change is measured against the last locally verified input.
   // Only the material fingerprints travel forward, never an old grant.
   const entry=db.option(mark(r.id),null)
   const checked=entry&&entry.anchor===recorded.key&&entry.source?.object===before.object&&
     db.data.events.attemptHistory(p.id,first.id).some(e=>e.kind==='evidence.reread'&&hash(body(e))===hash(entry))?entry:null
   if(!same&&checked?.seq<p.seq)before=checked.source
   let diff=fields.filter(f=>after[f]!==before[f])
   if(same)check(!diff.length,wrong)
   const epoch=ownerStatus(db,p,r.thread)
   // Read-only transfer re-verifies the original receipts and the current
   // sources. It cannot operate, resume or alter a previous owner's jobs.
   const owned=(transfer||!epoch.pending&&epoch.provider===r.group.owner&&epoch.epoch===r.group.epoch)&&!jobs.some(j=>j.recoveredAt)
   const id=hash([r.id,recorded.key,p.seq,snapshot(p).id,after,cur.proof])
   const reviewed=checked?.id===id&&checked.seq===p.seq&&hash(checked.source)===hash(after)&&checked.proof===cur.proof
   if(reviewed)diff=checked.fields
   const needs=reviewed?[]:diff
   const rebound=!same?fields.filter(x=>!diff.includes(x)):[]
   const valid=owned&&!needs.length
   const history=jobs.map(j=>({provider:j.provider,key:j.branch.key,...claim(j,j.partProof)}))
   const claims=history.filter(x=>x.status==='unbound'||x.status==='differs')
   const state=!owned?'frozen':!valid?'review':r.group.kind==='check'?value.state:'answered'
   const view={...base,id,state,needs,rebound,reviewed,fields,proof:cur.proof,at:reviewed?checked.at:null,
      firmware:after.firmware?.slice(0,12),deadline:after.deadline,unit:after.unit,claims,
      versions:!same,old:recorded,changed:diff,object:after.object,scope:hash([after.object,after.relation,after.net,after.line])}
   if(ref.type==='pin'&&valid&&r.group.kind==='check'){
     check(value.physical&&['conflict','match'].includes(value.state)&&
       (value.boardPin===value.firmwarePin)===(value.state==='match'),wrong)
     view.comparison={state,pad:cur.ref+'.'+cur.number,net:cur.net,line:value.line,file:cur.file,
        board:value.boardPin,firmware:value.firmwarePin,target:after.target}
     if(state==='conflict'||history.some(x=>x.ask)){
       const visibility=hash([...new Set(jobs.map(j=>hash([j.provider,j.account])))].sort())
       view.question={id:hash([p.id,r.thread,snapshot(p).id,view.scope,visibility,'actual-firmware']),
         text:'样机实际烧录的是哪个固件版本？',providers:[...new Set(jobs.map(j=>j.provider))]}
     }
   }
   return {view,value,after}
 }catch{
    try{return archivedPin(db,p,r,jobs,ref,unknown())||{view:unknown()}}catch{return {view:unknown()}}
 }
}
export function resolveEvidence(db,p,d,write=false){
 const r=findReq(db,p.id,d.group)
 check(r.group&&r.thread===d.thread&&currentSlot(db,p,d.thread),denied)
 const {jobs}=branches(db,r),who=identities(db)
 check(jobs.every(j=>canSeeJob(j,who)),denied)
 const result=assess(db,p,r,jobs)
 const view=result?.view
 check(view?.id&&view.id===d.digest&&view.proof===d.proof&&result.value.citation.proof===d.proof,wrong)
 if(!write){
   check(view.fields.includes(d.field)&&(!view.needs.includes(d.field)||d.review===true),wrong)
   return {value:result.value,ref:result.value.citation,id:view.id,group:r.id,field:d.field}
 }
 check(d.confirm===true&&view.state==='review'&&view.needs.length&&d.fields&&hash(d.fields)===hash(view.needs)&&
    jobs.every(j=>!j.recoveredAt),wrong)
 const rec={id:view.id,proof:view.proof,anchor:view.old.key,seq:p.seq,fields:view.needs,at:now(),version:p.rev,source:result.after}
 db.set(mark(r.id),rec)
 event(db,p.id,r.id,jobs[0].id,'evidence.reread',rec,'reread:'+rec.id)
 return {group:r.id,rebound:view.rebound,reviewed:rec.fields,proof:rec.proof}
}
