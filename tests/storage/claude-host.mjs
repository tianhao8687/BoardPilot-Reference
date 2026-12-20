// Only tests import this peer. It runs Node in a disposable workspace and
// never resolves the real CLI, reads an API key, or contacts a model.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join,resolve,sep} from 'node:path'
import {folder,dir} from '../updates/helpers.mjs'
import {ClaudeCliAdapter} from '../../server/agents/claude-adapter.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {work,read} from './scenarios.mjs'
import {list} from './gates.mjs'

export function replayClaude(h,c={}){
 assert.equal(process.env.BOARDPILOT_OFFLINE,'1')
 assert(resolve(h.db.root).startsWith(resolve(folder)+sep))
 c.runs??=[]
 c.owner??=randomUUID()
 c.state??='candidate'
 c.mode??='normal'
 c.limit??=0.2
 c.seal=()=>jsonHash([c.owner,c.limit,c.tools!==false,c.resume!==false])
 class Replay extends ClaudeCliAdapter{
   status(){return c.state}
   current(info){return c.state==='candidate'&&info.seal===c.seal()}
   async inspectInstallation(){
     if(c.state!=='candidate')return {status:c.state}
     return {status:'ready',account:c.owner,version:'replay',model:'claude-replay',tools:c.tools!==false,
       resume:c.resume!==false,limit:c.limit,seal:c.seal()}
   }
   launch(p,s,engine){
     assert.equal(process.env.BOARDPILOT_OFFLINE,'1')
     assert.equal(p.version,'replay')
     assert(!s.options.shell&&!s.options.env.ANTHROPIC_API_KEY&&!s.options.env.PATH)
     // Older signed runtime archives intentionally contain no test programs.
     const args=[join(dir,'tests/storage/claude-peer.mjs'),...s.args]
     const child=spawn(process.execPath,args,{...s.options,stdio:['pipe','pipe','pipe','ipc'],
       env:{...s.options.env,BOARDPILOT_OFFLINE:'1',BP_SCENARIO:c.mode}})
     const run={mode:c.mode,id:engine.job.id,peer:child,engine,args:s.args,events:[],finished:once(child,'close')}
     child.on('message',data=>{run.events.push(data);if(data.kind==='input')run.input=data})
     child.stderr.on('data',d=>{run.fault=(run.fault||'')+d.toString().slice(0,500)})
     c.runs.push(run)
     return child
   }
 }
 c.adapter=new Replay(h.service)
 h.service.adapters.set('claude',c.adapter)
 return c
}
export const probeClaude=v=>work(v,'connectClaude',{consent:true})
export async function claudeDraft(v,text,extra={}){
 const {thread:t}=await read(v)
 const {version}=await v.call('thread',{op:'save',thread:t.id,version:t.version,ui:{...t.ui,model:'claude',draft:text}})
 const {dialog:s}=await list(v)
 return {text,version,provider:'claude',alias:s.alias,session:s.session,previous:s.previous,
    fresh:false,requestId:randomUUID(),consent:true,...extra}
}
