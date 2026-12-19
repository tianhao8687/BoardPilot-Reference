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

export function lastEvidence(db,p,thread){
  const turns=db.data.threads.history(thread)
  let previous=null
  for(let i=turns.length-1;i>=0;i--){
    const t=body(turns[i]),offers=t.reply?.purchase?.rows
    if(!offers?.length&&(!t.reply?.estimateIssue?.ref||/装配板数未知|换算后超出/.test(t.reply.estimateIssue.message)))continue
    // A free-text comparison is read-only. It cannot displace an adopted
    // quantity, even if the model or a later calculation suggests a new lot.
    if(t.reply?.calculation&&!t.adoption&&!t.choiceOf&&!literalTrial(t.text,estimateIntent(t.text,t.refs)))continue
    const record={turn:t,offers:offers||[],at:t.at,source:t.reply?.calculation?.work}
    if(!previous)previous=record
    if(t.adoption){
      if(t.reply.calculation?.ref===previous.offers[0]?.ref)previous=record
      break
    }
    if(!t.reply?.calculation||!t.reply.calculation.prior)break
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
export function materialIssue(p,row){
  if(!row||!Number.isSafeInteger(row.qty)||row.qty<1)return '请补充每板用量。'
  if(omitted(p,row.ref)||row.dnp)return row.ref+' 在当前装配中未装配，无需按实装料采购。'
  const time=quoteTime(row)
  if(!time.known)return time.issue==='无权查询'?restricted:time.issue+'，请补充有效报价。'
  if(!Number.isSafeInteger(row.stock)||row.stock<0)return '请补充可用库存。'
  if(!row.quotedAt&&!row.expiresAt&&!row.date&&
     !((p.exampleSource?.recorded||['K1','H1'].includes(p.kit))&&/教学|练习|示例|样例|演示/.test(row.source||'')))
    return '库存快照缺少日期，请补充有效报价后再计算现时缺口。'
}
export function fileIssue(db,p,offer){
  const row=offer?.rows?.[0]
  if(!row||!offer.file||!p.files.parts)return '请补充本版物料报价原件。'
  const current=p.parts.find(r=>r.ref===offer.ref&&r.line===row.line&&r.part===row.part)
  const issue=materialIssue(p,current||row)
  if(issue)return issue
  if(p.files.parts.hash!==offer.file||!current)return changed
  let original
  try{original=parseParts(raw(db.get(offer.file))).find(r=>r.ref===offer.ref&&r.line===row.line&&r.part===row.part)}
  catch{return '报价原件缺失或无法核对，请先恢复原文件。'}
  if(!original||!quoteTime(original).known||['qty','stock','source','quoteId','date','quotedAt','expiresAt','dnp'].some(k=>
    original[k]!==current[k]||original[k]!==row[k]))return changed
  if(!Number.isSafeInteger(row.stock)||!Number.isSafeInteger(row.gap))return '请补充 '+offer.ref+' 的可用库存。'
}
export function sourceIssue(db,p,thread,previous,offer,stamp){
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
        const operation=m.operation||'total'
        const compare=row&&row.ref===ref&&unitKind(unit)===unitKind(row.unit)&&!row.group
        if(operation!=='total'&&!compare)return fail(row?'请用与上一轮相同的物料和单位，或写明新的总批量。':'请先明确本次总批量，当前没有同一物料可用的基准。')
        for(const op of operation==='ask'?['add','total']:[operation]){
          const step=op==='total'?0:m.quantity*(op==='subtract'?-1:1)
          const quantity=step?row.quantity+step:m.quantity
          if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)return fail('合计数量须为 1 到 100 万的整数，请检查增减量。')
          const amount={quantity,unit:unit==='块'?'块板':unit}
          const needsBase=!!step||!named.length||!amounts.length||!m.unit
          const label=operation==='ask'?(step?'合起来算 ':'只算这批 ')+quantity+' '+amount.unit+' · '+ref:labelFor(ref,compare?row:null,amount)
          options.push({ref,...amount,index:needsBase||compare?index:-1,needsBase,compare:!!compare,step,label})
        }
      }
    }
  }
  const choices=distinct(options)
  if(!choices.length||choices.length>24)return fail('请指定一个物料位号和一个批量。')
  const pair=amounts.length===1&&amounts[0].operation==='ask'&&refs.length===1&&choices.length===2
  return {choices,pair,message:pair?'这 '+amounts[0].quantity+' '+choices[0].unit+' 要和之前的 '+prior[choices[0].index].quantity+' '+choices[0].unit+' 一起算吗？':conflict?'正文和主动引用不一致，请确认本次物料。':
    refs.length>1?'有多个物料，请确认这次算哪一个。':'有多个批量，请确认本次要算或对比的批次。'}
}
// Only a literal, single arithmetic expression is safe as a local shortcut.
// Other phrases can be sent verbatim to a selected agent or tried as a total.
// This test does NOT authorize a plan, even if the expression is unambiguous.
export function literalTrial(text,intent){
  if(!intent?.amounts.length)return true
  const v=text.normalize('NFKC').replace(/\s/g,'')
  if(intent.mentions.length){
    // Allow a material and one explicit total in a plain lookup only.
    const fields=v.toUpperCase().replace(/[A-Z]{1,7}\d+[A-Z]?/g,'#')
    if(fields.replace(/#|[?。!:,、;]|数量|还|查询|准备|看看|查|看|按|做|核对|本机|本地|批量|试算|核算|生产|需|共|要|算|买|物料|板子|多少|够不够|够吗|缺料|库存|的|还缺|差|几|缺口|缺|颗|报价|套|片|整拼|块板|块|板|台|呢|吗|[0-9]/g,''))return false
    return intent.amounts.length===1&&intent.amounts[0].operation==='total'
  }
  if(intent.amounts.some(a=>a.operation==='ask'))return true
  return /^(?:如果|那|那么|这次)?(?:再)?(?:改成|改到|换成|算|按|加|加到|增加|增至|增加至|减|减少|减到|少做|多做|追加|做)?\d[\d,]*(?:块板|块|板|片|台|套|整拼|颗)?(?:呢|吗)?[?。!]*$/.test(v)
}
export function resolveEstimate(db,p,thread,text,refs,stamp,selection=null,context=null){
  const intent=estimateIntent(text,refs)
  if(!intent)return null
  if(/损耗|抛料/.test(text))return fail('请确认损耗比例、计算基数和取整方法。没有计入额外损耗或更改原批量。')
  if(!literalTrial(text,intent))return fail(/别|不要|不加|禁止/.test(text)?'已保留原批量。未生成计划。':
    '未改批量，也没有生成计划。要试算，请写明物料位号和总板数。未计损耗。')
  const previous=context?context.previous:lastEvidence(db,p,thread)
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
    if(!selection)return {question:{message,token,pair:options.pair,labels:choices.map(x=>x.label)}}
    check(token===selection.token&&Number.isInteger(selection.index)&&choices[selection.index],'核算条件已变化，请重新提问。')
    chosen=choices[selection.index]
  }else check(!selection,'核算对象发生变化，请重新提问。')
  const {ref,unit,quantity,index,needsBase}=chosen
  const before=previous?.offers[index]
  let compare=chosen.compare
  if(needsBase&&!before)return fail(noContext)
  if(before){
    let issue=sourceIssue(db,p,thread,previous,before,stamp)
    if(!issue&&previous.turn?.reply?.calculation&&!context?.checking){
      try{verifyEstimate(db,p,thread,previous.turn.id,stamp)}catch{issue='上一笔核算的数量需要重新核对。请先重算或写明总批量。'}
    }
    if(issue&&needsBase)return fail(issue,ref)
    if(issue)compare=false
  }
  if(db.option('desktop-drift:'+p.id,null))return fail('工程原件已变化，请先核对当前版次。',ref)
  const sourceRow=p.parts.find(row=>row.ref===ref)
  if(sourceRow){
    const issue=materialIssue(p,sourceRow)
    if(issue)return fail(issue,ref)
  }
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
    prior,delta:prior?row.gap-prior.gap:null,continued:needsBase,step:chosen.step,
    origin:origin&&(prior||needsBase||selection)?{id:origin,kind:previous.turn?'turn':'task'}:null,
    choice:selection?.index,words:jsonHash([text,refs]),
    work:needsBase&&before?.ref===ref?previous.source:undefined}
  return {calculation,plan}
}

