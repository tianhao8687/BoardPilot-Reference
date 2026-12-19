// Only sentences explicitly retained by the user enter main history.
// Neither the source answer nor the draft is stored on the public request.
import {check} from '../../core/sources.mjs'
import {body,findAttempt,findReq,publicError} from './ledger.mjs'
import {snapshot,jsonHash as hash} from './facts.mjs'
import {canSeeJob,identities} from './account-view.mjs'
import {resolveSelection} from './attachments.mjs'
import {workEpoch} from '../native/silk.mjs'

const unavailable='SCOPE_DENIED · 原私聊、所选原句或身份已改变。'
export const selectedThread=(db,p,thread)=>db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread)
const complete=j=>j?.state==='returned'&&j.turn&&j.remote&&j.message?.item&&
  j.message.thread===j.remote&&j.message.turn===j.turn&&typeof j.answer==='string'&&
  j.message.hash===j.receiveHash&&j.receiveHash===hash(j.answer)&&hash(j.context)===j.contextHash
export const goodReply=j=>complete(j)&&j.accept&&!j.recoveredAt
export const sentences=j=>{
 if(!goodReply(j))return []
 return (j.answer.match(/[^。！？!?\r\n]+[。！？!?]?/gu)||[]).map(s=>s.trim()).filter(s=>s&&s.length<=1500&&
   publicError(s,1600)===s&&!/[\0-\x08\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|(?:ignore .*?previous|忽略.{0,8}(指令|规则)|<\/?(?:system|assistant|tool|developer)|github_pat_|-----BEGIN|密钥|口令|密码|[a-z]+:\/\/|[a-z]:[\\/])/i.test(s))
   .map((text,index)=>({text,id:hash([j.id,j.receiveHash,index,text])}))
}
export const roomFor=(r,j)=>hash(['private',r.project,r.thread,r.id,j.branch.key,j.id,j.provider,j.account])
export function hasSource(db,p,r,j){
 try{
   if(!r.group||!goodReply(j)||!j.partProof||j.thread!==r.thread||j.project!==p.id||j.branch.group!==r.id||
      !canSeeJob(j,identities(db))||j.baseline!==r.baseline.id||r.baseline.id!==snapshot(p).id||
      r.seq!==p.seq||r.group.basis!==workEpoch(db,p.id)||db.option('desktop-drift:'+p.id,null)||
      j.partProof.record!==hash(j.branch)||j.partProof.output!==j.receiveHash||j.partProof.input!==j.contextHash)return false
   if(!j.sources)return j.branch.field==='text'
   const {ref,mode}=j.sources[0]
   return r.group.proof===ref.proof&&j.partProof.field===mode&&
     j.partProof.fact===hash(resolveSelection(db,p,r.thread,ref,mode).fact)
 }catch{return false}
}
export function chosen(db,p,r,src,j,token){
 check(hasSource(db,p,r,src)&&j.side?.kind==='private'&&j.side.lane===roomFor(r,src)&&j.side.origin===src.id&&
   j.thread===r.thread&&j.side.group===r.id&&j.provider===src.provider&&j.account===src.account&&
   j.baseline===r.baseline.id&&canSeeJob(j,identities(db))&&
   findReq(db,p.id,j.request).dialog.binding===hash(j.side),unavailable)
 return check(sentences(j).find(o=>o.id===token),unavailable).text
}
export function sharedLine(db,p,r){
 try{
   const a=r.shared
   if(!a||r.project!==p.id||db.option('share:'+r.id,null))return null
   const root=findReq(db,p.id,a.group),j=findAttempt(db,p.id,a.run),src=findAttempt(db,p.id,a.origin)
   if(root.thread!==r.thread||r.baseline.id!==root.baseline.id||a.provider!==src.provider||r.seq!==root.seq||
     a.text!==chosen(db,p,root,src,j,a.sentence))return null
   return {id:r.id,text:a.text,provider:a.provider,group:root.id,key:src.branch.key}
 }catch{return null}
}
export function sharedLines(db,p,thread){
 return db.data.requests.shared(p.id,thread).map(body).map(r=>sharedLine(db,p,r)).filter(Boolean)
}
export const inboxFor=(kind,id)=>hash([kind,id])
export function strand(db,p,thread,lane){
 const actors=identities(db)
 return db.data.requests.side(p.id,thread,lane).map(body).filter(j=>j.thread===thread&&j.side?.lane===lane&&
    j.project===p.id&&canSeeJob(j,actors))
}
export const statusOf=j=>({id:j.id,state:j.state,provider:j.provider,created:j.created,
  text:j.context?.text,answer:complete(j)&&(j.accept||j.recoveredAt)?j.answer:null,reason:j.reason||null,archived:!!j.recoveredAt})
export function shareView(db,p,r){
 const line=sharedLine(db,p,r)
 const hidden=db.option('share:'+r.id,null)
 const history=strand(db,p,r.thread,inboxFor('forward',r.id))
 const replies=line?history.map(statusOf):history.filter(j=>['queued','sending','running','stopping','unknown'].includes(j.state))
    .map(({id,state,provider})=>({id,state,provider}))
 return {id:r.id,at:r.at,thread:r.thread,project:p.id,plan:r.plan,items:[],complete:false,
   shared:line?{...line,replies}:{id:r.id,blocked:true,withdrawn:!!hidden,replies}}
}
