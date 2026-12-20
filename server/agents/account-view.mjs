// A local project, its user-supplied inputs and independently recomputed facts
// can remain available offline. Provider messages and identifiers cannot.
import {body} from './ledger.mjs'
export const identityNote='AUTH_REQUIRED · 请用原账号重新检测连接。已隐藏宿主记录，仍可核对本机资料。'
export const currentCodex=db=>{
 const v=body(db.data.providers.codexProfile())
 const age=Date.now()-Date.parse(v?.at)
 return v?.status==='ready'&&v?.account&&age>=0&&age<1800000?v.account:null
}
export function currentAgent(db,provider){
 if(provider==='codex')return currentCodex(db)
 if(provider!=='claude')return null
 const row=body(db.data.providers.profile(provider))
 const age=Date.now()-Date.parse(row?.at)
 return row?.status==='ready'&&row.account&&age>=0&&age<1800000?row.account:null
}
export const identities=db=>({codex:currentCodex(db),claude:currentAgent(db,'claude')})
export function attachmentLinks(j){
  return j?.sources?.flatMap(({ref},index)=>j.tools&&!j.tools.calls.some(c=>c.index===index&&c.proof===ref.proof&&c.turn===j.turn)?
    []:[{index,proof:ref.proof,kind:ref.pointer.kind,label:ref.label}])
}
export function canSeeJob(j,identity,buddy){
 if(!j)return false
 if(j.provider==='claude'||j.provider==='codex'){
   const account=identity&&typeof identity==='object'?identity[j.provider]:j.provider==='codex'?identity:null
   return !!account&&!!j.account&&j.account===account
 }
 if(j.dialog)return false
 if(j.provider==='workbuddy')return !!buddy?.owns?.(j)
 return true
}
function withoutHandle({next,...rest}){return rest}
export function publicAttempt(j,identity,buddy){
 if(!canSeeJob(j,identity,buddy)){
    const {id,requirement,request,thread,project,role,provider,epoch,input,baseline,created,started,ended,state,model,reasoningEffort}=j
    return {id,requirement,request,thread,project,role,provider,epoch,input,baseline,created,started,ended,state,model,reasoningEffort,restricted:true,reason:identityNote}
 }
 const {account,session,workspace,raw,prompt,outputSchema,sources,handoff,...visible}=j
 if(handoff){
   const {from,to,mode,epoch,through,bytes,delivered,known,receipt}=handoff
   visible.handoff={from,to,mode,epoch,through,bytes,count:delivered.length,kept:known.length,
     received:!!receipt,confirmedAt:receipt?.at}
   if(j.context?.history){
     visible.handoff.items=JSON.parse(j.context.history).items
     visible.context={text:j.context.text}
   }
 }
 if(sources)visible.links=attachmentLinks(j)
 if(j.tools)visible.tools={names:j.tools.names,calls:j.tools.calls.map(({name,output,index,callKey,turn,via,relation,at})=>({
   name,index,callKey,turn,via,relation,at,output:name==='find_objects'?{status:output.status,count:output.objects?.length}:
      output.connections?{...output,connections:output.connections.map(({handle,...row})=>row)}:output.next?withoutHandle(output):output}))}
 return visible
}
export function localOnly(t){
 if(t.role==='signal'&&t.provider==='codex'&&t.result){
    const {evidence,advice,limits,proof,verified}=t.result
    return {evidence,advice,limits,proof,verified,unknowns:[]}
 }
 if(t.role==='question'&&t.provider==='codex'&&t.result){
    const {facts,difference,mode,limits,proof,verified}=t.result
    return {facts,difference,mode,limits,proof,verified,hypotheses:[],next:[],selected:[]}
 }
 return null
}
export function visibleEvent(e,visible){
 if(visible)return {...e,body:body(e)}
 const {seq,project,request,attempt,at}=e
 return {seq,project,request,attempt,at,kind:'provider.restricted',body:{}}
}
export function safeSource(db,source,identity,buddy){
 const j=body(db.data.attempts.byId(source.attempt))
 if(canSeeJob(j,identity,buddy))return source
 const {attempt,epoch,baseline,input,at,source:provider,model,effort,proof}=source
 return {attempt,epoch,baseline,input,at,source:provider,model,effort,proof,restricted:true}
}
