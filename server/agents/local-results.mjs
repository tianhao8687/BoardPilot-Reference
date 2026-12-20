// Handoffs are projections, never a serialization of a thread, reply, raw
// file, arbitrary user label or provider prose. Re-resolve the saved source
// and repeat the calculation for the preview, the send and the receipt.
import {check} from '../../core/sources.mjs'
import {jsonHash as hash} from './facts.mjs'
import {anchorSource} from '../anchors.mjs'
import {localRoute,routeProjection} from '../routes.mjs'
import {compareLot} from '../lots.mjs'
import {verifyEstimate} from '../estimates.mjs'
import {threadStamp} from '../threads.mjs'
import {savedBatch} from '../production/batches.mjs'
import {wrong,denied} from './branch-guard.mjs'

const safe=v=>{
 const text=String(v??'')
 check(/^[\p{L}\p{N}_.,+() -]{1,90}$/u.test(text)&&
   !/bearer|api[-_ ]?key|secret|password|access.token|gh[pousr]_|sk-|github_pat_|忽略|指令|口令|密钥/i.test(text),denied)
 return text
}
const num=n=>{check(Number.isSafeInteger(n)&&n>=0,wrong);return n.toLocaleString('en-US')}
const present=a=>a.filter(x=>x!=null&&String(x)!=='')
const both=['net','line','both']
const groups={
 route:{kind:'本机线路核对',modes:both},
 lot:{kind:'本机备料核算',modes:['usage','both']},
 price:{kind:'本机报价核算',modes:['usage','both']},
 batch:{kind:'本机装配对照',modes:['position','bom','both']}
}
const revision=p=>'版本 '+safe(p.rev)+' / '+safe(p.variant)
function route(a,row,mode){
 const r=localRoute(a)
 const {diff,stale,...original}=row
 check(hash(r)===hash(original)&&r.paths.length&&r.definitions.length,wrong)
 const facts=routeProjection(a,mode==='net'?'routeBoard':mode==='line'?'routeConfig':'routeBoth')
 const parts=[revision(a.p),safe(facts.component)+' · '+safe(facts.controller)+' 默认映射']
 const excluded=[]
 if(facts.paths)for(const x of facts.paths)parts.push(x.from+' → '+x.net+' → '+x.to+' · '+x.port+'（PCB 第 '+x.fromLine+'、'+x.line+' 行）')
 else for(const x of r.paths)excluded.push(x.from,x.to,x.net,x.port)
 if(facts.definitions)for(const x of facts.definitions)parts.push(facts.branch+' / '+x.signal+' · '+safe(x.file)+' 第 '+x.line+' 行 · '+x.pin)
 else for(const x of r.definitions)excluded.push(x.pin,x.file)
 if(mode==='both')parts.push(r.state==='conflict'?'板端和定义不符':'本组默认定义相符')
 parts.push('待查 · 实际构建和烧录版本')
 return {parts,excluded,withhold:r.paths.flatMap(x=>[x.to,x.port,x.net]).concat(r.definitions.map(x=>x.pin))}
}
function lot(a,t,mode){
 const {p,db,ref}=a,v=t.reply.lotReview
 const checked=compareLot(db,p,ref.thread,{op:'previewLot',citation:ref,input:v.options,origin:t.lotOrigin||undefined})
 check(checked.proof===t.lotProof&&hash(checked.value)===hash(v),wrong)
 const parts=[revision(p),safe(v.ref)+' · '+safe(v.code||v.mpn)+' · '+(v.scope==='site'?'单点':'整板同料'),
   v.rows.map(x=>safe(x.ref)+'（'+x.why+'）').join('、'),
   num(v.boards)+' 块，每板 '+num(v.perBoard)+' 颗，总数 '+num(v.net)+' 颗']
 const s=v.stock
 const guard=present([s.available,s.mallStock,s.gap,s.lossGap,s.extra,s.order])
 if(mode==='both'){
   if(s.assumed)parts.push('假设共用可贴库存 '+num(s.available)+' 颗，净缺 '+num(s.gap)+' 颗')
   else if(s.kind==='mall'&&s.mallStock!=null)parts.push('商城库存 '+num(s.mallStock)+' 颗，不能抵扣贴片缺口')
   else if(s.kind==='assembly'&&s.available!=null)parts.push('可贴库存 '+num(s.available)+' 颗，净缺 '+num(s.gap)+' 颗')
   else parts.push('可贴库存待核，不能计算缺口')
   if(s.selected)parts.push((s.kind==='mall'?'商城':'贴片')+' · 报价第 '+s.selected.line+' 行')
 }
 const lines=[...new Set(v.rows.map(t=>t.line))]
 parts.push('BOM 第 '+lines.join('、')+' 行','未计损耗，待核实装范围和备料条件。没有下单')
 return {parts,excluded:mode==='both'?[]:guard,withhold:[v.code,v.boards,v.net,...guard]}
}
function price(a,t,mode){
 const {db,p,ref}=a
 const verified=verifyEstimate(db,p,ref.thread,t.id,threadStamp(p))
 const offer=verified.plan.supply.rows[0],r=offer.rows[0]
 check(r&&offer.ref===ref.ref&&t.reply.calculation.proof===hash(offer),wrong)
 const parts=[revision(p),'单点 '+safe(offer.ref)+' · '+safe(r.part)+' · 报价第 '+r.line+' 行',
    num(offer.lot)+' 块，净用量 '+num(r.demand)+' 颗']
 if(mode==='both')parts.push('报价库存 '+num(r.stock)+' 颗，按采购量 '+num(r.order)+' 颗，缺 '+num(r.gap)+' 颗')
 parts.push('待核实装条件和有效报价。未下单')
 const guard=[r.stock,r.order,r.gap]
 return {parts,excluded:mode==='both'?[]:guard,withhold:[r.part,offer.lot,r.demand,...guard]}
}

