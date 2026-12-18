import{review}from'../../core/findings.mjs'
import{requirements,normalize}from'../../core/request.mjs'
import{check}from'../../core/sources.mjs'
import{readThreads,assertThreadRefs,threadStamp}from'../threads.mjs'
import {verifyEstimate,planWarning} from '../estimates.mjs'
import{id,now}from'../store.mjs'
import{body,findReq,findAttempt,event,storeItem,acyclic}from'./ledger.mjs'
import{snapshot,jsonHash,verifyPins,inspectPins}from'./facts.mjs'
import{selectQuestion}from'./question.mjs'

// Never edit the caller's original request. The exact operation and preserved evidence are auditable.
function withQuantity(old,lot){
 const plan=old.plan
 const q=plan.supply?.quantities
 check(q?.length===1&&Number.isSafeInteger(lot)&&lot>0&&lot<=1000000,'AMBIGUOUS_TARGET · 多批、未识别或超限的数量请新建委托')
 if(q[0].default)return plan.source+'，按 '+lot+' 套核算。'
 const v=q[0]
 check(Number.isInteger(v.index)&&v.index>=0&&v.unit,'MISSING_INPUT · 无法绑定原数量')
 const {text,map}=normalize(plan.source)
 const m=/^(\s*)(\+?\s*\d+(?:,\d+)*)(?=\s*(?:整拼|块板|单机|套|片|台|块|板))/.exec(text.slice(v.index))
 check(m&&Number(m[2].replace(/[\s,]+/g,''))===v.n,'AMBIGUOUS_TARGET · 未能唯一绑定原批量')
 return plan.source.slice(0,map[v.index+m[1].length])+lot+plan.source.slice(map[v.index+m[0].length])
}
// A read-only estimate becomes a new, local-only plan on explicit request.
// Do not inherit approval, transfer or execution state from the comparison.
export function fromEstimate(db,p,d,init){
 check(d.confirm===true&&typeof d.turn==='string'&&typeof d.thread==='string'&&
    db.option('current')===p.id&&db.option('thread:'+p.id)===d.thread&&db.data.threads.openKind(p.id,d.thread),
    'SCOPE_DENIED · 请回到本工程的原对话并确认批量。')
 const basis=threadStamp(p)
 const {plan,estimate,adopted}=verifyEstimate(db,p,d.thread,d.turn,basis)
 check(adopted,'SCOPE_DENIED · 只读试算不能直接建单，请先核对并采用明确总数。')
 const existing=db.data.requests.byEstimate(p.id,d.thread,d.turn)
 if(existing){
   const issue=planWarning(db,p,findReq(db,p.id,existing.id),basis)
   check(!issue,issue)
   return {request:existing.id,replay:true}
 }
 acyclic(plan.requirements)
 const rid=id(),at=now(),base=snapshot(p)
 const request={id:rid,project:p.id,thread:d.thread,plan,estimate,scope:{nets:[],controller:''},
   baseline:base,at,refs:[],seq:p.seq,selected:estimate.ref}
 db.data.requests.create(rid,p.id,d.thread,base.id,at,request)
 const task=init(plan.requirements[0],request)
 check(task.epoch===0&&task.provider==='local'&&task.role==='procurement'&&!task.result&&!task.inherited,'只允许创建本机采购核算。')
 storeItem(db,task)
 db.data.threads.touch(at,d.thread)
 event(db,p.id,rid,null,'request.created',{baseline:base.id,count:1,thread:d.thread,estimate:d.turn})
 return {request:rid}
}

