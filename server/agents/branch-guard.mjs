// One immutable group request, one child request per slot and generation.
// A child's primary key is derived from that triple. Both databases enforce it.
// No model response creates evidence, unlocks another scope or changes owners.
import {check} from '../../core/sources.mjs'
import {joinRoutes,routeProof} from './route-receipt.mjs'
import {dependencyProof} from './source-proof.mjs'
import {workEpoch} from '../native/silk.mjs'
import {body,event,findReq,findItem,storeAttempt,storeItem} from './ledger.mjs'
import {ownerStatus} from './handoff.mjs'
import {resolveSelection} from './attachments.mjs'
import {jsonHash as hash,snapshot} from './facts.mjs'
import {now} from '../store.mjs'

export const activePart=j=>['queued','paused','sending','running','stopping','unknown'].includes(j?.state)
export const wrong='STALE_ATTEMPT · 这组的原件、负责人或执行记录已变化，请返回原记录。'
export const denied='SCOPE_DENIED · 分工、字段或许可超出本次确认范围。'
export const branchId=(group,key,round)=>hash(['branch-v1',group,key,round]).slice(0,32)
export function branches(db,r){
  const all=db.data.requests.branches(r.project,r.thread,r.id).map(body)
  const current=new Map()
  for(const j of all){
    const b=j.branch
    check(b.group===r.id&&b.round===j.epoch&&j.request===branchId(r.id,b.key,j.epoch)&&
      j.project===r.project&&j.thread===r.thread&&b.plan===r.group.plan&&j.epoch===(current.get(b.key)?.epoch||0)+1,wrong)
    current.set(b.key,j)
  }
  const jobs=r.group.items.map(x=>current.get(x.key))
  check(jobs.every(Boolean),wrong)
  return {all,current,jobs,extra:current.get('explain')}
}
export function freshGroup(db,p,r){
  const o=ownerStatus(db,p,r.thread)
  return p.seq===r.seq&&p.id===r.project&&r.baseline.id===snapshot(p).id&&workEpoch(db,p.id)===r.group.basis&&
    !o.pending&&o.provider===r.group.owner&&o.epoch===r.group.epoch&&!!db.data.threads.openKind(p.id,r.thread)
}
const proven=j=>j?.state==='returned'&&j.partProof&&j.turn&&
  j.message?.thread===j.remote&&j.message.turn===j.turn&&j.message.item&&j.receiveHash===hash(j.answer)&&
  j.message.hash===j.receiveHash&&j.partProof.output===j.receiveHash&&j.partProof.input===hash(j.context)&&
  j.partProof.record===hash(j.branch)&&j.partProof.turn===j.turn
