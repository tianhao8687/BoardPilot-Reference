// Never invokes a model or accepts account credentials. Official binary is
// optional, deliberately pinned, launched only in an isolated temporary root.
import {strict as assert} from 'node:assert'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {probeCompatibility,checkInstallation,reasons} from '../../server/agents/claude-profile.mjs'
import {Handshake,controlOnly} from '../../server/agents/claude-compat.mjs'
import {ClaudeStream} from '../../server/agents/claude-stream.mjs'

const session=randomUUID(),request=randomUUID()
const cfg={workspace:'isolated',session,version:'2.1.353',model:'claude-sonnet-4-6',tools:[]}
const ready={type:'system',subtype:'init',session_id:session,cwd:cfg.workspace,model:cfg.model,
  claude_code_version:cfg.version,apiKeySource:'ANTHROPIC_API_KEY',permissionMode:'dontAsk',tools:[],
  plugins:[],skills:[],mcp_servers:[]}
const response=(data={},id=request)=>({type:'control_response',response:{request_id:id,
  subtype:'success',response:{agents:[],commands:[],...data}}})
const noise={type:'system',subtype:'ui_invalidate',session_id:session,event:'change',uuid:randomUUID()}
export let checks=0
function trial(expected,...events){
 const h=new Handshake(cfg,request)
 let result
 try{for(const event of events)h.accept(event);result=h.finish()}catch(e){result=h.finish(e)}
 assert.equal(result.status,expected)
 checks++
}
trial('compatible',noise,response(),ready)
trial('manifest')
trial('manifest',response())
trial('protocol',ready)
trial('protocol',response({},randomUUID()))
trial('protocol',{...noise,session_id:randomUUID()})
trial('protocol',{...noise,tools:['Bash']})
trial('protocol',response(),{...noise,subtype:'another_frame'})
trial('restrictions',response({agents:['unverified']}))
trial('restrictions',response({tools:['Edit']}))
trial('restrictions',response({current_permission_mode:'default'}))
for(const delta of [{session_id:randomUUID()},{tools:['Bash']},{model:'another'},{plugins:['test']},
  {apiKeySource:'none'},{permissionMode:'default'},{claude_code_version:'2.1.352'}]){
 trial('restrictions',response(),{...ready,...delta})
}
const notes=[]
const stream=new ClaudeStream(cfg,name=>notes.push(name))
stream.accept(noise)
assert.deepEqual(notes,[])
assert.throws(()=>stream.accept({...noise,uuid:randomUUID(),subtype:'different'}))
// A live local child receives exactly initialize and then remains silent.
// The parent must close it at the deadline without sending a second frame.
const begin=performance.now()
const silent=await controlOnly(process.execPath,{args:['-e',`
  let count=0
  require('node:readline').createInterface({input:process.stdin}).on('line',raw=>{
    const m=JSON.parse(raw)
    if(++count!==1||m.type!=='control_request'||m.request.subtype!=='initialize')process.exit(2)
  })`],options:{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe'],env:{SystemRoot:process.env.SystemRoot}}},cfg)
assert(silent.status==='manifest'&&!silent.control&&!silent.init&&performance.now()-begin>=5400)
checks++
console.log('22-06 · 离线回放通过 · 缺帧、延期无清单、新事件、额外工具、账号来源、身份与隔离约束')
export let observed=null
if(process.env.BP_PROBE_CLI){
 const options={BOARDPILOT_CLAUDE:'preview',BOARDPILOT_CLAUDE_VERSION:cfg.version,
   BOARDPILOT_CLAUDE_CLI:resolve(process.env.BP_PROBE_CLI),
   BOARDPILOT_CLAUDE_SHA256:'133e0a0bcd1da2ce0184474e050d8976e76b8697e499b46b537adb4af905c9db',
   BOARDPILOT_CLAUDE_MODEL:cfg.model,BOARDPILOT_CLAUDE_LIMIT_USD:'0.01'}
 const proof=observed=await probeCompatibility(options)
 console.log('22-06 · 官方程序 · 仅控制帧',JSON.stringify({version:cfg.version,...proof,reason:reasons[proof.status]}))
 assert.equal(proof.status,'restrictions')
 assert.ok(proof.control&&!proof.init&&proof.notices>0&&proof.commands>0&&proof.agents>0)
 assert.equal((await checkInstallation(options)).status,'account')
 assert.equal((await probeCompatibility({...options,BOARDPILOT_CLAUDE_SHA256:'0'.repeat(64)})).status,'version')
}else console.log('22-06 · 未提供固定指纹的官方程序，本次只验证回放')
