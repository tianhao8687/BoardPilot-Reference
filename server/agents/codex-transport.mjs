// Stdio only. The app server, never the browser, owns sign-in and access tokens.
import { spawn,execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { existsSync,realpathSync,statSync } from 'node:fs'
import { basename,isAbsolute,join,resolve } from 'node:path'
import { limitedEnv } from '../eda.mjs'
import {edition,inspectHome,verifiedProgram} from './tool-home.mjs'
import {checkTools,toolConfig} from './query-channel.mjs'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
const clientVersion=createRequire(import.meta.url)('../../package.json').version
const hash=v=>createHash('sha256').update(v).digest('hex')
export function codexPath(){
 if(process.env.BOARDPILOT_CODEX==='off'||process.env.BOARDPILOT_OFFLINE==='1')return null
 let file=process.env.BOARDPILOT_CODEX
 if(!file){
   try{file=execFileSync(process.platform==='win32'?join(process.env.SystemRoot,'System32','where.exe'):'/usr/bin/which',[process.platform==='win32'?'codex.exe':'codex'],{windowsHide:true,encoding:'utf8',cwd:process.platform==='win32'?process.env.SystemRoot:'/',timeout:4500}).split(/\r?\n/)[0].trim()}
   catch{return null}
 }
 if(!file||!isAbsolute(file)||!existsSync(file)||!/^codex(\.exe)?$/i.test(basename(file))||!statSync(file).isFile())return null
 return realpathSync.native(file)
}
export function codexVersion(exe=codexPath(),env=limitedEnv()){
 if(!exe)return null
 return execFileSync(exe,['--version'],{windowsHide:true,timeout:7000,encoding:'utf8',env,stdio:['ignore','pipe','ignore']}).trim().match(/^codex-cli ([.\d\w-]+)$/)?.[1]||null
}
export function codexTestProfile(){
   return process.env.BOARDPILOT_CODEX_TEST==='6.3a-medium'?{model:'gpt-6.3-astra',effort:'medium'}:null
}
export function profileParams(profile,method,params){
   if(!profile)return params
   if(['thread/start','thread/resume'].includes(method))return {...params,model:profile.model,config:{...params.config,model_reasoning_effort:profile.effort}}
   if(method==='turn/start')return {...params,model:profile.model,effort:profile.effort}
   return params
}
export function checkProfile(profile,method,reply){
   if(profile&&['thread/start','thread/resume'].includes(method)&&(reply?.model!==profile.model||reply?.reasoningEffort!==profile.effort))
      throw Error('MODEL_UNAVAILABLE · 宿主未确认 GPT-6.3-Astra 和中档推理，未发送本轮内容。')
   return reply
}
const config=[
  'features.shell_tool=false','features.unified_exec=false','features.apps=false','features.plugins=false',
  'features.multi_agent=false','features.multi_agent_v2=false','features.memories=false','features.code_mode=false',
  'web_search="disabled"','project_doc_max_bytes=0','mcp_servers={}','features.in_app_browser=false',
  'features.skill_mcp_dependency_install=false','features.js_repl=false','features.guardian_approval=false'
]
export class CodexTransport extends EventEmitter{
 constructor({cwd,emptyHome=null,exe=codexPath(),extra=[],channel=null,isolatedState=null}={}){
    super()
    if(!exe)throw Error('没有找到 Codex CLI')
    this.exe=exe; this.cwd=resolve(cwd)
    this.pending=new Map();this.counter=0;this.closed=false
    const env=limitedEnv()
    if(emptyHome)env.CODEX_HOME=resolve(emptyHome)
    else if(process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME
    if(isolatedState){
      this.dynamicOnly=true
      // Permit an existing loopback HTTP forwarder for the official client
      // itself. Never inherit credentials, custom CA overrides or other hosts.
      for(const k of ['HTTP_PROXY','HTTPS_PROXY']){
        const v=process.env[k]
        if(v&&/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}\/?$/i.test(v))env[k]=v
      }
      env.CODEX_SQLITE_HOME=isolatedState
      extra=[...extra,'sqlite_home='+JSON.stringify(isolatedState),'log_dir='+JSON.stringify(isolatedState)]
    }
    if(channel){
       // Avoid the ordinary HOME, plugins, credentials and PATH in the child.
       for(const k of ['HOMEPATH','HOMEDRIVE','USERNAME','XDG_RUNTIME_DIR'])delete env[k]
       Object.assign(env,{HOME:this.cwd,USERPROFILE:this.cwd,LOCALAPPDATA:this.cwd,APPDATA:this.cwd,
         PATH:join(env.SystemRoot||process.env.SystemRoot,'System32')})
       this.verifyHome=()=>inspectHome(exe,emptyHome)
    }
    this.version=codexVersion(exe,env)
    if(channel){
       if(this.version!==edition.version)throw Error('SCOPE_DENIED · 查板工具版本未验证。')
       Object.assign(env,channel.env())
    }
    this.profile=codexTestProfile()
    const selected=this.profile?['model='+JSON.stringify(this.profile.model),'model_reasoning_effort='+JSON.stringify(this.profile.effort)]:[]
    const flags=[...config,...selected,...extra].flatMap(value=>['-c',value])
    this.proc=spawn(exe,['app-server','--listen','stdio://',...flags],{cwd:this.cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']})
    this.proc.stderr.resume()
    this.proc.stdin.on('error',()=>this.end())
    this.proc.on('error',()=>this.end())
    this.proc.on('close',()=>this.end())
    const stream=createInterface({input:this.proc.stdout,crlfDelay:Infinity})
    stream.on('line',line=>this.parse(line))
 }
 parse(line){
   let x
   try{if(line.length>8e6)throw Error();x=JSON.parse(line)}catch{this.emit('invalid');return}
   if(!x||typeof x!=='object')return
   if(x.method){
      if(x.id!=null)this.challenge(x)
      else this.emit('notice',x.method,x.params)
      return
   }
   const q=this.pending.get(x.id)
   if(!q)return
   this.pending.delete(x.id);clearTimeout(q.clock)
   if(x.error) {
     const category=/auth|login|sign.?in/i.test(x.error.message)?'AUTH_REQUIRED':'RPC_FAILED'
     q.reject(Object.assign(Error(q.method+' · '+category+' ('+Number(x.error.code)+')'),{code:category}))
   }else q.resolve(x.result)
 }
 challenge({method,id,params}){
   if(this.dynamicOnly&&method==='item/tool/call'&&this.onTool){
      Promise.resolve().then(()=>this.onTool(params,id)).then(result=>{
         if(!this.closed)this.send({id,result})
      }).catch(()=>{
         if(!this.closed)try{this.send({id,result:{success:false,contentItems:[{type:'inputText',text:'SCOPE_DENIED'}]}})}catch{this.close()}
      })
      return
   }
   if(this.dialogRequests?.attach({method,id,params}))return
   const type=method==='item/commandExecution/requestApproval'||method==='item/fileChange/requestApproval'
   if(method==='item/fileChange/requestApproval'&&this.fileReview){
      const request={method,id,params}
      Promise.resolve().then(()=>this.fileReview(request)).then(choice=>{
        if(this.closed)return
        const decision=choice==='accept'?'accept':'decline'
        this.send({id,result:{decision}})
        this.emit('decision',{id,method,thread:params?.threadId,turn:params?.turnId,decision})
      }).catch(()=>{if(!this.closed){try{this.send({id,result:{decision:'decline'}})}catch{this.end()}}})
      return
   }
   if(type)this.send({id,result:{decision:'decline'}})
   else if(method==='item/permissions/requestApproval')this.send({id,result:{permissions:{},scope:'turn'}})
   else this.send({id,error:{code:-32601,message:'Tool unavailable in read-only review'}})
   this.emit('denied',{id,method,thread:params?.threadId,turn:params?.turnId})
 }
 send(msg){
    if(this.closed||!this.proc.stdin.writable)throw Error('CALL_UNKNOWN · 连接已中断')
    this.proc.stdin.write(JSON.stringify(msg)+'\n')
 }
 request(method,params,timeout=20000){
    return new Promise((resolve,reject)=>{
       const id=++this.counter
       const clock=setTimeout(()=>{this.pending.delete(id);reject(Object.assign(Error('CALL_UNKNOWN · '+method+' 等待超时'),{code:'CALL_UNKNOWN'}))},timeout)
       this.pending.set(id,{method,clock,resolve,reject})
       try{this.send({method,id,params:profileParams(this.profile,method,params)})}catch(e){clearTimeout(clock);this.pending.delete(id);reject(e)}
    }).then(reply=>checkProfile(this.profile,method,reply))
 }
 async init(){
    if(this.initialized)throw Error('不能重复初始化')
    this.initialized=true
    await this.request('initialize',{clientInfo:{name:'boardpilot',title:'BoardPilot',version:clientVersion},capabilities:{experimentalApi:!!this.dynamicOnly}},this.dynamicOnly?55000:20000)
    this.send({method:'initialized'})
    return this.account()
 }
 async account(){
    const result=await this.request('account/read',{refreshToken:false})
    const a=result.account
    const stable=result.userId||a?.email
    return {version:this.version,loggedIn:!!a,kind:a?.type||null,
      ref:a&&stable?hash('boardpilot.codex:'+a.type+':'+stable):null,requiresAuth:result.requiresOpenaiAuth}
 }
 async capabilities(){
   const hosts=await this.request('mcpServerStatus/list',{limit:100})
   const list=hosts?.data||[]
   const models=await this.request('model/list',{limit:30})
   return {tools:list.reduce((n,item)=>n+Object.keys(item.tools||{}).length,0),servers:list.length-(this.disabled||0),disabled:this.disabled||0,more:!!hosts?.nextCursor,
    models:(models?.data||[]).map(m=>({id:m.model||m.id,name:m.displayName,default:!!m.isDefault,efforts:(m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort||e)})).filter(v=>v.id).slice(0,20)}
 }
 end(){
   if(this.closed)return
   this.closed=true
   for(const x of this.pending.values()){
     clearTimeout(x.clock)
     x.reject(Object.assign(Error('CALL_UNKNOWN · App Server 管道已断开'),{code:'CALL_UNKNOWN'}))
   }
   this.pending.clear()
   this.emit('disconnect')
 }
 close(){
   if(!this.closed)this.proc.stdin.end()
   this.end()
   // Only this child process can be reaped, never an existing desktop client.
   const guard=setTimeout(()=>{if(this.proc.exitCode===null&&this.proc.signalCode===null)this.proc.kill()},3500)
   guard.unref()
   this.proc.once('exit',()=>clearTimeout(guard))
 }
}

async function limited(client,listing) {
   // No config value is logged or persisted. This version's stdio inventory
   // returns runtimeStatus=null for disabled entries. Verify effective flags too.
   const data=listing.data
   const {config:active}=await client.request('config/read',{includeLayers:false})
   const hosts=active.mcp_servers||{}
   const flags=['shell_tool','unified_exec','apps','plugins','multi_agent','multi_agent_v2','code_mode']
   const off=flags.every(k=>active.features?.[k]===false)&&active.web_search==='disabled'&&active.project_doc_max_bytes===0
   if(!off||Object.values(hosts).some(h=>h.enabled!==false)||
      data.some(v=>hosts[v.name]?.enabled!==false||v.runtimeStatus!=null&&v.runtimeStatus!=='disabled'||v.serverInfo||
      Object.keys(v.tools||{}).length||v.resources?.length||v.resourceTemplates?.length))
       throw Error('SCOPE_DENIED · 工具或工程上下文未隔离')
   client.disabled=data.length
}
export async function isolatedTransport({cwd,emptyHome=null}){
 const proc=new CodexTransport({cwd,emptyHome})
 let account,blocked=[]
 try{
   account=await proc.init()
   const listing=await proc.request('mcpServerStatus/list',{limit:100})
   if(!Array.isArray(listing?.data)||listing.nextCursor)throw Error('无法确定已接入的工具范围')
   for(const host of listing.data){
     if(!/^[A-Za-z_0-9-]{1,90}$/.test(host.name))throw Error('无法隔离已配置的工具')
     blocked.push('mcp_servers.'+host.name+'.enabled=false')
   }
   if(!blocked.length){await limited(proc,listing);return {client:proc,account,disabled:0}}
 }catch(e){proc.close();throw e}
 proc.close()
 const client=new CodexTransport({cwd,emptyHome,extra:blocked})
 try{
   const fresh=await client.init()
   if(account.ref!==fresh.ref||fresh.kind!==account.kind)throw Error('身份变化，停止此次操作')
   const listing=await client.request('mcpServerStatus/list',{limit:100})
   if(!Array.isArray(listing?.data)||listing.data.length!==blocked.length||listing.nextCursor)throw Error('SCOPE_DENIED · 外部工具没有全部隔离')
   await limited(client,listing)
   return {client,account:fresh,disabled:blocked.length}
 }catch(e){client.close();throw e}
}

// Never read or merge the normal user profile when enabling project tools.
// A separate, already authenticated home must be configured out-of-band.
export function toolHome(exe=codexPath()){
 if(!exe||process.env.BOARDPILOT_OFFLINE==='1'||process.env.BOARDPILOT_CODEX==='off'||
    process.env.BOARDPILOT_CODEX_TOOLS!=='preview'||process.env.BOARDPILOT_CODEX_CHAT==='off')return null
 try{return inspectHome(verifiedProgram(exe))}catch{return null}
}
export async function queryTransport(cwd,channel){
 const exe=codexPath(),emptyHome=toolHome(exe)
 if(!emptyHome)throw Error('SCOPE_DENIED · 请使用已隔离的专用工具配置。')
 const cfg=toolConfig()
 const extra=['shell_environment_policy.inherit="none"','features.hooks=false','features.remote_plugin=false',
   'features.plugin_sharing=false','skills.bundled.enabled=false','analytics.enabled=false','check_for_update_on_startup=false',
   'cli_auth_credentials_store="file"',
   ...Object.entries(cfg).map(([k,v])=>'mcp_servers.boardpilot.'+k+'='+JSON.stringify(v))]
 const client=new CodexTransport({cwd,emptyHome,extra,channel,exe})
 try{
   const account=await client.init()
   await checkTools(client,channel)
   return {client,account}
 }catch(e){client.close();throw Error('SCOPE_DENIED · 专用工具协商未通过。未发送工程资料。')}
}
