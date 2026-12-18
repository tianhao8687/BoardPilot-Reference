// Use structured local evidence, never a text transcript or the viewer's
// transient selection. All arithmetic goes through the existing purchase path.
import {estimateIntent,unitKind,requirements} from '../core/request.mjs'
import {assemblyOf,omitted,quoteTime} from '../core/pricing.mjs'
import {check,parseParts} from '../core/sources.mjs'
import {raw} from './project.mjs'
import {jsonHash,inputKey,snapshot} from './agents/facts.mjs'

const body=row=>row&&JSON.parse(row.body)
const idOf=p=>jsonHash([p.id,p.board,p.rev,p.variant,p.g?.doc])
const assembly=(p,ref)=>jsonHash([assemblyOf(p),omitted(p,ref),p.parts.filter(x=>x.ref===ref).map(x=>[x.qty,x.dnp])])
const changed='报价或料号已变化，请按当前报价重新核算。'
const restricted='原核算的访问权限已撤回，请先重新核对权限。'
const mismatch='工程版次或装配变体已变化，请重新指定本版物料。'
const noContext='当前对话没有可接着算的记录。请写明物料位号。'
const fail=(message,ref)=>({issue:message,ref})
const distinct=rows=>Array.from(new Map(rows.map(r=>[jsonHash(r),r])).values())
export const estimateText=({quantity,unit,ref})=>'按 '+quantity+' '+unit+'核算 '+ref+' 缺料。'

function lastEvidence(db,p,thread){
  const turns=db.data.threads.history(thread)
  let previous=null
  for(let i=turns.length-1;i>=0;i--){
    const t=body(turns[i]),offers=t.reply?.purchase?.rows
    if(!offers?.length&&(!t.reply?.estimateIssue?.ref||/装配板数未知|换算后超出/.test(t.reply.estimateIssue.message)))continue
    previous={turn:t,offers:offers||[],at:t.at,source:t.reply?.calculation?.work}
    break
  }
  if(!db.data.schema.agendaCapabilities().ledger)return previous
  const record=db.data.requests.lastCalculation(p.id,thread)
  if(!record)return previous
  const j=JSON.parse(record.attempt)
  const at=j.ended||j.at
  if(previous&&previous.at>=at)return previous
  const req=JSON.parse(record.request),task=JSON.parse(record.task)
  return {at,req,task,offers:task.result?.rows||[],source:{attempt:j.id,request:req.id,item:task.id}}
}
function workIssue(db,p,thread,source){
  if(!source)return
  const j=body(db.data.attempts.inProject(p.id,source.attempt))
  const r=body(db.data.requests.inConversation(p.id,thread,source.request))
  const t=body(db.data.requirements.inProject(source.item,p.id))
  if(!r||!j||!t||j.provider!=='local'||j.state!=='returned'||!j.accept||j.thread!==thread||
     j.requirement!==t.id||j.epoch!==t.epoch||j.input!==t.input||t.request!==r.id||t.role!=='procurement'||
     t.provider!=='local'||t.restricted||j.restricted)return restricted
  if(t.state!=='verified'||t.input!==inputKey(p,t.role,r.scope,r.plan)||db.data.requests.successor(p.id,r.id)||
     jsonHash(t.result?.rows)!==jsonHash(r.plan.supply?.rows))return '原委托的核算条件已变化，请先按当前资料复核。'
}
function fileIssue(db,p,offer){
  const row=offer?.rows?.[0]
  if(!row||!offer.file||!p.files.parts)return '请补充本版物料报价原件。'
  const current=p.parts.find(r=>r.ref===offer.ref&&r.line===row.line&&r.part===row.part)
  const denied=quoteTime(current||row)
  if(!denied.known)return denied.issue==='无权查询'?restricted:denied.issue+'，请补充有效报价。'
  if(p.files.parts.hash!==offer.file||!current)return changed
  let original
  try{original=parseParts(raw(db.get(offer.file))).find(r=>r.ref===offer.ref&&r.line===row.line&&r.part===row.part)}
  catch{return '报价原件缺失或无法核对，请先恢复原文件。'}
  if(!original||!quoteTime(original).known||['qty','stock','source','quoteId','date','quotedAt','expiresAt','dnp'].some(k=>
    original[k]!==current[k]||original[k]!==row[k]))return changed
  if(!Number.isSafeInteger(row.stock)||!Number.isSafeInteger(row.gap))return '请补充 '+offer.ref+' 的可用库存。'
}
function sourceIssue(db,p,thread,previous,offer,stamp){
  const t=previous.turn,c=t?.reply?.calculation
  if(t?.reply?.estimateIssue)return t.reply.estimateIssue.message
  if(t&&(t.projectId!==p.id||t.board!==p.board||t.revision!==p.rev||t.variant!==p.variant))return mismatch
  if(db.option('desktop-drift:'+p.id,null))return '工程原件已变化，请先核对当前版次。'
  if(c&&c.scope!==idOf(p))return mismatch
  if(c&&c.assembly!==assembly(p,offer.ref))return '装配关系或实装用量已变化，请重新核对装配。'
  const problem=fileIssue(db,p,offer)||workIssue(db,p,thread,previous.source)
  if(problem)return problem
  if(c&&c.proof!==jsonHash(offer))return changed
  if(t&&!c&&t.basis!==stamp)return '上次核算的工程条件已变化，请按当前资料重新核算。'
  if(previous.req&&previous.req.baseline.hashes.board!==snapshot(p).hashes.board)return mismatch
}
const labelFor=(ref,row,amount)=>ref+' · '+amount.quantity+' '+amount.unit+
  (row?'（对比 '+row.quantity+' '+row.unit+'）':'')
