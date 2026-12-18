// One selection, one read grant per round. The regular work ledger owns
// attempts, permissions, cancellation, receipts and restart reconciliation.
import {createHash} from 'node:crypto'
import {setImmediate as nextChunk} from 'node:timers/promises'
import {check} from '../../core/sources.mjs'
import {activeConfig} from '../../core/pin-config.mjs'
import {id,now} from '../store.mjs'
import {checkedPin} from '../references.mjs'
import {extractFacts,jsonHash,snapshot} from './facts.mjs'
import {body,findReq,findItem,findAttempt,storeItem,event} from './ledger.mjs'
import {currentCodex} from './account-view.mjs'

const stale='STALE_ATTEMPT · 复核范围或轮次已改变，请重新打开原记录。'
const scopeError='SCOPE_DENIED · 只能按已核对的焊盘、原行和本轮授权复核。'
const active=new Set(['sending','running','queued','stopping','paused','unknown'])
function prior(db,p,thread,proof,provider){
  // Never match a title, label, the newest conversation or the first pin.
  const count=db.data.requests.countInThread(p.id,thread).n
  const found=db.data.requests.inbox(p.id,thread,count).map(body).filter(r=>r.pinReview?.proof===proof&&r.pinReview.provider===provider)
  check(found.length<=1,stale)
  if(!found.length)return {}
  const req=found[0],rows=db.data.requirements.forRequest(req.id).map(body)
  check(rows.length===1&&rows[0].provider===provider,stale)
  const item=rows[0],job=body(db.data.attempts.latestForItem(item.id))
  check(job&&job.epoch===item.epoch&&job.review?.proof===proof&&job.thread===thread&&job.request===req.id,stale)
  return {req,item,job}
}
export function assertReviewSource(db,p,req,details=false){
  const ref=req.refs[0],choice=req.scope.onlyPin
  check(req.refs.length===1&&ref.proof===req.pinReview.proof&&ref.proof===choice.proof,scopeError)
  const v=checkedPin(db,p,ref,req.thread)
  check(v.net===choice.net&&v.line===choice.line&&v.boardPin===choice.boardPin&&v.firmwarePin===choice.firmwarePin&&
    v.focus?.pad?.number===choice.number&&v.focus?.ref===choice.ref,scopeError)
  return details?v:ref
}
function describe(db,p,d,offline){
  const {thread,provider}=d
  check(['codex','local'].includes(provider)&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread,scopeError)
  const value=checkedPin(db,p,d.ref,thread),ref=value.citation
  const {net,number,line,lineHash,firmware,proof}=ref
  const scope={controller:activeConfig(p)?.key.slice(3),nets:[net],onlyPin:{
    proof,ref:ref.ref,net,number,line,lineHash,firmware,geometry:ref.fileHash,
    pcbLine:ref.pad.linkLine,boardPin:value.boardPin,firmwarePin:value.firmwarePin
  }}
  const f=extractFacts(p,scope)
  check(!f.missing.length,'STALE_BASE · '+f.missing.join('、'))
  const host=body(db.data.providers.profile('codex'))
  const account=!offline&&currentCodex(db)
  const ready=!!(account&&host?.alias&&host.account===account&&!f.unsafe)
  const connection=ready?{ready:true,alias:host.alias,model:host.model||null,effort:host.reasoningEffort||null}:
    {ready:false,reason:f.unsafe?'片段含非预期字段，已禁用外发。':offline?'当前为离线模式，Codex 未连接。':'Codex 未连接或账号检测已过期。'}
  if(provider==='codex')check(ready,'AUTH_REQUIRED · '+connection.reason)
  const {req,item,job}=prior(db,p,thread,ref.proof,provider)
  const epoch=(job?.epoch||0)+1
  const blocked=job&&active.has(job.state)?'请先核对原任务，不能重复派发。':
    epoch>10?'已达到这项任务的轮次上限。':''
  const external=provider==='codex'
  const preview={provider,thread,project:p.id,revision:p.rev,board:p.board,label:ref.label,source:ref.message,
    scope:f.context,proof,digest:jsonHash(f.context),epoch,connection,
    alias:external?host.alias:null,blocked,prior:job?{request:req.id,item:item.id,attempt:job.id,epoch:job.epoch,state:job.state}:null,
    cost:external?'仅授权这一次。可能消耗账号额度，无法预估或承诺费用上限。':'无外部调用费用。',
    rights:'只读这一只焊盘和一行声明。不会改板、写固件、批准或下单。'}
  const ticket=jsonHash([preview,p.seq,external?[account,host.at]:null,ref.objectId])
  return {preview:{...preview,ticket},scope,ref,job,item,req}
}
export function previewPin(db,p,d,offline){
  return describe(db,p,d,offline).preview
}
export function startPin(db,p,d,offline,initialize,create){
  check(d.confirm===true&&d.consent===true,scopeError)
  const {preview:x,scope,ref,job,item,req:existing}=describe(db,p,d,offline)
  check(x.ticket===d.ticket&&x.epoch===d.epoch&&x.digest===d.digest&&x.alias===d.alias,scopeError)
  check(!x.blocked,'CALL_UNKNOWN · '+x.blocked)
  const {provider,thread}=x
  const at=now(),review={proof:ref.proof,provider,objectId:ref.objectId,source:ref.message,revision:p.rev,label:ref.label}
  let req=existing,t=item
  if(!req){
    const row={key:'pin',role:'signal',provider,title:'复核 '+ref.label,required:true,dependencies:[],state:'planned'}
    const plan={source:row.title,preview:true,requirements:[row],constraints:[],unknown:[]}
    req={id:id(),project:p.id,thread,baseline:snapshot(p),plan,scope,refs:[ref],seq:p.seq,selected:ref.ref,at,pinReview:review}
    db.data.requests.create(req.id,p.id,thread,req.baseline.id,at,req)
    t=initialize(row,req)
    check(t.state==='planned',t.reason||scopeError)
    storeItem(db,t)
    event(db,p.id,req.id,null,'request.created',{thread,count:1,preview:true,baseline:req.baseline.id})
  }else{
    check(req.pinReview.proof===ref.proof&&t.epoch===t.budget&&t.epoch+1===x.epoch&&t.budget<10,stale)
    t.budget=x.epoch
    storeItem(db,t)
    event(db,p.id,req.id,null,'budget.added',{item:t.id,budget:t.budget,cost:null})
  }
  const authorization={...review,epoch:x.epoch,digest:x.digest,ticket:x.ticket,at,readOnly:true}
  const result=create({item:t.id,epoch:t.epoch,attempt:job?.id,thread,consent:true,digest:x.digest,alias:x.alias},authorization)
  event(db,p.id,req.id,result.attempt,'pin.confirmed',authorization)
  return {...result,item:t.id,thread}
}
export function reviewRecord(db,p,d){
  const req=findReq(db,p.id,d.request),t=findItem(db,p.id,d.item),j=findAttempt(db,p.id,d.attempt)
  check(req.thread===d.thread&&t.request===req.id&&j.thread===d.thread&&j.request===req.id&&
    j.requirement===t.id&&req.pinReview&&j.review?.proof===req.pinReview.proof&&j.epoch===d.epoch&&
    j.review.epoch===j.epoch&&j.input===t.input&&j.review.objectId===req.pinReview.objectId,stale)
  const value=assertReviewSource(db,p,req,true),ref=value.citation
  check(jsonHash(ref.message)===jsonHash(j.review.source)&&j.review.digest===jsonHash(extractFacts(p,req.scope).context),stale)
  return {ref,value,thread:req.thread,request:req.id,item:t.id,attempt:j.id,epoch:j.epoch,state:j.state,provider:j.provider}
}

