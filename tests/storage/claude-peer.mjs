// Test protocol peer, not a language model. All traffic stays on loopback.
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
const env=process.env
assert(env.BOARDPILOT_OFFLINE==='1'&&process.send&&env.CLAUDE_CONFIG_DIR&&!env.ANTHROPIC_API_KEY&&!env.BP_PRIVATE_GRANT)
const args=process.argv.slice(2)
const arg=k=>args[args.indexOf(k)+1]
const mode=env.BP_SCENARIO
assert(args.includes('--tools')&&arg('--tools')===''&&arg('--setting-sources')===''&&arg('--permission-mode')==='dontAsk')
assert(args.includes('--bare')&&args.includes('--strict-mcp-config')&&!args.includes('--dangerously-skip-permissions'))
const session=args.includes('--resume')?arg('--resume'):arg('--session-id')
const resume=args.includes('--resume'),model=arg('--model')
const settings=JSON.parse(arg('--mcp-config')).mcpServers
const config=settings.boardpilot
const emit=x=>process.stdout.write(JSON.stringify(x)+'\n')
const frame=value=>({session_id:session,uuid:randomUUID(),...value})
const send=x=>emit(frame(x))
const note=data=>process.send(data)
const respond=r=>emit({type:'control_response',response:{subtype:'success',request_id:r.request_id,response:{commands:[],agents:[]}}})
const key=env.BP_CLAUDE_BOARD
let rpcId=0
async function post(packet,auth=key){
  assert(config&&/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(config.url))
  return fetch(config.url,{method:'POST',headers:{Authorization:'Bearer '+auth,'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',...packet}),redirect:'error'})
}
async function rpc(method,params={}){
 const resp=await post({id:++rpcId,method,params})
 assert.equal(resp.status,200)
 return (await resp.json()).result
}
async function init(){
 let tools=[]
 if(config){
   assert.equal(config.type,'http')
   assert.equal(config.headers.Authorization,'Bearer ${BP_CLAUDE_BOARD}')
   assert.equal(args.includes('--no-session-persistence'),true)
   assert(!args.join().includes(key))
   const wrong=await post({id:90,method:'tools/list'},randomUUID())
   assert.equal(wrong.status,403)
   await rpc('initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'simulated',version:'offline'},capabilities:{}})
   const ready=await post({method:'notifications/initialized'})
   assert.equal(ready.status,202)
   tools=(await rpc('tools/list')).tools.map(t=>'mcp__boardpilot__'+t.name)
   assert.deepEqual(tools,arg('--allowedTools').split(','))
   const early=await post({id:95,method:'tools/call',params:{name:'find_objects',arguments:{}}})
   assert.equal(early.status,403)
   note({kind:'isolated',wrong:wrong.status,early:early.status,tools})
 }else assert(!key&&!Object.keys(settings).length)
 if(mode==='unknown-frame')return send({type:'system',subtype:'unrecognized_future_ability'})
 if(mode==='bad-list')tools.push('Read')
 if(mode==='missing-list')tools=undefined
 send({type:'system',subtype:'init',cwd:process.cwd(),claude_code_version:'replay',model,tools,
   plugins:mode==='plugin'?['unexpected']:[],skills:[],agents:[],apiKeySource:'ANTHROPIC_API_KEY',permissionMode:'dontAsk',
   mcp_servers:config?[{name:'boardpilot',status:'connected'}]:[]})
}
function assistant(content,id=randomUUID()){
 return frame({type:'assistant',message:{role:'assistant',model,id,content}})
}
async function tool(name,params){
 const id=randomUUID()
 emit(assistant([{type:'tool_use',id,name:'mcp__boardpilot__'+name,input:params}]))
 const result=await rpc('tools/call',{name,arguments:params})
 send({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:result.content,is_error:result.isError}]}})
 note({kind:'tool',name,output:result.structuredContent})
 return result.structuredContent
}
const dir=join(env.CLAUDE_CONFIG_DIR,'projects','replay'),transcript=join(dir,session+'.jsonl')
let input
async function finish(text='模拟协议回执'){
 const id=randomUUID()
 const start=frame({type:'stream_event',event:{type:'message_start',message:{id}}})
 emit(start)
 const split=frame({type:'stream_event',event:{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'核对'}}})
 const buf=Buffer.from(JSON.stringify(split)+'\n')
 const mid=buf.indexOf(Buffer.from('核对'))+1
 process.stdout.write(buf.subarray(0,mid))
 await delay(6)
 process.stdout.write(buf.subarray(mid))
 emit(split)
 const answer=assistant([{type:'text',text}],id)
 emit(answer);emit(answer)
 if(!config){
   mkdirSync(dir,{recursive:true})
   writeFileSync(transcript,JSON.stringify({session,text})+'\n')
 }
 if(mode==='partial-exit')return process.exit(0)
 const end=frame({type:'result',subtype:'success',result:text,is_error:false,usage:{input_tokens:12,output_tokens:5},
   total_cost_usd:mode==='missing-cost'?undefined:0.013})
 if(mode==='wrong-id')end.session_id=randomUUID()
 if(mode==='wrong-text')end.result='不同返回'
 emit(end);emit(end)
}
async function query(r){
 assert.equal(r.session_id,session)
 assert(!resume||existsSync(transcript))
 input=r.message.content
 note({kind:'input',input,session,resume,model,empty:arg('--tools')==='',limit:Number(arg('--max-budget-usd'))})
 if(mode==='route'){
   const {objects}=await tool('find_objects',{})
   const {handle,fields}=objects[0]
   const relation=fields==='routeConfig'?'definition':'path'
   const other=await new Promise(resolve=>process.once('message',m=>resolve(m.other)))
   await tool('inspect_related',{handle:other,relation})
   await tool('inspect_related',{handle,relation:relation==='path'?'definition':'path'})
   await tool('inspect_related',{handle,relation})
   return finish()
 }
 if(mode==='split'){
   const {objects}=await tool('find_objects',{})
   const handle=objects[0].handle
   const other=await new Promise(resolve=>process.once('message',m=>resolve(m.other)))
   await tool('inspect_pin',{handle:other})
   await tool('inspect_pin',{handle,mode:'both'})
   await tool('inspect_pin',{handle})
   return finish()
 }
 if(mode==='disconnect')return process.exit(1)
 if(mode==='empty')return process.exit(0)
 if(mode==='budget')return send({type:'result',subtype:'error_max_budget_usd',is_error:true,total_cost_usd:0.21})
 if(mode==='error')return send({type:'result',subtype:'error_during_execution',is_error:true})
 if(mode==='hold'||mode==='known-stop'||mode==='unknown-stop'||mode==='budget-hold')return
 if(config){
   for(const name of ['Bash','Read','other']){
     const x=await post({method:'tools/call',id:++rpcId,params:{name,arguments:{}}})
     note({kind:'denied',name,code:x.status})
   }
   const all=await tool('find_objects',{})
   if(all.objects?.length){
     const handle=all.objects[0].handle
     if(mode==='material')await tool('estimate_material',{handle,boardCount:480,unit:'boards',loss:0})
     else{
       await tool('inspect_pin',{handle,number:42})
       await tool('inspect_pin',{handle:'wrong'})
       await tool('inspect_pin',{handle})
       const prior=await post({id:rpcId,method:'tools/call',params:{name:'inspect_pin',arguments:{handle:'expired'}}})
       note({kind:'denied',name:'changed-id',code:prior.status})
     }
   }
 }
 return finish()
}
process.on('message',x=>{
 if(x.fail)return send({type:'result',subtype:'error_during_execution',is_error:true})
 if(x.answer)void finish(x.answer);if(x.budget)send({type:'result',subtype:'error_max_budget_usd',is_error:true,total_cost_usd:0.205})})
const prompts=createInterface({input:process.stdin,crlfDelay:Infinity})
for await(const line of prompts){
 const r=JSON.parse(line)
 if(r.type==='control_request'&&r.request.subtype==='initialize'){respond(r);await init()}
 else if(r.type==='control_request'&&r.request.subtype==='interrupt'){
   respond(r)
   if(mode==='known-stop')send({type:'result',subtype:'error_interrupted',is_error:true})
   if(mode==='unknown-stop')process.exit(0)
 }else if(r.type==='user')await query(r)
}
process.disconnect()
