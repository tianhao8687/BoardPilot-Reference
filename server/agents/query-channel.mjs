import {createServer} from 'node:net'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {once} from 'node:events'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {check} from '../../core/sources.mjs'
import {descriptors} from './read-tools.mjs'
import {jsonHash} from './facts.mjs'

const denied='SCOPE_DENIED · 无法确认专用只读工具的身份、配置或当前范围。'
const script=fileURLToPath(new URL('./query-stdio.mjs',import.meta.url))
const variables=['BP_PRIVATE_PIPE','BP_PRIVATE_GRANT']
export function toolConfig(){
  return {'command':process.execPath,'args':[script],env_vars:variables,enabled:true}
}
export function requireInventory(channel,config,listing){
  const hosts=config?.mcp_servers
  const off=['shell_tool','unified_exec','apps','plugins','multi_agent','multi_agent_v2','code_mode','in_app_browser','js_repl','memories','hooks','remote_plugin','plugin_sharing','skill_mcp_dependency_install']
  check(channel?.linked&&hosts&&Object.keys(hosts).length===1&&
    off.every(k=>config.features?.[k]===false)&&config.web_search==='disabled'&&config.project_doc_max_bytes===0&&
    config.shell_environment_policy?.inherit==='none'&&!config.developer_instructions&&!config.instructions&&!config.notify&&
    config.skills?.bundled?.enabled===false&&!config.hooks&&!config.model_instructions_file&&!config.openai_base_url&&
    !Object.keys(config.plugins||{}).length&&!Object.keys(config.model_providers||{}).length&&
    !config.model_provider&&(!config.chatgpt_base_url||config.chatgpt_base_url==='https://chatgpt.com/backend-api/')&&config.cli_auth_credentials_store==='file',denied)
  const h=hosts.boardpilot,required=toolConfig()
  check(h?.enabled===true&&h.command===required.command&&jsonHash(h.args)===jsonHash(required.args)&&
    jsonHash(h.env_vars)===jsonHash(required.env_vars)&&Object.keys(h).every(k=>[...Object.keys(required),'environment_id','tool_timeout_sec'].includes(k))&&
    (!h.environment_id||h.environment_id==='local')&&!h.url&&!h.cwd&&!Object.keys(h.env||{}).length,denied)
  const row=listing?.data?.[0]
  check(!listing?.nextCursor&&listing?.data?.length===1&&row?.name==='boardpilot'&&
    row.serverInfo?.name==='boardpilot-read'&&row.serverInfo.version==='1.0.0'&&
    !row.resources?.length&&!row.resourceTemplates?.length&&row.tools&&
    Object.keys(row.tools).length===channel.tools.length&&channel.tools.every(t=>{
      const found=row.tools[t.name]
      return found?.name===t.name&&found.description===t.description&&jsonHash(found.inputSchema)===jsonHash(t.inputSchema)
    }),denied)
}
export async function checkTools(client,channel,threadId){
  client.verifyHome?.()
  const {config,layers}=await client.request('config/read',{includeLayers:true},4500)
  check(layers?.filter(l=>l.name?.type==='sessionFlags').length===1&&
    layers.every(l=>l.name?.type==='sessionFlags'||['system','user'].includes(l.name?.type)&&!Object.keys(l.config||{}).length),denied)
  const {data}=await client.request('skills/list',{cwds:[client.cwd],forceReload:true},4500)
  check(data?.length===1&&resolve(data[0].cwd)===resolve(client.cwd)&&data[0].errors?.length===0&&data[0].skills?.length===0,denied)
  const listing=await client.request('mcpServerStatus/list',{limit:100,...(threadId?{threadId}:{})},4500)
  requireInventory(channel,config,listing)
}

// One child, one connection, one turn. The secret never enters a prompt,
// command line, URL, request log or durable record.
export async function openChannel(job,query,identify){
  check(!job.remote&&!job.parentTurn&&job.dialog?.instance&&job.tools?.version===1,denied)
  const tools=descriptors(job.tools.names)
  let secret=randomBytes(32)
  const name='bp-'+randomBytes(15).toString('hex')
  const address=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name+'.sock')
  let child,binding,ended=false,linked=false
  const pending=new Set()
  const server=createServer(stream=>{
    if(child||ended||pending.size>=3)return stream.destroy()
    pending.add(stream)
    stream.setEncoding('utf8')
    stream.setTimeout(5000,()=>{if(child!==stream)stream.destroy()})
    stream.on('error',()=>stream.destroy())
    stream.on('close',()=>{pending.delete(stream);if(child===stream)close()})
    let buffer='',sequence=Promise.resolve(),messages=0
    stream.on('data',chunk=>{
      buffer+=chunk
      if(buffer.length>65536)return stream.destroy()
      while(buffer.includes('\n')){
        const i=buffer.indexOf('\n'),line=buffer.slice(0,i)
        buffer=buffer.slice(i+1)
        if(line.length>8192||++messages>100)return stream.destroy()
        sequence=sequence.then(async()=>{
          if(ended||stream.destroyed)return
          const msg=JSON.parse(line)
          if(!child){
            const supplied=Buffer.from(String(msg.token||''),'hex')
            if(supplied.length!==secret.length||!timingSafeEqual(secret,supplied))return stream.destroy()
            child=stream
            for(const other of pending)if(other!==child)other.destroy()
            secret.fill(0)
            server.close()
            stream.write(JSON.stringify({tools})+'\n')
            return
          }
          if(stream!==child)return stream.destroy()
          if(msg.inventory===true){linked=true;stream.write('{"ready":true}\n');return}
          let reply
          try{
            check(linked&&binding&&!ended,denied)
            await identify()
            check(!ended&&child===stream&&binding,denied)
            reply=query(binding,msg)
          }catch(e){
            reply={status:'denied',committed:false,notice:/STALE_ATTEMPT/.test(e.message)?
              '调用号已使用，请核对原请求。':'授权尚未生效、原件过期或超出范围。请在工作台重新核对。'}
            if(/AUTH_REQUIRED/.test(e.message))return close()
          }
          if(!ended&&!stream.destroyed)stream.write(JSON.stringify(reply)+'\n')
        }).catch(()=>stream.destroy())
      }
    })
  })
  function close(){
    if(ended)return
    ended=true
    secret.fill(0)
    binding=null
    for(const s of pending)s.destroy()
    if(server.listening)server.close()
  }
  server.listen(address)
  await once(server,'listening')
  server.on('error',close)
  return {tools,get linked(){return linked&&!ended},close,
    env(){
      check(!child&&!ended,denied)
      return {[variables[0]]:address,[variables[1]]:secret.toString('hex')}
    },
    bind(remote,turn){
      check(!binding&&remote&&turn&&linked&&!ended,denied)
      binding=Object.freeze({remote,turn,instance:job.dialog.instance})
    }}
}
