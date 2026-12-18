import {check} from '../../core/sources.mjs'
import {id} from '../store.mjs'
import {jsonHash} from './facts.mjs'

const stale='STALE_ATTEMPT · 原提问已处理、超时或已离线。'
const input='item/tool/requestUserInput'
const approvals=['item/fileChange/requestApproval','item/commandExecution/requestApproval','item/permissions/requestApproval']
const text=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)
function limitedQuestions(qs){
  check(Array.isArray(qs)&&qs.length>0&&qs.length<=3,stale)
  check(new Set(qs.map(q=>q.id)).size===qs.length,stale)
  return qs.map(q=>{
    check(text(q.id,72)&&/^[A-Za-z0-9_.-]+$/.test(q.id)&&!Object.hasOwn(Object.prototype,q.id)&&
      !q.isSecret&&text(q.question,600)&&(!q.options||Array.isArray(q.options)&&q.options.length<=12),stale)
    const options=(q.options||[]).map(o=>{check(text(o.label,120),stale);return o.label})
    check(new Set(options).size===options.length,stale)
    return {id:q.id,question:q.question,options}
  })
}
// Pending process callbacks never survive a disconnect, change of identity or
// restart. File, permission and shell approvals have only the safe refusal.
export class TurnQuestions{
  constructor(engine){
    this.engine=engine
    this.records=new Map()
    this.seen=new Set()
  }
  attach(request){
    const {params:p,method,id:key}=request,e=this.engine
    if(!e.turn||!e.remote||e.done||e.requestedStop||p?.threadId!==e.remote||p?.turnId!==e.turn||
      ![input,...approvals].includes(method)||!(Number.isSafeInteger(key)||text(key,100)))return false
    if(this.seen.has(key))return true
    if(this.records.size>=4||this.seen.size>=32)return false
    let questions
    try{questions=method===input?limitedQuestions(p.questions):[]}catch{return false}
    const expires=Date.now()+60000,token=id()
    const row={key,method,token,expires,questions,turn:e.turn,remote:e.remote,instance:e.job.dialog.instance}
    row.timer=setTimeout(()=>this.expire(key),60000)
    row.timer.unref()
    this.seen.add(key)
    this.records.set(key,row)
    e.control.audit('dialog.question',{token,turn:e.turn,kind:questions.length?'question':'denied-only'})
    return true
  }
  expire(key){
    const r=this.records.get(key)
    if(!r)return
    this.remove(key)
    if(!this.engine.done&&!this.engine.client.closed){
      try{this.engine.client.send({id:key,result:this.rejection(r)})}catch{}
    }
  }
  remove(key){
    clearTimeout(this.records.get(key)?.timer)
    this.records.delete(key)
  }
  close(){
    for(const key of this.records.keys())this.remove(key)
  }
  rejection(r){
    return r.method===input?{answers:{}}:r.method===approvals[2]?{permissions:{},scope:'turn'}:{decision:'decline'}
  }
  visible(){
    return [...this.records.values()].filter(r=>r.expires>Date.now()).map(({token,expires,questions,turn,instance})=>({token,expires,questions,turn,instance}))
  }
  validate(d){
    const e=this.engine,r=[...this.records.values()].find(r=>r.token===d.token)
    check(r&&r.instance===d.instance&&r.remote===e.remote&&r.turn===e.turn&&r.turn===d.turn&&
      !e.done&&!e.requestedStop&&r.expires>Date.now(),stale)
    if(d.choice==='decline')return {id:r.key,result:this.rejection(r)}
    check(r.method===input&&d.choice==='answer'&&Array.isArray(d.answers)&&d.answers.length===r.questions.length,stale)
    const answers=r.questions.map((q,i)=>{
      const a=d.answers[i]
      check(text(a,500)&&a.trim()&&(!q.options.length||q.options.includes(a)),stale)
      return [q.id,{answers:[a]}]
    })
    return {id:r.key,result:{answers:Object.fromEntries(answers)}}
  }
  respond(d){
    const wire=this.validate(d)
    this.remove(wire.id)
    this.engine.client.send(wire)
  }
}

// Host sequence numbers are optional. Identical text can be two valid deltas.
// A full item replaces the provisional snapshot; only the terminal receipt
// becomes a durable answer. Never put partial text in the public event log.
export class LiveText{
  constructor(engine){
    this.engine=engine
    this.items=new Map()
    this.seq=0
    this.total=0
  }
  update(x,full=false){
    const key=full?x.id:x.itemId,value=full?x.text:x.delta
    if(!text(key,160)||typeof value!=='string'||!value.length||this.total+value.length>240000)return
    if(!this.items.has(key)&&this.items.size>=32)return
    const item=this.items.get(key)||{chunks:new Map(),seen:new Set(),body:''}
    if(full){item.body=value;item.fixed=true;item.chunks.clear()}
    else{
      if(item.fixed||item.seen.size>=4096||item.chunks.size>=4096)return
      const seq=x.sequence??x.deltaIndex
      const token=x.eventId??x.deltaId
      if(token!=null){
        if(!text(String(token),140)||item.seen.has(token))return
        item.seen.add(token)
      }
      if(Number.isSafeInteger(seq)&&seq>=0){
        if(item.chunks.get(seq)===value)return
        item.chunks.set(seq,value)
        item.body=[...item.chunks].sort((a,b)=>a[0]-b[0]).map(v=>v[1]).join('')
      }else item.body+=value
    }
    this.items.set(key,item)
    this.total+=value.length
    this.current={item:key,progress:++this.seq,text:item.body.slice(0,40000)}
    if(!this.timer)this.timer=setTimeout(()=>this.write(),120)
  }
  write(){
    clearTimeout(this.timer)
    this.timer=null
    const e=this.engine
    if(!e.done&&!e.requestedStop&&e.turn&&this.current)
      try{e.control.frame({...this.current,turn:e.turn,remote:e.remote,instance:e.job.dialog.instance})}catch{}
  }
  close(){clearTimeout(this.timer);this.items.clear()}
}

export async function history(client,j,thread,last=false){
  const local=thread.turns||[]
  const match=t=>j.turn?t.id===j.turn:t.items?.some(i=>i.type==='userMessage'&&i.id===j.id)
  if(last&&local.length)return local.at(-1)
  if(!last&&local.filter(match).length)return local.filter(match)
  check(j.dialog?.capabilities?.history,'SCOPE_DENIED · 宿主未确认历史分页能力，不能推测原轮。')
  const result=new Map(),cursors=new Set()
  let cursor
  for(let page=0;page<64;page++){
    const r=await client.request('thread/turns/list',{threadId:j.remote,limit:50,sortDirection:'desc',itemsView:'full',...(cursor?{cursor}:{})})
    check(Array.isArray(r?.data)&&r.data.length<=50,'VERIFY_FAILED · 原轮历史不完整。')
    for(const t of r.data){
      check(text(t?.id,180)&&(!t.threadId||t.threadId===j.remote),'VERIFY_FAILED · 返回的轮次归属不符。')
      if(last)return t
      if(!match(t))continue
      const prev=result.get(t.id)
      check(!prev||jsonHash(prev)===jsonHash(t),'VERIFY_FAILED · 原轮历史冲突。')
      result.set(t.id,t)
    }
    cursor=r.nextCursor
    if(!cursor)return last?null:[...result.values()]
    check(text(cursor,4096)&&!cursors.has(cursor),'VERIFY_FAILED · 历史分页游标不可信。')
    cursors.add(cursor)
  }
  throw Error('VERIFY_FAILED · 原始历史过长，请在宿主核对，不会自动重发。')
}
