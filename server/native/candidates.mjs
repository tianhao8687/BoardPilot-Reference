// Reading a reply can expose a comparison link, never an edit. Rebuild the
// two suggestions from their receipts when that link is actually followed.
import {check} from '../../core/sources.mjs'
import {id,now} from '../store.mjs'
import {body,findAttempt,findReq} from '../agents/ledger.mjs'
import {canSeeJob,identities} from '../agents/account-view.mjs'
import {branches,freshGroup,reduction} from '../agents/branch-guard.mjs'
import {snapshot,jsonHash as hash} from '../agents/facts.mjs'
import {checkedFields} from './proposal.mjs'
import {signature} from './orders.mjs'
import {silkPreview,checkedSilk,relativeSilk,workEpoch} from './silk.mjs'
import {accountable,availableTarget,bindTargets} from './target.mjs'

const slot=anchor=>'silk-compare:'+anchor
const denied='SCOPE_DENIED · 只允许核对原对话中同一处顶层文字的两种位移。'
const changed='STALE_BASE · 来源、负责人或改动记录已变化。请按当前板卡重新预览。'
const same=(a,b)=>hash(a)===hash(b)
const jobOf=(db,p,key)=>body(check(db.data.native.plan(p.id,key),denied))
const current=(db,p,t)=>db.option('current')===p.id&&db.option('thread:'+p.id)===t&&db.data.threads.openKind(p.id,t)
const manual='local'

function offerFor(db,p,j,ref,fact){
  check(j.state==='returned'&&j.accept&&!j.side&&!j.recoveredAt&&j.turn&&j.message?.turn===j.turn&&
    j.message.thread===j.remote&&j.message.item&&hash(j.answer)===j.receiveHash&&j.message.hash===j.receiveHash&&
    j.contextHash===hash(j.context)&&canSeeJob(j,identities(db))&&j.baseline===snapshot(p).id&&
    j.dialog?.basis===workEpoch(db,p.id)&&j.sources?.length===1&&j.sources[0].mode==='position'&&same(j.sources[0].ref,ref),changed)
  const origin={provider:j.provider,attempt:j.id,output:j.receiveHash,simulated:j.dialog.host==='replay'}
  if(j.tools){
    return j.tools.calls.filter(c=>c.name==='propose_change'&&c.output?.preview).map(c=>{
      const q=jobOf(db,p,c.output.preview),s=q.scope.silk
      check(c.index===0&&c.proof===ref.proof&&c.turn===j.turn&&hash(c.output)===c.hash&&c.factHash===hash(fact)&&
        q.state==='proposed'&&q.scope.previewOnly&&q.digest===signature(q)&&same(s.ref,ref)&&
        same(s.origin,{attempt:j.id,request:j.request,turn:j.turn})&&same(q.plan.silk.requestedUM,c.output.requestedUM),changed)
      return {...origin,proposal:q.id,move:s.move}
    })
  }
  check(same(j.context.facts,[fact])&&typeof j.answer==='string'&&j.answer.length<=1200,denied)
  const answer=JSON.parse(j.answer)
  checkedFields(answer,['move','moves','reason'])
  check(Object.hasOwn(answer,'move')!==Object.hasOwn(answer,'moves')&&
     (answer.reason===undefined||typeof answer.reason==='string'&&answer.reason.length<=300),denied)
  const moves=answer.move?[answer.move]:answer.moves
  check(Array.isArray(moves)&&moves.length>=1&&moves.length<=2,denied)
  return moves.map(move=>({...origin,move}))
}
function offered(db,p,r){
  check(!r.side&&!r.branch&&current(db,p,r.thread)&&p.seq===r.seq&&r.baseline.id===snapshot(p).id,changed)
  let jobs
  if(r.group){
    jobs=branches(db,r).jobs
    check(['suggest','ask'].includes(r.group.kind)&&freshGroup(db,p,r)&&reduction(r,jobs)?.state==='answered',changed)
  }else{
    const j=findAttempt(db,p.id,r.dialog.attempt),owner=accountable(db,p,r.thread)
    check(!j.branch&&!j.side&&j.request===r.id&&j.thread===r.thread&&owner.provider===j.provider&&
      owner.epoch===(j.handoff?.receipt?.epoch??j.dialog.owner?.epoch??0),changed)
    jobs=[j]
  }
  const ref=jobs[0].sources[0].ref
  const {idx,fact}=checkedSilk(db,p,ref,r.thread)
  const choices=jobs.flatMap(j=>offerFor(db,p,j,ref,fact))
  check(choices.length===2&&(!r.group||r.group.kind==='ask'||new Set(choices.map(c=>c.attempt)).size===2),denied)
  for(const {move} of choices)relativeSilk(idx,ref,move)
  return {ref,choices,seal:hash([r.id,r.thread,ref,choices])}
}
function checkedPair(db,p,anchor,thread,digest){
  const record=db.option(slot(anchor),null)
  check(record&&record.digest===hash(record.value)&&(!digest||digest===record.digest),changed)
  const v=record.value
  check(v.thread===thread&&v.project===p.id&&v.anchor===anchor&&current(db,p,thread),denied)
  if(v.seal){
    const ids=identities(db)
    for(const c of v.rows){
      const j=findAttempt(db,p.id,c.attempt)
      check(canSeeJob(j,ids)&&j.thread===thread&&!j.side&&j.receiveHash===c.output,denied)
    }
  }
  return record
}
export function checkReplay(db,p,receipt){
  const {anchor,thread,digest}=receipt
  check(digest&&same(summary(checkedPair(db,p,anchor,thread,digest)),receipt),denied)
}
export function visibleCandidate(db,p,j){
  const s=j.scope.silk,anchor=s?.origin?.comparison
  try{
    if(anchor)checkedPair(db,p,anchor,s.thread)
    else if(s?.origin?.attempt){
      const a=findAttempt(db,p.id,s.origin.attempt)
      return canSeeJob(a,identities(db))&&a.thread===s.thread&&!a.side
    }
    return true
  }catch{return false}
}
const summary=({value:v,digest})=>({anchor:v.anchor,thread:v.thread,digest,label:v.ref.ref,simulated:v.rows.some(c=>c.simulated),
  choices:v.rows.map(({provider,move})=>({provider,move}))})
