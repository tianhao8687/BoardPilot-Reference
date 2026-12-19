// The provider never spawns a BoardPilot tool with its credential environment.
// Its sole endpoint is loopback. The private, one-use pipe and the stdio peer
// are created by BoardPilot and have no API credential or project path.
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {check} from '../../core/sources.mjs'
import {openChannel,toolConfig} from './query-channel.mjs'
import {jsonHash} from './facts.mjs'

const denied='SCOPE_DENIED · 本轮工具未完成隔离核对。'
export const mcpName=name=>'mcp__boardpilot__'+name
export const stdioSettings=privateEnv=>({SystemRoot:process.env.SystemRoot,
  BP_PRIVATE_PIPE:privateEnv.BP_PRIVATE_PIPE,BP_PRIVATE_GRANT:privateEnv.BP_PRIVATE_GRANT})
export async function claudeTools(j,workspace,query,identity){
 const channel=await openChannel(j,query,identity)
 const cfg=toolConfig()
 const access=randomBytes(32).toString('hex')
 const expected=Buffer.from('Bearer '+access)
 let active=false,closed=false,listed=false,port,child
 let queue=Promise.resolve(),requests=0
 const calls=new Map()
 const rpc=new Map()
 const server=createServer({maxHeaderSize:6144,requestTimeout:5000,headersTimeout:4000},async(req,res)=>{
   const fail=code=>{if(!res.writableEnded){res.writeHead(code,{'Cache-Control':'no-store'});res.end()}}
   try{
     const auth=Buffer.from(req.headers.authorization||'')
     if(closed||req.headers.host!=='127.0.0.1:'+port||req.socket.remoteAddress!=='127.0.0.1'||req.headers.origin||
       req.url!=='/mcp'||auth.length!==expected.length||!timingSafeEqual(auth,expected))return fail(403)
     if(req.method!=='POST')return fail(405)
     if(!/^application\/json\b/i.test(req.headers['content-type']||'')||++requests>106)return fail(400)
     let size=0,bytes=[]
     for await(const chunk of req){size+=chunk.length;check(size<=8192,denied);bytes.push(chunk)}
     const packet=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(bytes)))
     const {id,method,params}=packet
     check(packet.jsonrpc==='2.0'&&['initialize','notifications/initialized','ping','tools/list','tools/call'].includes(method),denied)
     if(method==='tools/call'){
       check(active&&listed&&j.tools.names.includes(params?.name),denied)
       check(params.arguments&&typeof params.arguments==='object'&&!Array.isArray(params.arguments),denied)
     }
     if(method==='notifications/initialized'){
       check(id===undefined,denied)
       child.stdin.write(JSON.stringify(packet)+'\n')
       return fail(202)
     }
     check(Number.isSafeInteger(id)||typeof id==='string'&&/^[a-zA-Z0-9._:-]{1,96}$/.test(id),denied)
     const digest=jsonHash([method,params||null])
     check(!calls.has(id)||calls.get(id)===digest,denied)
     calls.set(id,digest)
     const execute=()=>new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>{rpc.delete(id);reject(Error(denied));close()},6000)
       rpc.set(id,{resolve:reply=>{clearTimeout(timer);resolve(reply)},reject:()=>{clearTimeout(timer);reject(Error(denied))}})
       child.stdin.write(JSON.stringify(packet)+'\n')
     })
     const reply=queue=queue.then(execute)
     const result=await reply
     check(!closed&&result.id===id&&result.jsonrpc==='2.0',denied)
     if(method==='tools/list'){
       check(channel.linked&&jsonHash(result.result?.tools)===jsonHash(channel.tools),denied)
       listed=true
     }
     res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
     res.end(JSON.stringify(result))
   }catch{fail(403)}
 })
 function close(){
   if(closed)return
   closed=true;active=false
   expected.fill(0)
   channel.close()
   for(const r of rpc.values())r.reject()
   rpc.clear()
   child?.stdin.end()
   if(server.listening){server.close();server.closeAllConnections()}
 }
 try{
   child=spawn(cfg.command,cfg.args,{cwd:workspace,env:stdioSettings(channel.env()),
      shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
   child.on('error',close);child.stdin.on('error',close);child.on('close',close)
   const done=once(child,'close').then(([code])=>code,()=>null)
   createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
     try{
       check(line.length<=40000,denied)
       const result=JSON.parse(line),pending=rpc.get(result.id)
       check(pending,denied)
       rpc.delete(result.id);pending.resolve(result)
     }catch{close()}
   })
   server.maxConnections=6
   server.listen({port:0,host:'127.0.0.1',exclusive:true})
   await once(server,'listening')
   server.on('error',close)
   port=server.address().port
   check(!closed&&port!==7426,denied)
   const url='http://127.0.0.1:'+port+'/mcp'
   return {env:{BP_CLAUDE_BOARD:access},config:{mcpServers:{boardpilot:{type:'http',url,
       headers:{Authorization:'Bearer ${BP_CLAUDE_BOARD}'}}}},
     get ready(){return !closed&&listed&&channel.linked},
     bind(session,turn){check(!closed&&listed,denied);channel.bind(session,turn);active=true},
     close,done}
 }catch{close();throw Error(denied)}
}
