// A slot identifies one native conversation. Its immutable links are the
// sequence of admitted attempts. State and receipt are read from the attempt
// ledger, never copied from a provider's last message or a client-supplied ID.
import {check} from '../../core/sources.mjs'
import {jsonHash} from './facts.mjs'
import {id} from '../store.mjs'
import {body,event} from './ledger.mjs'

export const primary=Object.freeze({provider:'codex',participant:'codex',purpose:'main',lane:'main'})
export const receiver=provider=>provider==='claude'?{...primary,participant:'claude',provider}:primary
export function activeReceiver(db,p,thread){
 const row=thread&&db.data.threads.read(p.id,thread)
 return receiver(row?.ui?JSON.parse(row.ui).model:null)
}
const denied='SCOPE_DENIED · 会话身份或用途不匹配，请回原对话核对记录。'
const stale='STALE_ATTEMPT · 会话已经有新的轮次，请刷新查看原记录。'
const nativeKey=(j,remote)=>jsonHash(['native',j.provider,remote])
const identity=(provider,account)=>jsonHash(['principal',provider,account])
const key=v=>typeof v==='string'&&v.length>0&&v.length<=160
const routeOf=(target,j)=>{
  const {participant,provider,lane,purpose}=target
  check(['main','private','joint'].includes(purpose)&&[participant,provider,lane].every(key),denied)
  const data={provider,participant,lane,purpose:j.tools?'tool':purpose,project:j.project,thread:j.thread,
    identity_key:identity(provider,j.account),profile_digest:j.dialog.profile,scope_digest:jsonHash(j.dialog.scope)}
  return {...data,route:jsonHash(data)}
}
export function sessionHead(db,p,thread,account,target){
  if(!account||!thread)return
  const row=db.data.sessions.latest(p.id,thread,{...target,identity:identity(target.provider,account)})
  if(!row)return
  const j=body(row),r=JSON.parse(row.req)
  if(!j.dialog||!r.dialog||j.request!==r.id||j.id!==r.dialog.attempt||j.requirement!==r.dialog.item||
     j.thread!==thread||j.project!==p.id||r.thread!==thread||j.account!==account||j.provider!==target.provider)return
  const matches=row.ownership!=='restored'&&row.scope_digest===jsonHash(j.dialog.scope)&&
    row.profile_digest===j.dialog.profile&&row.purpose===target.purpose&&
    !!j.remote&&nativeKey(j,j.remote)===row.native_hash&&db.data.sessions.newest(row.slot)===j.id
  return {j,r,matches,generation:row.generation,position:row.position_no}
}
function create(db,j,target,parent,kind,importing=false){
  const sessions=db.data.sessions
  const descriptor=routeOf(target,j)
  const native=j.remote?nativeKey(j,j.remote):null
  const previous=parent&&sessions.bound(parent.id)
  if(parent){
    const valid=previous?.slot&&previous.route===descriptor.route&&
      (previous.ownership!=='restored'||importing&&parent.recoveredAt&&j.recoveredAt)&&
      sessions.newest(previous.slot)===parent.id&&previous.native_hash===native&&native&&!j.tools&&
      parent.state==='returned'&&j.parentTurn===parent.turn&&parent.remote===j.remote&&
      parent.workspace===j.workspace&&parent.account===j.account&&parent.thread===j.thread&&parent.project===j.project
    if(!valid&&importing)return false
    check(valid,stale)
    sessions.link(j,previous.slot,previous.position_no+1,parent.id,kind)
    return {slot:previous.slot,generation:previous.generation}
  }
  if(native&&sessions.native(native)){
    if(importing)return false
    throw Error(denied)
  }
  const slot=id(),generation=sessions.generation(descriptor.route)+1
  sessions.insert({...descriptor,slot,generation,opened:j.created,native_hash:native})
  sessions.link(j,slot,1,null,kind)
  return {slot,generation}
}
export function linkDialog(db,j,target,parent){
  check(j.provider===target.provider&&key(j.account)&&j.dialog&&j.state==='queued',denied)
  const {slot,generation}=create(db,j,target,parent,'bound')
  event(db,j.project,j.request,j.id,'session.linked',{participant:target.participant,purpose:j.tools?'tool':target.purpose,
    generation,slot:jsonHash(slot),epoch:j.epoch,continued:!!parent})
}
export function attached(db,j){
  const binding=db.data.sessions.bound(j.id)
  if(!binding?.slot||binding.ownership!=='bound'||j.recoveredAt)return false
  const target=j.dialog.target
  return target&&binding.route===routeOf(target,j).route&&j.provider===target.provider&&j.epoch===binding.epoch&&
    j.request===binding.request&&binding.prior===(j.dialog.previous||null)&&db.data.sessions.newest(binding.slot)===j.id&&
    (j.remote?binding.native_hash===nativeKey(j,j.remote):!binding.native_hash)
}
export function identifySession(db,j,remote){
  check(key(remote)&&attached(db,j),denied)
  const sessions=db.data.sessions,{slot}=sessions.bound(j.id)
  const token=nativeKey(j,remote),owner=sessions.native(token)
  check(!owner||owner===slot,denied)
  check(sessions.identify(slot,token).changes===1,denied)
}
// Older versions did not have slots. Only reconstruct a chain from its
// explicit parent and matching remote references, never from names or dates.
export function inheritSessions(db){
  for(const row of db.data.sessions.unlinked()){
    const j=body(row),req=JSON.parse(row.req),task=JSON.parse(row.task)
    const parent=key(j.dialog?.previous)&&body(db.data.attempts.inProject(req.project,j.dialog.previous))
    const valid=j.provider==='codex'&&[j.created,j.account,j.dialog?.profile,j.dialog?.scope,j.dialog?.instance].every(key)&&
      !j.dialog.target&&req.dialog?.attempt===j.id&&req.dialog.item===task.id&&
      j.project===req.project&&j.thread===req.thread&&task.id===j.requirement&&task.request===req.id&&
      j.request===req.id&&(!j.dialog.previous||parent?.dialog)&&
      (!j.remote||key(j.remote))&&(!j.message||j.message.thread===j.remote&&j.message.turn===j.turn)
    if(valid&&create(db,j,primary,parent,j.recoveredAt?'restored':'legacy',true))continue
    db.data.sessions.link({...j,request:req.id},null,1,null,'ambiguous')
  }
}
// Public receipts are local, read-only projections. Do not return native
// session handles, account identifiers or the body of private events.
export function sessionReceipt(db,j){
  const row=db.data.sessions.bound(j.id)
  const origin=row?.slot?row.ownership:'ambiguous'
  const ack=!!(j.turn&&j.remote&&j.message?.item&&j.message.turn===j.turn&&j.message.thread===j.remote&&
    j.state==='returned'&&j.message.hash===j.receiveHash)
  return {origin,purpose:row?.purpose||null,generation:row?.generation,position:row?.position_no,
    continued:!!row?.prior,attempt:j.id,epoch:j.epoch,state:j.state,ack,started:!!j.started,nativeStart:!!j.turn,
    usage:j.usage?.totalTokens??null,received:!!j.ended,archived:origin==='ambiguous'||origin==='restored'||origin==='legacy'&&!!j.tools||!!j.recoveredAt}
}
