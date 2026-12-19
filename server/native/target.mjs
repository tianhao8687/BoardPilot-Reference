// A directory lease protects an editor. This second claim protects the same
// PCB object even if two windows present byte-identical copies at other paths.
// Acquire inside the command transaction, before taking the directory lease.
import {check} from '../../core/sources.mjs'
import {jsonHash as hash} from '../agents/facts.mjs'
import {ownerStatus} from '../agents/handoff.mjs'
import {activeReceiver} from '../agents/sessions.mjs'
import {workEpoch} from './silk.mjs'
import {now} from '../store.mjs'

const busy='LEASE_BUSY · 这一处已有副本命令。等待原作业核对，不能换个目录再次执行。'
const changed='STALE_BASE · 工程、图层、图元、负责人或副本代次有变化，请重看原位置并另建预览。'
const name=key=>'copy-choice:'+key
const load=(db,key)=>db.option(name(key),null)
const targets=plan=>(plan?.ops||[]).filter(v=>v.kind==='move_text')
export function accountable(db,p,thread){
 if(!thread)return {thread:null,provider:null,epoch:0}
 const status=ownerStatus(db,p,thread)
 check(!status.pending&&db.data.threads.openKind(p.id,thread),changed)
 return {thread,provider:status.provider||activeReceiver(db,p,thread).provider,epoch:status.epoch}
}
export function targetKeys(db,p,j){
 const epoch=workEpoch(db,p.id)
 const origin=j.sourceJob?j.tree.files.find(t=>t.name===j.plan.target)?.hash:p.files.geometry?.hash
 const rows=targets(j.plan)
 if(rows.length)check(origin&&j.plan.doc===p.g?.doc&&j.plan.board===p.board,changed)
 return rows.map(op=>hash(['native-text',p.id,p.board,p.variant,p.rev,j.plan.doc,origin,epoch,op.id,op.from.layer,op.beforeHash])).sort()
}
export function bindTargets(db,p,j){
 const keys=targetKeys(db,p,j)
 if(!keys.length)return
 const thread=j.scope.silk?.thread||db.option('thread:'+p.id,null)
 const owner=accountable(db,p,thread)
 j.scope.selection={owner,epoch:workEpoch(db,p.id),keys,prior:keys.map(key=>load(db,key)?.id||null)}
}
function rowFor(db,p,j){
 const s=j.scope.selection
 check(s&&s.epoch===workEpoch(db,p.id)&&hash(targetKeys(db,p,j))===hash(s.keys)&&
   hash(s.owner)===hash(accountable(db,p,s.owner.thread)),changed)
 if(s.owner.thread)check(db.option('current')===p.id&&db.option('thread:'+p.id)===s.owner.thread,
    'SCOPE_DENIED · 请回到核对这份副本的原工程与对话。')
 return s
}
export function availableTarget(db,p,j){
 if(!targets(j.plan).length)return
 const s=rowFor(db,p,j)
 const head=db.data.native.currentRevision(p.id)
 check(!head?!j.sourceJob:head.job===j.sourceJob,changed)
 check(!db.data.native.unsettled(p.id)&&!db.data.native.activeJob(p.id),busy)
 for(const [i,key] of s.keys.entries()){
   const old=load(db,key)
   check(!old||old.closed&&['blocked','stale','quarantine'].includes(old.state),busy)
   check((old?.id||null)===s.prior[i],changed)
 }
}
export function claimTarget(db,p,j){
 if(!targets(j.plan).length)return
 availableTarget(db,p,j)
 const s=j.scope.selection
 const id=hash([j.id,j.copyId,j.digest,j.grant.id,s.owner,s.epoch])
 for(const [i,key] of s.keys.entries()){
   const old=load(db,key)
   check((old?.id||null)===s.prior[i],busy)
   const entry={id,job:j.id,state:'claimed',at:now(),closed:null}
   const result=old?db.data.native.exchangeTarget(name(key),old,entry):db.data.native.claimTarget(name(key),entry)
   check(result.changes===1,busy)
 }
 j.claimId=id
 db.data.native.record(j.id,now(),'target.claimed',{id,keys:s.keys,ownerEpoch:s.owner.epoch})
}
export function verifyTarget(db,p,j){
 if(!targets(j.plan).length)return
 const s=rowFor(db,p,j)
 check(j.claimId&&j.claimId===hash([j.id,j.copyId,j.digest,j.grant.id,s.owner,s.epoch]),changed)
 for(const key of s.keys){
   const row=load(db,key)
   check(row?.id===j.claimId&&row.job===j.id&&!row.closed,'LEASE_LOST · 图元已由别的任务接管，暂停并保留现场。')
 }
}
export function closeTarget(db,j){
 if(!j.claimId)return
 for(const key of j.scope.selection.keys){
   const old=load(db,key)
   check(old?.id===j.claimId&&old.job===j.id&&!old.closed,busy)
   const next={...old,state:j.state,closed:now()}
   check(db.data.native.exchangeTarget(name(key),old,next).changes===1,busy)
 }
}
export function mismatch(tree,j,inspect){
 try{
   const idx=inspect(tree,j.plan)
   for(const op of targets(j.plan)){
     const a=idx.rows.filter(v=>v.id===op.id&&v.type==='STRING')
     const v=a[0]?.value
     if(a.length!==1||v.text!==op.name)return op.name+' · 标识或文字已改变'
     if(v.layerId!==op.from.layer)return op.name+' · 所在图层已改变'
     if(v.x!==op.from.x||v.y!==op.from.y)return op.name+' · 起点已从 ('+op.from.x+', '+op.from.y+') 移到 ('+v.x+', '+v.y+') mil'
     if(hash(v)!==op.beforeHash)return op.name+' · 文字属性已变化'
   }
 }catch{return '板卡、文档或目录内容不符'}
 return '来源或依赖已变化'
}
