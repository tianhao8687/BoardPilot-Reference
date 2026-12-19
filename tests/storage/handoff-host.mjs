// Only an isolated service with both test transports can use this helper.
import {randomUUID} from 'node:crypto'
import {localHost,serve,waitFor} from './dialog-host.mjs'
import {replayClaude,probeClaude} from './claude-host.mjs'
import {read,work,save,fresh} from './scenarios.mjs'
import {scope,raw,send,list} from './gates.mjs'
import {body} from '../../server/agents/ledger.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'

export const actors=()=>({h:localHost(),c:{}})
export const item=(h,r)=>body(h.db.data.attempts.byId(r.attempt||r))
export const ended=(h,r,expected)=>waitFor(()=>{
 const j=item(h,r)
 return j?.ended&&(!expected||j.state===expected)&&j
})
export const peerOf=(h,c,r)=>waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn)||
 c.runs.find(t=>t.id===r.attempt&&t.input))
export const wire=run=>run.input.input||run.input
export const preview=(v,provider='claude',extra={})=>work(v,'previewHandoff',{provider,...extra})
export const packet=async(v,s,extra={})=>({provider:s.provider,consent:true,selected:s.selected,
    digest:s.digest,expires:s.expires,version:s.version,text:(await read(v)).thread.ui.draft,requestId:randomUUID(),...extra})
export const submit=(v,d)=>work(v,'confirmHandoff',d)
export async function hand(v,target,text,extra={}){
 await save(v,text)
 const s=await preview(v,target,extra)
 return submit(v,await packet(v,s,extra))
}
export async function start(h,v,text='核对 SDA1',title='交接'){
 await fresh(v,title)
 return send(v,await raw(v,text))
}
export async function say(h,v,text,extra={}){
 const r=await send(v,{...await raw(v,text),...extra})
 await ended(h,r,'returned')
 return r
}
export const note=(v,r,mark,revision=0)=>work(v,'markHistory',{...scope(r),mark,revision,confirm:true})
export const short=x=>jsonHash(x).slice(0,14)
export const owner=async v=>(await list(v)).owner
export async function pairOf(ctx,host,fn){
 const {h,c}=host
 await serve(ctx,h,async(origin,v)=>{
   replayClaude(h,c)
   await probeClaude(v)
   h.service.handoffEnabled=true
   await fn({origin,v,h,c,k:ctx.kind+' · '})
 })
}
