// Follow-ups belong to one attempt and identity. They have no tool grant,
// cannot consume the current draft again and never promote on restart.
import {check} from '../../core/sources.mjs'
import {id,now} from '../store.mjs'
import {readThreads} from '../threads.mjs'
import {findAttempt,storeAttempt,event} from './ledger.mjs'
import {allows} from './adapter.mjs'
import {authorizedDialog,startDialog} from './dialog.mjs'
import {currentAgent} from './account-view.mjs'
import {jsonHash} from './facts.mjs'

const stale='STALE_ATTEMPT · 这条消息或它所属的轮次已改变，请查看原消息。'
const denied='SCOPE_DENIED · 范围、连接或许可已经变化。请在原对话重新确认。'
const valid=value=>typeof value==='string'&&value.trim()&&value.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
const status=(w,p,j)=>w.dialogStatus(p,j.thread,j.dialog.target)
const available=(w,p,j)=>j.state==='running'&&w.granted(j)&&w.executors.has(j.id)&&authorizedDialog(w.db,p,j,w.enabled(j.provider))
const held=new Set(['waiting','paused'])
function owner(w,p,d){
  const db=w.db
  const j=findAttempt(db,p.id,d.attempt)
  check(j.dialog?.target&&j.thread===d.thread&&j.requirement===d.item&&j.epoch===d.epoch&&j.account===currentAgent(db,j.provider)&&
    db.option('current')===p.id&&db.option('thread:'+p.id)===j.thread&&db.data.threads.openKind(p.id,j.thread),denied)
  return j
}
export function pauseFollow(j){
  for(const f of j.followUps||[]){
    if(f.state==='waiting'){f.state='paused';f.revision++}
    if(f.state==='sending'){f.state='uncertain';f.revision++}
  }
}
function promote(w,p,j,entry,manual){
  const db=w.db,s=status(w,p,j)
  const fresh=manual?.fresh===true
  check(entry&&held.has(entry.state)&&!s.active&&s.ready&&j.account===currentAgent(db,j.provider),stale)
  if(manual){
    check(manual.session===s.session&&manual.consent===true&&typeof manual.fresh==='boolean'&&
      (fresh||j.id===s.previous&&s.resumable&&j.dialog.scope==='text'),denied)
  }else{
    check(s.previous===j.id&&s.session===j.dialog.session&&s.resumable&&j.dialog.scope==='text'&&j.accept&&
      entry.expires>Date.now()&&entry.state==='waiting'&&allows(s.capabilities,j,'resume')&&s.capabilities.autoQueue!==false&&
      readThreads(db,p,{thread:j.thread}).thread.ui.model===j.provider,denied)
  }
  const later=j.followUps.filter(e=>e!==entry&&e.state==='waiting')
  const command=id()
  const r=startDialog(db,p,{provider:j.provider,thread:j.thread,version:0,text:entry.text,requestId:command,session:s.session,
    previous:s.previous,alias:s.alias,consent:true,fresh},w.enabled(j.provider),false,s.capabilities,later,j.dialog.target)
  entry.state='sent';entry.next=r.request;entry.revision++
  j.followUps=j.followUps.filter(e=>!later.includes(e))
  storeAttempt(db,j)
  event(db,p.id,j.request,j.id,'follow.promoted',{entry:entry.id,request:r.request})
  return r
}
export function promoteAfter(w,jid,project){
  const db=w.db
  if(w.closed)return
  try{
    db.transaction(()=>{
      const j=findAttempt(db,project,jid)
      const first=j.followUps?.find(e=>e.state==='waiting')
      if(j.state!=='returned'||!first)return
      promote(w,db.read(project),j,first)
    })
  }catch{
    db.transaction(()=>{
      const j=findAttempt(db,project,jid)
      pauseFollow(j);storeAttempt(db,j)
      event(db,project,j.request,jid,'follow.paused',{reason:'未确认接续条件，保留本机待发消息。'})
    })
  }
}
async function steer(w,p,j,entry,engine){
  const db=w.db
  let dispatched=false,confirmed=false
  try{
    await w.adapter(j.provider).steer(engine,j,entry.text,()=>{
      const cur=findAttempt(db,p.id,j.id)
      check(!w.closed&&cur.dialog.instance===j.dialog.instance&&cur.turn===j.turn&&available(w,db.read(p.id),cur),stale)
      dispatched=true
    })
    confirmed=true
  }catch{}
  if(w.closed)return
  db.transaction(()=>{
    const cur=findAttempt(db,p.id,j.id)
    const f=cur.followUps?.find(e=>e.id===entry.id)
    if(!f||cur.turn!==j.turn||cur.dialog.instance!==j.dialog.instance)return
    f.state=confirmed?'confirmed':dispatched?'uncertain':'paused'
    f.revision++
    storeAttempt(db,cur)
    event(db,p.id,cur.request,cur.id,'follow.'+f.state,{entry:f.id,turn:j.turn})
  })
}
export function followCommand(w,p,d,after){
  const db=w.db,j=owner(w,p,d)
  check(!j.branch&&!j.side,'SCOPE_DENIED · 只读分工不能追加或委派。')
  check(!j.handoff,'SCOPE_DENIED · 交接期间请先等回执或停止。')
  if(d.op==='changeFollow'){
    const f=j.followUps?.find(e=>e.id===d.entry)
    check(f&&f.revision===d.revision&&held.has(f.state),stale)
    if(d.change==='send')return promote(w,p,j,f,d)
    if(d.change==='hold'){
      check(f.state==='waiting',stale)
      f.state='paused';f.editing=true
    }else if(d.change==='edit'){
      check(valid(d.text),denied)
      f.text=d.text
      if(f.editing&&f.expires>Date.now()&&['sending','running','queued'].includes(j.state)&&authorizedDialog(db,p,j,w.enabled(j.provider)))f.state='waiting'
      else f.state='paused'
      delete f.editing
    }else{
      check(d.change==='withdraw',denied)
      f.state='withdrawn'
    }
    f.revision++
    storeAttempt(db,j)
    event(db,p.id,j.request,j.id,'follow.'+d.change,{entry:f.id,revision:f.revision})
    return {entry:f.id,state:f.state,revision:f.revision}
  }
  const handle=w.executors.get(j.id)?.engine
  check(d.instance===j.dialog.instance&&d.turn===j.turn&&w.granted(j)&&authorizedDialog(db,p,j,w.enabled(j.provider)),stale)
  if(d.op==='answerDialog'){
    check(available(w,p,j)&&handle?.questions&&allows(w.capabilities(j.provider),j,'questions')&&d.consent===true,denied)
    handle.questions.validate(d)
    after(async()=>{
      await handle.verifyIdentity()
      const cur=owner(w,db.read(p.id),d)
      check(!w.closed&&available(w,db.read(p.id),cur)&&cur.turn===d.turn&&cur.dialog.instance===d.instance,stale)
      handle.questions.respond(d)
      event(db,p.id,j.request,j.id,'dialog.responded',{token:d.token,choice:d.choice,turn:d.turn})
    })
    return {requested:true}
  }
  check(d.op==='followDialog'&&valid(d.text)&&d.consent===true&&d.session===j.dialog.session&&['queue','steer'].includes(d.mode),denied)
  const t=readThreads(db,p,{thread:j.thread}).thread
  check(t.id===j.thread&&t.ui.model===j.provider&&!t.ui.refs.length&&t.ui.draft===d.text&&t.version===d.version,stale)
  const append=d.mode==='steer'
  check(['queued','sending','running'].includes(j.state)&&(!append||j.turn&&allows(w.capabilities(j.provider),j,'steer')&&available(w,p,j)&&handle?.steer),stale)
  j.followUps??=[]
  check(j.followUps.length<48&&j.followUps.filter(e=>held.has(e.state)).length<12,'暂存已满，请先整理待发消息。')
  const entry={id:id(),command:d.requestId,text:d.text,at:now(),revision:1,mode:d.mode,
    state:append?'sending':j.dialog.scope==='text'&&w.capabilities(j.provider).autoQueue!==false&&allows(w.capabilities(j.provider),j,'resume')?'waiting':'paused',expires:Date.now()+300000}
  j.followUps.push(entry)
  storeAttempt(db,j)
  check(db.data.threads.finishPlan(now(),j.provider==='claude'?'Claude Code 对话':'Codex 对话',j.thread,d.version).changes===1,stale)
  event(db,p.id,j.request,j.id,'follow.'+d.mode,{entry:entry.id,turn:j.turn,digest:jsonHash(entry.text)})
  if(append)after(()=>{void steer(w,p,j,entry,handle).catch(()=>{})})
  return {thread:j.thread,request:j.request,item:j.requirement,epoch:j.epoch,attempt:j.id,entry:entry.id,version:d.version+1}
}
