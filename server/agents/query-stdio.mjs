// Dedicated MCP stdio peer. No project argument, database driver or file tool.
import {connect} from 'node:net'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {exit} from 'node:process'
const path=process.env.BP_PRIVATE_PIPE,token=process.env.BP_PRIVATE_GRANT
delete process.env.BP_PRIVATE_PIPE
delete process.env.BP_PRIVATE_GRANT
if(!path||!/^[a-f0-9]{64}$/.test(token||''))exit(1)
const socket=connect(path)
socket.on('error',()=>exit(1))
socket.on('close',()=>exit(0))
await once(socket,'connect')
const lines=createInterface({input:socket,crlfDelay:Infinity})[Symbol.asyncIterator]()
async function request(msg){
  socket.write(JSON.stringify(msg)+'\n')
  const {done,value}=await lines.next()
  if(done)exit(0)
  return JSON.parse(value)
}
const {tools}=await request({token})
let ready=false,initialized=false,listed=false
const send=o=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\n')
const error=(id,code)=>send({id,error:{code,message:'Unsupported or invalid request'}})
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
async function respond(line){
  if(line.length>8192)return error(null,-32600)
  let message
  try{message=JSON.parse(line)}catch{return error(null,-32700)}
  const {jsonrpc,id,method,params}=message||{}
  if(jsonrpc!=='2.0'||typeof method!=='string')return error(null,-32600)
  if(id===undefined){
    if(method==='notifications/initialized'&&initialized)ready=true
    return
  }
  if(!Number.isSafeInteger(id)&&!(typeof id==='string'&&id.length<=96))return error(null,-32600)
  const result=r=>send({id,result:r})
  if(method==='ping')return result({})
  if(method==='initialize'&&!initialized){
    initialized=true
    return result({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
      capabilities:{tools:{listChanged:false}},serverInfo:{name:'boardpilot-read',version:'1.0.0'}})
  }
  if(!ready)return error(id,-32600)
  if(method==='tools/list'){
    if(!(await request({inventory:true})).ready)return error(id,-32603)
    listed=true
    return result({tools})
  }
  if(method!=='tools/call'||!listed)return error(id,-32601)
  if(!params||!tools.some(t=>t.name===params.name)||Object.keys(params).some(k=>!['name','arguments','_meta'].includes(k)))return error(id,-32602)
  const out=await request({id,name:params.name,arguments:params.arguments??{}})
  result({content:[{type:'text',text:JSON.stringify(out)}],structuredContent:out,isError:out.status!=='ok'})
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity})
process.stdout.on('error',()=>exit(0))
for await(const line of input)await respond(line)
socket.end()
