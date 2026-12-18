// Project the child's two proven positions onto its parent only for reading. The
// original preview stays immutable and carries no grant, even if the copy passed.
import {check} from '../../core/sources.mjs'
import {review} from '../../core/findings.mjs'
import {body,findReq,successor} from './ledger.mjs'
import {jsonHash,verifyPins} from './facts.mjs'
import {checkLinked,signature} from '../native/orders.mjs'
import {readTree} from '../native/tree.mjs'
import {now} from '../store.mjs'
const position=role=>role==='layout'||role==='silk'
const pick=(db,p,id)=>body(db.one('SELECT body FROM bp_native_plans WHERE project=? AND id=?',p.id,id))
const safeCounts=r=>({before:r.before,after:r.after,added:r.added})
const matches=(pair)=>pair?.length===2&&!!pair[0]&&pair[0]===pair[1]
const invalid='STALE_BASE · 原预览、批准记录或重开证据不一致，不能当成当前成果。'
function verifyLink(db,p,r,c,j){
 const n=c.nativeOrder
 check(c.project===p.id&&c.thread===r.thread&&c.baseline.id===r.baseline.id&&c.seq===p.seq&&
   j.project===p.id&&j.base===c.baseline.id&&j.seq===p.seq&&n.previous===r.id&&n.job===j.id&&j.scope?.order===c.id&&
   j.scope.linked===r.id&&!j.scope.previewOnly&&j.scope.preview===n.preview&&j.digest===signature(j),invalid)
 checkLinked(db,p,j)
 const preview=pick(db,p,n.preview)
 check(preview?.scope?.previewOnly&&preview.scope.linked===r.id&&!preview.grant&&!preview.copy&&
   preview.digest===n.previewDigest&&signature(preview)===n.previewDigest&&preview.tree.hash===j.tree.hash&&
   jsonHash(preview.plan)===jsonHash(j.plan)&&jsonHash(n.targets)===jsonHash(j.plan.ops.map(o=>o.id)),invalid)
 const head=db.one('SELECT job,hash FROM bp_native_heads WHERE project=?',p.id)
 const receipt=j.receipt,g=j.grant
 check(head?.job===j.id&&head.hash===receipt?.files?.result,'STALE_BASE · 当前评审稿已变化，旧回执只供查阅。')
 check(j.state==='review'&&g?.id&&g.digest===j.digest&&g.used&&!g.withdrawn&&
   receipt.status==='review'&&receipt.reopened&&receipt.production===false&&!receipt.issues?.length&&!receipt.unknown?.length&&
   receipt.drc?.known&&!receipt.drc.added&&receipt.rats?.known&&!receipt.rats.added&&
   ['bom','pcbNets','holes'].every(k=>matches(receipt.fingerprints?.[k]))&&
   receipt.files.source===j.tree.hash&&n.firmware===(p.files.fw?.hash||null),invalid)
 const terms=db.all('SELECT body FROM bp_requirements WHERE request=? ORDER BY rowid',c.id).map(body)
 check(terms.length===2&&j.plan.ops.length===2&&receipt.poses?.length===2,invalid)
 const positions=j.plan.ops.map(o=>{
   const role=o.kind==='move_component'?'layout':'silk'
   const task=terms.find(t=>t.role===role),pose=receipt.poses.find(t=>t.id===o.id)
   check(task?.project===p.id&&task.native===j.id&&task.state==='verified'&&task.result?.job===j.id&&
     task.result.object===o.id&&task.result.proof===head.hash&&task.result.production===false&&
     pose&&pose.name===o.name&&jsonHash(task.result.pose)===jsonHash(pose)&&jsonHash(pose.expected)===jsonHash(o.to)&&
     Number.isFinite(pose.errUM)&&pose.errUM>=0&&pose.errUM<=1&&receipt.toleranceUM===1&&
     Math.abs(pose.actual.x-o.to.x)<=1&&Math.abs(pose.actual.y-o.to.y)<=1,invalid)
   return {role,name:o.name,id:o.id,from:o.at,to:o.to,readback:pose.actual,error:pose.errUM}
 })
 return {positions,unit:'µm',source:j.tree.hash,result:head.hash,preview:n.preview,approval:g.id,approvedAt:g.at,usedAt:g.used,
    digest:j.digest,reopened:receipt.reopened,drc:safeCounts(receipt.drc),rats:safeCounts(receipt.rats),
    unchanged:{firmware:n.firmware,bom:receipt.fingerprints.bom[0],pcbNets:receipt.fingerprints.pcbNets[0],holes:receipt.fingerprints.holes[0]}}
}
export function linkedView(db,p,r){
 if(r.nativeOrder||r.plan.move?.kind!=='native-relative')return null
 const c=body(db.one("SELECT body FROM bp_requests WHERE project=? AND thread=? AND json_extract(body,'$.nativeOrder.previous')=? ORDER BY rowid DESC LIMIT 1",p.id,r.thread,r.id))
 if(!c)return null
 const j=pick(db,p,c.nativeOrder.job)
 const link={order:c.id,job:j?.id,state:j?.state||'missing',verified:false}
 if(r.successor||r.items.some(t=>position(t.role)&&t.state==='stale')||db.option('desktop-drift:'+p.id,null))return {...link,state:'stale',note:'已换版或现场变化，旧回执只供查阅。'}
 if(j?.state!=='review')return {...link,note:'已另立执行单，仍需核对结果。'}
 try{
   const receipt=verifyLink(db,p,r,c,j)
   return {...link,verified:true,receipt}
 }catch(e){return {...link,state:'stale',note:e.message.startsWith('STALE_BASE')?e.message:invalid}}
}
export function summary(db,p,r){
 const link=linkedView(db,p,r)
 if(!link)return null
 const items=r.items.filter(t=>t.required)
 const conflicts=items.reduce((n,t)=>n+review(t).conflicts,0)
 const covered=t=>position(t.role)?link.verified&&items.filter(k=>k.role===t.role).length===1:t.state==='verified'&&!t.restricted
 const open=items.filter(t=>!covered(t)).map(t=>({title:t.title,role:t.role,provider:t.provider}))
 const supply=items.filter(t=>t.role==='procurement').flatMap(t=>review(t).stock.map(f=>{
   const original=t.result?.rows?.find(v=>v.ref===f.offer?.ref&&v.lot===f.lot)
   const row=f.pooled?t.result?.combined?.[original?.group-1]:original?.rows[0]
   return {ref:f.refs?.join('、'),lot:f.lot,unit:'块板',part:f.row?.part,demand:row?.demand,stock:row?.stock??null,gap:f.gap??null,
     file:f.offer?.file,line:f.row?.line,pooled:f.pooled,label:f.label,open:f.open,expired:f.label.includes('过期'),exercise:f.training}
 }))
 return {...link,covered:items.length-open.length,required:items.length,open,conflicts,supply,
    production:false,orderPlaced:false,firmwareWritten:false}
}
export function confirmedPins(db,p,r,t){
  const a=t.inherited?.attempt||t.attempts[0]?.id
  const run=body(db.one('SELECT body FROM bp_attempts WHERE id=?',a||''))
  check(run?.provider==='codex'&&run.project===p.id&&run.thread===r.thread&&run.input===t.input&&run.state==='returned'&&run.accept&&run.raw&&run.receiveHash===jsonHash(run.raw),invalid)
  const evidence=verifyPins(p,r.scope,run.raw,r.plan)
  check(evidence.verified&&evidence.proof===t.result?.proof&&jsonHash(evidence.evidence)===jsonHash(t.result.evidence),invalid)
  return evidence
}
export function briefReport(db,p,r){
 const v=r.summary
 check(!r.successor&&!successor(db,p.id,r.id)&&v?.verified&&r.items.every(t=>t.state!=='stale'&&!t.restricted&&!t.attempts?.[0]?.restricted)&&!r.plan.unknown.length,'STALE_BASE · 仅当前委托且有完整副本签收记录时可导出。请刷新。')
 const j=pick(db,p,v.job),c=findReq(db,p.id,v.order)
 const receipt=verifyLink(db,p,r,c,j)
 check(!db.option('desktop-drift:'+p.id,null)&&jsonHash(receipt)===jsonHash(v.receipt),invalid)
 try{
   for(const key of ['fw','parts','geometry','sch'])if(p.files[key]?.hash)db.get(p.files[key].hash)
   const before=readTree(j.entry),after=readTree(j.copy)
   check(before.pathKey===j.tree.pathKey&&receipt.source===before.hash&&receipt.result===after.hash&&after.pathKey===j.receipt.result?.pathKey,invalid)
 }catch{throw Error('STALE_BASE · 源资料、原始目录或评审副本已变化或无法安全读取。请核对工程文件，未生成新对账表。')}
 const pins=[]
 for(const t of r.items.filter(t=>t.required&&t.state==='verified')){
   if(t.role==='signal'){
     const evidence=confirmedPins(db,p,r,t)
     for(const x of evidence.evidence)pins.push({net:x.net,boardPin:x.boardPin,firmwarePin:x.firmwarePin,line:x.line,state:x.state,firmwareHash:x.firmwareHash,proof:evidence.proof})
   }
   if(t.role==='procurement')check(t.provider==='local'&&jsonHash(t.result?.rows)===jsonHash(r.plan.supply?.rows),invalid)
 }
 // Do not send prompts, account details, host message bodies, credentials or absolute paths.
 const doc={format:'BoardPilot/brief/1',id:r.id,issued:now(),baseline:r.baseline.id,board:p.board,rev:p.rev,
   copy:v.order,job:v.job,receipt,covered:v.covered,required:v.required,open:v.open,conflicts:v.conflicts,pins,
   supply:v.supply,production:false,orderPlaced:false,firmwareWritten:false,
   notice:'评审副本与重开记录的本机对账。未决事项、冲突和练习数字不构成生产、替代、采购或写固件许可。'}
 return {document:{...doc,digest:jsonHash(doc)}}
}
