// Read only. Resolve a reference inside the selected conversation, never a client supplied path.
import Papa from 'papaparse'
import {finger} from './store.mjs'
import {drawingKey} from './drawing.mjs'
import {assemblyOf,nextQuoteChange,quoteTime,omitted,ledger} from '../core/pricing.mjs'
import {check,trace,pinText,parseParts,quote,quoteForSets} from '../core/sources.mjs'
import {activeConfig,resolvePorts} from '../core/pin-config.mjs'
import {threadStamp,assertThreadRefs} from './threads.mjs'
import {assertLatest,body,findAttempt,findItem,findReq} from './agents/ledger.mjs'
import {inputKey,inspectPins,jsonHash} from './agents/facts.mjs'
import {sha} from './eda.mjs'
import {verifyEstimate,materialIssue} from './estimates.mjs'
import {padLocation} from './native/pad-location.mjs'
import {raw as decode} from './project.mjs'

const stale='STALE_BASE · 工程或引用已换版，请回到当前版本重新核对。'
const denied='SCOPE_DENIED · 这条引用与当前对话的核对范围不符。请回原消息查看依据。'
const invalid='VERIFY_FAILED · 这行没有对应的板端和固件证据。'
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).every(k=>keys.includes(k))
const id=v=>typeof v==='string'&&!!v&&v.length<=100
function context(db,p,seq,d){
  check(p.seq===seq&&p.id===d.project&&p.board===d.board&&p.rev===d.revision&&p.variant===d.variant&&
    (p.g?.doc??null)===d.doc&&threadStamp(p)===d.stamp&&!db.option('desktop-drift:'+p.id,null),stale)
  check(id(d.thread),denied)
  const thread=check(db.data.threads.openKind(p.id,d.thread),denied)
  if(d.turn!=null){
    check(id(d.turn)&&d.item==null&&d.attempt==null&&d.epoch==null&&d.input==null,denied)
    const turn=body(check(db.data.threads.turn(d.turn,thread.id),denied))
    check(turn.projectId===p.id&&turn.basis===d.stamp,stale)
    return {thread,turn}
  }
  if(d.item!=null){
    check(id(d.item)&&id(d.attempt)&&Number.isInteger(d.epoch),denied)
    const task=findItem(db,p.id,d.item),req=findReq(db,p.id,task.request)
    check(req.thread===thread.id&&!req.pinReview,denied)
    assertLatest(db,p.id,req.id)
    const attempt=findAttempt(db,p.id,d.attempt)
    const inherited=task.inherited
    const proof=task.provider==='local'?jsonHash(task.role==='procurement'?task.result?.rows:task.result):task.result?.proof
    const same=inherited?inherited.unchanged&&inherited.attempt===attempt.id&&inherited.proof&&inherited.proof===proof&&
      attempt.thread===thread.id&&attempt.role===task.role&&attempt.provider===task.provider&&attempt.accept:
      attempt.requirement===task.id&&attempt.epoch===task.epoch
    check(same&&task.epoch===d.epoch&&attempt.state==='returned'&&task.input===attempt.input&&
      task.input===d.input&&task.input===inputKey(p,task.role,req.scope,req.plan),stale)
    return {thread,task,req}
  }
  check(d.input==null&&d.attempt==null&&d.epoch==null,denied)
  return {thread}
}
export function readSource(db,p,file,line,expected,radius=4){
  check(file&&file===p.files.fw?.hash&&Number.isSafeInteger(line)&&line>0,stale)
  const raw=db.get(file)
  check(sha(raw)===file&&decode(raw)===p.fw.text,stale)
  const rows=p.fw.text.split(/\r?\n/)
  const text=rows[line-1]
  check(text&&expected&&text.trim().startsWith(expected.trim()),invalid)
  const first=Math.max(0,line-1-radius)
  return rows.slice(first,line+radius).map((text,i)=>({line:first+i+1,text}))
}
function pinRows(p,{thread,turn,task,req,lookup}){
  if(task){
    check(task.role==='signal'&&['local','codex'].includes(task.provider),denied)
    const assigned=task.result?.evidence||task.result?.checks
    check(assigned?.length,denied)
    // Recompute locally. Do not read remote messages or trust coordinates supplied by a model.
    return inspectPins(p,req.scope,req.plan).checks.filter(row=>assigned.some(v=>
      v.net===row.net&&v.line===row.line&&v.state===row.state&&v.firmwarePin===row.firmwarePin&&
      v.boardPin===row.boardPin&&(!v.firmwareHash||v.firmwareHash===p.files.fw.hash)))
  }
  const visible=turn?.reply?.trace
  check(turn?visible?.length:thread.kind==='signal'||lookup===true,denied)
  return trace(p).filter(r=>!r.reason&&r.line&&r.pin!=null&&r.value!=null&&(!visible||visible.some(v=>
    v.name===r.name&&v.line===r.line&&v.pin===r.pin&&v.value===r.value&&v.mismatch===r.mismatch)))
    .map(r=>({net:r.name,line:r.line,boardPin:pinText(r.pin),firmwarePin:pinText(r.value),state:r.mismatch?'conflict':'match'}))
}
function pins(db,p,d,ctx){
  check(d.firmware&&d.firmware===p.files.fw?.hash&&d.geometry===p.files.geometry?.hash,stale)
  check(typeof d.net==='string'&&Number.isSafeInteger(d.line)&&typeof d.conflicts==='boolean',denied)
  const allowed=pinRows(p,ctx).filter(v=>v.state!=='unknown'&&(!d.conflicts||v.state==='conflict'))
    .sort((a,b)=>a.line-b.line)
  const chosen=allowed.filter(v=>v.net===d.net&&v.line===d.line)
  check(chosen.length===1,invalid)
  const row=chosen[0],branch=activeConfig(p)
  const mapped=branch?resolvePorts(p,branch).pins.find(x=>x.net===row.net):null
  const ends=p.pcb.filter(r=>r.name===row.net&&r.board===p.board&&r.scope!=='local')
  const candidates=ends.filter(r=>mapped?r.ref===mapped.ref&&r.pin===mapped.pin:r.pin===row.boardPin)
  const target=candidates.length===1?candidates[0]:null
  check(ends.length>0,invalid)
  const part=target&&p.g?.parts.filter(c=>c.ref===target.ref)
  const physical=target&&mapped&&mapped.port===row.boardPin&&mapped.source.line===row.line&&mapped.source.pin===row.firmwarePin
  const location=padLocation(db,p,physical?mapped:null,target)
  const focus=part?.length===1?{ref:part[0].ref,id:part[0].id,pin:physical?target.pin:null,line:target.line,...location}:null
  const lines=readSource(db,p,d.firmware,row.line,mapped?.source.text||p.fw.text.split(/\r?\n/)[row.line-1],1)
  const declarations=new Set(allowed.map(v=>v.line))
  const code=lines.filter(v=>declarations.has(v.line)||branch&&/^#(if|elif|else|endif)\b/.test(v.text.trim()))
  return {net:row.net,line:row.line,state:row.state,boardPin:row.boardPin,firmwarePin:row.firmwarePin,
    physical:!!physical,focus,ends:ends.map(v=>({ref:v.ref,pin:v.pin})),code,file:p.files.fw.name,hash:d.firmware}
}
// CSV line numbers in saved results count non-empty records, not physical lines.
// Use the importer's delimiter rules and the parser's cursor to preserve quoted newlines.
export function csvRecord(text,record){
  const raw=text.replace(/^\uFEFF/,'')
  const leading=raw.match(/^[\r\n]*/)[0].length
  const input=raw.slice(leading).replace(/[\r\n]+$/,'')
  let n=0,start=0,found
  Papa.parse(input,{delimitersToGuess:[',','\t',';'],step({data,meta},parser){
    if(data.join('').trim()&&++n===record){
      const value=input.slice(start,meta.cursor).replace(/(\r\n|\n|\r)$/,'')
      const line=raw.slice(0,leading+start).split(/\r\n|\r|\n/).length
      found={line,text:value.slice(0,12000),truncated:value.length>12000}
      parser.abort()
    }
    start=meta.cursor
  }})
  return check(found,stale)
}
function projectFile(db,p,key,hash){
  const f=p.files[key]
  check(f&&hash&&f.hash===hash&&(!f.board||f.board===p.board)&&(!f.rev||f.rev===p.rev)&&(!f.variant||f.variant===p.variant),stale)
  const bytes=db.get(hash)
  check(sha(bytes)===hash,stale)
  return {file:f.name,hash,data:bytes}
}
function resolveDetails(db,p,d,{thread,turn,task}){
  const {kind,key,hash}=d
  check(typeof key==='string'&&key.length>0&&key.length<=320&&typeof hash==='string',denied)
  const reply=turn?.reply,refs=turn?.refs||[]
  const cited=(type,match)=>{
    const ref=refs.find(v=>v.type===type&&match(v))
    if(ref)assertThreadRefs(db,p,[ref])
    return !!ref
  }
  const intro=!turn&&!task
  const purchase=task?.role==='procurement'&&task.provider==='local'?task.result:reply?.purchase
  const offers=purchase?.rows||[]
  const nets=task?.role==='signal'?task.result?.checks||task.result?.evidence:reply?.trace
  const signals=nets||[]
  if(kind==='part'){
    check(hash===p.files.geometry?.hash,stale)
    const found=p.g?.parts.filter(v=>v.ref===key)||[]
    check(found.length===1,'VERIFY_FAILED · 这张板上没有唯一的 '+key+'，请核对位号。')
    const part=found[0]
    check(d.object===part.id,stale)
    check(reply?.components?.some(v=>v.ref===key&&v.id===part.id)||reply?.layout?.ref===key||
      signals.some(v=>v.refs?.includes(key)||v.tests?.includes(key)||v.targets?.some(t=>t.ref===key&&t.id===part.id))||
      offers.some(v=>v.ref===key)||cited('object',v=>v.ref===key&&v.pcbObjectId===part.id)||
      intro&&thread.kind==='procurement'&&key===p.ref,denied)
    return {title:key,hash,focus:{ref:key,id:part.id,line:part.line},x:part.x,y:part.y,side:part.side,locked:part.locked}
  }
  if(kind==='net'){
    check(hash===(p.files.pcb||p.files.geometry)?.hash,stale)
    check(signals.some(v=>(v.name||v.net)===key)||cited('net',v=>v.ref===key)||
      intro&&thread.kind==='signal'&&trace(p).some(v=>v.name===key),denied)
    const rows=p.pcb.filter(r=>r.board===p.board&&r.name===key&&r.scope!=='local')
    check(rows.length,'VERIFY_FAILED · 当前板没有可唯一核对的公共网络端点。')
    const ends=rows.map(({ref,pin,line})=>({ref,pin,line}))
    return {title:key,hash,ends}
  }
  if(kind==='sample'){
    check(hash===d.stamp&&(reply?.samples?.some(v=>v.id===key)||cited('sample',v=>v.ref===key)),denied)
    const samples=p.samples.filter(v=>v.id===key&&(!v.rev||v.rev===p.rev)&&(!v.variant||v.variant===p.variant))
    check(samples.length===1,stale)
    const s=samples[0]
    const records=p.logs.filter(v=>v.sample===s.id).map(v=>({
      line:v.line,file:v.file,build:v.build,result:v.result,condition:v.condition,point:v.point,time:v.time,
      current:!!v.linked&&s.epoch===v.epoch&&s.build===v.build&&s.part===v.part&&!!v.condition
    }))
    return {title:key,part:s.part,ref:s.ref,build:s.build,hash:finger(s),records}
  }
  if(kind==='price'){
    check(Number.isSafeInteger(d.lot)&&Number.isSafeInteger(d.record)&&typeof d.part==='string',denied)
    const group=offers.find(v=>v.ref===key&&v.lot===d.lot&&v.file===hash&&v.rows.some(r=>r.line===d.record&&r.part===d.part))
    const primary=intro&&thread.kind==='procurement'&&key===p.ref&&quoteForSets(p).some(v=>v.part===d.part&&v.line===d.record)
    check(group||primary&&d.lot===p.lot,denied)
    const estimate=reply?.calculation
    if(estimate)verifyEstimate(db,p,thread.id,turn.id,d.stamp)
    const {file,data}=projectFile(db,p,'parts',hash)
    const text=decode(data)
    const parts=parseParts(text)
    const fromFile=parts.find(v=>v.line===d.record&&v.ref===key&&v.part===d.part)
    const row=(group?quote(p.parts,key,group.lot,omitted(p,key)):quoteForSets(p)).find(v=>v.part===d.part&&v.line===d.record)
    check(row&&fromFile&&fromFile.stock===(p.parts.find(v=>v.line===d.record)?.stock)&&fromFile.qty===row.qty,stale)
    const {part,demand,order,stock,gap,qty,source,availability,extra,moq,multiple,pack,nominal}=row
    const issue=materialIssue(p,fromFile),known=!issue
    const lot=group?.lot??(demand?demand/qty:null)
    if(group?.group){
      // Recompute the original batch from the current file. Never substitute a per-ref gap for a shared pool.
      const members=offers.filter(o=>o.group===group.group)
      const refs=members.map(o=>o.ref)
      const basis=purchase.combined?.[group.group-1]
      const merged=ledger({...p,parts},{refs,quantity:lot,unit:'板'}).lines
      check(basis&&basis.boards===lot&&merged.length===1&&!merged[0].invalid&&members.every(o=>o.lot===lot&&o.file===hash),stale)
      const line=merged[0]
      const sources=line.rows.map(m=>parts.find(v=>v.line===m.line&&v.ref===m.ref))
      check(sources.length===refs.length&&sources.every(Boolean)&&line.rows.every(m=>members.some(o=>o.ref===m.ref&&o.rows[0]?.line===m.line))&&
        ['part','pool','demand','order','stock','gap'].every(k=>line[k]===basis[k]),stale)
      const active=sources.filter((v,i)=>!line.rows[i].dnp)
      check(active.every(v=>quoteTime(v).known),stale)
      return {title:refs.join('、')+' 合并核算',file,hash,lot,part:line.part,demand:line.demand,order:line.order,stock:line.stock,gap:line.gap,
        qty:line.demand/lot,source:line.source,extra:line.extra,moq:line.moq,multiple:line.multiple,pack,nominal,
        pooled:true,split:line.rows.map(({ref,demand})=>({ref,demand})),validUntil:nextQuoteChange(active),
        records:active.map(v=>csvRecord(text,v.line))}
    }
    return {title:key,file,hash,lot,part,demand,order,stock:known?stock:null,gap:known?gap:null,qty,source,availability,extra,moq,multiple,pack,nominal,
      lots:reply?.lots,adopted:!!turn?.adoption,
      trial:known&&group&&!group.group&&(turn||task&&!task.inherited)?{
        origin:turn?{kind:'turn',id:turn.id}:{kind:'task',id:d.attempt},proof:jsonHash(group),unit:group.unit,quantity:group.quantity}:undefined,
      estimate:estimate?{quantity:estimate.quantity,unit:estimate.unit,factor:group.factor,prior:estimate.prior,delta:estimate.delta,
        quotedAt:row.quotedAt,date:row.date,expiresAt:row.expiresAt,quoteId:row.quoteId}:undefined,
      pooled:!!group?.group,issue,validUntil:nextQuoteChange([fromFile]),record:d.record,...(known?csvRecord(text,d.record):{})}
  }
  check(kind==='file'&&Object.hasOwn(p.files,key)&&p.files[key].hash===hash,denied)
  check(reply?.evidence?.some(v=>v.kind===key&&v.hash===hash)||cited('file',v=>v.fileHash===hash),denied)
  const {file,data}=projectFile(db,p,key,hash)
  // Select a row only from existing evidence. No client-supplied line, URI or file system path.
  const base={file,title:file,hash,size:data.length}
  if(key==='fw'){
    const ref=signals.find(v=>!v.reason&&v.line&&v.bound)
    if(ref){
      const allowed=pinRows(p,{thread,turn}).find(v=>v.net===ref.name&&v.line===ref.line)
      check(allowed,denied)
      const [row]=readSource(db,p,hash,ref.line,p.fw.text.split(/\r?\n/)[ref.line-1],0)
      return {...base,...row}
    }
  }
  if(key==='parts'){
    const row=offers[0]?.rows?.[0]
    if(row&&quoteTime(row).known)return {...base,...csvRecord(decode(data),row.line)}
  }
  if(key==='log'){
    const row=p.logs.find(v=>v.hash===hash&&reply?.samples?.some(s=>s.id===v.sample))
    if(row)return {...base,...csvRecord(decode(data),row.line)}
  }
  if(['input','geometry','pcb','sch','manual','fw'].includes(key)){
    const line=key==='geometry'&&p.g?.parts.find(v=>reply?.components?.some(c=>v.id===c.id))?.line||
      key==='pcb'&&p.pcb.find(v=>v.board===p.board&&signals.some(s=>s.name===v.name))?.line||
      key==='input'&&reply?.reqs?.length&&p.reqs?.[0]?.line
    if(Number.isSafeInteger(line)&&line>0){
      const text=decode(data).split(/\r\n|\n|\r/)[line-1]
      if(text)return {...base,line,text:text.slice(0,12000),truncated:text.length>12000}
    }
  }
  return {...base,notice:'这条引用只标记了文件，没有经过核对的原行。'}
}
// Rebuild from the archived message and original assets each time. A displayed
// label, cursor position or nearby pin is never sufficient to create a reference.
function pinIdentity(db,p,d,v,ctx){
  const pad=v.focus?.pad,sourceLine=v.code.find(r=>r.line===v.line)
  if(!v.physical||!pad||!sourceLine)return null
  const {expected,...pointer}=d
  const {net,line}=v
  const origin=ctx.lookup?{selected:'current',thread:d.thread,stamp:d.stamp}:ctx.turn?{turn:ctx.turn.id}:ctx.task?{request:ctx.req.id,item:ctx.task.id,attempt:d.attempt,epoch:d.epoch}:
    {summary:d.thread,stamp:d.stamp}
  const ref=v.focus.ref
  const identity={type:'pin',projectId:p.id,revision:p.rev,variant:p.variant,board:p.board,thread:d.thread,
    origin:'pcb',source:drawingKey(db,p),docId:'pcb:'+d.doc,ref,objectId:jsonHash([d.doc,pad.component,pad.id,net,line,origin]),
    fileHash:d.geometry,archiveHash:p.files.source.hash,netlistHash:p.files.sch.hash,firmware:d.firmware,
    file:v.file,line:v.line,lineHash:jsonHash(sourceLine),pad,net,number:pad.number,message:origin,
    label:ref+'.'+pad.number+' · '+net+' · '+v.file+' 第 '+v.line+' 行',pointer}
  return {...identity,proof:jsonHash(identity)}
}
export function checkedPin(db,p,ref,thread){
  check(ref?.type==='pin'&&ref.pointer?.kind==='pins'&&thread&&thread===ref.thread&&ref.pointer.thread===thread&&
    typeof ref.proof==='string'&&!Object.hasOwn(ref.pointer,'expected'),denied)
  const value=inspectReference(db,p,p.seq,{...ref.pointer,expected:ref.proof})
  check(value.citation&&jsonHash(value.citation)===jsonHash(ref),stale)
  return value
}
// Quote identity follows the originating message and source record even if the
// PCB has no matching component. A price row is never a geometry reference.
function quoteIdentity(p,d,v){
  if(v.pooled||v.issue||!v.line||!v.text||v.truncated||!d.lookup&&!Number.isSafeInteger(v.lot))return null
  const {expected,...pointer}=d
  const identity={type:'quote',projectId:p.id,revision:p.rev,variant:p.variant,board:p.board,thread:d.thread,
    origin:'parts',...(d.lookup?{selected:'current'}:{}),pointer,ref:d.key,fileHash:v.hash,line:v.line,lineHash:jsonHash([v.line,v.text]),
    docId:'parts:'+v.hash,objectId:jsonHash([pointer,v.line,v.qty,v.stock,v.demand,v.gap]),
    label:d.key+' · '+(v.lot?v.lot+' 块 · ':'')+'报价第 '+v.line+' 行'}
  return {...identity,proof:jsonHash(identity)}
}
export function checkedQuote(db,p,ref,thread){
  check(ref?.type==='quote'&&ref.pointer?.kind==='price'&&thread&&thread===ref.thread&&ref.pointer.thread===thread&&
    typeof ref.proof==='string'&&!Object.hasOwn(ref.pointer,'expected'),denied)
  const value=inspectReference(db,p,p.seq,{...ref.pointer,expected:ref.proof})
  check(value.citation&&jsonHash(value.citation)===jsonHash(ref),stale)
  return value
}
export function currentMaterial(db,p,thread,stamp,ref,from=null){
  check(typeof ref==='string'&&/^[A-Z]{1,7}\d+[A-Z]?$/i.test(ref)&&p.files.parts?.hash&&threadStamp(p)===stamp&&
    !db.option('desktop-drift:'+p.id,null),stale)
  const hash=p.files.parts.hash
  const {file,data}=projectFile(db,p,'parts',hash)
  const csv=decode(data),matches=parseParts(csv).filter(row=>row.ref===ref)
  const local=p.parts.filter(row=>row.ref===ref)
  check(matches.length===1&&local.length===1,'MISSING_INPUT · 请确认唯一的物料与报价原行。')
  const row=matches[0]
  check(['qty','line','part','stock','pack','dnp','source','pool','moq','multiple','lossBps','quotedAt','date','expiresAt','quoteId','status']
    .every(k=>row[k]===local[0][k]),stale)
  const boards=assemblyOf(p)?.boards,pieces=p.lot*boards
  let quantity=Number.isSafeInteger(boards)&&boards>0&&Number.isSafeInteger(p.lot)&&pieces>0&&pieces<=1000000?pieces:null
  if(from!==null){
    check(id(from),denied)
    const source=body(db.data.threads.turn(from,thread))
    check(source?.projectId===p.id&&source.basis===stamp&&source.reply?.calculation?.ref===ref,stale)
    verifyEstimate(db,p,thread,from,stamp)
    quantity=source.reply.purchase.rows[0].lot
  }
  const proof=jsonHash(['current',p.id,thread,stamp,hash,row,quantity,from])
  const issue=materialIssue(p,row)||(row.pool&&p.parts.some(t=>t.ref!==ref&&t.pool===row.pool&&t.part===row.part)?'共享库存要合并核算。':'')
  return {ref,proof,row,issue,file,hash,quantity,unit:'块板',csv}
}
function selectedValue(p,d,value,citation){
 const {expected,pick,...pointer}=d
 check(!Object.hasOwn(d,'pick')||pick===true,denied)
 if(Object.hasOwn(d,'expected'))check(pick===true&&citation&&citation.proof===expected,stale)
 if(pick)check(citation,'MISSING_INPUT · 当前资料不足以生成精确引用。')
 return {project:p.id,thread:d.thread,stamp:d.stamp,kind:d.kind,...value,lookup:true,
   ...(pick?{citation}:citation?{pick:pointer}:{})}
}
const fields={pins:['geometry','firmware','net','line','conflicts','expected','lookup','pick'],original:['key','hash','partRef'],part:['key','hash','object'],
  price:['key','hash','lot','record','part','expected','lookup','pick','lotFrom'],net:['key','hash'],file:['key','hash'],sample:['key','hash']}
import {inspectAnchor} from './anchors.mjs'
import {lotRecord} from './lots.mjs'
import {batchRecord} from './production/batches.mjs'
import {inspectRoute} from './routes.mjs'
export function inspectReference(db,p,seq,d){
  if(d?.kind==='batch')return batchRecord(db,p,seq,d)
  if(d?.kind==='anchor'&&['path','definition'].includes(d.edge))return inspectRoute(db,p,seq,d)
  if(d?.kind==='lot')return lotRecord(db,p,seq,d)
  if(d.kind==='anchor')return inspectAnchor(db,p,seq,d)
  const keys=['kind','project','board','doc','revision','variant','stamp','thread','turn','item','attempt','epoch','input']
  check(typeof d?.kind==='string'&&Object.hasOwn(fields,d.kind)&&exact(d,[...keys,...fields[d.kind]]),denied)
  const ctx=context(db,p,seq,d)
  if(d.kind==='original'){
    check(!ctx.turn&&!ctx.task&&d.key==='parts'&&typeof d.hash==='string',denied)
    const {file,hash,data}=projectFile(db,p,d.key,d.hash)
    if(d.partRef!=null){
      check(typeof d.partRef==='string'&&d.partRef.length<=80&&db.option('current')===p.id&&db.option('thread:'+p.id)===d.thread,denied)
      const csv=decode(data),parts=parseParts(csv).filter(row=>row.ref===d.partRef)
      check(parts.length,'MISSING_INPUT · 未找到这个位号的报价。请核对资料版本。')
      const preview=parts.slice(0,20).map(r=>csvRecord(csv,r.line))
      return {project:p.id,thread:d.thread,stamp:d.stamp,kind:d.kind,title:d.partRef+' · 库存原行',file,hash,
        preview,selected:true,truncated:parts.length>20||preview.some(v=>v.truncated)}
    }
    const rows=decode(data).split(/\r\n|\r|\n/)
    const preview=rows.slice(0,20).map((text,i)=>({line:i+1,text:text.slice(0,800)}))
    return {project:p.id,thread:d.thread,stamp:d.stamp,kind:d.kind,title:'报价表',file,hash,preview,
      truncated:rows.length>20||preview.some((v,i)=>v.text!==rows[i])}
  }
  if(Object.hasOwn(d,'lookup')){
    check(!ctx.turn&&!ctx.task&&db.option('current')===p.id&&db.option('thread:'+p.id)===d.thread,denied)
    if(d.kind==='price'){
      check(d.lookup===true&&!Object.hasOwn(d,'lot'),denied)
      const current=currentMaterial(db,p,d.thread,d.stamp,d.key,d.lotFrom)
      const {ref,proof,row,issue,file,hash,quantity:lot,unit,csv}=current
      check(row.part===d.part&&d.hash===hash&&row.line===d.record,stale)
      const priced=lot&&!issue?quote(p.parts,ref,lot,false).find(v=>v.line===row.line):null
      const value={title:ref,file,hash,lot,part:row.part,demand:priced?.demand,order:priced?.order,stock:issue?null:row.stock,
        gap:priced?.gap,qty:row.qty,source:row.source,pack:row.pack,nominal:row.nominal,extra:priced?.extra,moq:row.moq,multiple:row.multiple,
        issue,record:d.record,validUntil:nextQuoteChange([row]),...(!issue?csvRecord(csv,row.line):{}),
        trial:issue?undefined:{origin:{kind:'current',id:ref,from:d.lotFrom??null},proof,unit,quantity:lot||''}}
      return selectedValue(p,d,value,quoteIdentity(p,{...d,pick:true},value))
    }
    check(d.kind==='pins'&&exact(d.lookup,['ref','pin'])&&
      ['net','line','conflicts'].every(k=>!Object.hasOwn(d,k)),denied)
    const branch=check(activeConfig(p),'MISSING_INPUT · 先核对固件的构建目标。')
    const match=resolvePorts(p,branch).pins.filter(v=>v.ref===d.lookup.ref&&v.pin===d.lookup.pin)
    check(match.length===1,'MISSING_INPUT · 没有可核实的引脚映射。请检查位号与当前固件。')
    const value=pins(db,p,{...d,net:match[0].net,line:match[0].source.line,conflicts:false},{...ctx,lookup:true})
    check(value.focus?.ref===d.lookup.ref&&value.focus.pin===d.lookup.pin,invalid)
    value.code=value.code.filter(row=>row.line===value.line)
    const citation=pinIdentity(db,p,{...d,pick:true},value,{...ctx,lookup:true})
    return selectedValue(p,d,value,citation)
  }
  check(!Object.hasOwn(d,'pick')&&!Object.hasOwn(d,'lotFrom'),denied)
  const value=d.kind==='pins'?pins(db,p,d,ctx):resolveDetails(db,p,d,ctx)
  if(['pins','price'].includes(d.kind)){
    value.citation=d.kind==='pins'?pinIdentity(db,p,d,value,ctx):quoteIdentity(p,d,value)
    if(Object.hasOwn(d,'expected'))check(value.citation&&value.citation.proof===d.expected,stale)
  }
  return {project:p.id,thread:d.thread,stamp:d.stamp,kind:d.kind,...value}
}
