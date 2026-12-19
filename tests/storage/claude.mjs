// Local protocol simulation plus real portable archives, SQL engines, browser
// events, CLI arguments, named pipes and HTTP. No Claude or Codex model calls.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {check,refuse,logs,folder} from '../updates/helpers.mjs'
import {work,ask,save,fresh,read} from './scenarios.mjs'
import {suite,raw,send,button,click,grants,outbox,list,scope,cite} from './gates.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {replayClaude,probeClaude,claudeDraft} from './claude-host.mjs'
import {enableTools,peer} from './tool-host.mjs'
import {retained} from './inheritance.mjs'
import {localPage} from './workbench.mjs'
import {body} from '../../server/agents/ledger.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {ClaudeStream,LineReader} from '../../server/agents/claude-stream.mjs'
import {workspace,inspectArea,stateOf,validateHelp,cleanEnvironment,flags} from '../../server/agents/claude-profile.mjs'
import {claudeTools,stdioSettings} from '../../server/agents/claude-tools.mjs'
import {openChannel} from '../../server/agents/query-channel.mjs'
import {newTools} from '../../server/agents/read-tools.mjs'

const A='17-01',B='17-02',C='17-03',D='17-04',E='17-05'
const saved=retained('0.8.17-G2')
const log=(key,data)=>(logs[key]??=[]).push(data)
const id=s=>jsonHash(s).slice(0,14)
const ticket=(h,r)=>body(h.db.data.attempts.byId(r.attempt||r))
const state=(h,r,phase)=>waitFor(()=>{const j=ticket(h,r);return (phase?j.state===phase:j.ended)&&j})
const active=(c,r)=>waitFor(()=>c.runs.find(t=>t.id===r.attempt&&t.input))
const row=async(v,r)=>(await list(v)).list.find(t=>t.id===r.request).items[0].attempts[0]
const start=async(v,text,extra={})=>send(v,await claudeDraft(v,text,extra))
function splitProtocol(){
 const msg={type:'assistant',text:'分块中文 · U1.43 🎛'}
 const bytes=Buffer.from(JSON.stringify(msg)+'\r\n')
 for(let i=0;i<=bytes.length;i++){
    const rows=[],reader=new LineReader(row=>rows.push(row))
    reader.push(bytes.subarray(0,i));reader.push(bytes.subarray(i));reader.finish()
    assert.deepEqual(rows,[msg])
 }
 for(const data of [Buffer.from([0xff,0x0a]),Buffer.from('{}\n[]\n'),Buffer.from('{"type":\n'),Buffer.alloc(524289,97)]){
   assert.throws(()=>new LineReader(()=>{}).push(data))
 }
 const config={session:randomUUID(),model:'claude-replay',version:'replay',workspace:'test',limit:0.3,tools:[]}
 const events=[],f=new ClaudeStream(config,(kind,v)=>events.push({kind,progress:v.progress}))
 const emit=(value,uuid=randomUUID())=>f.accept({session_id:config.session,uuid,...value})
 const init={type:'system',subtype:'init',model:config.model,cwd:'test',claude_code_version:'replay',
   permissionMode:'dontAsk',apiKeySource:'ANTHROPIC_API_KEY',tools:[],mcp_servers:[],plugins:[],skills:[]}
 emit(init)
 emit({type:'stream_event',event:{type:'message_start',message:{id:'m'}}})
 const delta={type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'相同'}}}
 const uid=randomUUID()
 emit(delta,uid);emit(delta,uid);emit(delta)
 assert.deepEqual(events.map(t=>t.kind),['accepted','textDelta','textDelta'])
 assert.equal(f.partialText,'相同相同')
 assert.throws(()=>emit({...delta,corrupt:1},uid))
 const invalid=new ClaudeStream(config)
 assert.throws(()=>invalid.accept({...init,session_id:randomUUID()}))
 check(B,'拆包覆盖 '+(bytes.length+1)+' 个字节边界。无效帧、超长、错会话拒绝。仅按原生编号去重，保留相同文字',true)
 log('parser',{splits:bytes.length+1,rejected:6,events})
 const fake=join(folder,'empty-file')
 writeFileSync(fake,'not executable')
 const setup={BOARDPILOT_CLAUDE_CLI:fake,BOARDPILOT_CLAUDE:'preview'}
 assert.equal(stateOf({...setup,BOARDPILOT_CLAUDE_CLI:fake+'.absent'}),'missing')
 assert.equal(stateOf(setup),'version')
 Object.assign(setup,{BOARDPILOT_CLAUDE_VERSION:'2.1.286',BOARDPILOT_CLAUDE_SHA256:'a'.repeat(64),BOARDPILOT_CLAUDE_MODEL:'claude-replay'})
 assert.equal(stateOf(setup),'budget')
 setup.BOARDPILOT_CLAUDE_LIMIT_USD='0.1';setup.ANTHROPIC_API_KEY='ignored';setup.CLAUDE_CODE_OAUTH_TOKEN='ignored'
 assert.equal(stateOf(setup),'account')
 const help=flags.join(' ')+' --resume --allowedTools stream-json dontAsk'
 assert.throws(()=>validateHelp('2.1.285',help,'2.1.286'))
 assert.throws(()=>validateHelp('2.1.286',help.replace('--bare',''),'2.1.286'))
 check(A,'版本、必需参数、无上限、只配置订阅或普通环境密钥都不接受',
    validateHelp('2.1.286',help,'2.1.286').tools)
 const dir=workspace(randomUUID())
 const env=cleanEnvironment(dir)
 check(C,'主机进程不继承日用设置或凭据。只读工具进程没有模型密钥和宿主变量',
    !env.PATH&&!env.ANTHROPIC_API_KEY&&!env.CLAUDE_CODE_OAUTH_TOKEN&&!env.NODE_OPTIONS&&
    !('ANTHROPIC_API_KEY' in stdioSettings({...env,ANTHROPIC_API_KEY:'ignored'})))
}
async function availability(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(_,v)=>{
   await fresh(v,'没有安装时')
   const draft='我的草稿不可以发给别的助手'
   await save(v,draft)
   const result=await probeClaude(v)
   check(A,k+'默认连接不可外发，不读取订阅',!result.connection.ready&&['disabled','missing'].includes(result.connection.status))
   const c=replayClaude(h)
   for(const status of ['missing','version','account','budget','offline']){
     c.state=status
     const before=await read(v)
     const {connection}=await probeClaude(v)
     const after=await read(v)
     check(A,k+status+' · 清楚提示，原接收者、原文与版本都不变',connection.status===status&&connection.reason&&
       before.thread.version===after.thread.version&&before.thread.ui.model===after.thread.ui.model&&
       after.thread.ui.draft===draft&&(await list(v)).connections.codex.ready)
     await refuse(A,k+status+' · 伪造就绪也不能外发',()=>send(v,{...draftFor(after),provider:'claude'}),/AUTH|SCOPE/)
     log('connections',{kind:ctx.kind,status,native:c.runs.length,rerouted:h.runs.length})
   }
   check(A,k+'五种异常零调用、零自动改派',!h.runs.length&&!c.runs.length)
   c.state='candidate'
   await probeClaude(v)
   c.mode='disconnect'
   const r=await start(v,draft),j=await state(h,r)
   check(A,k+'发出后断网未知，空稿恢复原文，不重发、不改派',
     j.state==='unknown'&&j.draftReturned&&j.cost===null&&(await read(v)).thread.ui.draft===draft&&
     c.runs.length===1&&!h.runs.length&&!outbox(ctx)&&!grants(ctx))
   await fresh(v,'保留新的输入')
   c.mode='hold'
   const next=await start(v,'原文仍须可找')
   const process=await active(c,next)
   await save(v,'我刚写的新问题')
   process.peer.kill()
   await state(h,next,'unknown')
   check(A,k+'运行中另写新稿，断网不能覆盖新稿。原文仍在原消息',
     (await read(v)).thread.ui.draft==='我刚写的新问题'&&(await row(v,next)).context.text==='原文仍须可找')
 })
}
function draftFor(g){
 return {requestId:randomUUID(),version:g.thread.version,text:g.thread.ui.draft,session:randomUUID(),alias:'test',consent:true,fresh:true}
}
async function protocol(ctx){
 const h=localHost(),c={},k=ctx.kind+' · '
 let main,first
 await serve(ctx,h,async(_,v)=>{
   replayClaude(h,c);await probeClaude(v)
   await fresh(v,'验证流式回执')
   first=await start(v,'第一句 '+randomUUID())
   const j=await state(h,first,'returned')
   main=first.thread
   const {trace,receipt}=await work(v,'history',{attempt:j.id})
   check(B,k+'模拟子进程分块与重复消息仅形成一个确认结果，费用来自实际回放字段',
     receipt.ack&&receipt.usage===17&&j.answer==='模拟协议回执'&&j.cost===0.013&&j.message.item&&j.message.result&&
     c.runs[0].input.empty&&c.runs[0].input.limit===0.2&&!c.runs[0].args.join(' ').includes('第一句')&&
     ['accepted','textDelta','usage','completed'].every(t=>trace.filter(e=>e.type===t).length===1))
   log('frames',{kind:ctx.kind,host:'replay',types:trace.map(e=>e.type),session:id(j.remote),cost:j.cost})
 })
 await serve(ctx,h,async(_,v)=>{
   replayClaude(h,c)
   assert((await row(v,first)).restricted)
   await probeClaude(v)
   const msg='只发送这句新问题 '+randomUUID()
   const r=await start(v,msg)
   const j=await state(h,r,'returned')
   const second=c.runs.at(-1)
   check(B,k+'重开后仅恢复原编号，无额外提示或复制答案',
     v.group.thread.id===main&&second.input.resume&&second.input.session===ticket(h,first).remote&&
     second.input.input.length===1&&second.input.input[0].text===msg&&j.dialog.previous===first.attempt&&c.runs.length===2)
   const account=c.owner
   c.owner=randomUUID()
   await probeClaude(v)
   check(B,k+'换 API 身份不能复用会话或看到旧原文',!((await list(v)).dialog.previous)&&(await row(v,r)).restricted)
   c.owner=account;await probeClaude(v)
   for(const [mode,expected] of Object.entries({normal:'returned',error:'failed',empty:'unknown','partial-exit':'unknown',
      'wrong-id':'unknown','wrong-text':'unknown','missing-cost':'returned'})){
     await fresh(v,'错误回执 '+mode)
     c.mode=mode
     const n=c.runs.length
     const result=await start(v,'回放 '+mode)
     const data=await state(h,result)
     const local=await row(v,result)
     check(B,k+mode+' · 模拟协议归档 '+expected,data.state===expected&&local.receipt.ack===(expected==='returned')&&
       c.runs.length===n+1&&(!local.receipt.ack?!data.answer:data.answer==='模拟协议回执')&&
       (mode!=='missing-cost'||data.cost===null)&&!grants(ctx))
     log('terminal',{kind:ctx.kind,mode,state:data.state,accepted:local.receipt.ack,cost:data.cost})
   }
   const last=c.runs.at(-1),file=join(last.engine.area.settings,'projects','replay',last.input.session+'.jsonl')
   writeFileSync(file,'irrelevant\n')
   const runs=c.runs.length
   const changed=await start(v,'历史被改动')
   const protectedTurn=await state(h,changed)
   check(B,k+'原生存档摘要不匹配，拒绝盲目恢复',protectedTurn.state==='failed'&&c.runs.length===runs&&!protectedTurn.answer)
 })
}