// Hash the actual saved board, netlist and firmware incrementally. Yield between
// chunks so the UI can revoke a running local check even on a large project.
export function localPinEngine(db,job,control,compute){
  let closed=false,stopped=false
  const cancelled=()=>{
    if(closed)return true
    if(!stopped)return false
    control.end('interrupted','','本机已确认停止本轮核对。')
    return true
  }
  return {
    close(){closed=true},
    interrupt(){stopped=true},
    async start(){
      if(cancelled())return
      const r=findReq(db,job.project,job.request),ref=r.refs[0]
      control.audit('local.rules',{role:'signal',version:'pin-v1',proof:ref.proof})
      for(const hash of [ref.archiveHash,ref.fileHash,ref.netlistHash,ref.firmware]){
        const buffer=db.get(hash),digest=createHash('sha256')
        for(let i=0;i<buffer.length;i+=65536){
          digest.update(buffer.subarray(i,i+65536))
          await nextChunk()
          if(cancelled())return
        }
        check(digest.digest('hex')===hash,'STALE_BASE · 复核期间原件指纹发生变化。')
      }
      const p=db.read(job.project)
      assertReviewSource(db,p,r)
      const t=findItem(db,job.project,job.requirement)
      check(t.epoch===job.epoch&&job.review?.proof===ref.proof,stale)
      control.end('returned',compute(db,p,r,t),'')
    }
  }
}