const incomplete=['queued','sending','running','stopping','unknown','paused']
export function deriveRequest(db,p,d,init,getKey,patch=null){
 const old=findReq(db,p.id,d.previous)
 const issue=planWarning(db,p,old,threadStamp(p))
 check(!issue,issue)
 check(!old.nativeOrder,'SCOPE_DENIED · 原生变更的范围已固定，须重新预览')
 const base=snapshot(p)
 check(d.thread===old.thread&&d.confirm===true&&['batch','refresh','refs'].includes(d.change),'SCOPE_DENIED · 只能接续本工程当前对话里的委托')
 check(d.base===base.id,'STALE_BASE · 资料已变化，请重新比较')
 const th=readThreads(db,p,{thread:d.thread}).thread
 check(th.id===d.thread,'STALE_BASE · 当前对话不可用')
 if(d.change==='refs')check(th.version===d.version&&!!th.ui.refs.length,'STALE_BASE · 先引用当前资料并核对草稿版本')
 const refs=d.change==='refs'?th.ui.refs:old.refs
 assertThreadRefs(db,p,refs)
 const source=d.change==='batch'?withQuantity(old,d.lot):old.plan.source
 check(!db.data.requests.successor(p.id,old.id),'STALE_ATTEMPT · 此委托已有接续，请从最新记录继续')
 const plan=requirements(p,source,refs,old.selected)
 const previous=db.data.requirements.forRequest(old.id).map(body)
 const engineering=previous.filter(t=>t.role!=='model')
 check(plan.requirements.length===engineering.length&&engineering.every(t=>plan.requirements.some(q=>t.key===q.key)),'AMBIGUOUS_TARGET · 原要求分组发生变化，请核对后新建')
 check(jsonHash(plan.constraints.map(v=>v.key))===jsonHash(old.plan.constraints.map(v=>v.key))&&plan.preview===old.plan.preview,'SCOPE_DENIED · 不能放宽原约束或改成写入')
 if(d.change==='batch'){
    check(!plan.supply?.error&&plan.supply?.total&&plan.supply.quantities.length===1&&plan.supply.quantities[0].n===d.lot&&plan.supply.quantities[0].unit===old.plan.supply.quantities[0].unit&&jsonHash(plan.supply.targets)===jsonHash(old.plan.supply.targets),'AMBIGUOUS_TARGET · 引用、单位或采购对象发生变化，请先核对')
 }
 check(d.change==='refresh'||source!==old.plan.source||jsonHash(old.refs)!==jsonHash(refs),'没有变化，请继续当前委托')
 for(const q of plan.requirements){
    const existing=engineering.find(t=>t.key===q.key)
    q.provider=existing.provider
 }
 acyclic(plan.requirements)
 const at=now(),rid=id()
 const revision={parent:old.id,parentBaseline:old.baseline.id,change:d.change,lot:d.change==='batch'?d.lot:undefined,carried:[],renewed:[],remaining:[],modelReview:previous.filter(v=>v.role==='model').map(v=>v.id)}
 if(patch){
    revision.change='materials'
    revision.materials={prior:patch.review.priorTarget,target:patch.review.target,files:patch.review.files,selection:patch.review.selection}
 }
 const request={id:rid,project:p.id,thread:d.thread,plan,scope:patch?.scope||old.scope,baseline:base,at,refs,seq:p.seq,selected:old.selected,revision}
 if(plan.requirements.some(v=>v.role==='question'))request.question=selectQuestion(db,p,request)
 const items=[]
 for(const row of plan.requirements){
    const prior=engineering.find(t=>t.key===row.key)
    const t=init(row,request)
    const unchanged=prior.input===t.input&&t.input===getKey(db,p,prior,old)
    const run=prior.inherited?.attempt?findAttempt(db,p.id,prior.inherited.attempt):body(db.data.attempts.latestForItem(prior.id))
    if(run&&incomplete.includes(run.state)&&unchanged)throw Error('THREAD_BUSY · 原要求有未决运行，请先确认结束、取消或完成对账')
    const parent={request:old.id,item:prior.id,attempt:run?.id||null,provider:prior.provider,state:prior.state,unchanged}
    if(prior.role==='procurement'&&prior.provider==='local'){
       parent.shortage=review(prior).stock.some(f=>f.gap>0)||!!(prior.parent?.shortage&&!prior.result)
    }
    t.parent=parent
    let valid=false
    const localCheck=t.role==='signal'&&t.provider==='local'&&prior.state==='checking'
    if(unchanged&&(prior.state==='verified'||localCheck)&&run?.state==='returned'&&run.accept&&run.project===p.id&&run.thread===d.thread&&run.input===t.input){
       if(t.role==='signal'&&t.provider==='codex'&&run.raw&&t.context&&jsonHash(t.context)===run.contextHash&&run.receiveHash===jsonHash(run.raw)){
         const renewed=verifyPins(p,request.scope,run.raw,request.plan)
         valid=renewed.verified&&renewed.proof===prior.result?.proof
       }else if(localCheck&&run.provider==='local'&&run.role==='signal'){
         const renewed=inspectPins(p,request.scope,request.plan)
         valid=!!renewed.checks.length&&!renewed.missing.length&&jsonHash(renewed)===jsonHash(prior.result)
       }else if(t.role==='procurement'&&t.provider==='local'){
         valid=!plan.supply?.error&&!!plan.supply?.total&&jsonHash(plan.supply.rows)===jsonHash(prior.result?.rows)&&jsonHash(plan.supply.combined)===jsonHash(prior.result?.combined)
       }
    }
    if(valid){
       t.inherited={...parent,at,proof:prior.result?.proof||jsonHash(localCheck?prior.result:prior.result.rows),adopted:prior.adopted?.at||prior.inherited?.adopted||null}
       t.state=prior.state;t.result=prior.result;t.reason='已逐项复核原始证据，本次没有新派发。'
       revision.carried.push(row.role)
    }else{
       const key=unchanged?'remaining':'renewed'
       revision[key].push(row.role)
       if(prior.transfers?.length)t.transfers=prior.transfers
       if(incomplete.includes(run?.state)&&!unchanged)t.reason='旧输入已失效，原轮次只保留审计。再次执行需要新授权。'
    }
    items.push(t)
 }
 if(d.change==='refresh')check(base.id!==old.baseline.id||revision.renewed.length||patch&&!Object.is(old.scope,patch.scope),'资料没有变化，请继续当前委托')
 db.data.requests.create(rid,p.id,d.thread,base.id,at,request)
 for(const t of items)storeItem(db,t)
 db.data.threads.touch(at,d.thread)
 event(db,p.id,rid,null,'request.revised',revision)
 for(const t of items.filter(t=>t.inherited))event(db,p.id,rid,null,'evidence.carried',{item:t.id,source:t.inherited})
 return {request:rid,revision}
}