const validRef=x=>/^[A-Z]{1,7}\d+[A-Z]?$/.test(x)
function optionsFor(intent,previous){
  const {mentions,cited,amounts,invalid,pieces}=intent
  if(invalid)return fail('每批数量须为 1 到 100 万的整数。')
  if(pieces)return fail('请确认批量单位。物料颗数不能当作板数或套数。')
  const conflict=mentions.length&&cited.some(r=>!mentions.includes(r))
  const named=[...new Set([...mentions,...cited])]
  const prior=previous?.offers||[]
  if(!named.length&&!prior.length)return fail(previous?.turn?.reply?.estimateIssue?.message||noContext)
  const refs=named.length?named:[...new Set(prior.map(x=>x.ref))]
  const options=[]
  for(const ref of refs){
    if(!validRef(ref))return fail('请写明一个可核对的物料位号。')
    const matches=prior.filter(g=>g.ref===ref)
    const base=matches.length?matches:!amounts.length&&prior.length?prior:[null]
    for(const row of base){
      const index=row?prior.indexOf(row):-1
      for(const m of amounts.length?amounts:[row]){
        if(!m)return fail('请补充本次批量和单位。')
        const unit=m.unit||row?.unit
        if(!unitKind(unit))return fail('请写明数量单位，例如块板或套。')
        const amount={quantity:m.quantity,unit:unit==='块'?'块板':unit}
        const needsBase=!named.length||!amounts.length||!m.unit
        const compare=row&&row.ref===ref&&unitKind(unit)===unitKind(row.unit)&&!row.group
        options.push({ref,...amount,index:needsBase||compare?index:-1,needsBase,compare:!!compare,
          label:labelFor(ref,compare?row:null,amount)})
      }
    }
  }
  const choices=distinct(options)
  if(!choices.length||choices.length>24)return fail('请指定一个物料位号和一个批量。')
  return {choices,message:conflict?'正文和主动引用不一致，请确认本次物料。':
    refs.length>1?'有多个物料，请确认这次算哪一个。':'有多个批量，请确认本次要算或对比的批次。'}
}
export function resolveEstimate(db,p,thread,text,refs,stamp,selection=null){
  const intent=estimateIntent(text,refs)
  if(!intent)return null
  const previous=lastEvidence(db,p,thread)
  // A first question can still use the viewer. Later quantities belong to
  // the verified calculation even if the user has been inspecting the PCB.
  if(!previous&&!intent.amounts.length)return null
  if(!previous&&!intent.next&&!intent.mentions.length&&!intent.cited.length&&/缺料|备货|核价|报价|库存/.test(text))return null
  const options=optionsFor(intent,previous)
  if(options.issue)return options
  const {choices,message}=options
  const origin=previous?.turn?.id||previous?.source?.attempt||null
  let chosen=choices[0]
  if(choices.length>1){
    const token=jsonHash([origin,choices,stamp])
    if(!selection)return {question:{message,token,labels:choices.map(x=>x.label)}}
    check(token===selection.token&&Number.isInteger(selection.index)&&choices[selection.index],'核算条件已变化，请重新提问。')
    chosen=choices[selection.index]
  }else check(!selection,'核算对象发生变化，请重新提问。')
  const {ref,unit,quantity,index,needsBase}=chosen
  const before=previous?.offers[index]
  let compare=chosen.compare
  if(needsBase&&!before)return fail(noContext)
  if(before){
    const issue=sourceIssue(db,p,thread,previous,before,stamp)
    if(issue&&needsBase)return fail(issue,ref)
    if(issue)compare=false
  }
  if(db.option('desktop-drift:'+p.id,null))return fail('工程原件已变化，请先核对当前版次。',ref)
  const canonical=estimateText(chosen)
  const plan=requirements(p,canonical,[],'')
  const offer=plan.supply?.rows?.[0]
  if(!offer||plan.supply.error)return {plan,issue:plan.supply?.error||'请核对数量和装配条件。',ref,missing:true}
  const issue=fileIssue(db,p,offer)
  if(issue)return fail(issue,ref)
  const row=offer.rows[0]
  const same=compare&&before?.file===offer.file&&before.factor===offer.factor&&before.use===offer.use&&
    before.rows[0]?.part===row.part&&before.rows[0].line===row.line&&before.rows[0].stock===row.stock
  const prior=same?{id:origin,kind:previous.turn?'turn':'task',at:previous.at,quantity:before.quantity,unit:before.unit,
    lot:before.lot,gap:before.rows[0].gap}:null
  const calculation={ref,unit,quantity,scope:idOf(p),assembly:assembly(p,ref),proof:jsonHash(offer),
    file:offer.file,line:row.line,part:row.part,source:row.source,quoteId:row.quoteId,
    quotedAt:row.quotedAt,expiresAt:row.expiresAt,date:row.date,stock:row.stock,gap:row.gap,
    prior,delta:prior?row.gap-prior.gap:null,continued:needsBase,
    work:needsBase&&before?.ref===ref?previous.source:undefined}
  return {calculation,plan}
}

export function verifyEstimate(db,p,thread,turn,stamp){
  const t=body(db.data.threads.turn(turn,thread))
  const c=t?.reply?.calculation,offer=t?.reply?.purchase?.rows?.[0]
  check(t&&c&&offer&&!t.reply.purchase.error&&t.kind==='check'&&t.basis===stamp&&t.projectId===p.id&&
    db.data.threads.openKind(p.id,thread),'STALE_BASE · 请回到原版次与对话，按最新资料重新核算。')
  const issue=sourceIssue(db,p,thread,{turn:t,source:c.work},offer,stamp)
  check(!issue,issue)
  const plan=requirements(p,estimateText(c),[],'')
  check(!plan.supply?.error&&plan.supply?.total===1&&plan.requirements.length===1&&
    plan.requirements[0].role==='procurement'&&plan.requirements[0].provider==='local'&&
    jsonHash(plan.supply.rows[0])===c.proof,'STALE_BASE · 当前条件与试算结果不一致。')
  return {plan,estimate:{turn,proof:c.proof,prior:c.prior,ref:c.ref,quantity:c.quantity,unit:c.unit}}
}
