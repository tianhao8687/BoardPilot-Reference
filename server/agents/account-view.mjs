// A local project, its user-supplied inputs and independently recomputed facts
// can remain available offline. Provider messages and identifiers cannot.
import {body} from './ledger.mjs'
export const identityNote='AUTH_REQUIRED · 请用原账号重新检测连接。已隐藏宿主记录，仍可核对本机资料。'
export const currentCodex=db=>{
 const v=body(db.data.providers.codexProfile())
 const age=Date.now()-Date.parse(v?.at)
 return v?.status==='ready'&&v?.account&&age>=0&&age<1800000?v.account:null
}
export function attachmentLinks(j){
  return j?.sources?.flatMap(({ref},index)=>j.tools&&!j.tools.calls.some(c=>c.index===index&&c.proof===ref.proof&&c.turn===j.turn)?
    []:[{index,proof:ref.proof,kind:ref.pointer.kind,label:ref.label}])
}
export function canSeeJob(j,identity,buddy){
 if(!j)return false
 if(j.provider==='codex')return !!identity&&!!j.account&&j.account===identity
 if(j.provider==='workbuddy')return !!buddy?.owns?.(j)
 return true
}
export function publicAttempt(j,identity,buddy){
 if(!canSeeJob(j,identity,buddy)){
    const {id,requirement,request,thread,project,role,provider,epoch,input,baseline,created,started,ended,state,model,reasoningEffort}=j
    return {id,requirement,request,thread,project,role,provider,epoch,input,baseline,created,started,ended,state,model,reasoningEffort,restricted:true,reason:identityNote}
 }
 const {account,session,workspace,raw,prompt,outputSchema,sources,...visible}=j
 if(sources)visible.links=attachmentLinks(j)
 if(j.tools)visible.tools={names:j.tools.names,calls:j.tools.calls.map(({name,output,index,callKey,turn})=>({
   name,index,callKey,turn,output:name==='find_objects'?{status:output.status,count:output.objects?.length}:output}))}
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
