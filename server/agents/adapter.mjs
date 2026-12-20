// Native sessions belong to an adapter, not to an arbitrary network request.
// Connectors only receive the engine control object for their own attempt.
import {check} from '../../core/sources.mjs'
import {jsonHash} from './facts.mjs'
import {attached} from './sessions.mjs'

const unsupported='SCOPE_DENIED · 当前连接不支持此操作，未调用外部服务。'
export function codexCapabilities(features,diagnosis){
 const ready=!!diagnosis.ready
 const start=ready&&features.start!==false&&!features.readOnly&&features.events!==false
 return {start,resume:start&&features.resume===true,steer:start&&features.steer===true,
   questions:start&&features.questions===true,history:ready&&features.history===true,
   inspect:ready&&features.inspect!==false,interrupt:ready&&features.interrupt!==false,
   attach:start&&features.attach!==false,tools:start&&diagnosis.tools&&features.tools!==false,
   ...diagnosis.dynamic&&start&&diagnosis.tools&&features.tools!==false?
      {dynamic:true,selection:diagnosis.inventory.includes('inspect_related')}:{},
   events:features.events!==false,close:true}
}
export function allows(caps,j,operation){
 return !!(caps?.[operation]&&j?.dialog?.capabilities?.[operation]!==false)
}
// Render normalized, local events from the durable ledger. A source with
// native identifiers is idempotent per attempt. For other frames the ledger
// sequence is the boundary, so identical successive text is never collapsed.
export function adapterEvents(j,records){
 const types={'turn/started':'accepted','dialog.snapshot':'textDelta','readTool.request':'toolRequested',
   'readTool.result':'toolReturned','dialog.question':'needsInput','dialog.usage':'usage',
   'attempt.returned':'completed','attempt.failed':'failed','attempt.rejected':'failed','attempt.superseded':'superseded',
   'attempt.interrupted':'interrupted','attempt.unknown':'unknown','attempt.cancelled':'cancelled'}
 return records.flatMap(row=>{
   const type=row.kind==='restart.review'&&row.body?.state==='unknown'?'unknown':types[row.kind]
   if(!type||row.attempt!==j.id||row.project!==j.project||row.request!==j.request)return []
   return [{type,attempt:j.id,epoch:j.epoch,seq:row.seq,at:row.at,
     source:jsonHash([j.provider,j.id,j.epoch,row.eventKey??row.eventkey??row.seq]),
     ...(type==='usage'?{totalTokens:row.body.totalTokens}:{})}]
 })
}
export class CodexAdapter{
 constructor(work){this.work=work}
 probe(names,tools=false){return tools||names?this.work.measureTools(names):this.work.measureText()}
 capabilities(diagnosis){return codexCapabilities(this.work.dialogCapabilities,diagnosis)}
 events(j,records){return adapterEvents(j,records)}
 prepare(job,control){
   check(job.dialog&&job.provider==='codex',unsupported)
   return this.work.factory(job,control)
 }
 run(engine,j){
   const caps=this.work.capabilities()
   check(allows(caps,j,'start')&&attached(this.work.db,j),unsupported)
   if(j.tools)check(allows(caps,j,'tools')&&!j.remote&&!j.parentTurn,unsupported)
   else if(j.sources)check(allows(caps,j,'attach'),unsupported)
   return j.dialog.previous?this.resume(engine,j,caps):this.start(engine,j)
 }
 start(engine,j){
   check(!j.remote&&!j.parentTurn,unsupported)
   return engine.start()
 }
 resume(engine,j,caps){
   check(allows(caps,j,'resume')&&j.remote&&j.parentTurn&&!j.tools,unsupported)
   // CodexRun validates the complete recorded scope, account, workspace and
   // last native turn before sending the new user message.
   return engine.start()
 }
 steer(engine,j,text,before){
   check(allows(this.work.capabilities(),j,'steer')&&engine?.steer,unsupported)
   return engine.steer(text,j.turn,before)
 }
 interrupt(engine,j){
   check(allows(this.work.capabilities(),j,'interrupt')&&engine?.interrupt,unsupported)
   return engine.interrupt()
 }
 inspect(engine,j){
   check(allows(this.work.capabilities(),j,'inspect')&&engine?.reconcile,unsupported)
   return engine.reconcile()
 }
 close(engine){engine.close()}
}