// Resolve an immutable source identifier. Never use the current highlight or
// substitute the newest quote when auditing a historical quantity.
export function evidenceById(db,p,thread,origin){
  if(!origin)return null
  if(origin.kind==='turn'){
    const t=body(db.data.threads.turn(origin.id,thread))
    check(t?.projectId===p.id,'原消息已不可用，请写明当前总批量。')
    return {turn:t,offers:t.reply?.purchase?.rows||[],source:t.reply?.calculation?.work,at:t.at}
  }
  const j=body(db.data.attempts.inProject(p.id,origin.id))
  check(origin.kind==='task'&&j?.thread===thread,'原核算不属于当前对话。')
  const req=body(db.data.requests.inConversation(p.id,thread,j.request))
  const task=body(db.data.requirements.inProject(j.requirement,p.id))
  check(req&&task&&task.request===req.id,'原委托或物料依据已失效。')
  return {req,task,offers:task.result?.rows||[],at:j.ended||j.at,source:{attempt:j.id,request:req.id,item:task.id}}
}
const invalidEstimate='原话、基准与记录的批量不符，已阻止继续执行。'
const staleEstimate='STALE_BASE · 请回到原版次与对话，按最新资料重新核算。'
const originOf=c=>c.origin||c.prior&&{id:c.prior.id,kind:c.prior.kind}
function replay(db,p,thread,t,stamp){
  const c=t.reply.calculation
  const original=t.choiceOf?body(db.data.threads.turn(t.choiceOf,thread)):t
  check(original?.projectId===p.id&&original.basis===stamp,staleEstimate)
  if(c.words)check(c.words===jsonHash([original.text,original.refs]),invalidEstimate)
  const anchor=originOf(c)
  const previous=evidenceById(db,p,thread,anchor)
  const context={previous,checking:true}
  const run=choice=>resolveEstimate(db,p,thread,original.text,original.refs,stamp,choice,context)
  let calc=run(null)
  if(t.choiceOf&&calc?.question){
    const index=c.choice??original.reply.estimateQuestion.labels.findIndex(label=>'已确认 '+label===t.text)
    check(index>=0&&original.reply.estimateQuestion.labels[index]===calc.question.labels[index],invalidEstimate)
    calc=run({index,token:calc.question.token})
  }
  return {calc,previous,original}
}
export function verifyEstimate(db,p,thread,turn,stamp,memo=new Map()){
  const seen=new Set()
  let key=turn,first
  while(key){
    check(!seen.has(key),invalidEstimate)
    seen.add(key)
    if(memo.has(key)){first??=memo.get(key);break}
    const t=body(db.data.threads.turn(key,thread))
    const c=t?.reply?.calculation,offer=t?.reply?.purchase?.rows?.[0]
    check(t&&c&&offer&&!t.reply.purchase.error&&t.kind==='check'&&t.basis===stamp&&t.projectId===p.id&&
      db.data.threads.openKind(p.id,thread),staleEstimate)
    const issue=sourceIssue(db,p,thread,{turn:t,source:c.work},offer,stamp)
    check(!issue,issue)
    const {calc,previous}=replay(db,p,thread,t,stamp)
    const fresh=calc?.calculation,plan=calc?.plan
    check(fresh&&['ref','unit','quantity','proof','gap','stock','line','part','file','delta','scope','assembly'].every(k=>fresh[k]===c[k])&&
      jsonHash(fresh.prior)===jsonHash(c.prior)&&(!c.words||fresh.step===c.step)&&
      !plan.supply?.error&&plan.supply?.total===1&&plan.requirements.length===1&&
      plan.requirements[0].role==='procurement'&&plan.requirements[0].provider==='local',invalidEstimate)
    const record={plan,adopted:!!t.adoption,estimate:{turn:key,proof:c.proof,prior:c.prior,ref:c.ref,quantity:c.quantity,unit:c.unit}}
    first??=record
    if(previous?.turn?.reply?.calculation&&(c.prior||c.continued))key=previous.turn.id
    else key=null
  }
  check(first,invalidEstimate)
  memo.set(turn,first)
  return first
}
export function planWarning(db,p,req,stamp){
  if(!req.estimate)return ''
  try{
    const verified=verifyEstimate(db,p,req.thread,req.estimate.turn,stamp)
    check(verified.adopted,'原记录没有明确采用总批量，请输入总数重新试算。')
    check(jsonHash(req.estimate)===jsonHash(verified.estimate)&&req.plan.source===verified.plan.source&&
      jsonHash(req.plan.supply)===jsonHash(verified.plan.supply),invalidEstimate)
    return ''
  }catch(e){return e.message||invalidEstimate}
}
export function annotateEstimates(db,p,thread,turns,stamp){
  const memo=new Map()
  for(const t of turns){
    if(!t.reply?.calculation||t.basis!==stamp)continue
    try{verifyEstimate(db,p,thread,t.id,stamp,memo)}
    catch(e){
      t.estimateWarning=e.message||invalidEstimate
      if(t.reply.calculation.unit==='块板')t.needsTotal=true
    }
  }
}