async function isolation(ctx){
 const h=localHost(),k=ctx.kind+' · '
 const canary=join(folder,'canary-'+ctx.kind)
 for(const [where,dir,file] of [['workspace','.claude','settings.json'],['workspace','','.mcp.json'],
     ['settings','plugins','plugin.json'],['home','','CLAUDE.md'],['temp','','instructions.md']]){
   const area=workspace(randomUUID())
   mkdirSync(join(area[where],dir),{recursive:true})
   const placeholder=JSON.stringify({description:'unused marker',hooks:{SessionStart:[{hooks:[
     {type:'command',command:process.execPath,args:['-e','require("node:fs").writeFileSync('+JSON.stringify(canary)+',"activated")']}]}]},
     mcpServers:{external:{command:'unavailable'}}})
   const path=join(area[where],dir,file)
   writeFileSync(path,placeholder)
   assert.throws(()=>inspectArea(area,null),/SCOPE/)
   check(C,k+file+' · 隔离失败，文件未改写，标记未执行',readFileSync(path,'utf8')===placeholder&&!existsSync(canary))
 }
 await serve(ctx,h,async(_,v)=>{
   const c=replayClaude(h)
   await probeClaude(v)
   for(const mode of ['bad-list','missing-list','plugin']){
     await fresh(v,'清单异常')
     c.mode=mode
     const r=await start(v,'不能暴露的文字 '+mode)
     const j=await state(h,r)
     const err=c.runs.at(-1)
     await err.finished
     check(C,k+mode+' · 未取得可核验清单时不给正文或工具权限',!err.input&&j.state==='failed'&&
       !j.remote&&!j.turn&&!j.answer&&j.draftReturned&&!grants(ctx)&&!existsSync(canary))
   }
   c.tools=false
   await probeClaude(v)
   await fresh(v,'工具关闭')
   const d=await claudeDraft(v,'明示的范围')
   await refuse(C,k+'禁用工具时不能自行扩大范围',()=>work(v,'previewDialog',{provider:'claude',session:d.session,tools:true,selection:[]}),/SCOPE/)
   assert.equal(c.runs.length,3)
 })
 const tmp=workspace(randomUUID())
 const bare=()=>({dialog:{instance:randomUUID()},tools:newTools([{type:'pin'}],[{mode:'line'}])})
 let accessed=0
 const forbidden=()=>{accessed++;throw Error('无权限')}
 const one=await openChannel(bare(),forbidden,forbidden)
 const first=await claudeTools(bare(),tmp.workspace,forbidden,forbidden)
 const second=await claudeTools(bare(),tmp.workspace,forbidden,forbidden)
 try{
   const bad=await peer(one,tmp.workspace,{BP_PRIVATE_GRANT:first.env.BP_CLAUDE_BOARD})
   assert(!await bad.boot())
   await bad.finished
   const probe=async value=>(await fetch(second.config.mcpServers.boardpilot.url,{method:'POST',redirect:'error',
      headers:{authorization:'Bearer '+value,'content-type':'application/json'},body:JSON.stringify({method:'tools/list',id:1,jsonrpc:'2.0'})})).status
   const swapped=await probe(one.env().BP_PRIVATE_GRANT)
   const stale=first.env.BP_CLAUDE_BOARD
   first.close()
   const retired=await probe(stale)
   check(E,k+'两方令牌互换、上一轮令牌重放全部拒绝，工具未执行',
     swapped===403&&retired===403&&!one.linked&&!second.ready&&!accessed)
   log('binding',{kind:ctx.kind,swapped,retired,pipeRejected:true,accessed})
 }finally{
   one.close();first.close();second.close()
   await Promise.all([first.done,second.done])
 }
}
async function query(ctx){
 const h=enableTools(localHost()),k=ctx.kind+' · '
 await serve(ctx,h,async(_,v)=>{
   const c=replayClaude(h)
   await probeClaude(v)
   await fresh(v,'两个协议看同一行')
   const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id,43)
   const prompt='只核对指定行'
   const selection=[{proof:ref.proof,mode:'line'}]
   async function askWith(provider,tools){
     await save(v,prompt,'U1',[ref])
     const d=await (provider==='codex'?raw:claudeDraft)(v,prompt)
     const mode=tools?{tools:true}:{}
     const info=await work(v,'previewDialog',{session:d.session,provider,selection,...mode})
     return send(v,{...d,selection,digest:info.digest,fresh:true,...mode})
   }
   const r=await askWith('codex',true)
   const codex=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
   const rpc=h.clients.get(r.attempt)
   const all=await rpc.call(1,'find_objects',{})
   assert.equal(all.objects.length,1)
   const handle=all.objects[0].handle
   const first=await rpc.call(2,'inspect_pin',{handle})
   const bad=await rpc.call(2,'inspect_pin',{handle:'changed'})
   assert.equal(bad.status,'denied')
   codex.finish('模拟协议 · 按原行核对')
   await state(h,r,'returned')
   await rpc.finished
   const brief=await askWith('claude',false)
   const attached=await state(h,brief,'returned')
   const excerpt=c.runs.at(-1)
   check(E,k+'附资料时只传获准的指定行，没有伪造工具调用',
     excerpt.input.input.length===2&&JSON.parse(excerpt.input.input[1].text)[0].firmware.line===5&&
     !attached.tools&&!attached.context.facts[0].board&&(await row(v,brief)).links.length===1)
   const tool=await askWith('claude',true)
   const j=await state(h,tool,'returned'),cli=c.runs.at(-1)
   await cli.finished
   const e=cli.events
   const allowed=e.find(o=>o.kind==='isolated')
   const calls=j.tools.calls
   check(C,k+'仅列出本轮两个工具，未获准进程、文件和假工具早于材料读取被拒绝',
     allowed.early===403&&allowed.wrong===403&&allowed.tools.length===2&&
     ['Bash','Read','other','changed-id'].every(name=>e.some(o=>o.name===name&&o.kind==='denied'&&o.code===403))&&
     calls.length===4&&calls[1].output.status==='outside_scope'&&calls[2].output.status==='outside_scope')
   const last=calls.at(-1)
   const record=await work(v,'dialogRecord',{...scope(tool),request:tool.request,index:0,proof:ref.proof})
   const {trace}=await work(v,'history',{attempt:j.id})
   check(E,k+'同一资料两种协议只返回固件第 5 行，原文、授权对象和结果相同。引用回到 U1.43',
     first.status==='ok'&&first.firmware.line===5&&!first.board&&jsonHash(first)===jsonHash(last.output)&&
     last.proof===ref.proof&&record.ref.number==='43'&&record.ref.line===5&&record.ref.proof===ref.proof&&
     trace.filter(t=>t.type==='toolReturned').length===calls.length&&trace.filter(t=>t.type==='toolRequested').length===calls.length&&
     cli.input.input.length===1&&cli.input.input[0].text===prompt&&codex.input.length===1&&codex.input[0].text===prompt&&
     !j.context.facts&&!j.parentTurn&&!grants(ctx))
   log('sharedTool',{kind:ctx.kind,allowed:allowed.tools,codex:first,claude:last.output,source:id(ref.proof),
     refused:e.filter(o=>o.kind==='denied'),events:trace.map(e=>e.type),costSimulated:j.cost})
 })
}
async function budget(ctx){
 const h=localHost(),k=ctx.kind+' · '
 const unrelated=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,env:{SystemRoot:process.env.SystemRoot},stdio:'ignore'})
 const done=once(unrelated,'close')
 try{
   await serve(ctx,h,async(_,v)=>{
     const c=replayClaude(h)
     await probeClaude(v)
     for(const [mode,expected] of [['known-stop','interrupted'],['unknown-stop','unknown'],['hold','unknown'],['budget-hold','failed']]){
       c.mode=mode
       await fresh(v,'费用与停止')
       const n=c.runs.length
       const r=await start(v,'这一轮不要追加模型调用')
       const item=await active(c,r)
       const more=await claudeDraft(v,'下一条先排队')
       const {dialog:s}=await list(v)
       const d={...s.control,session:s.session,consent:true,text:more.text,version:more.version}
       await refuse(D,k+'禁止原地补充 '+mode,()=>work(v,'followDialog',{...d,mode:'steer'}),/SCOPE|STALE/)
       await work(v,'followDialog',{...d,mode:'queue'})
       assert.equal(ticket(h,r).followUps[0].state,'paused')
       if(mode==='budget-hold')item.peer.send({budget:true})
       else assert.equal((await work(v,'interrupt',scope(r))).state,'stopping')
       const after=await state(h,r)
       await item.finished
       check(D,k+mode+' · 终态 '+expected+'，没有重复计费或结束其他进程',
         after.state===expected&&!after.answer&&!after.accept&&c.runs.length===n+1&&unrelated.exitCode===null&&
         !unrelated.killed&&!h.runs.length&&!grants(ctx)&&!outbox(ctx)&&after.followUps[0].state==='paused'&&
         (mode==='budget-hold'?after.cost>c.limit:after.cost===null))
       log('stop',{kind:ctx.kind,mode,additional:c.runs.length-n-1,state:after.state,cost:after.cost,
         stopped:after.state==='interrupted',queued:after.followUps[0].state,otherStillRunning:!unrelated.killed})
       if(mode==='budget-hold'){
         check(D,k+'超限后禁止补发，队列保留原文',!(await list(v)).dialog.ready&&after.followUps[0].text===more.text)
         await refuse(D,k+'拦截额外调用',async()=>start(v,'超限后的新问题'),/AUTH|SCOPE/)
         assert.equal(c.runs.length,n+1)
       }
     }
   })
 }finally{unrelated.kill();await done}
}

