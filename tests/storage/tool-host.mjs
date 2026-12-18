// Independent host using the real stdio child. No Codex binary, network or
// production profile is involved. The fake implements only the host boundary.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {toolConfig} from '../../server/agents/query-channel.mjs'

export async function peer(channel,cwd,override){
  const settings=toolConfig()
  const isolated={SystemRoot:process.env.SystemRoot,...channel.env(),...override}
  const proc=spawn(settings.command,settings.args,{env:isolated,cwd,windowsHide:true,stdio:['pipe','pipe','pipe']})
  proc.stdin.on('error',()=>{})
  proc.stderr.resume()
  const finished=once(proc,'close')
  const waiting=new Map()
  const output=createInterface({input:proc.stdout,crlfDelay:Infinity})
  output.on('line',line=>{
    const reply=JSON.parse(line)
    assert(reply.jsonrpc==='2.0')
    const r=waiting.get(reply.id)
    if(r){waiting.delete(reply.id);r(reply)}
  })
  output.on('close',()=>{for(const resolve of waiting.values())resolve(null);waiting.clear()})
  const rpc=(id,method,params={})=>new Promise(resolve=>{
    if(proc.exitCode!=null||proc.stdin.destroyed)return resolve(null)
    const timer=setTimeout(()=>{waiting.delete(id);resolve(null)},4000)
    const done=r=>{clearTimeout(timer);resolve(r)}
    if(id!=null)waiting.set(id,done)
    proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,...(id!=null?{id}:{}),params})+'\n')
    if(id==null)done()
  })
  async function boot(){
    const init=await rpc(100001,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'offline-host',version:'1'}})
    if(!init)return
    assert(init.result.serverInfo.name==='boardpilot-read')
    await rpc(null,'notifications/initialized')
    const out=await rpc(100002,'tools/list')
    const tools=Object.fromEntries(out.result.tools.map(t=>[t.name,t]))
    return {name:'boardpilot',tools,serverInfo:init.result.serverInfo,resources:[],resourceTemplates:[]}
  }
  async function call(id,name,args){
    const v=await rpc(id,'tools/call',{name,arguments:args})
    if(!v)return {status:'closed'}
    if(v.error)return {status:'protocol_denied',code:v.error.code}
    const reply=v.result.structuredContent
    assert.deepEqual(JSON.parse(v.result.content[0].text),reply)
    assert.equal(v.result.isError,reply.status!=='ok')
    return reply
  }
  return {rpc,boot,call,finished,stop:()=>{if(!proc.stdin.destroyed)proc.stdin.end()}}
}
export function cleanConfig(){
 const off=['shell_tool','unified_exec','apps','plugins','multi_agent','multi_agent_v2','code_mode','in_app_browser','js_repl','memories','hooks','remote_plugin','plugin_sharing','skill_mcp_dependency_install']
 return {features:Object.fromEntries(off.map(k=>[k,false])),web_search:'disabled',project_doc_max_bytes:0,
   skills:{bundled:{enabled:false}},cli_auth_credentials_store:'file',shell_environment_policy:{inherit:'none'},mcp_servers:{boardpilot:toolConfig()}}
}
export function enableTools(h){
  h.tools=true
  h.clients=new Map()
  h.bridge=async({method,cwd,j,engine})=>{
    if(!j.tools)return
    if(method==='config/read'){
      const config=cleanConfig()
      if(h.fault==='config')config.features.shell_tool=true
      if(h.fault==='init')throw Error('TIMEOUT · 测试宿主初始化超时')
      if(h.fault==='hook')config.hooks={after:'rejected'}
      if(h.fault==='plugin')config.plugins={other:{}}
      return {config,layers:[{name:{type:'sessionFlags'}}]}
    }
    if(method==='skills/list')return {data:[{cwd,skills:h.fault==='skill'?[{enabled:true}]:[],errors:[]}]}
    if(method==='mcpServerStatus/list'){
      if(!h.clients.has(j.id)){
        const client=await peer(engine.channel,cwd)
        h.clients.set(j.id,client)
        client.host=await client.boot()
        client.before=await client.call(100003,'find_objects',{})
      }
      const {host}=h.clients.get(j.id)
      const data=[structuredClone(host)]
      if(h.fault==='missing')delete data[0].tools.find_objects
      if(h.fault==='unexpected')data.push({name:'unexpected'})
      if(h.fault==='schema')data[0].tools.find_objects.inputSchema.additionalProperties=true
      return {data}
    }
  }
  return h
}
