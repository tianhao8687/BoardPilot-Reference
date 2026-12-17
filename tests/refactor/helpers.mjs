import{randomUUID}from'node:crypto'
import{setTimeout as wait}from'node:timers/promises'
export async function desk(app,p,tid){
 const call=(cmd,d,unsafe)=>app[unsafe?'request':'act'](cmd,p.id,p.seq,d)
 const th=await call('threads',tid?{thread:tid}:{})
 const thread=th.thread.id
 const work=(op,d={},unsafe=false)=>call('work',{v:1,op,thread,requestId:randomUUID(),...d},unsafe)
 const list=()=>work('list')
 async function plan(draft,scope={},provider='auto',refs=[]){
   const t=(await call('threads',{thread})).thread
   const r=await call('thread',{op:'save',thread,version:t.version,ui:{draft,refs}})
   const {request}=await work('plan',{version:r.version,scope,provider})
   return (await list()).list.find(q=>q.id===request)
 }
 async function until(item,match,millis=165000){
   const expires=Date.now()+millis
   while(Date.now()<expires){
     const r=await list()
     const q=r.list.flatMap(req=>req.items).find(o=>o.id===item)
     const j=q?.attempts[0]
     if(match(q,j))return {item:q,job:j,events:r.events.filter(e=>e.attempt===j.id)}
     await wait(140)
   }
   throw Error('等待真实任务超时，检查主机或网络')
 }
 const end=item=>until(item,(q,j)=>j&&!['queued','sending','running','stopping'].includes(j.state))
 const started=item=>until(item,(q,j)=>j?.turn||['failed','unknown','cancelled'].includes(j?.state))
 return {p,app,thread,call,work,list,plan,until,end,started}
}
export function summary(receipt){
 const {job:j,item:t,events}=receipt
 return {project:t.project,request:t.request,requirement:t.id,provider:t.provider,version:j.hostVersion,model:j.model,reasoningEffort:j.reasoningEffort,state:j.state,input:j.input,context:j.context,
    remote:j.remote,turn:j.turn,attempt:j.id,epoch:j.epoch,baseline:j.baseline,created:j.created,started:j.started,ended:j.ended,cost:j.cost,
    reason:t.reason,validated:t.result,archive:j.receiveHash,events:events.filter(e=>e.kind!=='delta'),deltas:events.filter(e=>e.kind==='delta').length}
}
export const allow=(t,alias,d={})=>({item:t.id,alias,consent:true,digest:t.digest,...d})
export const focus=r=>({item:r.item.id,attempt:r.job.id,epoch:r.job.epoch})
