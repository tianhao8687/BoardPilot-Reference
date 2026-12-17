import {nativeMove} from '../../core/native-move.mjs'
import{check}from'../../core/sources.mjs'
import{id,now}from'../store.mjs'
import{findReq,event,storeItem,body}from'../agents/ledger.mjs'
import{inputKey,jsonHash,snapshot}from'../agents/facts.mjs'
import{assertThreadRefs}from'../threads.mjs'

export function signature(j){
 return jsonHash({key:j.project,seq:j.seq,id:j.id,base:j.base,pathKey:j.tree.pathKey,source:j.tree.hash,plan:j.plan,
  version:j.version,copyId:j.copyId,sourceJob:j.sourceJob||null,scope:j.scope})
}

const kind=op=>op.kind==='move_component'?'layout':op.kind==='move_text'?'silk':null
export function assertGeometry(req,plan,p){
 const roles=req.plan.requirements.map(t=>t.role)
 check(!req.nativeOrder&&req.project===p.id&&req.baseline.id===snapshot(p).id,'STALE_BASE · 请在当前版重新委托')
 check(!req.archived&&!req.superseded,'STALE_ATTEMPT · 委托已归档或被替代')
 check(plan.ops.length&&plan.ops.every(t=>kind(t)&&roles.includes(kind(t))),'SCOPE_DENIED · 当前委托未包含全部目标动作，不能用其他任务授权写板')
 check(!req.plan.unknown?.length,'AMBIGUOUS_TARGET · 仍有未分配的要求，请先澄清原句')
 const declared=req.plan.move
 check(declared?.kind==='native-relative'&&declared.actions?.length,'SCOPE_DENIED · 原委托未绑定可核验的原生图元。请在当前板写明位号、丝印原文和位移，另建委托。')
 const derived=nativeMove(p,req.plan.source)
 check(!derived.error&&jsonHash(derived)===jsonHash(declared),'STALE_BASE · 原句、板图或目标发生了变化，需重新确认')
 check(derived.actions.length===plan.ops.length&&new Set(plan.ops.map(t=>t.id)).size===plan.ops.length,'SCOPE_DENIED · 预览动作必须与原委托逐项对应，不得增减')
 for(const a of derived.actions){
    const op=plan.ops.find(t=>t.id===a.id)
    check(op&&op.name===a.name&&op.kind===a.kind&&op.at.x===a.from&&op.at.y===a.yBefore,'SCOPE_DENIED · 请核对 '+a.name+' 的名称、原生 ID 和修改前位置')
    check(op.mode===a.mode&&op.delta.x===a.x&&op.delta.y===a.y&&op.to?.x===a.from+a.x&&op.to?.y===a.yBefore+a.y,'SCOPE_DENIED · '+a.name+' 的基准、方向或距离与委托不同')
 }
}
export function checkLinked(db,p,job){
 if(!job?.scope?.linked)return
 const origin=findReq(db,p.id,job.scope.linked)
 check(!job.sourceJob&&job.tree?.hash&&(!p.observation?.source||p.observation.source===job.tree.hash),'STALE_BASE · 请使用本轮委托对应的原始工程。若要继续副本，请先导入新版再委托。')
 check(!db.one("SELECT 1 FROM bp_requests WHERE project=? AND json_extract(body,'$.revision.parent')=?",p.id,origin.id),
    'STALE_ATTEMPT · 该委托已有后续修订，请关联新版本')
 assertThreadRefs(db,p,origin.refs)
 assertGeometry(origin,job.plan,p)
}
export function newOrder(db,p,old,j){
 const initial=findReq(db,p.id,old.scope.linked)
 check(initial.baseline.id===snapshot(p).id&&old.seq===p.seq&&initial.thread&&!initial.plan.constraints.some(t=>t.key==='board'),'STALE_BASE · 原委托已换版或明确要求整板不动')
 check(!db.one("SELECT 1 FROM bp_requests WHERE project=? AND json_extract(body,'$.nativeOrder.preview')=?",p.id,old.id),'STALE_ATTEMPT · 该预览已有后续执行委托，不能重复建立')
 check(!db.one("SELECT 1 FROM bp_native_plans WHERE project=? AND json_extract(body,'$.scope.linked')=? AND json_extract(body,'$.scope.order') IS NOT NULL AND state NOT IN ('revoked','blocked','quarantine','stale')",p.id,initial.id),'STALE_ATTEMPT · 原委托已有执行单，请先打开原单核对。')
 const thread=db.one('SELECT id FROM bp_threads WHERE id=? AND project=?',initial.thread,p.id)
 check(thread,'WRONG_PROJECT · 对话不属于当前工程')
 assertThreadRefs(db,p,initial.refs)
 assertGeometry(initial,j.plan,p)
 const roles=j.plan.ops.map(kind)
 check(roles.length===2&&roles.includes('layout')&&roles.includes('silk')&&old.scope.previewOnly&&old.state==='proposed'&&jsonHash(j.plan)===jsonHash(old.plan),'SCOPE_DENIED · 必须与已查看的位置和丝印整组预览相同')
 const req=id(),at=now()
 const names=j.plan.ops.map(o=>o.name+' (ΔX '+o.delta.x+'、ΔY '+o.delta.y+' µm)')
 const source='仅在评审副本调整 '+names.join(' 与 ')+'。固件、网络与安装孔保持不动。'
 const constraints=[{key:'firmware',text:'固件保持不动'},{key:'holes',text:'安装孔保持不动'}]
 const requirements=j.plan.ops.map(o=>({role:kind(o),title:kind(o)==='silk'?'丝印 · '+o.name:'位置 · '+o.name,provider:'eda',
    key:kind(o)+'|eda',required:true,dependencies:kind(o)==='silk'?['layout|eda']:[],spans:[{text:o.name,start:source.indexOf(o.name),end:source.indexOf(o.name)+o.name.length}]}))
 const plan={source,preview:false,requirements,constraints,excluded:[],unknown:[],complete:false}
 const nativeOrder={preview:old.id,previous:initial.id,previewDigest:old.digest,job:j.id,targets:j.plan.ops.map(t=>t.id),firmware:p.files.fw?.hash||null}
 const r={id:req,project:p.id,seq:p.seq,thread:initial.thread,refs:initial.refs,baseline:snapshot(p),at,plan,nativeOrder,scope:{}}
 db.sql('INSERT INTO bp_requests VALUES(?,?,?,?,?,?)',req,p.id,r.thread,r.baseline.id,at,JSON.stringify(r))
 for(const t of requirements)storeItem(db,{...t,id:id(),input:inputKey(p,t.role,{},plan),request:req,project:p.id,epoch:0,budget:0,state:'planned',native:j.id,reason:'范围已固定，尚未批准。请在变更页核对。'})
 db.sql('UPDATE bp_threads SET updated=? WHERE id=?',at,r.thread)
 event(db,p.id,req,null,'geometry.reissued',nativeOrder)
 event(db,p.id,initial.id,null,'geometry.child',{request:req,preview:old.id,job:j.id})
 return req
}
export function syncOrder(db,j){
 if(!j.scope?.order)return
 const r=findReq(db,j.project,j.scope.order)
 check(r.nativeOrder?.job===j.id&&r.nativeOrder.previous===j.scope.linked&&r.baseline.id===j.base,'SCOPE_DENIED · 位置丝印与委托未绑定')
 const final=['review','uncertain','stale','quarantine','blocked','revoked'].includes(j.state)
 const state=j.state==='review'?'verified':final?'blocked':j.state==='proposed'||j.state==='approved'?'planned':'active'
 const why=j.reason||(j.state==='approved'?'已批准，尚未执行。':state==='active'?'正在制作及核对副本。':'请先在变更页核对并批准。')
 for(const row of db.all('SELECT body FROM bp_requirements WHERE request=?',r.id)){
    const t=body(row)
    if(t.state===state&&t.reason===why)continue
    t.state=state;t.reason=why
    if(j.state==='review'){
       const op=j.plan.ops.find(o=>kind(o)===t.role)
       t.result={job:j.id,object:op.id,pose:j.receipt.poses.find(v=>v.id===op.id),proof:j.receipt.files.result,production:false}
    }
    storeItem(db,t)
 }
 if(final)event(db,j.project,r.id,null,'geometry.'+j.state,{job:j.id,approval:j.grant?.id,receipt:j.receipt?.files?.result||null,reason:why})
}
