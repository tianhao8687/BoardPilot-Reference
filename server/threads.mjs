import {resolveEstimate,estimateText,materialIssue,sourceIssue,evidenceById,lastEvidence,verifyEstimate,annotateEstimates} from './estimates.mjs'
import {checkedSilk} from './native/silk.mjs'
import {checkedPin,checkedQuote,currentMaterial} from './references.mjs'
import {pinAddress,pinMatches} from '../core/object-key.mjs'
import {requestedBus} from '../core/signal-scope.mjs'
import {extractFacts,jsonHash} from './agents/facts.mjs'
import {quoteTime,omitted,assemblyOf}from'../core/pricing.mjs'
import { engineeringText,requirements,coverage,boardCount } from '../core/request.mjs'
import { check, clean, trace, quote } from '../core/sources.mjs'
import { id, now, finger } from './store.mjs'
import { drawingKey, projectDocuments } from './drawing.mjs'

const group = (p) => p.g && !p.g.readOnly ? 'layout' : p.g ? 'signal' : 'plan'
const defaults = (p, kind) => ({
  tab: !p.g ? 'files' : 'pcb',
  target: kind === 'procurement' && p.g?.parts.some(c=>c.ref===p.ref) ? p.ref : p.g?.ref || '',
  sheet: '', split: 0.51, right: false, panelChoice:true, pinned: false, scroll: 0,
  draft:'', refs:[], model:'', tool:'', layers:false, notes:false,
})
const validText=(s,n)=>typeof s==='string' && s.length<=n && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)
const brief=(p)=>({projectId:p.id,board:p.board,revision:p.rev,variant:p.variant,seq:p.seq})
const stamp=(p)=>finger([p.id,p.board,p.rev,p.variant,p.g,p.files,p.lot,p.assembly,p.dnp,p.ref,p.fw?.target,p.samples,p.plan,...(p.omitted?.length?[p.omitted]:[]),...(p.parts||[]).filter(r=>quoteTime(r).expired||quoteTime(r).future).map(t=>t.line)])
export {stamp as threadStamp}
const roleOf = (kind)=>kind==='layout'?['layout','silk']:[kind]
const groups = (p) => {
  const initial=group(p), t=[]
  if (initial==='layout') t.push(['layout',p.g.ref+' 接口与开孔'])
  if (p.g) t.push(['signal',p.sch?.length?'核对传感器引脚':'图页与器件定位'])
  if (p.parts.length) t.push(['procurement',p.ref+' 缺料与替代'])
  return t.length?t:[['plan','需求与方案']]
}
const item=(db,t)=>({...t,ui:JSON.parse(t.ui)})
const active=(db,key,tid)=>item(db,check(db.data.threads.read(key,tid),'未找到本项目中的对话'))
export function setupThreads(db) {
  db.data.schema.installThreads()
}
function insert(db,p,kind,title) {
  const tid=id(), at=now()
  db.data.threads.create(tid,p.id,kind,title,at,at,defaults(p,kind))
  return tid
}
function initial(db,p) {
  if(db.data.threads.first(p.id)) return
  db.transaction(()=>{
    const ids=groups(p).map(([kind,title])=>insert(db,p,kind,title))
    db.set('thread:'+p.id,ids[0])
  })
}
function append(db,p,t,body) {
  const uid=id(), at=now()
  const turn={id:uid,at,...brief(p),basis:stamp(p),source:drawingKey(db,p),...body}
  check(Buffer.byteLength(JSON.stringify(turn))<900000,'任务内容过大，请分开记录')
  db.data.threads.append(uid,t,at,turn)
  const linked=body.runId ? [{id:body.runId,round:body.round,input:body.input}] : body.jobs||[]
  for(const j of linked) {
    const task=p.tasks.find(t=>t.id===j.id) || db.read(p.id).tasks.find(t=>t.id===j.id)
    db.data.threads.linkRun(p.id,t,uid,j.id,j.round,j.input||null,task?.state||'missing',task?.resultHash||null)
  }
  db.data.threads.activity(at,Number(db.option('thread:'+p.id)!==t),t)
  return uid
}
// A late result belongs to the exact request that started it. The engine owns the
// result. Recording its receipt never changes the working board or navigation.
function receive(db,p,shown){
  const pending=db.data.threads.pendingRuns(p.id)
  for(const link of pending) {
    const job=p.tasks.find(v=>v.id===link.run)
    const same=job&&link.round===job.run&&link.input===job.input
    const current=same?job:job?.trials.find(j=>j.run===link.round)
    const state=current?.state||'superseded'
    if(state===link.state)continue
    db.data.threads.recordRun(state,current?.resultHash||(current?.result?finger(current.result):null),link.turn,link.run,link.round)
    if(link.thread!==shown) db.data.threads.markUnread(now(),link.thread)
  }
}
function choose(db,p,d) {
  initial(db,p)
  if (d.targetPage) {
    const kind=({board:'layout',signals:'signal',parts:'procurement',bench:'bench',plan:'plan'})[d.targetPage]
    const binding=db.option('context:'+p.id)
    if(kind==='layout'&&p.pending&&binding?.proposal===p.pending.id&&db.data.threads.live(p.id,binding.thread))return binding.thread
    const found=kind && db.data.threads.latestByKind(p.id,kind)
    if (found) return found.id
  }
  return d.thread || db.option('thread:'+p.id)
}
export function readThreads(db,p,d={}) {
  let tid=choose(db,p,d)
  let current=active(db,p.id,tid)
  if (current.archived && !d.includeArchived) {
    tid=db.data.threads.latest(p.id)?.id || insert(db,p,'general','新对话')
    current=active(db,p.id,tid)
  }
  // Older releases opened the drawing for every question. Keep an explicitly
  // pinned drawing, annotation session or selected tool in its old position.
  if(!current.ui.panelChoice&&!current.ui.pinned&&!current.ui.layers&&!current.ui.notes&&!current.ui.tool&&
    ['pcb','sch'].includes(current.ui.tab))current.ui.right=false
  receive(db,p,tid)
  if (d.select) {
    db.set('thread:'+p.id,tid)
    db.data.threads.markRead(tid)
  }
  const all=db.data.threads.list()
  const states=db.data.threads.runStates(p.id)
  for(const t of all.filter(v=>v.project===p.id)){
    const statuses=states.filter(s=>s.thread===t.id)
    t.running=statuses.some(s=>s.state==='running')
    t.failed=statuses[0]?.state==='failed'
  }
  const turns=db.data.threads.history(tid).map(r=>JSON.parse(r.body))
  for(const turn of turns)if(turn.kind==='model'&&turn.plan){
    const task=p.tasks.find(j=>j.id===turn.runId)
    const record=task?.run===turn.round?task:task?.trials.find(j=>j.run===turn.round)
    if(record?.result)turn.coverage=coverage(turn.plan,record.result.steps)
  }
  const pending=db.option('context:'+p.id)
  const home=all.find(t=>t.project===p.id&&!t.archived&&t.kind==='layout')
  const owner=(p.pending&&pending?.proposal===p.pending.id&&all.find(t=>t.id===pending.thread&&!t.archived)?.id)||home?.id||tid
  const resolved=new Map(turns.filter(v=>v.choiceOf).map(v=>[v.choiceOf,v.id]))
  for(const t of turns)if(t.reply?.estimateQuestion&&resolved.has(t.id))t.resolution=resolved.get(t.id)
  const basis=stamp(p)
  annotateEstimates(db,p,tid,turns,basis)
  lotStatus(db,p,turns)
  routeStatus(db,p,turns)
  batchStatus(db,p,turns)
  return {thread:current, all, turns, owner,stamp:basis,source:drawingKey(db,p)}
}
import {anchorSource,localAnchor} from './anchors.mjs'
import {compareLot,lotStatus} from './lots.mjs'
import {batchStatus,exportBatch,prepareBatch} from './production/batches.mjs'
import {previousRoute} from './agents/route-history.mjs'
import {canTrace,localRoute,reviewRoute,routeStatus} from './routes.mjs'
function canonicalRef(db,p,r,thread) {
  if(r?.type==='anchor')return anchorSource(db,p,thread,r).ref
  if(r?.type==='silk')return checkedSilk(db,p,r,thread).value.citation
  if(r?.type==='quote')return checkedQuote(db,p,r,thread).citation
  if(r?.type==='pin')return checkedPin(db,p,r,thread).citation
  check(r && typeof r==='object' && r.projectId===p.id && r.revision===p.rev && r.variant===p.variant,'引用属于另一工程版本')
  check(!r.board||r.board===p.board,'引用的板卡身份不一致，请重新选择')
  const base={projectId:p.id,revision:p.rev,variant:p.variant,board:p.board}
  if(r.type==='file') {
    const f=Object.values(p.files).find(f=>f.hash===r.fileHash)
    check(f,'资料已换版，请重新引用')
    return {...base,type:'file',label:f.name,fileHash:f.hash,docId:f.name,objectId:f.hash,origin:'file'}
  }
  if(r.type==='sample') {
    const sample=check(p.samples.find(s=>s.id===r.ref && finger(s)===r.fileHash),'样机信息已变化')
    return {...base,type:'sample',ref:r.ref,label:sample.id,fileHash:r.fileHash,docId:'bench',objectId:sample.id,origin:'bench'}
  }
  if (r.type==='net') {
    const rows=p.pcb.filter(n=>n.name===r.ref)
    check(rows.length && finger(rows)===r.fileHash,'网络已变化')
    return {...base,type:'net',ref:r.ref,label:r.ref,fileHash:r.fileHash,docId:p.g?.doc||'nets',objectId:finger(rows),origin:'net'}
  }
  const drawing=projectDocuments(db,p)
  const m=drawing?.meta
  check(m && r.source===m.key,'图纸版本已变化，请移除旧引用并重新定位')
  const sch=r.docId?.startsWith('schematic:')
  check(r.docId==='pcb:'+m.docId || (sch && Object.hasOwn(drawing.profile.sheets||{},r.docId.slice(10))), '引用图页不匹配')
  const file=sch? m.sheets.find(s=>s.name===r.file):null
  if (sch) check(file&&file.doc===r.docId.slice(10),'请核对原理图文件与图页是否一致')
  const head={...base,boardId:m.boardId,source:m.key,archiveHash:m.hash,docId:r.docId,file:file?.name||m.pcbName,fileHash:file?.hash||m.pcbHash,origin:sch?'sch':'pcb'}
  if(r.type==='annotation'){
    const note=db.option('annotations:'+m.key,null)?.data.annotations.find(a=>a.id===r.objectId && a.documentId===r.docId)
    check(note,'这条批注已删除或不属于当前图纸')
    return {...head,type:r.type,label:'批注 · '+note.text.slice(0,60),objectId:note.id,geometry:note.geometry,unit:'viewer',author:note.creator}
  }
  if (r.type==='sheet')return {...head,type:r.type,label:head.file,objectId:r.docId}
  const matched=m.parts.filter(c=>c.ref===r.ref)
  check(r.type==='object' && matched.length===1,'该位号缺失或不唯一，请先核对图纸')
  const anchors=sch?m.mapping.filter(a=>a.ref===r.ref && 'schematic:'+a.doc===r.docId && !a.issue):[]
  const sheetObject=anchors.length>1?anchors.find(a=>a.object===r.objectId):anchors[0]
  if(anchors.length>1)check(sheetObject,'多单元器件需明确选择原理图单元，不能按位号猜测')
  if(sch && m.mapping.length)check(sheetObject,'位号与原理图图页不一致')
  return {...head,type:'object',label:r.ref+(sheetObject?.unit?' / '+sheetObject.unit:'')+' · '+head.file,ref:r.ref,objectId:sheetObject?.object || matched[0].id,pcbObjectId:matched[0].id,match:sheetObject?'linked':sch?'designator':'pcb'}
}
export function assertThreadRefs(db,p,refs,thread){
  for(const r of refs){
    const current=canonicalRef(db,p,r,thread??r.thread)
    check(current.board===r.board && current.fileHash===r.fileHash && current.objectId===r.objectId && current.docId===r.docId,'STALE_BASE · 引用对象或资料已变化，请重新绑定')
  }
}
function nextView(db,p,t,u) {
  check(u && typeof u==='object','缺少对话状态')
  const prev=t.ui, value={...prev}
  const bools=['right','pinned','layers','notes','introOpen']
  if(typeof u.right==='boolean')value.panelChoice=true
  const strings={draft:4000,target:100,sheet:250,tool:100,model:12}
  for (const k of bools) if (typeof u[k]==='boolean') value[k]=u[k]
  for (const [k,n] of Object.entries(strings)) if(Object.hasOwn(u,k)) {
    check(validText(u[k],n),'草稿或图纸名称超出长度')
    value[k]=u[k]
  }
  if (['pcb','sch','changes','files'].includes(u.tab)) value.tab=u.tab
  if (Number.isFinite(u.split)) value.split=Math.max(.22,Math.min(.8,u.split))
  if (Number.isFinite(u.scroll)) value.scroll=Math.max(0,Math.min(2e7,u.scroll))
  if (Array.isArray(u.refs)) {
    check(u.refs.length<=16,'单次最多引用 16 处')
    value.refs=u.refs.map(r=>prev.refs.find(a=>finger(r)===finger(a)) || canonicalRef(db,p,r,t.id))
  }
  return value
}
function saveUI(db,t,version,ui) {
  check(Number.isSafeInteger(version) && db.data.threads.saveDraft(ui,t.id,version).changes,'另一窗口已更新此对话。请先另存草稿，再读取最新内容')
  return {version:version+1,ui}
}
const typed = (s) => check(validText(s,4000) && s.trim(),'请输入要记录的内容')
function answer(db,p,thread,source,refs,selected,choice=null,preset=null) {
  const usage=/^\s*([A-Z]{1,7}\d+[A-Z]?)\s*每板用量是多少[?？]?\s*$/i.exec(source)
  if(usage){
    const ref=usage[1].toUpperCase(),file=p.files.parts
    const part=p.parts.find(r=>r.ref===ref)
    if(file&&part&&Number.isSafeInteger(part.qty)){
      const count=omitted(p,ref)?0:part.qty
      return {roles:['procurement'],components:[],usage:{ref,count,line:part.line},evidence:[{kind:'parts',hash:file.hash,name:file.name}]}
    }
  }
  const estimate=preset||resolveEstimate(db,p,thread,source,refs,stamp(p),choice)
  if(estimate?.question||estimate?.issue&&!estimate.missing){
    return {roles:['procurement'],components:[],evidence:[],estimateQuestion:estimate.question,
      estimateIssue:estimate.issue?{message:estimate.issue,ref:estimate.ref}:undefined}
  }
  // A selected component is a bounded local lookup. Do not substitute
  // the default controller trace or a parked layout selection.
  if(!estimate&&refs.length&&refs.every(x=>x.type==='anchor')){
    return {roles:[],components:[],evidence:[]}
  }
  const text=engineeringText(source)
  const tokens=new Set([...text.toUpperCase().matchAll(/\b[A-Z]{1,6}\d+\b/g)].map(x=>x[0]))
  for (const r of refs) if (r.ref) tokens.add(r.ref)
  const components=(p.g?.parts || []).filter(c=>tokens.has(c.ref.toUpperCase()))
  const reply={roles:[],components:components.slice(0,22).map(({id,ref,x,y,side,locked})=>({id,ref,x,y,side,locked}))}
  const brief=estimate?.plan||requirements(p,source,refs,selected)
  if(estimate?.calculation){
    reply.calculation=estimate.calculation
    const baseline=p.lot*assemblyOf(p)?.boards
    reply.lots={currentLot:Number.isSafeInteger(baseline)&&baseline>0?baseline:null,
      trialLot:estimate.plan.supply.rows[0].lot,comparedWith:estimate.calculation.prior?.lot??null}
  }
  if(estimate?.issue)reply.estimateIssue={message:estimate.issue,ref:estimate.ref}
  const supply=brief.supply
  // A bare lookup may use a default project lot. It needs the same
  // evidence as an explicit board count, including a dated stock record.
  if(!estimate?.calculation&&supply?.rows?.length){
    for(const offer of supply.rows){
      const row=p.parts.find(r=>r.ref===offer.ref&&r.line===offer.rows[0]?.line)
      const message=materialIssue(p,row)
      if(message)return {roles:['procurement'],components:[],evidence:[],estimateIssue:{message,ref:offer.ref}}
    }
  }
  reply.plan={...brief,supply:undefined}
  if(supply){
    reply.roles.push('procurement')
    reply.purchase=supply
    if(supply.total===1)reply.supply=supply.rows[0]
    if(supply.error)reply.error=supply.error
  }
  const anchors=refs.filter(r=>r.type==='anchor')
  const scoped=anchors.length?new Set(anchors.flatMap(r=>p.pcb.filter(x=>x.ref===r.ref).map(x=>x.name))):null
  const pins=refs.filter(r=>r.type==='pin')
  const address=pinAddress(text,true)
  const exact=address&&pinMatches(p,address)
  if(address&&(!exact?.length||exact.length>1||pins.some(r=>r.ref!==address.ref||String(r.number)!==address.pin))){
    reply.unanswered=true
    reply.error='未能唯一核对这个焊盘。请确认板卡、位号和引脚编号。'
    reply.evidence=[]
    return reply
  }
  if (!estimate?.calculation&&(address||pins.length||/引脚|固件|测试点|线序|连接|传感器|原理图|[A-Z]+_PIN|SDA|SCL/i.test(text) || components.some(c=>['test','sensor','control'].includes(c.kind)))) {
    reply.trace=trace(p).filter(t=>!scoped||scoped.has(t.name)).filter(t=>!address||t.name===exact[0].name).filter(t=>!pins.length||pins.some(r=>r.net===t.name&&r.line===t.line)).sort((a,b)=>Number(!!b.bound)-Number(!!a.bound)).slice(0,24).map(({name,pin,value,reason,macro,line,mismatch,tests,pcb,bound})=>({name,pin,value,reason,macro,line,mismatch,tests,bound,refs:[...new Set(pcb?.map(r=>r.ref))].slice(0,15)}))
    if(address&&!reply.trace.length)reply.needSignals='这一脚缺少同版固件映射。'
    reply.roles.push('signal')
  }
  if (/样机|复测|实测|板号/.test(text)||p.samples.some(s=>tokens.has(s.id))){
    reply.samples=p.samples.slice(0,24).map(({id,part,build})=>({id,part,build}))
    reply.roles.push('bench')
  }
  if (!anchors.length&&p.g && (/接口|位置|移动|对齐|开孔|布线|丝印|DRC|版图|毫米|mm|布局/i.test(text)||tokens.has(p.g.ref))) {
    reply.layout={ref:p.g.ref,x:p.g.parts.find(c=>c.ref===p.g.ref)?.x,silk:p.g.silk?.x,
      silkText:p.g.silk?.text,holes:p.g.holes?.length,readOnly:p.g.readOnly,proposal:p.pending?.id,locked:!!p.g.fixed}
    reply.roles.push('layout')
  }
  if (/方案|需求|续航/.test(text)) {
    reply.reqs=p.reqs.slice(0,12).map(r=>({kind:r.kind,text:r.text}))
    if(reply.reqs.length)reply.roles.push('plan')
  }
  if (!reply.roles.length&&!reply.components.length) {
    reply.unanswered=true
    reply.error='本机只能查已有工程资料。这个问题还没有回答，未外发。'
  }
  const bus=requestedBus(text)
  if(brief.requirements.some(v=>v.role==='signal')&&(bus.controllers.length||bus.nets.length||/引脚|固件/.test(text))){
    const facts=extractFacts(p,{},brief)
    if(facts.missing.length){
      reply.needSignals=facts.missing.join('、')
      // A trace for another active branch would look like an answer to this question.
      if(bus.controllers.length||bus.nets.length)delete reply.trace
    }
  }
  if(supply&&!/装配板数|换算后/.test(estimate?.issue||'')&&(!supply.total||supply.rows.some(g=>g.rows.some(t=>t.demand&&(t.stock==null||t.expired)))))
    reply.needQuote=supply.error||'库存或报价待核对'
  reply.evidence=Object.entries(p.files).filter(([k])=>['geometry','parts','pcb','sch','log','fw','input'].includes(k)).map(([kind,f])=>({kind,hash:f.hash,name:f.name}))
  return reply
}

