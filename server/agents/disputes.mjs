import{safeSource,currentCodex}from'./account-view.mjs'
import{check}from'../../core/sources.mjs'
import{event,unique,publicError}from'./ledger.mjs'
import{inputKey,jsonHash,verifyPins}from'./facts.mjs'
import{reviewDatasheet}from'./workbuddy.mjs'
import{prepare}from'../firmware/target.mjs'
import{checkedFields}from'../native/proposal.mjs'
import{id,now}from'../store.mjs'

// Only read selected, current evidence. A hand-linked message never represents a cloud result.
export function pinClaims(review,proof){
 if(!review||review.manual!==false||typeof review.answer!=='string'||!review.rows?.some(r=>r.part===proof.device))return []
 const claims=[]
 for(const line of review.answer.split(/\r?\n/)){
   const a=line.trim().match(/^BP-PIN\s*\|\s*([A-Z0-9-]{2,48})\s*\|\s*(I2C[1-9])\s*\|\s*(SDA|SCL)\s*\|\s*(P[A-K](?:1[0-5]|\d))\s*\|\s*([1-9]\d{0,3})\s*\|\s*([A-Z]{1,6}\d{2,7} Rev \d{1,3})$/)
   if(!a||a[1]!==proof.device||a[2]!==proof.controller)continue
   const pin=proof.pins.find(r=>r.signal===a[3])
   if(pin)claims.push({signal:a[3],port:a[4],page:Number(a[5]),revision:a[6],conflict:a[4]!==pin.port,verified:false})
 }
 return claims.length>8?[]:claims
}
const archived=p=>'disputes:'+p.id
const records=`SELECT q.body AS item,a.body AS attempt,r.body AS req FROM bp_requests r
 JOIN bp_requirements q ON q.request=r.id
 JOIN bp_attempts a ON ((a.requirement=q.id AND a.epoch=q.epoch) OR
   (q.epoch=0 AND a.id=json_extract(q.body,'$.inherited.attempt')))
 WHERE r.project=? AND q.role IN ('datasheet','signal') AND a.state='returned'
 AND NOT EXISTS (SELECT 1 FROM bp_requests newer WHERE newer.project=r.project AND json_extract(newer.body,'$.revision.parent')=r.id)
 ORDER BY r.rowid DESC`