export function comparisonFor(db,p,r,jobs){
  try{
    const saved=db.option(slot(r.id),null)
    if(saved)return summary(checkedPair(db,p,r.id,r.thread))
    if(!jobs?.length||jobs[0].sources?.[0]?.ref.type!=='silk'||jobs.some(j=>j.state!=='returned'))return
    const {choices,ref,seal}=offered(db,p,r)
    return {anchor:r.id,thread:r.thread,label:ref.ref,seal,simulated:choices.some(c=>c.simulated),
      choices:choices.map(({provider,move})=>({provider,move}))}
  }catch{return}
}

export function compareSilk(db,p,d){
  const {thread}=d
  check(current(db,p,thread),denied)
  const owner=accountable(db,p,thread)
  let anchor,choices,ref,seal=null
  if(d.anchor){
    checkedFields(d,['op','v','thread','requestId','anchor','seal'])
    const r=findReq(db,p.id,d.anchor)
    check(r.thread===thread&&typeof d.seal==='string',denied)
    const data=offered(db,p,r)
    check(data.seal===d.seal,changed)
    anchor=r.id;ref=data.ref;choices=data.choices;seal=data.seal
    if(db.option(slot(anchor),null)){
      const prior=checkedPair(db,p,anchor,thread)
      check(prior.value.seal===seal,changed)
      return summary(prior)
    }
  }else{
    checkedFields(d,['op','v','thread','requestId','ref','moves'])
    check(Array.isArray(d.moves)&&d.moves.length===2,denied)
    ref=d.ref;anchor=id()
    choices=d.moves.map(move=>({provider:manual,move}))
  }
  const {idx}=checkedSilk(db,p,ref,thread)
  const plans=choices.map(c=>relativeSilk(idx,ref,c.move))
  check(!same(plans[0].silk.toUM,plans[1].silk.toUM),'INVALID_POSITION · 两个方案取整后位置相同。请更改一种位移。')
  const at=now(),base=snapshot(p)
  let selection
  const rows=choices.map(c=>{
    const q=silkPreview(db,p,thread,ref,c.move,{comparison:anchor,provider:c.provider})
    const candidate={plan:q.plan,scope:{silk:q.scope.silk}}
    bindTargets(db,p,candidate)
    if(!selection)selection=candidate.scope.selection
    check(same(selection,candidate.scope.selection)&&same(owner,selection.owner),changed)
    return {...c,job:q.id,digest:q.digest}
  })
  const value={anchor,at,project:p.id,thread,base:base.id,seq:p.seq,ref,selection,rows,seal}
  const record={value,digest:hash(value)}
  check(db.data.native.claimTarget(slot(anchor),record).changes===1,changed)
  if(!d.anchor){
    db.data.requests.create(anchor,p.id,thread,base.id,at,{id:anchor,project:p.id,thread,seq:p.seq,at,baseline:base,
      refs:[],scope:{},selected:'',comparison:record.digest,
      plan:{source:'比较 '+ref.ref+' 的两种丝印位移',requirements:[],constraints:[],unknown:[],preview:true}})
  }
  db.audit(p.id,'silk-compare','两种位移已核对，未创建副本',record.digest)
  return summary(record)
}

