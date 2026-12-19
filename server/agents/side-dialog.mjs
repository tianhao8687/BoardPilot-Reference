// Private questions use fresh native sessions. Persistence and visibility are
// keyed separately so that even an adapter with no resume support is isolated.
import {createHmac,randomBytes} from 'node:crypto'
import {check} from '../../core/sources.mjs'
import {now,id} from '../store.mjs'
import {findAttempt,findReq,event} from './ledger.mjs'
import {snapshot,jsonHash as hash} from './facts.mjs'
import {ownerStatus} from './handoff.mjs'
import {canSeeJob,identities} from './account-view.mjs'
import {activePart,wrong,denied} from './branch-guard.mjs'
import {projectSelection} from './attachments.mjs'
import {dialogStatus,startDialog} from './dialog.mjs'
import {sessionReceipt} from './sessions.mjs'
import {allows} from './adapter.mjs'
import {privateRoom,contextFor,sideData} from './side-guard.mjs'
import {chosen,sharedLines,strand,statusOf,sentences,selectedThread} from './shared.mjs'

const seed=randomBytes(32)
const sign=data=>createHmac('sha256',seed).update(hash(data)).digest('hex')
const busy='CALL_UNKNOWN · 请先核对上次发送的结果。'
const recordKey=id=>'share:'+id
const validText=(s,required=true)=>typeof s==='string'&&(!required||!!s.trim())&&s.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)
function issue(data,hidden,d,confirm){
 const expires=confirm?d.expires:Date.now()+120000
 check(Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+120000,wrong)
 const digest=sign([data,hidden,expires])
 if(confirm)check(d.digest===digest&&d.consent===true,wrong)
 return {...data,expires,digest}
}
function controls(w,j){
 const c=w.capabilities(j.provider)
 return {interrupt:!!allows(c,j,'interrupt'),inspect:!!(j.remote&&allows(c,j,'inspect')&&!sessionReceipt(w.db,j).archived)}
}
function writable(w,j){
 const c=w.capabilities(j.provider)
 return w.sideEnabled&&w.enabled(j.provider)&&c.start&&!c.readOnly&&!sessionReceipt(w.db,j).archived&&
   !j.dialog.capabilities?.readOnly
}
export function sideView(w,p,d){
 const {draft,j,rows,safe}=privateRoom(w.db,p,d)
 const enabled=safe&&!!writable(w,j)
 return {provider:j.provider,origin:j.id,field:j.branch.field,label:j.sources?.[0].ref.label||null,
   version:draft.version,draft:draft.text,enabled,busy:rows.some(activePart),safe,original:statusOf(j),
   options:safe?sentences(j):[],records:rows.map(row=>({...statusOf(row),controls:controls(w,row),
      selected:row.side.attach,options:safe?sentences(row):[]}))}
}
export function saveSide(w,p,d){
 const {draft,j,name,safe}=privateRoom(w.db,p,d)
 check(safe&&writable(w,j)&&validText(d.text,false),denied)
 check(draft.version===d.version,'STALE_BASE · 这条私聊有较新的草稿。已保留另一处的内容。')
 const version=d.version+1
 w.db.set(name,{version,text:d.text})
 return {version}
}
export function chooseSentence(w,p,d,confirm=false){
 const db=w.db,{r,j,rows}=privateRoom(db,p,d)
 const run=check(rows.find(t=>t.id===d.runId),denied)
 const text=chosen(db,p,r,j,run,d.sentence)
 const owner=ownerStatus(db,p,r.thread)
 check(!owner.pending,wrong)
 const share={text,group:r.id,run:run.id,sentence:d.sentence,origin:j.id,provider:j.provider}
 const preview=issue({text,provider:j.provider,thread:r.thread,local:true},[share,p.id,p.seq,owner.epoch,owner.provider],d,confirm)
 if(!confirm)return preview
 const found=sharedLines(db,p,r.thread).find(t=>t.text===text&&t.group===r.id&&t.key===j.branch.key)
 if(found)return {thread:r.thread,request:found.id,existing:true}
 const request=id(),at=now(),base=snapshot(p)
 db.data.requests.create(request,p.id,r.thread,base.id,at,{id:request,project:p.id,thread:r.thread,seq:p.seq,at,baseline:base,
    refs:[],scope:{},selected:'',plan:{source:'带回主对话',requirements:[],constraints:[],unknown:[],preview:true},shared:share})
 event(db,p.id,request,null,'shared.selected',{provider:j.provider,digest:hash(text)},'selected')
 return {thread:r.thread,request}
}
export function withdrawShare(w,p,d){
 const db=w.db,r=findReq(db,p.id,d.line)
 check(d.confirm===true&&r.shared&&r.thread===d.thread&&selectedThread(db,p,d.thread)&&
    canSeeJob(findAttempt(db,p.id,r.shared.origin),identities(db)),denied)
 db.set(recordKey(r.id),{at:now()})
 event(db,p.id,r.id,null,'shared.withdrawn',{},'withdraw')
 return {thread:r.thread,request:r.id}
}
function project(w,p,d,confirm){
 const db=w.db,{kind,thread,receivers}=d
 check(w.sideEnabled&&Array.isArray(receivers)&&receivers.length>0&&receivers.length<=(kind==='answer'?2:1)&&
   new Set(receivers).size===receivers.length&&validText(d.text),denied)
 const {allowed,room,spec,excerpt,source}=sideData(db,p,d)
 const {lane}=spec
 if(room){
   check(!d.line&&!d.question&&writable(w,room.j)&&room.draft.version===d.version&&room.draft.text===d.text,wrong)
 }else check(d.version===undefined,denied)
 const prior=strand(db,p,thread,lane)
 const rows=receivers.map(provider=>{
   check(allowed.includes(provider),denied)
   check(!prior.some(j=>j.provider===provider&&(activePart(j)||kind==='answer'&&j.state==='returned'&&!j.recoveredAt)),busy)
   const target={provider,participant:provider,purpose:kind==='private'?'private':'joint',lane}
   const c=w.capabilities(provider),enabled=w.enabled(provider)
   const s=dialogStatus(db,p,thread,enabled,c,target)
   check(s.ready&&c.start&&!c.readOnly&&(!source||c.attach),denied)
   if(source?.ref.type==='anchor')check(kind==='private'&&process.env.BOARDPILOT_OFFLINE==='1'&&
     room?.j.dialog.host==='replay'&&s.version==='replay',denied)
   const selection=source?{...projectSelection(db,p,thread,[source.ref],[{proof:source.ref.proof,mode:source.mode}]),
       refs:[source.ref],selection:[{proof:source.ref.proof,mode:source.mode}]}:null
   const recipient={provider,name:s.name,alias:s.alias,model:s.model,limitUSD:c.budgetUSD??null}
   return {recipient,target,selection,enabled,c,s}
 })
 const data={kind,thread,recipients:rows.map(t=>t.recipient),count:rows.length,excerpt:excerpt||null,text:d.text,
   fact:rows[0].selection?.facts[0]||null,simulated:process.env.BOARDPILOT_OFFLINE==='1'}
 const hidden=[p.id,spec,rows.map(({s,c})=>[s.previous,s.session,c]),d.version??null]
 return {view:issue(data,hidden,d,confirm),rows,room,spec}
}
export const previewSide=(w,p,d)=>project(w,p,d,false).view
export function confirmSide(w,p,d){
 const {view,rows,room,spec}=project(w,p,d,true)
 check(d.count===view.count,denied)
 const {thread,kind,text}=view
 const jobs=rows.map(({target,selection,enabled,c,s})=>{
   const {provider}=target
   const record={...spec,provider,permission:hash(spec),consent:view.digest,text:hash(text),allowUntil:Date.now()+300000}
   const side={record,selection,history:contextFor(kind,view.excerpt)}
   const run=startDialog(w.db,p,{thread,provider,text,consent:true,fresh:true,version:0,
      alias:s.alias,session:s.session,previous:s.previous,requestId:d.requestId},enabled,false,c,null,target,null,null,side)
   return {attempt:run.attempt,provider}
 })
 if(room)w.db.set(room.name,{text:'',version:d.version+1})
 return {thread,jobs,...room?{version:d.version+1}:{}}
}
export function sideAction(w,p,d,after){
 const j=findAttempt(w.db,p.id,d.runId)
 check(j.side&&j.thread===d.thread&&selectedThread(w.db,p,d.thread)&&d.confirm===true&&
     ['interrupt','withdraw','reconcile'].includes(d.action)&&canSeeJob(j,identities(w.db))&&!j.recoveredAt,denied)
 if(j.side.kind==='private')check(privateRoom(w.db,p,d).lane===j.side.lane,denied)
 else check(j.side.kind==='forward'?d.line===j.side.line:d.question===j.side.question,denied)
 return w.control(p,{op:d.action,thread:d.thread,item:j.requirement,attempt:j.id,epoch:j.epoch},after)
}