const intact=j=>proven(j)&&j.accept&&!j.recoveredAt
export function reduction(r,jobs,archive=false){
  if(!jobs.every(archive?proven:intact))return null
  const g=r.group
  const key=hash([r.id,g.plan,g.epoch,r.baseline.id,jobs.map(j=>[j.id,j.epoch,j.partProof])])
  if(g.kind==='ask'||g.kind==='suggest')return {key,state:'answered'}
  if(jobs.some(j=>j.sources?.[0]?.ref.type==='anchor'))return joinRoutes(g,jobs,key)
  const facts=jobs.map(j=>j.partProof)
  const a=facts.find(x=>x.field==='net'),b=facts.find(x=>x.field==='line')
  if(!a?.port||!b?.port||!facts.every(f=>f.object===g.proof&&f.link===a.link&&
     f.port===(f.field==='net'?a.port:b.port)))return null
  return {key,state:a.port===b.port?'match':'conflict',pad:a.pad,net:a.net,board:a.port,firmware:b.port,file:b.file,line:b.line}
}
export function authorizedPart(db,p,j){
 try{
  const b=j.branch,r=findReq(db,p.id,b.group)
  const {current,jobs}=branches(db,r)
  const spec=b.key==='explain'?{provider:r.group.owner,field:'both',via:'attached',dependencies:[]}:r.group.items.find(x=>x.key===b.key)
  if(!spec||!freshGroup(db,p,r)||current.get(b.key)?.id!==j.id||j.epoch!==b.round||
     j.provider!==spec.provider||b.field!==spec.field||b.via!==spec.via||!!j.tools!==(spec.via==='query')||
     b.key==='explain'&&(!b.result||reduction(r,jobs)?.key!==b.result)||
     j.dialog.target.purpose!=='joint'||j.dialog.target.lane!==r.id+'.'+b.key||
     j.remote&&j.parentTurn||!j.accept||j.recoveredAt||j.dialog.previous||
     j.contextHash!==hash(j.context)||b.intent!==hash(j.context.text)||b.plan!==r.group.plan||
     findReq(db,p.id,j.request).dialog.binding!==hash(b)||!spec.dependencies.every(k=>intact(current.get(k))))return false
  if(spec.field==='text')return !j.sources&&!j.context.facts
  const source=j.sources?.[0]
  if(j.sources?.length!==1||source.ref.proof!==r.group.proof||source.mode!==spec.field)return false
  const {fact}=resolveSelection(db,p,r.thread,source.ref,source.mode)
  return b.fact===hash(fact)&&(j.tools?!j.context.facts:hash(j.context.facts)===hash([fact]))
 }catch{return false}
}
export function certify(db,p,j){
  check(authorizedPart(db,p,j),wrong)
  const b=j.branch
  const a={output:j.receiveHash,input:j.contextHash,record:hash(b),turn:j.turn,field:b.field,
     via:b.via,calls:j.tools?.calls.length||0}
  if(j.sources){
    const {ref,mode}=j.sources[0],{value,fact}=resolveSelection(db,p,j.thread,ref,mode)
    const call=j.tools?.calls.find(c=>c.index===0&&c.proof===ref.proof&&c.turn===j.turn&&
      c.hash===hash(c.output)&&c.factHash===hash(fact))
    check(!j.tools||call,'VERIFY_FAILED · 没有本轮获准字段的读取回执，不能算已查。')
    Object.assign(a,{object:ref.proof,fact:b.fact,call:call?.callKey||null})
    if(ref.type==='anchor')Object.assign(a,routeProof(j,ref,mode,fact,call))
    if(['pin','quote'].includes(ref.type))a.source=dependencyProof(db,p,ref,value)
    if(ref.type==='pin'){
      check(value.physical&&value.focus?.pad?.number===ref.number&&value.net===ref.net&&
        value.line===ref.line&&value.hash===ref.firmware,wrong)
      a.link=hash([j.project,j.baseline,ref.docId,ref.objectId,ref.fileHash,ref.netlistHash,ref.firmware,ref.lineHash])
      if(mode==='net')Object.assign(a,{pad:fact.pad,net:fact.net,port:fact.port})
      if(mode==='line'){
        const port=fact.firmware.text.trim().split(/\s+/).at(-1)
        check(port===value.firmwarePin,wrong)
        Object.assign(a,{file:fact.firmware.file,line:fact.firmware.line,port})
      }
    }
  }
  j.partProof=a
}
export const dependency=(j,current)=>{
 const before=j.branch.dependencies.map(k=>current.get(k))
 return before.every(intact)?'ready':before.some(t=>!activePart(t)&&!intact(t))?'failed':'waiting'
}
// Waiting tickets do not occupy a runner. A missing prerequisite cannot
// automatically authorize a later run, even if its producer is retried.
export function settle(w,j){
  if(!j.branch)return
  const db=w.db,r=findReq(db,j.project,j.branch.group)
  const {current,jobs}=branches(db,r)
  if(current.get(j.branch.key)?.id!==j.id)return
  let again
  do{
    again=false
    for(const next of jobs){
      if(!['queued','paused'].includes(next.state)||!next.branch.dependencies.length)continue
      const ready=dependency(next,current)
      if(ready==='ready'&&next.state==='queued')db.data.queue.changeStatus('queued',next.id)
      if(ready!=='failed')continue
      next.state='failed';next.accept=false;next.ended=now();next.reason='前置项未完成，本项未发送。'
      w.retire(next);storeAttempt(db,next)
      storeItem(db,{...findItem(db,next.project,next.requirement),state:'blocked',reason:next.reason})
      event(db,next.project,r.id,next.id,'group.blocked',{epoch:next.epoch,reason:next.reason},'blocked')
      again=true
    }
  }while(again)
  const sum=reduction(r,jobs)
  if(sum&&j.branch.key!=='explain'&&freshGroup(db,db.read(r.project),r)){
    event(db,r.project,r.id,jobs[0].id,'group.reduced',{key:sum.key,state:sum.state,epoch:r.group.epoch},'reduce:'+sum.key)
  }
}
