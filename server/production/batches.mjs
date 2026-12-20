import {check} from '../../core/sources.mjs'
import {threadStamp} from '../threads.mjs'
import {jsonHash as hash} from '../agents/facts.mjs'
import {anchorSource,capture,inThread} from '../anchors.mjs'
import {verifiedBytes,digest} from '../board-export.mjs'
import {compareBatch} from './batch-compare.mjs'
import {changePackage} from './pack.mjs'

const stale='STALE_BASE · 本批依据已变化。请从原消息按当前资料复查。'
const scope='SCOPE_DENIED · 对照记录、板、对话或资料范围不符。'
const key=p=>hash([threadStamp(p),p.observation?.receipt,p.observation?.at,p.index?.geometry,p.parts,p.omitted])
const labels={bom:'本批 BOM',position:'本批坐标',oldBom:'对照 BOM',oldPosition:'对照坐标',skipped:'不装清单'}
const meta=r=>({name:r.name||'来源待补',revision:r.revision||'未知',variant:r.variant||'未知',at:r.at||null})
function brief(report){
 const {rows,diff,affected,pending,count,...header}=report
 // The complete review is stored once. Chat shows the selected position
 // and prioritises unresolved exceptions over unchanged neighbours.
 const selected=rows.slice(0,1)
 const rest=rows.slice(1)
 const preview=[...selected,...rest.filter(t=>t.changes.length),...rest.filter(t=>!t.changes.length&&t.notes.length),
    ...rest.filter(t=>!t.changes.length&&!t.notes.length)].slice(0,40)
 return {...header,total:rows.length,affected:affected.length,pending:pending.length,
   count:count&&{...count,manual:count.manual.slice(0,24),manualTotal:count.manual.length,notFitted:count.notFitted.length},
   rows:preview,diff:diff&&{...diff,priorScope:diff.priorScope,
     cleared:diff.cleared.slice(0,12),clearedTotal:diff.cleared.length,
     outstanding:diff.unverified.slice(0,12).map(t=>({ref:t.ref,field:t.field})),unverified:diff.unverified.length,open:diff.open.length,added:diff.added.length}}
}
function latestBatch(db,t,objectId){
 return db.data.threads.history(t).map(row=>JSON.parse(row.body)).reverse()
   .find(r=>r.batchProof&&r.refs?.[0]?.objectId===objectId)
}
function stored(db,p,t,turn){
 check(turn?.projectId===p.id&&turn.board===p.board&&turn.batchProof&&turn.reply?.batch&&
   turn.refs?.length===1&&turn.refs[0].thread===t&&turn.refs[0].type==='anchor',scope)
 const entry=JSON.parse(verifiedBytes(db,turn.batchBlob))
 const {proof,report,citation}=entry
 check(proof===turn.batchProof&&citation.proof===turn.refs[0].proof&&
   hash(brief(report))===hash(turn.reply.batch)&&citation.projectId===p.id&&citation.ref===report.ref,stale)
 return entry
}
function history(db,p,t,id){
 check(typeof id==='string',scope)
 return stored(db,p,t,JSON.parse(check(db.data.threads.turn(id,t),scope).body))
}
export function batchStatus(db,p,turns){
 if(!turns.some(t=>t.batchBlob))return
 const basis=key(p),drift=db.option('desktop-drift:'+p.id,null)
 const seen=new Set()
 for(const t of [...turns].reverse())if(t.batchBlob){
   const id=t.refs[0].objectId
   t.batchStale=seen.has(id)||basis!==t.batchBasis||!!drift
   seen.add(id)
   if(!t.batchStale)try{verifiedBytes(db,t.batchBlob)}catch{t.batchStale=true}
 }
}
function refNow(db,p,t,r,d){
 check(d.stamp===threadStamp(p)&&r.projectId===p.id&&r.thread===t&&r.board===p.board&&
    r.docId==='pcb:'+p.g.doc,stale)
 return capture(db,p,t,{project:p.id,board:p.board,doc:p.g.doc,stamp:d.stamp,source:d.source,ref:r.ref,object:r.objectId})
}
export function prepareBatch(db,p,t,d,append){
 inThread(db,p,t)
 check(!Object.keys(d).some(k=>!['op','thread','input','scope','stamp','source','origin','citation','expected','confirm','proof','version'].includes(k)),scope)
 const prior=d.origin?history(db,p,t,d.origin):null
 check(prior?!d.citation&&prior.proof===d.expected:!!d.citation&&!d.expected,scope)
 if(!prior)anchorSource(db,p,t,d.citation)
 const ref=refNow(db,p,t,prior?.citation||d.citation,d)
 const a=anchorSource(db,p,t,ref)
 const input=d.input||prior?.input
 check(input,'MISSING_INPUT · 请选择上批装配资料。')
 const {report,documents}=compareBatch(a,d.scope,input,prior?.report)
 const basis=key(p),origin=d.origin||null
 const latest=latestBatch(db,t,ref.objectId)
 const intent=hash([p.id,p.seq,t,basis,origin,ref.objectId,ref.docId,d.citation?.proof||null,input,report])
 const proof=latest?.batchIntent===intent?latest.batchProof:hash([intent,latest?.batchProof||null])
 const value=brief(report)
 const amendment=!!(prior&&d.input)
 if(!append)return {proof,value,amendment}
 check(d.confirm===true&&d.proof===proof,stale)
 if(latest?.batchProof===proof){stored(db,p,t,latest);return latest.id}
 const entry={proof,report,documents,citation:ref,input,basis,origin,amendment}
 const batchBlob=db.put(Buffer.from(JSON.stringify(entry)))
 const title=amendment?'复核修订稿':prior?'按当前资料复查':'对照上批装配'
 const detail=d.scope==='board'?' · 整板':' · '+report.ref
 return append(db,p,t,{kind:'check',text:title+detail,selected:report.ref,refs:[ref],batchBlob,batchBasis:basis,
    batchProof:proof,batchIntent:intent,batchOrigin:origin,amendment,reply:{roles:[],evidence:[],components:[],batch:value}})
}
function sourceAt(entry,field,ref){
 const {report:r,documents}=entry
 const row=r.rows.find(t=>t.ref===ref)
 const index=row?.lines[field]
 const table=r.tables[field],lines=documents[field]
 check(Object.hasOwn(labels,field)&&table&&lines&&Number.isSafeInteger(index)&&index>=2&&lines[index-1],scope)
 const current=field==='bom'||field==='position'
 const header=current?r.current:r.prior
 return {field,label:labels[field],file:table.name,hash:table.hash,line:index,text:lines[index-1],head:lines[0],
    ...meta(header),at:current?(field==='bom'?header.bomAt:header.positionAt):header.at}
}
export function batchRecord(db,p,seq,d){
 inThread(db,p,d.thread)
 check(seq===p.seq&&d.project===p.id&&d.board===p.board&&d.doc===p.g?.doc&&d.variant===p.variant&&
   d.revision===p.rev&&d.stamp===threadStamp(p),stale)
 const entry=history(db,p,d.thread,d.turn)
 check(entry.proof===d.expected,scope)
 const record=sourceAt(entry,d.field,d.ref)
 return {kind:'batch',record,title:d.ref+' · '+record.label,project:p.id,thread:d.thread,stamp:threadStamp(p),
   archive:key(p)!==entry.basis||latestBatch(db,d.thread,entry.citation.objectId)?.id!==d.turn,amendment:entry.amendment}
}
export function exportBatch(db,p,t,d){
 inThread(db,p,t)
 const entry=history(db,p,t,d.turn)
 check(entry.proof===d.proof&&d.confirm===true&&d.stamp===threadStamp(p),stale)
 const historic=key(p)!==entry.basis||latestBatch(db,t,entry.citation.objectId)?.id!==d.turn
 const data=changePackage(entry.report,{historic,amendment:entry.amendment,proof:entry.proof})
 return {name:'BoardPilot-changes-'+entry.proof.slice(0,10)+'.zip',sha256:digest(data),base64:data.toString('base64'),
   historic,production:false,orderPlaced:false}
}

