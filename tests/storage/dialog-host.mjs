// Offline transport replay for isolated teaching profiles only. The message
// pipeline, identity checks, outbox, protocol parser and browser are real.
import {mock} from 'node:test'
import {EventEmitter} from 'node:events'
import {randomUUID} from 'node:crypto'
import {setTimeout as pause} from 'node:timers/promises'
import {readdirSync} from 'node:fs'
import {resolve,join,basename,dirname,sep} from 'node:path'
import assert from 'node:assert/strict'
import {Work} from '../../server/agents/work.mjs'
import {CodexRun} from '../../server/agents/codex-run.mjs'
import {profileParams,checkProfile} from '../../server/agents/codex-transport.mjs'
import {now} from '../../server/store.mjs'
import {launchLocal} from '../../server/start.mjs'
import {UpdateControl} from '../../server/updates/control.mjs'
import {binding,inspectLibrary} from '../../server/updates/library.mjs'
import {folder,dir,unusedPort} from '../updates/helpers.mjs'
import {engineAt,current} from './workbench.mjs'

export const target={model:'gpt-6.3-astra',effort:'medium'}
export const waitFor=async fn=>{
 const end=Date.now()+5500
 for(;;){
   const ok=await fn()
   if(ok)return ok
   if(Date.now()>end)throw Error('未收到对应轮次的状态')
   await pause(30)
 }
}
export const localHost=()=>{
 const h={identity:randomUUID(),runs:[],calls:[],sessions:new Map(),auto:false,enabled:true,log:[],external:0}
 h.login=(identity=h.identity)=>{
   h.identity=identity
   if(!identity)return h.db.data.providers.clearCodex()
   h.db.data.providers.save({provider:'codex',status:'ready',alias:identity.slice(0,9),account:identity,
      model:target.model,reasoningEffort:target.effort,at:now(),version:'replay'})
 }
 class Offline extends CodexRun{
   async transport(cwd){
     const j=this.job
     assert.equal(process.env.BOARDPILOT_OFFLINE,'1')
     assert(!readdirSync(cwd).length&&cwd===join(this.db.root,'agent-work',j.workspace))
     const c=new EventEmitter()
     c.cwd=cwd;c.version='replay';c.profile=target;c.close=()=>c.removeAllListeners()
     c.account=async()=>({loggedIn:true,kind:'chatgpt',ref:h.liveIdentity||h.identity})
     c.request=async(method,request)=>{
       const v=profileParams(target,method,request)
       const cached=h.sessions.get(v.threadId)
       h.calls.push({method,id:j.id,thread:v.threadId})
       const bridge=await h.bridge?.({method,v,c,cwd,j,cached,engine:this})
       if(bridge!==undefined)return bridge
       if(method==='thread/read')return {thread:structuredClone(cached)}
       if(method==='thread/start'||method==='thread/resume'){
         const t=cached||{id:randomUUID(),cwd,turns:[]}
         if(method==='thread/resume')assert(cached&&cached.cwd===cwd)
         h.sessions.set(t.id,t)
         assert(v.model===target.model&&v.sandbox==='read-only')
         return checkProfile(target,method,{thread:structuredClone(t),sandbox:{type:'readOnly',networkAccess:false},
            model:v.model,reasoningEffort:target.effort})
       }
       if(method==='mcpServerStatus/list')return {data:[]}
       if(method==='turn/interrupt'){
         assert(cached.turns.some(t=>t.id===v.turnId))
         return {}
       }
       if(method!=='turn/start')throw Error('Unexpected request '+method)
       assert(v.clientUserMessageId===j.id&&v.model===target.model&&v.effort===target.effort&&
         !v.outputSchema&&v.sandboxPolicy.type==='readOnly'&&!v.sandboxPolicy.networkAccess&&cached.cwd===cwd)
       const turn={id:randomUUID(),status:'inProgress',items:[{id:j.id,type:'userMessage',content:v.input}]}
       cached.turns.push(turn)
       const run={turn,threadId:cached.id,c,job:j,engine:this,input:v.input}
       h.runs.push(run)
       run.notice=(kind,extra={})=>c.emit('notice',kind,{turnId:turn.id,threadId:cached.id,...extra})
       run.finish=(text,status='completed')=>{
         if(text)turn.items.push({id:randomUUID(),type:'agentMessage',phase:'final_answer',text})
         turn.status=status
         run.notice('turn/completed',{turn:structuredClone(turn)})
       }
       run.notice('turn/started',{turn:structuredClone(turn)})
       run.notice('item/started',{item:{type:'agentMessage',id:randomUUID()}})
       if(h.onStart)await h.onStart(run)
       else if(h.auto)run.finish('协议回放 · '+v.input[0].text)
       return {turn:{id:turn.id}}
     }
     return {client:c,account:await c.account()}
   }
 }
 h.install=(Host=Work,parent=folder)=>{
   assert.equal(dirname(parent),dirname(folder))
   assert(/^upgrade-[\d.]+-\d+$/.test(basename(parent)))
   const base=Host.prototype.dispatch
   return mock.method(Host.prototype,'dispatch',async function(p,seq,d){
     if(h.service!==this){
       assert(process.env.BOARDPILOT_OFFLINE==='1'&&resolve(this.db.root).startsWith(resolve(parent)+sep))
       h.service=this;h.db=this.db;h.login()
       this.factory=(j,c)=>new Offline(this.db,j,c)
       this.pinOffline=false
     }
     this.settings=()=>({allowed:!h.banned,enabled:!h.banned&&(h.preference?h.db.option('codex.text.enabled',false):h.enabled),
       resume:h.capabilities?.resume!==false,canProbe:h.tools===true})
     this.measureText=async()=>({provider:'codex',status:'ready',alias:h.identity.slice(0,9),account:h.identity,
        model:target.model,reasoningEffort:target.effort,at:now(),version:'replay'})
     this.measureTools=async(names=['find_objects','get_material','estimate_material','inspect_pin','propose_change'])=>({
       at:Date.now(),ref:h.dedicated||h.identity,login:true,model:target.model,effort:target.effort,version:'replay',
       isolated:true,inventory:names,...h.measurement})
     if(h.tools&&!h.manualProbe)this.toolCheck=await this.measureTools()
     this.dialogCapabilities={resume:true,steer:true,questions:true,history:true,...h.capabilities}
     return base.call(this,p,seq,d)
   })
 }
 return h
}
export async function serve(ctx,h,fn,parent=folder,archive){
 const {root,pg,profile}=ctx
 assert(root===join(profile,'data-v06')&&resolve(profile).startsWith(resolve(parent)+sep))
 const engine=engineAt(profile)
 if(pg)assert(engine.target.port===pg.port&&engine.target.database===ctx.dbname)
 else assert(!engine)
 const control=new UpdateControl({profile,id:binding(profile).id,row:inspectLibrary(root),engine,
    session:randomUUID(),entry:dir,autoIndex:false,onSwitch:()=>{throw Error('禁止切换')}})
 const port=await unusedPort()
 assert(port!==7426)
 const hook=h.install(archive?.Work||Work,parent)
 let server
 try{
    server=await (archive?.launchLocal||launchLocal)(root,port,control)
    control.ready=true
    const origin='http://127.0.0.1:'+port
    const v=await current(origin)
    await v.call('work',{op:'list',thread:v.group.thread.id,v:1})
    return await fn(origin,v)
 }finally{
    if(server)await new Promise(done=>{server.close(done);server.closeIdleConnections()})
    hook.mock.restore()
 }
}
