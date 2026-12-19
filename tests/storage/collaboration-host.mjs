// Offline helpers drive the public commands. No session is shared across parts.
import {randomUUID} from 'node:crypto'
import {work,read,ask,save,fresh} from './scenarios.mjs'
import {cite,list} from './gates.mjs'
import {waitFor} from './dialog-host.mjs'
import {pairOf,item,peerOf,ended} from './handoff-host.mjs'

export const collaborate=(ctx,host,fn)=>pairOf(ctx,host,async x=>{
 x.h.service.groupEnabled=true
 await fn(x)
})
export const part=(provider,field,key=provider,dependencies=[],via='attached')=>({provider,field,key,dependencies,via})
export const pair=(via='attached')=>[part('codex','net','a',[],via),part('claude','line','b',[],via)]
export const division=(parts=pair())=>({kind:'check',parts})
export const askOne=(provider,field='text')=>({kind:'ask',parts:[part(provider,field)]})
export const draft=async(v,text='一起核对这处资料',number=43)=>{
 await fresh(v,'核对')
 const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id,number)
 await save(v,text,'U1',[ref])
 return ref
}
export const plan=(v,spec=division())=>work(v,'previewGroup',spec)
export async function confirmed(v,spec=division()){
 const {share,expires,digest,count,version,text}=await plan(v,spec)
 return {...spec,requestId:randomUUID(),share,expires,digest,count,version,text,consent:true}
}
export const commit=(v,d)=>work(v,'confirmGroup',d)
export const invite=async(v,spec)=>commit(v,await confirmed(v,spec))
export const groupOf=async(v,g)=>(await list(v)).list.find(q=>q.id===g.group)
export const retry=(g,job)=>({kind:'retry',group:g.group,key:job.key})
export const explain=g=>({kind:'explain',group:g.group})
export const control=async(v,g,job,action)=>{
 const {group}=await groupOf(v,g)
 return work(v,'groupAction',{action,group:g.group,key:job?.key,runId:job?.attempt,stamp:group.stamp,confirm:true})
}
export const arrive=async(h,c,r)=>{
 const peer=await peerOf(h,c,r)
 await waitFor(()=>item(h,r)?.state==='running')
 return {peer,start:performance.now(),id:r.attempt}
}
export const endPeer=(r,p,msg='离线核对')=>{
 if(r.provider==='codex')p.peer.finish(msg)
 else p.peer.peer.send({answer:msg})
}
export async function awaitAll(h,g){
 return Promise.all(g.jobs.map(r=>ended(h,r,'returned')))
}