// Only an explicitly cited, saved review can become a tool source. The
// receiving process cannot list local archives or supply a file path.
export const batchModes=['batchSite','batchBoard']
export const lineKeys=['bom','position','oldBom','oldPosition','skipped']
export const batchEdges=lineKeys.map(k=>'batch-'+k)
export function savedBatch(a,t){
 const {db,p,ref}=a
 check(t?.refs?.[0]?.proof===ref.proof&&t.batchProof&&t.batchBasis===key(p),stale)
 const entry=stored(db,p,ref.thread,t)
 const previous=entry.origin?history(db,p,ref.thread,entry.origin):null
 check(entry.basis===key(p)&&entry.origin===t.batchOrigin&&entry.citation.proof===ref.proof&&
   latestBatch(db,ref.thread,ref.objectId)?.batchProof===t.batchProof,stale)
 const actual=compareBatch(a,entry.report.scope,entry.input,previous?.report)
 check(hash(actual.report)===hash(entry.report)&&hash(actual.documents)===hash(entry.documents),stale)
 return actual
}
function recent(a){
 const {ref,db,p}=a
 const t=latestBatch(db,ref.thread,ref.objectId)
 check(t&&t.refs[0].proof===ref.proof,
    'STALE_BASE · 请从最新的装配对照记录引用本次资料。')
 const entry=stored(db,p,ref.thread,t)
 check(entry.basis===key(p),stale)
 const actual=compareBatch(a,entry.report.scope,entry.input)
 const {diff,...report}=entry.report
 check(hash(actual.report)===hash(report),stale)
 return {entry,selected:actual.selectedRows}
}
const safe=s=>typeof s==='string'&&/^[A-Za-z0-9_().+ /-]{1,100}$/.test(s)&&
   !/token|password|bearer|secret|api[_-]?key|sk-|gh[pousr]_|github[_-]pat|\/\//i.test(s)
