// Ordinary text uses the existing command, outbox, attempt and grant ledger.
// Provider content stays on the identity-guarded attempt. No engineering role,
// parser, board prompt, file name, draft sibling or approval is inferred here.
import {checkSelection,activeSelection,initialScope,rehearsal,checkedQuery} from './selection-policy.mjs'
import {authorizedSide} from './side-guard.mjs'
import {authorizedPart} from './branch-guard.mjs'
import {ownerClaim,canDeliver,usableHistory,previousProof} from './handoff.mjs'
import {primary,sessionHead,attached,linkDialog} from './sessions.mjs'
import {workEpoch} from '../native/silk.mjs'
import {toolScope,newTools} from './read-tools.mjs'
import {previewSelection,projectSelection} from './attachments.mjs'
import {check} from '../../core/sources.mjs'
import {id,now} from '../store.mjs'
import {threadStamp,readThreads} from '../threads.mjs'
import {body,event,findAttempt,storeAttempt,storeItem} from './ledger.mjs'
import {currentAgent} from './account-view.mjs'
import {jsonHash,snapshot} from './facts.mjs'

const busy=new Set(['queued','paused','sending','running','stopping','unknown'])
const changed='STALE_ATTEMPT · 原会话或账号已改变。请刷新，核对原记录。'
const denied='SCOPE_DENIED · 只允许明确选择的接收者收到本轮正文。'
export function dialogKey(p,r){
  return jsonHash([threadStamp(p),r.thread,r.dialog,r.id])
}
export function dialogStatus(db,p,thread,enabled,capabilities={},target=primary){
  const name=target.provider==='claude'?'Claude Code':'Codex'
  const host=body(db.data.providers.profile(target.provider))
  const account=currentAgent(db,target.provider)
  const ready=!!(enabled&&capabilities.start!==false&&host?.alias&&account&&account===host.account&&host.model&&host.version)
  const reason=!enabled?'当前工作区未启用 '+name+' 外发。你可以继续在本机查资料。':
    host?.account&&!account?name+' 账号凭证已过期或未确认，请重新检测连接。':
    !ready?host?.model&&account&&capabilities.start===false?'此连接只允许查看记录。':'尚未确认 '+name+' 账号、版本和模型，请重新检测连接。':''
  const current=ready?jsonHash([account,host.version,host.model,host.reasoningEffort||null,...(target.provider==='claude'?[host.seal]:[])]):null
  const pair=sessionHead(db,p,thread,account,target)
  const j=pair?.j
  const active=!!j&&busy.has(j.state)
  const epoch=workEpoch(db,p.id)
  const same=ready&&j&&(j.dialog.basis??null)===epoch&&j.account===account&&j.dialog.profile===current&&dialogKey(p,pair.r)===j.input
  const resumable=!!(same&&pair.matches&&j.accept&&!j.recoveredAt&&capabilities.resume!==false&&!j.tools&&(target.provider!=='claude'||!j.sources&&j.message?.transcript&&j.dialog.budgetUSD===capabilities.budgetUSD)&&j.state==='returned'&&j.remote&&j.turn&&j.message?.turn===j.turn&&j.workspace&&usableHistory(db,p,j))
  const session=ready?jsonHash(['dialog-v2',target,current,host.at,p.id,thread,threadStamp(p),...(epoch?[epoch]:[])]):null
  return {provider:target.provider,name,enabled,ready,reason,session,alias:ready?host.alias:null,model:ready?host.model:null,
    effort:ready?host.reasoningEffort||null:null,version:ready?host.version:null,
    capabilities,control:same&&active?{item:j.requirement,attempt:j.id,epoch:j.epoch,turn:j.turn,instance:j.dialog.instance}:null,
    previous:j?.id||null,active,resumable,needsNew:!!j&&!active&&!resumable,
    lastScope:same?j.dialog.scope:null,mode:'text',status:j?.state||null,request:j?.request||null}
}
export function startDialog(db,p,d,enabled,toolsEnabled=false,capabilities={},waiting=null,target=primary,move=null,part=null,side=null){
  const child=part||side
  const {thread,version,text}=d
  check(d.consent===true&&d.provider===target.provider&&['codex','claude'].includes(target.provider)&&typeof d.fresh==='boolean',denied)
  check(typeof text==='string'&&text.trim().length&&text.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text),denied)
  check(db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread),
     'SCOPE_DENIED · 请回到当前工程与原对话。')
  const s=dialogStatus(db,p,thread,enabled,capabilities,target)
  check(s.ready,'AUTH_REQUIRED · '+s.reason)
  check(s.session===d.session&&s.previous===d.previous&&s.alias===d.alias,changed)
  check(!s.active||s.status==='unknown'&&d.fresh&&d.separate===true,'CALL_UNKNOWN · 请等待原轮结束，或先核对原记录。')
  check(d.fresh||!s.needsNew,'AUTH_REQUIRED · 不能恢复先前范围。请明确选择开启空白会话。')
  const t=readThreads(db,p,{thread}).thread
  check(t.id===thread&&(child||waiting||t.version===version&&t.ui.draft===text&&(move||t.ui.model===target.provider)),'STALE_BASE · 发送前草稿或接收者已改变。')
  const selected=child?child.selection:!move&&!waiting&&t.ui.refs.length?previewSelection(db,p,d,s):null
  check(child?(side?!part&&!d.tools&&['private','joint'].includes(target.purpose):target.purpose==='joint')&&d.fresh&&!move&&!waiting:selected?d.digest===selected.digest&&(!selected.fresh||d.fresh):!d.selection&&!d.digest,
    'SCOPE_DENIED · 原会话范围或待发送资料已改变，请重新预览。')
  const anchor=selected?.refs?.some(ref=>ref.type==='anchor')
  if(anchor){
    checkSelection(db,p,s,selected.refs,d.tools)
    check(!child||part&&d.tools===true||rehearsal(s.version)&&side&&target.purpose==='private'&&side.record.attach===true,denied)
  }
  check(d.tools===undefined||d.tools===true&&selected&&d.fresh&&toolsEnabled,'SCOPE_DENIED · 暂不能启动独立查询，请使用附带摘录。')
  const owner=ownerClaim(db,p,thread,target,move,!!selected&&d.fresh)
  check(!selected||(d.tools?capabilities.tools!==false:capabilities.attach!==false),denied)
  const scope=d.tools?toolScope(selected.scope):selected?.scope||'text'
  check(!s.previous||d.fresh||s.lastScope===scope,'AUTH_REQUIRED · 范围变化，请新开空白会话。')
  const provider=target.provider,account=currentAgent(db,provider),parent=s.resumable&&!d.fresh?findAttempt(db,p.id,s.previous):null
  const request=part?.request||id(),item=id(),attempt=id(),at=now(),base=snapshot(p),epoch=part?.record.round||1
  const label=s.name+(move?' 接手':d.tools?' 只读查询':selected?' 附资料提问':' 文字对话')
  const row={key:'dialog',role:'dialog',provider,title:label,required:false,dependencies:[],state:'active'}
  const dialog={v:1,item,attempt,revision:p.rev,board:p.board,variant:p.variant,mode:d.tools?'query':selected?'attached':'text'}
  const plan={source:label,requirements:[row],constraints:[],unknown:[],preview:true}
  const r={id:request,project:p.id,thread,seq:p.seq,at,baseline:base,refs:[],scope:{},selected:'',plan,dialog}
  if(part){
    r.branch=part.record.group
    dialog.binding=jsonHash(part.record)
  }
  if(side){
    r.side=side.record.lane
    r.sideKind=side.record.kind
    dialog.binding=jsonHash(side.record)
  }
  const input=dialogKey(p,r),context={text}
  if(side?.history)context.history=side.history
  if(move?.history)context.history=move.history
  if(anchor&&!rehearsal(s.version))context.objects=initialScope(selected.refs,selected.selection)
  if(d.tools)context.toolScope=scope
  else if(selected)context.facts=selected.facts
  const profile=jsonHash([account,s.version,s.model,s.effort,...(provider==='claude'?[body(db.data.providers.profile(provider)).seal]:[])])
  const j={id:attempt,request,requirement:item,project:p.id,thread,provider,role:'dialog',epoch,
    created:at,account,input,baseline:base.id,state:'queued',accept:true,cost:null,context,contextHash:jsonHash(context),
    workspace:parent?.workspace||id(),remote:parent?.remote||null,parentTurn:parent?.turn||null,turn:null,timeout:150000,
    dialog:{v:1,basis:workEpoch(db,p.id),command:d.requestId,profile,session:s.session,requestedModel:s.model,effort:s.effort,host:s.version,
      previous:parent?.id||null,instance:id(),scope}}
  j.dialog.capabilities={...capabilities}
  if(anchor&&!rehearsal(s.version))j.dialog.readSelection=true
  if(d.tools&&capabilities.dynamic===true&&provider==='codex'){
    check(d.fresh&&!parent&&!side&&!move&&!waiting,denied)
    j.dialog.dynamic=true
    j.timeout=210000
    if(!child)j.dialog.draftVersion=version+1
    Object.assign(j.dialog.capabilities,{steer:false,questions:false,resume:false,autoQueue:false,inspect:false})
  }
  if(owner)j.dialog.owner=owner
  if(child){
    if(part)j.branch=part.record
    if(side)j.side=side.record
    Object.assign(j.dialog.capabilities,{steer:false,questions:false,resume:false,autoQueue:false})
  }
  if(move){
    const {history,...meta}=move
    j.handoff={...meta,priorUI:{model:t.ui.model||'',refs:t.ui.refs}}
    j.dialog.draftVersion=version+1
    j.dialog.usesHistory=true
    j.dialog.capabilities.steer=false
    j.dialog.capabilities.questions=false
    j.dialog.capabilities.autoQueue=false
  }else if(parent?.dialog.usesHistory){
    j.dialog.usesHistory=true
    j.dialog.historyProof=previousProof(db,p,parent)
  }
  if(provider==='claude'){
    j.dialog.budgetUSD=capabilities.budgetUSD
    if(!waiting&&!child)j.dialog.draftVersion=version+1
  }
  j.dialog.target={...target}
  if(waiting)j.followUps=waiting
  if(d.tools)j.tools=newTools(selected.refs,selected.selection)
  if(selected)j.sources=selected.refs.map((ref,i)=>({ref,mode:selected.selection[i].mode}))
  db.data.requests.create(request,p.id,thread,base.id,at,r)
  storeItem(db,{...row,id:item,project:p.id,request,epoch,budget:1,input})
  storeAttempt(db,j)
  linkDialog(db,j,target,parent)
  db.data.grants.issue(id(),p.id,attempt,j.contextHash,new Date(child?.record.allowUntil??Date.now()+300000).toISOString())
  db.data.queue.enqueue(attempt,part?.wait?'waiting':'queued',at)
  if(!waiting&&!child){
    const saved=move?db.data.threads.saveDraft({...JSON.parse(db.data.threads.read(p.id,thread).ui),model:provider,draft:'',refs:[]},thread,version):db.data.threads.finishPlan(at,label,thread,version)
    check(saved.changes===1,'STALE_BASE · 草稿已改变。')
  }
  event(db,p.id,request,attempt,'dialog.enqueued',{thread,provider,scope,continued:!!parent,epoch})
  return {thread,request,item,attempt,epoch,version:version+1}
}
export function authorizedDialog(db,p,j,enabled){
  if(!enabled||!j.dialog||!j.accept||j.account!==currentAgent(db,j.provider)||!db.data.threads.openKind(p.id,j.thread))return false
  if(!attached(db,j)||!canDeliver(db,p,j)||j.branch&&!authorizedPart(db,p,j)||j.side&&!authorizedSide(db,p,j))return false
  if(!j.handoff&&j.dialog.usesHistory&&j.dialog.previous&&!usableHistory(db,p,findAttempt(db,p.id,j.dialog.previous)))return false
  const s=dialogStatus(db,p,j.thread,enabled,j.dialog.capabilities,j.dialog.target)
  if(j.sources){
    try{
      const selected=projectSelection(db,p,j.thread,j.sources.map(a=>a.ref),j.sources.map(a=>({proof:a.ref.proof,mode:a.mode})))
      if(!activeSelection(db,p,j,s))return false
      if(j.tools){
        if(toolScope(selected.scope)!==j.dialog.scope||j.context.toolScope!==j.dialog.scope||j.context.facts)return false
      }else if(selected.scope!==j.dialog.scope||jsonHash(selected.facts)!==jsonHash(j.context.facts))return false
    }catch{return false}
  }else if(j.context?.facts||j.dialog.scope!=='text')return false
  return s.session===j.dialog.session&&s.previous===j.id&&s.ready&&s.model===j.dialog.requestedModel&&
    s.version===j.dialog.host&&j.contextHash===jsonHash(j.context)
}
export function finishDialog(j,t,raw,selection=null){
  check(j.message?.item&&j.message.thread===j.remote&&j.turn&&j.message.turn===j.turn,
    'VERIFY_FAILED · 回答缺少本轮消息标识。')
  check(typeof raw==='string'&&raw.trim()&&raw.length<=160000,'VERIFY_FAILED · 回答为空或超过长度限制。')
  if(j.dialog?.readSelection&&selection)j.checkedQuery=checkedQuery(j,selection)
  j.answer=raw
  j.message.hash=j.receiveHash
  t.state='answered'
  t.reason='仅为对话回复。未核实工程、改板或批准任何操作。'
}