// Preserve any unrelated draft, references and scroll position when rechecking a saved question.
export function recheckQuestion(db,p,thread,question){
  const {text,refs,selected}=question
  assertThreadRefs(db,p,refs)
  return append(db,p,thread,{kind:'check',text,refs,selected,recheckOf:question.id,reply:answer(db,p,thread,text,refs,selected)})
}
// Preview has no write side effects. An explicit adoption is a new, read-only
// calculation in this conversation. It never changes the project's lot.
export function trialEstimate(db,p,d,preview=false){
  const {thread,origin,proof}=d
  check(typeof thread==='string'&&typeof origin?.id==='string'&&['task','turn','current'].includes(origin.kind)&&
    db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread),
    'SCOPE_DENIED · 请回到原工程的对话。')
  const n=boardCount(d.quantity),basis=stamp(p)
  check(n&&['string','number'].includes(typeof d.quantity),'请输入 1 到 100 万之间的整数。')
  const current=origin.kind==='current'
  const previous=current?null:evidenceById(db,p,thread,origin)
  const offer=current?currentMaterial(db,p,thread,basis,origin.id,origin.from):previous.offers.find(v=>!v.group&&jsonHash(v)===proof)
  check(offer&&(!current||offer.proof===proof),'原批量或报价已变化，请重新打开依据。')
  if(!current){
    const issue=sourceIssue(db,p,thread,previous,offer,basis)
    check(!issue,issue)
    if(previous.turn?.reply?.calculation)verifyEstimate(db,p,thread,origin.id,basis)
  }
  const {ref,unit}=offer
  const text=estimateText({ref,unit,quantity:n})
  const calc=resolveEstimate(db,p,thread,text,[],basis,null,{previous})
  check(calc?.calculation&&calc.calculation.quantity===n&&(current||calc.calculation.prior?.id===origin.id),
    calc?.issue||'无法确认原批量，请明确指定物料和单位。')
  const token=jsonHash([p.id,thread,origin.kind,origin.id,proof,n,basis,calc.calculation.proof])
  if(preview){
    const latest=lastEvidence(db,p,thread)
    const base=latest?.offers.length===1&&latest.offers[0]
    let valid=base&&!sourceIssue(db,p,thread,latest,base,basis)
    if(valid&&latest.turn?.reply?.calculation){
      try{verifyEstimate(db,p,thread,latest.turn.id,basis)}catch{valid=false}
    }
    return {token,offer:calc.plan.supply.rows[0],base:valid?{ref:base.ref,quantity:base.quantity,unit:base.unit}:current&&offer.quantity?{ref,unit,quantity:offer.quantity}:null}
  }
  check(d.confirm===true&&d.token===token,'请重新试算后确认采用。')
  const old=db.data.threads.history(thread).map(v=>JSON.parse(v.body)).find(t=>t.adoption===token)
  if(old){
    verifyEstimate(db,p,thread,old.id,basis)
    return old.id
  }
  const reply=answer(db,p,thread,text,[],ref,null,calc)
  return append(db,p,thread,{kind:'check',text,adoption:token,refs:[],selected:ref,reply})
}
function fixEstimate(db,p,d){
  const thread=d.thread
  check(typeof d.turn==='string'&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&
    db.data.threads.openKind(p.id,thread),'SCOPE_DENIED · 请回到原对话。')
  const turns=db.data.threads.history(thread).map(v=>JSON.parse(v.body))
  const old=turns.find(t=>t.id===d.turn)
  check(old?.reply?.calculation&&old.basis===stamp(p),'原核算的依据已变化。')
  const n=boardCount(d.quantity),ref=old.reply.calculation.ref
  check(n&&typeof d.quantity==='string'&&d.confirm===true&&old.reply.calculation.unit==='块板'&&/^[A-Z]{1,7}\d+[A-Z]?$/.test(ref),
    '请在原记录下填写并确认总板数。')
  const text=estimateText({quantity:n,ref,unit:'块板'})
  const calc=resolveEstimate(db,p,thread,text,[],stamp(p),null,{previous:null})
  const offer=calc?.plan?.supply?.rows?.[0]
  check(calc?.calculation?.quantity===n&&offer.ref===ref&&offer.file===old.reply.calculation.file&&
    offer.rows[0].line===old.reply.calculation.line&&!sourceIssue(db,p,thread,{turn:old},old.reply.purchase.rows[0],stamp(p)),
    calc?.issue||'原报价或装配条件已改变，请重查当前资料。')
  const adoption=jsonHash(['explicit',thread,old.id,n,calc.calculation.proof,stamp(p)])
  const done=turns.find(t=>t.adoption===adoption)
  if(done)return done.id
  const reply=answer(db,p,thread,text,[],ref,null,calc)
  return append(db,p,thread,{kind:'check',text,refs:[],selected:ref,correctionOf:old.id,adoption,reply})
}
function clarification(db,p,t,text){
  const last=db.data.threads.history(t.id).at(-1)
  if(!last||t.ui.refs.length)return
  const question=JSON.parse(last.body),option=question.reply?.estimateQuestion
  if(!option?.pair)return
  const value=text.replace(/[\s。！!？?]/g,'')
  const index=/^(?:合起来|一起|合并|加上之前的|加到一起|合计|累计)(?:计算|算|核算)?$/.test(value)?0:
    /^(?:只算这批|只算新一批|单独|单算|分开|独立)(?:计算|算|核算)?$/.test(value)?1:-1
  if(index<0)return
  check(question.basis===stamp(p),'原核算条件已变化。')
  assertThreadRefs(db,p,question.refs)
  return {id:question.id,reply:answer(db,p,t.id,question.text,question.refs,'',{index,token:option.token})}
}
export function editThread(db,p,d) {
  initial(db,p)
  if(d.op==='new') {
    const name=clean(d.title||'新对话','对话名称',64)
    const tid=insert(db,p,'general',name)
    return readThreads(db,p,{thread:tid,select:true})
  }
  const t=active(db,p.id,d.thread)
  if(d.op==='previewBatch')return prepareBatch(db,p,t.id,d)
  if(d.op==='exportBatch')return exportBatch(db,p,t.id,d)
  if(d.op==='keepBatch')return db.transaction(()=>{
    check(!t.archived,'请回到可编辑的对话。')
    const addedTurn=prepareBatch(db,p,t.id,d,append)
    return {...readThreads(db,p,{thread:t.id}),addedTurn}
  })
  if(d.op==='reviewRoute')return db.transaction(()=>{
    check(!t.archived,'请回到可编辑的对话。')
    const old=d.viaGroup===true?previousRoute(db,p,t.id,d):null
    const {ref,route,key}=reviewRoute(db,p,t.id,d,old)
    const prior=db.data.threads.history(t.id).map(r=>JSON.parse(r.body)).find(v=>v.routeKey===key)
    const addedTurn=prior?.id||append(db,p,t.id,{kind:'check',text:'按当前资料核对 '+ref.ref+' 的线路与固件',
      routeKey:key,routeOrigin:d.origin,refs:[ref],selected:ref.ref,
      reply:{roles:[],components:[],evidence:[],routes:[route]}})
    return {...readThreads(db,p,{thread:t.id}),addedTurn}
  })
  if(d.op==='previewLot')return compareLot(db,p,t.id,d)
  if(d.op==='keepLot')return db.transaction(()=>{
    check(!t.archived,'请回到可编辑的对话。')
    const {citation:ref,value,proof}=compareLot(db,p,t.id,d)
    const existing=db.data.threads.history(t.id).map(r=>JSON.parse(r.body)).find(v=>v.lotProof===proof)
    const addedTurn=existing?.id||append(db,p,t.id,{kind:'check',text:(d.origin?'按当前资料复算 ':'核对备料 ')+ref.ref,
      lotProof:proof,lotOrigin:d.origin||null,refs:[ref],selected:ref.ref,
      reply:{roles:[],components:[],evidence:[],lotReview:value}})
    return {...readThreads(db,p,{thread:t.id}),addedTurn}
  })
  if(d.op==='previewEstimate')return trialEstimate(db,p,d,true)
  if(d.op==='adoptEstimate'||d.op==='recalculateEstimate')return db.transaction(()=>{
    const addedTurn=d.op==='adoptEstimate'?trialEstimate(db,p,d):fixEstimate(db,p,d)
    return {...readThreads(db,p,{thread:t.id}),addedTurn}
  })
  if(d.op==='resolveEstimate')return db.transaction(()=>{
    check(!t.archived&&typeof d.turn==='string'&&Number.isInteger(d.index)&&db.option('current')===p.id&&
      db.option('thread:'+p.id)===t.id,'SCOPE_DENIED · 请回到提问时的工程和对话。')
    const saved=db.data.threads.turn(d.turn,t.id)
    const question=saved&&JSON.parse(saved.body),options=question?.reply?.estimateQuestion
    check(options&&options.labels[d.index]&&question.projectId===p.id&&question.basis===stamp(p),'原问题的条件已变化，请重新核算。')
    const resolved=db.data.threads.history(t.id).map(v=>JSON.parse(v.body)).find(v=>v.choiceOf===question.id)
    if(!resolved){
      assertThreadRefs(db,p,question.refs)
      const reply=answer(db,p,t.id,question.text,question.refs,'',{index:d.index,token:options.token})
      append(db,p,t.id,{kind:'check',text:'已确认 '+options.labels[d.index],choiceOf:question.id,
        refs:question.refs.filter(r=>r.type!=='object'||r.ref===reply.calculation?.ref),selected:question.selected,reply})
    }
    return readThreads(db,p,{thread:t.id})
  })
  if(d.op==='restore'){
    db.data.threads.reopen(t.id,p.id)
    return readThreads(db,p,{thread:t.id,select:true})
  }
  if (d.op==='pin'||d.op==='archive'||d.op==='rename') {
    if(d.op==='rename')db.data.threads.rename(clean(d.title,'对话名称',64),t.id)
    else if (d.op==='pin') db.data.threads.togglePin(t.id)
    else db.data.threads.toggleArchive(t.id)
    return readThreads(db,p,{select:true})
  }
  if(d.op==='cite') {
    let ref=d.ref
    if (ref.type==='net') ref={...ref,fileHash:finger(p.pcb.filter(n=>n.name===ref.ref))}
    if (ref.type==='sample') ref={...ref,fileHash:finger(check(p.samples.find(s=>s.id===ref.ref),'没有该样机'))}
    return canonicalRef(db,p,['pin','quote','silk','anchor'].includes(ref.type)?ref:{...brief(p),...ref},t.id)
  }
  if (d.op==='save') return saveUI(db,t,d.version,nextView(db,p,t,d.ui))
  if (d.op==='seen'){
    db.data.threads.markRead(t.id)
    return {ok:true}
  }
  check(d.op==='note' || d.op==='check','未知对话操作')
  const text=typed(t.ui.draft)
  if(d.op==='check')assertThreadRefs(db,p,t.ui.refs,t.id)
  return db.transaction(()=>{
    const picked=d.op==='check'?clarification(db,p,t,text):null
    const reply=picked?.reply||(d.op==='check'?answer(db,p,t.id,text,t.ui.refs,t.ui.target):null)
    if(reply&&t.ui.refs.some(r=>r.type==='anchor')){
      const items=t.ui.refs.filter(r=>r.type==='anchor').map(ref=>anchorSource(db,p,t.id,ref))
      reply.anchors=items.map(localAnchor)
      const routes=items.filter(canTrace).map(a=>localRoute(a))
      if(routes.length)reply.routes=routes
    }
    const uid=append(db,p,t.id,{kind:d.op,text,choiceOf:picked?.id,refs:t.ui.refs,selected:t.ui.target,reply})
    if(t.title==='新对话')db.data.threads.rename(text.replace(/\s+/g,' ').slice(0,28),t.id)
    const next=saveUI(db,t,d.version,{...t.ui,draft:'',refs:[]})
    return {...next,turn:uid}
  })
}
export function threadPlan(app,p,d) {
  const db=app.db,t=active(db,p.id,d.thread)
  check(t.version===d.version && d.consent===true && ['qwen','phi'].includes(d.model),'请核对当前草稿并明确授权本轮本地拆分')
  const text=typed(t.ui.draft).replace(/\s+/g,' ')
  assertThreadRefs(db,p,t.ui.refs,t.id)
  const brief=requirements(p,text,t.ui.refs,t.ui.target)
  const goal=clean(text,'拆分说明',500)
  const key=app.action(p.id,p.seq,'dispatch',{steps:['model'],goal,model:d.model,budget:1})
  const changed=db.read(key)
  const task=check(changed.tasks.find(j=>j.role==='model'&&!p.tasks.some(a=>a.id===j.id)),'规划任务未创建')
  const record=db.transaction(()=>{
    const turn=append(db,p,t.id,{kind:'model',text,refs:t.ui.refs,plan:{...brief,supply:undefined},model:d.model,runId:task.id,round:task.run,input:task.input})
    if (t.title==='新对话')db.data.threads.rename(goal.slice(0,28),t.id)
    return {turn,...saveUI(db,t,d.version,{...t.ui,draft:'',refs:[]})}
  })
  return {...record,task:task.id}
}
export function threadContext(db,p,tid) {
  return tid && typeof tid==='string' && active(db,p.id,tid)
}
const recorded=new Set(['decide','apply','takeover','undo','dispatch','replan','task','import','native','preview','recall','freeze','quote','rework','measure','constraint','unlock','probe','replayFlow','resumeReview','stopNative','ackNative'])
export function recordAction(db,before,thread,cmd,body) {
  if (!thread || !recorded.has(cmd))return
  const after=db.read(before.id)
  if (after.seq===before.seq && !['native','stopNative','ackNative'].includes(cmd))return
  const event=db.data.projects.lastEvent(after.id)
  const jobs=after.tasks.filter(j=>!before.tasks.some(t=>t.id===j.id&&t.run===j.run)).map(j=>({id:j.id,round:j.run,input:j.input}))
  const uid=cmd==='native'?db.option('native:'+after.id)?.id:null
  const a=after.pending?.action
  append(db,after,thread.id,{kind:'action',cmd,event,jobs,uid,before:before.seq,proposal:after.pending?.id,
    action:a, text:cmd==='dispatch'?body.goal:cmd==='replan'?body.text:null,decision:cmd==='decide'?body.choice:null})
  if(after.pending && (!before.pending || before.pending.id!==after.pending.id || ['preview','decide','dispatch'].includes(cmd)))
    db.set('context:'+after.id,{thread:thread.id,proposal:after.pending.id})
}