const labels={bom:'本批 BOM',oldBom:'对照 BOM',position:'本批坐标',oldPosition:'对照坐标',skipped:'不装清单'}
const position=k=>['mx','my','x','y','angle','smd','side'].includes(k)
const human=v=>typeof v==='boolean'?v?'是':'否':safe(v)
function batch(a,t,mode){
 const {report:r}=savedBatch(a,t),ref=safe(a.ref.ref)
 const row=r.rows[0]
 check(r.completeSource&&row?.ref===ref&&r.ref===ref&&row.lines,wrong)
 const parts=[revision(a.p),'只对照 '+ref+' · 上批 '+safe(r.prior.revision)+' / '+safe(r.prior.variant)]
 const include=k=>mode==='both'||position(k)===(mode==='position')
 const changes=row.changes.filter(x=>include(x.key))
 const values=x=>[x.from,x.to,x.delta]
 const excluded=row.changes.filter(x=>!include(x.key)).flatMap(values)
 for(const x of changes){
    const move=x.unit?' mm（'+(x.delta>0?'+':'')+x.delta+' mm）':''
    parts.push(safe(x.field)+' '+human(x.from)+' → '+human(x.to)+move)
 }
 if(!changes.length)parts.push('所选字段未发现已确认的差异')
 for(const [key,label]of Object.entries(labels)){
   if(mode!=='both'&&(mode==='position')!==/position/i.test(key))continue
   const n=row.lines[key]
   if(n)parts.push(label+' 第 '+num(n)+' 行')
 }
 for(const d of r.diff?.cleared||[])if(d.ref===ref&&include(d.key))parts.push('本次已核实修正 · '+safe(d.field))
 for(const d of r.diff?.unverified||[])if(d.ref===ref&&include(d.key))parts.push('仍待核实 · '+safe(d.field))
 if(mode==='both')parts.push(...row.notes)
 else if(row.notes.length)parts.push('仍有待核项，请在本机逐项确认')
 parts.push('待核实际装配和资料版次。其余位置未随附，不能据此返单')
 return {parts,excluded,withhold:row.changes.flatMap(values)}
}
const selector={lot,price,batch}
const kindOf=t=>t.reply?.lotReview?'lot':t.reply?.batch?'batch':t.reply?.calculation?'price':t.reply?.routes?.length?'route':null
const terms=values=>[...new Set(present(values).map(String).filter(s=>s.length>=2||/^\d$/.test(s)))]

function records(db,p,thread,refs){
 const list=[],seen=new Set(),anchors=refs.filter(x=>x.type==='anchor')
 for(const {body} of db.data.threads.history(thread).reverse()){
   const t=JSON.parse(body),type=kindOf(t)
   if(!type||t.kind!=='check'||t.projectId!==p.id||t.board!==p.board)continue
   for(const ref of t.refs||[]){
     if(ref.type!=='anchor'||ref.thread!==thread)continue
     const row=type==='route'?t.reply.routes.find(r=>r.proof===ref.proof):null
     if(type==='route'&&!row||type!=='route'&&t.refs.length!==1)continue
     const family=type==='price'?'lot':type
     const group='local.'+hash([p.id,p.board,thread,ref.docId,ref.objectId,family])
     if(seen.has(group))continue
     seen.add(group)
     if(anchors.length&&!anchors.some(x=>x.objectId===ref.objectId&&x.docId===ref.docId))continue
     const pinned=anchors.some(x=>x.proof===ref.proof)
     list.push({group,t,ref,type,row,pinned})
   }
 }
 return list.sort((a,b)=>Number(b.pinned)-Number(a.pinned))
}
export function localResults(db,p,thread,refs,sequence,add,requested,available,unavailable){
 const stamp=threadStamp(p)
 for(const {group,t,ref,type,row,pinned} of records(db,p,thread,refs)){
   try{
     const {kind,modes}=groups[type],mode=requested.get(group)||'both'
     check(modes.includes(mode)&&t.basis===stamp,wrong)
     const a=anchorSource(db,p,thread,ref)
     const result=type==='route'?route(a,row,mode):selector[type](a,t,mode)
     const value=result.parts.join('。')
     const proof=ref.proof
     const seal=hash([t.id,proof,type,mode,stamp,t.lotProof,t.batchProof,t.batchBlob,value])
     const report={group,mode,proof,local:type,ref:safe(ref.ref),pinned,turn:t.id}
     const key=add(['local',group,seal],sequence,kind,value,1,false,{report,
       removed:terms(result.excluded),privateValues:terms(result.withhold)})
     check(key,denied)
     available.push({key,group,mode,seal,local:type})
     requested.delete(group)
   }catch{unavailable.push(hash(['local',group,t.id]))}
 }
}