function inherited(db,t,j,r){
 if(!t.inherited)return t.epoch===j.epoch&&t.id===j.requirement&&j.request===r.id
 if(!t.inherited.unchanged||t.epoch!==0||t.inherited.attempt!==j.id||t.inherited.proof!==t.result?.proof||j.provider!=='codex'||j.role!=='signal')return false
 const seen=new Set()
 while(r.revision?.parent&&!seen.has(r.id)){
   seen.add(r.id)
   const parent=db.one('SELECT body FROM bp_requests WHERE project=? AND thread=? AND id=?',r.project,r.thread,r.revision.parent)
   if(!parent)return false
   r=JSON.parse(parent.body)
   if(r.id===j.request)return true
 }
 return false
}
function current(db,p,{item,attempt,req}){
 const t=JSON.parse(item),j=JSON.parse(attempt),r=JSON.parse(req)
 if(!t.result?.proof||!j.accept||j.state!=='returned'||!inherited(db,t,j,r)||t.request!==r.id||
    r.project!==p.id||j.project!==p.id||j.thread!==r.thread||j.role!==t.role||j.provider!==t.provider||!j.remote||!j.turn||!j.message?.item||
    j.message.thread!==j.remote||j.message.turn!==j.turn||t.input!==j.input||j.receiveHash!==j.message.hash||jsonHash(j.raw)!==j.receiveHash||
    inputKey(p,t.role,r.scope,r.plan)!==j.input)return
 const receipt={attempt:j.id,epoch:j.epoch,remote:j.remote,turn:j.turn,item:j.message.item,received:j.receiveHash,baseline:j.baseline,input:j.input,at:j.ended}
 if(t.role==='signal'&&t.state==='verified'&&j.provider==='codex'&&t.result.verified){
   const v=verifyPins(p,r.scope,j.raw,r.plan)
   if(v.proof===t.result.proof&&v.verified)return {request:r.id,thread:r.thread,pins:v.evidence,receipt:{...receipt,source:'Codex',proof:v.proof,model:j.model,effort:j.reasoningEffort}}
 }
 if(t.role==='datasheet'&&t.state==='checking'&&j.provider==='workbuddy'&&j.context.channel==='cloud'){
   const {hash,verified,...message}=j.message
   const review=reviewDatasheet({...j,message},j.raw)
   if(!review.manual&&review.proof===t.result.proof)return {request:r.id,review,receipt:{...receipt,source:'WorkBuddy',proof:review.proof}}
 }
}
function list(db,p){
 const history=db.option(archived(p),[]),items=[]
 if(db.option('desktop-drift:'+p.id,null))return {items,history,paused:true}
 const checked=[]
 for(const row of db.all(records,p.id)){
   try{const a=current(db,p,row);if(a)checked.push(a)}catch{/* Old evidence remains readable under the original task only. */}
 }
 if(!checked.some(s=>s.pins))return {items,history}
 let m=null,why
 try{m=prepare(db,p,'repair').input}catch(e){why=publicError(e)}
 for(const source of checked.filter(t=>t.pins)){
   const {pins,receipt,request,thread}=source
   const fit=m&&m.proof.pins.length===pins.length&&m.proof.pins.every(a=>pins.some(k=>k.net===a.net&&k.signal===a.signal&&
     k.line===a.source.line&&k.firmwarePin===a.source.pin&&k.boardPin===a.port&&k.firmwareHash===m.firmware))
   const reference=fit?m.proof:null
   const others=fit?checked.filter(s=>s.request===request&&s.review&&s.receipt.baseline===receipt.baseline)
     .map(s=>({receipt:s.receipt,claims:pinClaims(s.review,reference)})):[]
   const coding=pins.some(i=>i.state==='conflict'),external=others.some(t=>t.claims.some(c=>c.conflict))
   if(!coding&&!external)continue
   const repair=fit&&coding&&m.patch?{target:m.key,files:m.authorized,patch:m.patch,changes:m.changes,sha:m.result,prior:m.firmware,board:m.pcb,sch:m.sch}:null
   const row={project:p.id,seq:p.seq,request,thread,receipt,pins,reference,others,coding,external,repair,
     why:repair?null:why||(coding?'板端映射和宿主结论尚未互证':'固件与板端一致，需要先复核第二方的手册依据')}
   const fingerprint=jsonHash(row)
   const recent=history.find(x=>x.fingerprint===fingerprint)
   items.push({...row,fingerprint,digest:jsonHash([fingerprint,recent?.id||null]),recent:recent||null})
 }
 return {items,history,paused:false}
}
function mask(db,buddy,result){
 const identity=currentCodex(db)
 const safe=s=>safeSource(db,s,identity,buddy)
 const saved=d=>d&&({...d,sources:d.sources.map(safe)})
 if(result.decision)return {...result,decision:saved(result.decision)}
 return {...result,history:result.history.map(saved),items:result.items.map(t=>({...t,receipt:safe(t.receipt),recent:saved(t.recent),
    others:t.others.map(x=>({...x,receipt:safe(x.receipt)})).map(x=>x.receipt.restricted?{receipt:x.receipt,claims:[]}:x)}))}
}
export function conflictAction(db,key,seq,d,buddy){
 const common=['v','op','requestId']
 check(d?.v===1&&['list','resolve'].includes(d.op),'SCOPE_DENIED · 仅允许查阅或记录人工决定')
 checkedFields(d,d.op==='list'?common:[...common,'digest','choice','reason','confirm'])
 if(d.op==='list'){
   const p=db.read(key)
   check(p.seq===seq,'STALE_BASE · 工程已变化')
   return mask(db,buddy,list(db,p))
 }
 check(d.confirm===true&&['pcb','hold'].includes(d.choice)&&typeof d.reason==='string'&&d.reason.trim().length>=2&&d.reason.length<=240,
    'SCOPE_DENIED · 请核对操作并写明原因')
 return mask(db,buddy,unique(db,key,seq,d,p=>{
    const {items,history}=list(db,p)
    const row=check(items.find(t=>t.digest===d.digest),'STALE_BASE · 证据、任务或人工决定已变化，请重新复核')
    check(d.choice!=='pcb'||row.repair,'MISSING_INPUT · 当前没有可验证的固件候选')
    const decision={id:id(),at:now(),project:key,seq:p.seq,board:p.board,doc:p.g?.doc,version:p.rev,variant:p.variant,
      request:row.request,thread:row.thread,fingerprint:row.fingerprint,supersedes:row.recent?.id||null,choice:d.choice,reason:publicError(d.reason.trim()),
      sources:[row.receipt,...row.others.map(t=>t.receipt)],reference:row.reference?.receipt||null,
      candidate:d.choice==='pcb'?row.repair:null,approvals:[],pcbOperations:[],production:false}
    db.set(archived(p),[decision,...history])
    event(db,key,row.request,row.receipt.attempt,'conflict.resolved',{id:decision.id,choice:d.choice,digest:d.digest,hash:jsonHash(decision)})
    db.audit(key,'conflict',d.choice==='pcb'?'保留 PCB，仅留存固件候选。':'暂缓，保留证据。',jsonHash(decision))
    return {decision}
 }))
}
