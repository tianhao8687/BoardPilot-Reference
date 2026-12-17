// Read only. Resolve a reference inside the selected conversation, never a client supplied path.
import {check,trace,pinText} from '../core/sources.mjs'
import {activeConfig,resolvePorts} from '../core/pin-config.mjs'
import {threadStamp} from './threads.mjs'
import {assertLatest,body,findAttempt,findItem,findReq} from './agents/ledger.mjs'
import {inputKey,inspectPins} from './agents/facts.mjs'
import {sha} from './eda.mjs'
import {raw as decode} from './project.mjs'

const stale='STALE_BASE · 工程或引用已换版，请回到当前版本重新核对。'
const denied='SCOPE_DENIED · 这条引用不属于当前对话或没有可查看的原件。'
const invalid='VERIFY_FAILED · 这行没有对应的板端和固件证据。'
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).every(k=>keys.includes(k))
const id=v=>typeof v==='string'&&!!v&&v.length<=100
function context(db,p,seq,d){
  check(p.seq===seq&&p.id===d.project&&p.board===d.board&&p.rev===d.revision&&p.variant===d.variant&&
    (p.g?.doc??null)===d.doc&&threadStamp(p)===d.stamp&&!db.option('desktop-drift:'+p.id,null),stale)
  check(id(d.thread),denied)
  const thread=check(db.one('SELECT id,kind FROM bp_threads WHERE project=? AND id=? AND archived=0',p.id,d.thread),denied)
  if(d.turn!=null){
    check(id(d.turn)&&d.item==null&&d.attempt==null&&d.epoch==null&&d.input==null,denied)
    const turn=body(check(db.one('SELECT body FROM bp_turns WHERE id=? AND thread=?',d.turn,thread.id),denied))
    check(turn.projectId===p.id&&turn.basis===d.stamp,stale)
    return {thread,turn}
  }
  if(d.item!=null){
    check(id(d.item)&&id(d.attempt)&&Number.isInteger(d.epoch),denied)
    const task=findItem(db,p.id,d.item),req=findReq(db,p.id,task.request)
    check(req.thread===thread.id,denied)
    assertLatest(db,p.id,req.id)
    const attempt=findAttempt(db,p.id,d.attempt)
    const inherited=task.inherited
    const same=inherited?inherited.unchanged&&inherited.attempt===attempt.id&&inherited.proof===task.result?.proof:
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
function pinRows(p,{thread,turn,task,req}){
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
  check(turn?visible?.length:thread.kind==='signal',denied)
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
  const target=mapped?ends.find(r=>r.ref===mapped.ref&&r.pin===mapped.pin):ends.find(r=>r.pin===row.boardPin)
  check(ends.length>0,invalid)
  const part=target&&p.g?.parts.filter(c=>c.ref===target.ref)
  const focus=part?.length===1?{ref:part[0].ref,id:part[0].id,pin:target.pin,line:target.line}:null
  const lines=readSource(db,p,d.firmware,row.line,mapped?.source.text||p.fw.text.split(/\r?\n/)[row.line-1],1)
  const declarations=new Set(allowed.map(v=>v.line))
  const code=lines.filter(v=>declarations.has(v.line)||branch&&/^#(if|elif|else|endif)\b/.test(v.text.trim()))
  return {net:row.net,line:row.line,state:row.state,boardPin:row.boardPin,firmwarePin:row.firmwarePin,
    focus,ends:ends.map(v=>({ref:v.ref,pin:v.pin})),code,file:p.files.fw.name,hash:d.firmware}
}
export function inspectReference(db,p,seq,d){
  const keys=['kind','project','board','doc','revision','variant','stamp','thread','turn','item','attempt','epoch','input']
  check(d?.kind==='pins'&&exact(d,[...keys,'geometry','firmware','net','line','conflicts']),denied)
  const ctx=context(db,p,seq,d)
  return {project:p.id,thread:d.thread,stamp:d.stamp,kind:d.kind,...pins(db,p,d,ctx)}
}