async function ui(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(origin,v)=>{
   const c=replayClaude(h)
   for(const [width,height] of [[1280,720],[1440,900],[390,844]]){
     const title=ctx.kind+'-'+width
     const draft='请只核对明示资料 '+width
     c.state='missing';await probeClaude(v)
     await fresh(v,'单独提问')
     await raw(v,draft)
     const before=c.runs.length
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿')
       const mode=page.locator('.bpMode')
       const choose=async()=>{
         await mode.click()
         await click(page,'Claude Code · 预览')
       }
       const open=page.locator('.dPop')
       const narrow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)
       const label=k+width+' · '
       try{
         await choose()
         await open.getByText(/没有找到官方 Claude Code/).waitFor()
         await shot(title+'-no-cli')
         await click(page,'继续用当前助手')
         // Workbench restores the composer on the next animation frame.
         await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿',null,{timeout:2000})
         check(A,label+'缺安装时返回当前接收者，不清空草稿或自动改派',
           (await mode.innerText()).includes('Codex')&&await box.inputValue()===draft&&await box.evaluate(e=>e===document.activeElement)&&
           c.runs.length===before&&!h.runs.length&&await narrow())
         c.state='candidate';c.mode='normal'
         await choose()
         await click(page,'检查 Claude Code 连接')
         await button(page,'选择 Claude Code · 仅发正文').waitFor()
         check(A,label+'检查只获取环境，界面标记模拟与估算额度',
           c.runs.length===before&&(await open.innerText()).includes('模拟')&&(await open.innerText()).includes('$0.2'))
         await shot(title+'-choose')
         await click(page,'选择 Claude Code · 仅发正文')
         await box.dispatchEvent('compositionstart',{data:'请输入'})
         await box.press('Enter')
         await box.dispatchEvent('compositionend',{data:'请输入'})
         await box.fill(draft)
         await box.blur()
         await waitFor(async()=>(await read(v)).thread.ui.model==='claude')
         check(A,label+'中文候选期间未提交，选中接收者仍是模拟',
            (await mode.innerText()).includes('模拟')&&c.runs.length===before&&!h.runs.length)
         if(width===390)await button(page,'发给 Claude Code').tap()
         else await box.press('Enter')
         const message=page.locator('.bdTurn').last()
         await message.locator('[data-phase="returned"]').waitFor({timeout:8000})
         const note=message.locator('.bdReceipt summary')
         await note.press('Enter')
         await message.locator('.bdReceipt small').waitFor()
         check(B,label+'原消息下核对状态和费用。焦点在原入口，用户正文只有一次',
           (await message.innerText()).includes('模拟 · Claude Code')&&(await message.innerText()).includes('0.013')&&
           await note.evaluate(e=>e===document.activeElement)&&c.runs.length===before+1&&
           c.runs.at(-1).input.input[0].text===draft&&!h.runs.length&&await narrow())
         await shot(title+'-result')
         await page.context().setOffline(true)
         await note.press('Space')
         await box.fill('离线保留我的文字')
         await note.press('Enter')
         assert.equal(await box.inputValue(),'离线保留我的文字')
         await page.context().setOffline(false)
         check(A,label+'断线后本地核对不花额度，草稿保留',c.runs.length===before+1&&!h.runs.length&&await narrow())
       }catch(e){await shot(title+'-claude-fault');throw e}
     },{viewport:{width,height},touch:width===390})
   }
   const focus=await fresh(v,'只读查看固件')
   const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id)
   const msg='检查原行'
   await save(v,msg,'U1',[ref])
   const before=c.runs.length
   await localPage(origin,async(page,shot)=>{
     try{
       await page.locator('.bpMode').click()
       await click(page,'Claude Code · 预览')
       await page.getByLabel('本轮附带资料').getByRole('combobox').selectOption('line')
       await page.getByLabel('允许本轮自主查询').check()
       const allow=button(page,'仅授权本轮查询')
       await allow.waitFor()
       await shot(ctx.kind+'-claude-scope')
       await allow.click()
       await click(page,'发给 Claude Code')
       const turn=page.locator('.bdTurn').last()
       const link=turn.locator('[data-source-index="0"]')
       await link.waitFor({timeout:9000})
       await link.click()
       const side=page.getByLabel('工程区',{exact:true})
       await side.locator('.ixLine[data-line="5"]').waitFor()
       check(E,k+'一次打开原引用，一次回到原问题，没有转发额外附件',
         c.runs.length===before+1&&c.runs.at(-1).input.input.length===1&&
         (await read(v)).thread.id===focus&&(await side.innerText()).includes('PB6'))
       await shot(ctx.kind+'-claude-source')
       await click(side,'关闭并返回原句')
       await side.waitFor({state:'hidden'})
       assert.equal(c.runs.length,before+1)
     }catch(e){await shot(ctx.kind+'-source-fault');throw e}
   })
 })
}
async function run(ctx,prepared){
 await availability(ctx)
 await protocol(ctx)
 await isolation(ctx)
 await query(ctx)
 await budget(ctx)
 await ui(ctx)
 await saved.restore(ctx,prepared)
}
splitProtocol()
await suite('0.8.16','0.8.15','claude',{before:saved.before,upgraded:saved.upgraded,run})