function matching(db,p,v,q){
  const s=q.scope.silk
  check(q.digest===signature(q)&&q.scope.previewOnly&&q.project===v.project&&q.seq===v.seq&&q.base===v.base&&
    q.tree.hash===v.ref.fileHash&&s.thread===v.thread&&s.origin.comparison===v.anchor&&same(s.ref,v.ref)&&
    v.rows.some(c=>c.digest===q.digest&&c.job===q.id&&c.provider===s.origin.provider&&same(c.move,s.move)),changed)
}
function currentBasis(db,p,v){
  check(v.base===snapshot(p).id&&v.seq===p.seq&&v.selection.epoch===workEpoch(db,p.id)&&
    same(v.selection.owner,accountable(db,p,v.thread)),changed)
  if(v.seal)check(offered(db,p,findReq(db,p.id,v.anchor)).seal===v.seal,changed)
  return checkedSilk(db,p,v.ref,v.thread).idx
}
function reasonFor(db,p,row){
  if(!row.attempt||row.proposal)return null
  const j=findAttempt(db,p.id,row.attempt)
  check(hash(j.answer)===row.output,changed)
  const reason=JSON.parse(j.answer).reason
  return typeof reason==='string'?reason.trim():null
}
export function compareDetail(db,p,d,qualified){
  checkedFields(d,['op','v','requestId','thread','anchor','digest'])
  check(typeof d.digest==='string'&&d.digest,denied)
  const record=checkedPair(db,p,d.anchor,d.thread,d.digest),v=record.value
  const jobs=v.rows.map(row=>jobOf(db,p,row.job))
  jobs.forEach(q=>matching(db,p,v,q))
  let problem=''
  try{
    const idx=currentBasis(db,p,v)
    jobs.forEach(q=>check(same(q.plan,relativeSilk(idx,v.ref,q.scope.silk.move)),changed))
    availableTarget(db,p,{plan:jobs[0].plan,scope:{selection:v.selection}})
  }catch(e){problem=e.message.startsWith('LEASE_BUSY')?'已有副本作业，请先核对原记录。':'工程、提案或负责人已变化，仅显示当时的记录。'}
  const {border,silk,target,ops,doc,toleranceUM}=jobs[0].plan
  const missing=[...border?[]:['可核对的板框'],'文字轮廓','周围障碍物的完整几何','丝印间隙规则']
  return {...summary(record),at:v.at,revision:v.ref.revision,board:v.ref.board,doc,object:v.ref.objectId,
    hash:v.ref.fileHash,name:target,line:v.ref.line,border,layer:silk.layer,unit:silk.unit,axes:silk.axes,
    fromUM:silk.fromUM,fromMil:{x:ops[0].from.x,y:ops[0].from.y},toleranceUM,protectedAtoms:silk.protectedAtoms,
    missing,clearance:'unknown',problem,choices:jobs.map((q,i)=>({
      provider:v.rows[i].provider,reason:reasonFor(db,p,v.rows[i]),move:v.rows[i].move,job:q.id,digest:q.digest,preview:q.plan.silk,
      allowed:!!qualified&&!problem&&q.state==='proposed',state:q.state,warnings:q.plan.warnings,ancillary:q.plan.ops[0].ancillary
    }))}
}
// A selection never mints an approval. Bind the original pair *and* the exact
// chosen job to a separate directory proposal and recheck it at each write.
export function checkSelection(db,p,q,choice,selection){
  const anchor=q.scope.silk.origin?.comparison
  if(!anchor){checkedFields(choice,['job','digest']);return}
  checkedFields(choice,['job','digest','anchor','comparisonDigest'])
  check(choice.anchor===anchor&&choice.comparisonDigest&&choice.job===q.id&&choice.digest===q.digest,denied)
  const {value:v}=checkedPair(db,p,anchor,q.scope.silk.thread,choice.comparisonDigest)
  matching(db,p,v,q)
  check(q.state==='proposed'&&(!selection||same(selection,v.selection)),changed)
  const idx=currentBasis(db,p,v)
  check(same(q.plan,relativeSilk(idx,v.ref,q.scope.silk.move)),changed)
  return {job:q.id,digest:q.digest,anchor,comparisonDigest:choice.comparisonDigest}
}