export function batchProjection(a,mode){
 const {entry,selected}=recent(a)
 const {report:r}=entry,whole=mode==='batchBoard'
 check(batchModes.includes(mode)&&(!whole||r.scope==='board')&&r.completeSource,scope)
 const items=whole?r.rows:r.rows.slice(0,1)
 const first=items[0]
 check(items.every(t=>safe(t.ref))&&[selected.current,selected.prior].every(t=>[t.pack,t.code].every(f=>!f||safe(f))),scope)
 const lines=keys=>keys.filter(k=>first.lines[k]).map(k=>({field:k,line:first.lines[k]}))
 const assemblyCheck={scope:whole?'board':'site',selected:selected.current,lines:lines(['bom','position'])}
 if(whole)assemblyCheck.count=r.count
 const outstanding=r.diff?.unverified.filter(d=>items.some(t=>t.ref===d.ref)).map(d=>({ref:d.ref,field:d.field}))||[]
 const priorCheck={selected:selected.prior,outstanding,lines:lines(['oldBom','oldPosition','skipped']),
   coverage:r.prior.scope==='complete'?'declared_complete':'partial',
   results:items.map(t=>({ref:t.ref,state:t.status,fields:t.changes.map(x=>x.field),
     movement:t.changes.filter(x=>x.unit).map(x=>({field:x.field,delta:x.delta,unit:x.unit})),
     unresolved:t.notes,review:t.files})),production:false,orderPlaced:false}
 const fact={component:r.ref,assemblyCheck,priorCheck}
 check(JSON.stringify(fact).length<8200,'SCOPE_DENIED · 整板资料较多，请在本机复查，或只允许查看一个位置。')
 return fact
}
export function batchLine(a,mode,edge,index){
 check(batchModes.includes(mode)&&batchEdges.includes(edge),scope)
 const {entry}=recent(a)
 const source=sourceAt(entry,edge.slice('batch-'.length),a.ref.ref)
 check(source.line===index,scope)
 return {edge,line:index,file:source.file,hash:source.hash,original:source.text,truncated:false,
    title:source.label+' · '+a.ref.ref}
}
