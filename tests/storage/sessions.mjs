// All providers in this suite replay a protocol locally. Child exits are real.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {workerEnv} from './worker-env.mjs'
import {Worker} from 'node:worker_threads'
import {spawnSync} from 'node:child_process'
import {check,refuse,logs,folder,running,version} from '../updates/helpers.mjs'
import {work,ask,save,fresh,read,records} from './scenarios.mjs'
import {suite,job,raw,send,button,grants,outbox,base,list,select,scope,cite,count} from './gates.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {localPage,current,transition,engineAt} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {inventory,assertPreserved} from '../../server/updates/safety.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {body,storeAttempt} from '../../server/agents/ledger.mjs'
import {primary,attached} from '../../server/agents/sessions.mjs'
import {policy} from '../../server/agents/connection.mjs'

const A='16-01',B='16-02',C='16-03',D='16-04',E='16-05',F='16-06'
const saved=retained(F)
const ticket=(h,r)=>body(h.db.data.attempts.byId(r.attempt||r))
const seen=async(v,r)=>(await list(v)).list.find(x=>x.id===r.request)?.items[0].attempts.find(j=>j.id===r.attempt)
const settled=async(h,r,state='returned')=>waitFor(()=>{const j=ticket(h,r);return j.state===state&&j})
const pending=(h,r)=>waitFor(()=>h.runs.find(x=>x.job.id===r.attempt&&x.engine.turn))
const log=(key,data)=>(logs[key]??=[]).push(data)
const anon=s=>s&&jsonHash(s).slice(0,12)
async function say(h,v,q,options={}){
  const d=await raw(v,q),r=await send(v,{...d,...options})
  const j=await settled(h,r)
  assert.equal(j.answer,'协议回放 · '+q)
  return {r,j,d}
}
async function prime(ctx){
 await ctx.older(async()=>{})
 const h=localHost(),base=ctx.old.dir
 const prev=file=>import(pathToFileURL(join(base,'server',file)))
 const {Work}=await prev('agents/work.mjs')
 const {launchLocal}=await prev('start.mjs')
 const owner=h.identity,working=process.cwd()
 try{
   process.chdir(base)
   const history=await serve(ctx,h,async(_,v)=>{
   h.auto=true
   const line=await fresh(v,'原负责人')
   const one=await say(h,v,'去年的第一轮')
   const two=await say(h,v,'去年的第二轮')
   assert.equal(one.j.remote,two.j.remote)
   const orphan=await fresh(v,'原负责人')
   const lost=await say(h,v,'旧资料缺一项')
   const j=lost.j
   delete j.dialog.profile
   storeAttempt(h.db,j)
   const draft='同名的另一份草稿'
   await save(v,draft)
   const other=randomUUID()
   h.login(other)
   const old=await fresh(v,'原负责人')
   h.auto=false
   const r=await send(v,await raw(v,'旧轮结果不明'))
   const run=await pending(h,r)
   run.c.emit('disconnect')
   await settled(h,r,'unknown')
   check(F,ctx.kind+' · 旧版建立同名对话、两身份、无归属和未知轮，零真实调用',
     h.runs.length===4&&h.external===0&&v.state.runtime.version===ctx.old.version)
   return {owner,other,line,one:one.r,two:two.r,orphan,lost:lost.r,old,unknown:r,draft}
   },folder,{Work,launchLocal})
   process.chdir(working)
   history.backup=await ctx.older(async origin=>(await transition(origin,'backup')).plan.backup)
   return history
 }finally{process.chdir(working)}
}
async function before(v,ctx,history){return {...await saved.before(v,ctx),history}}
async function upgraded(v,ctx,s){
 await saved.upgraded(v,ctx,s)
 const h=s.history
 const n=count(ctx,'bp_session_turns')
 if(ctx.old.version==='0.8.15'){
   check(F,ctx.kind+' · 升级只建有明确依据的槽。旧主线两轮、未知轮及只读记录保留',
     n===4&&count(ctx,'bp_sessions')===2&&count(ctx,'bp_session_turns',"WHERE ownership='ambiguous'")===1&&
     count(ctx,'bp_session_turns','WHERE prior IS NOT NULL')===1)
 }
 check(F,ctx.kind+' · 旧许可失效，结果未知仍未知',!outbox(ctx)&&!grants(ctx)&&job(ctx,h.unknown).state==='unknown')
}
async function oldRows(ctx,{history:x}){
 const h=localHost()
 h.identity=x.owner
 for(let round=1;round<=2;round++){
   await serve(ctx,h,async(_,v)=>{
     const original=v.group.thread.id
     h.login(x.owner)
     await select(v,x.line)
     const a=await seen(v,x.one),b=await seen(v,x.two)
     check(F,ctx.kind+' · 重开 '+round+' · 有父链的旧轮从原处核对',
       a.receipt.origin==='legacy'&&a.receipt.ack&&b.receipt.position===2&&b.receipt.continued&&b.receipt.ack)
     await select(v,x.orphan)
     const old=await seen(v,x.lost)
     check(F,ctx.kind+' · 不可归属旧轮只读可查，绝不续用',old.answer.endsWith('旧资料缺一项')&&old.receipt.archived&&
       !old.controls.inspect&&old.receipt.origin==='ambiguous'&&!(await list(v)).dialog.previous&&v.group.thread.ui.draft===x.draft)
     await select(v,x.old)
     assert((await seen(v,x.unknown)).restricted)
     h.login(x.other)
     const u=await seen(v,x.unknown)
     check(F,ctx.kind+' · 未知轮不转给他人、不自动派发',u.state==='unknown'&&u.receipt.origin==='legacy'&&
       !u.receipt.ack&&!h.runs.length&&!h.db.data.sessions.unlinked().length)
     await select(v,original)
   })
 }
}
async function routes(ctx){
 const h=enableTools(localHost())
 const a=h.identity,b=randomUUID(),k=ctx.kind+' · '
 const cases=[],name='同一标题'
 const side={...primary,lane:'side-one',purpose:'private'}
 const other={...primary,participant:'second'}
 const group={...other,lane:'joint-one',purpose:'joint'}
 let home,away,first,tool,second
 h.auto=true
 const route=(who,to)=>{h.login(who);h.service.routeFor=()=>to}
 async function collect(v,who,to,q){
   route(who,to)
   const {j,r}=await say(h,v,q)
   const binding=h.db.data.sessions.bound(j.id)
   assert.equal(binding.purpose,to.purpose)
   assert.equal(binding.participant,to.participant)
   cases.push({p:v.p.id,t:v.group.thread.id,who,to,r,j,q})
   return j
 }
 await serve(ctx,h,async(origin,v)=>{
   home=v.p
   first=await fresh(v,name)
   const pin=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id)
   const main=await collect(v,a,primary,'甲的主线')
   await collect(v,a,side,'甲的私下消息')
   await collect(v,a,other,'甲的另一参与者')
   await collect(v,a,group,'甲的协作任务')
   await collect(v,b,primary,'乙的主线')
   await collect(v,b,side,'乙的私下消息')
   route(a,primary)
   await save(v,'仅查询这一个焊盘','U1',[pin])
   const d=await raw(v,'仅查询这一个焊盘')
   const selection=[{proof:pin.proof,mode:'both'}]
   const {digest}=await work(v,'previewDialog',{session:d.session,tools:true,selection})
   const r=await send(v,{...d,selection,tools:true,digest,fresh:true})
   const j=await settled(h,r)
   tool=j.remote
   const {dialog}=await list(v)
   check(A,k+'临时工具使用另一原生线程，结束后仍命中原文字轮',
      j.tools&&j.remote!==main.remote&&!j.parentTurn&&(await seen(v,r)).receipt.purpose==='tool'&&
      dialog.previous===main.id&&dialog.resumable&&h.calls.filter(x=>x.id===j.id&&x.method==='thread/resume').length===0)
   await save(v,'','U1',[])
   away=v.state.projects.find(x=>x.name==='便携记录仪')
   await v.act('switch',away.id,away.seq,{})
   const w=await current(origin)
   second=await fresh(w,name)
   await collect(w,a,primary,'第二工程的主线')
   await collect(w,b,side,'第二工程的单独追问')
   assert.notEqual(first,second)
   assert.notEqual(away.id,home.id)
 })
 await serve(ctx,h,async(origin,v)=>{
   const rows=[]
   for(const s of cases.slice().reverse()){
     if(v.p.id!==s.p){
       await v.act('switch',s.p,home.seq,{})
       v=await current(origin)
     }
     await select(v,s.t)
     route(s.who,s.to)
     const before=await list(v)
     assert.equal(before.dialog.previous,s.r.attempt)
     const follow='只沿用本轮 '+randomUUID()
     const {j,r}=await say(h,v,follow)
     const visible=await seen(v,r)
     const resumed=h.runs.find(o=>o.job.id===r.attempt)
     const ok=j.remote===s.j.remote&&j.parentTurn===s.j.turn&&j.dialog.previous===s.j.id&&j.remote!==tool&&
       visible.receipt.position===2&&visible.receipt.ack&&visible.receipt.continued&&j.account===s.who&&
       resumed.input.length===1&&resumed.input[0].text===follow&&h.calls.some(x=>x.id===j.id&&x.method==='thread/resume')
     check(A,k+s.q+' · 重开只送原文，续用正确的原生会话',ok)
     rows.push({project:anon(s.p),thread:anon(s.t),account:anon(s.who),purpose:s.to.purpose,participant:s.to.participant,
       from:anon(s.j.remote),actual:anon(j.remote),position:visible.receipt.position})
   }
   check(A,k+'八条相互隔离的路径及一条临时工具轮，无串话',
     new Set(rows.map(r=>r.from)).size===8&&h.runs.length===17&&h.external===0&&
     (await Promise.all([...h.clients.values()].map(c=>c.finished))).every(([code])=>!code))
   log('sessions',{kind:ctx.kind,rows,tool:anon(tool)})
   const archived=cases[0].r
   await localPage(origin,async(page,shot)=>{
     const box=page.locator('[data-attempt="'+archived.attempt+'"] .bdReceipt')
     await box.locator('summary').click()
     check(A,k+'在消息下展开核对记录，显示轮次与模拟标记，隐藏原生编号',
       /第 1 轮/.test(await box.innerText())&&/模拟/.test(await box.innerText())&&!(await box.innerText()).includes(cases[0].j.remote))
     await shot(ctx.kind+'-session-record')
   })
 })
}

function dispatchers(ctx){
 const barrier=new SharedArrayBuffer(4),engine=engineAt(ctx.profile)
 const one=i=>new Promise((resolve,reject)=>{
   const {env,name}=workerEnv(i)
   const worker=new Worker(pathToFileURL(join(process.cwd(),'tests/storage/claim-session.mjs')),
     {env,workerData:{root:ctx.root,barrier,engine,name},execArgv:[]})
   let result
   worker.once('message',r=>{result=r})
   worker.once('error',reject)
   worker.once('exit',code=>code||!result?reject(Error('独立派发者检查中止')):resolve(result))
 })
 return Promise.all([one(0),one(1)])
}
async function dedupe(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(_,v)=>{
   await fresh(v,'不可重复')
   h.auto=true
   const {j:parent}=await say(h,v,'起始轮')
   h.auto=false
   const w=h.service,pump=w.pump
   w.pump=()=>{}
   const n=count(ctx,'bp_commands')
   const d=await raw(v,'只提交一份')
   const all=await Promise.all(Array.from({length:20},()=>send(v,d)))
   const first=all[0]
   const rows=count(ctx,'bp_commands')-n
   check(B,k+'20 次同号并发只生成一条命令和一个待发项',all.every(r=>first.attempt===r.attempt)&&
     all.filter(r=>r.replay).length===19&&rows===1&&outbox(ctx)===1&&!w.executors.size)
   await refuse(B,k+'同号异参拒绝',()=>send(v,{...d,text:'被替换的正文'}),/STALE/)
   const workers=await dispatchers(ctx)
   const original=ticket(h,first)
   check(B,k+'两个独立数据库连接同时抢同一任务，只有一个领取成功',workers[0].worker!==workers[1].worker&&
      workers.map(w=>w.rootName).join() === 'SYSTEMROOT,SystemRoot'&&
      workers.filter(x=>x.claimed===first.attempt).length===1&&workers.filter(x=>x.claimed===null).length===1&&
      original.state==='sending'&&attached(h.db,original)&&!w.claim())
   w.pump=pump
   w.run(original)
   const run=await pending(h,first)
   const before=(await list(v)).dialog
   await refuse(B,k+'另一条命令不能占用忙碌的原生会话',async()=>send(v,await raw(v,'占用同一会话')),/CALL_UNKNOWN|STALE/)
   assert.equal(before.control.attempt,first.attempt)
   run.notice('thread/tokenUsage/updated',{turnId:randomUUID(),tokenUsage:{last:{totalTokens:6000}}})
   assert.equal(ticket(h,first).usage,undefined)
   run.notice('thread/tokenUsage/updated',{tokenUsage:{last:{totalTokens:12}}})
   run.notice('turn/started',{turn:structuredClone(run.turn)})
   run.finish('单一回执')
   const done=await settled(h,first)
   const attempts=h.calls.filter(x=>x.id===first.attempt&&x.method==='turn/start').length
   check(B,k+'只有一次实际派发和一次结束，原生编号相同',done.remote===parent.remote&&attempts===1&&h.runs.length===2&&
     !outbox(ctx)&&!grants(ctx))
   const {trace,receipt}=await work(v,'history',{attempt:first.attempt})
   check(B,k+'本机核对原生轮次、使用量、完成回执，重复开始事件只算一次',receipt.ack&&receipt.usage===12&&
     trace.filter(e=>e.type==='accepted').length===1&&trace.find(e=>e.type==='usage')?.totalTokens===12&&
     trace.at(-1)?.type==='completed'&&trace.every(e=>e.attempt===first.attempt&&e.epoch===1)&&
     new Set(trace.map(t=>t.source)).size===trace.length)
   const previous=h.db.data.sessions.bound(parent.id)
   assert.throws(()=>h.db.transaction(()=>h.db.data.sessions.link(done,previous.slot,1,null,'bound')))
   check(B,k+'约束拒绝重复轮次，首次绑定不改变',h.db.data.sessions.newest(previous.slot)===done.id)
   log('dispatcher',{kind:ctx.kind,trace:trace.map(t=>[t.seq,t.epoch,t.type]),commands:rows,attempts,workers:workers.map(r=>({...r,claimed:anon(r.claimed)})),duplicates:all.length-1})
 })
}
async function exits(ctx){
 const h=localHost(),k=ctx.kind+' · '
 const cuts={queued:['queued','cancelled',0],sending:['sending','unknown',0],received:['sending','unknown',1],stored:['returned','returned',1]}
 for(const [stage,[prior,next,count]] of Object.entries(cuts)){
   const outcome=spawnSync(process.execPath,['tests/storage/exit-session.mjs',ctx.profile,stage,h.identity,
     String(ctx.pg?.port||''),ctx.dbname],{encoding:'utf8',windowsHide:true,timeout:30000})
   assert.equal(outcome.status,86,outcome.stderr?.slice(-800)||String(outcome.error))
   const cut=JSON.parse(readFileSync(join(folder,'cut-'+ctx.dbname+'-'+stage+'.json')))
   assert.equal(cut.delivered,count)
   assert(stage==='received'?['running','sending'].includes(cut.state):cut.state===prior,cut.state)
   await serve(ctx,h,async(_,v)=>{
     await select(v,cut.thread)
     const after=ticket(h,cut.id)
     const pos=await work(v,'dialogReceipt',{command:cut.command})
     const receipt=await seen(v,pos)
     check(C,k+stage+' · 进程强退再启动 '+cut.state+' → '+after.state+'，未自动重发',
       after.state===next&&pos.attempt===after.id&&receipt.receipt.ack===(next==='returned')&&
       (next==='returned'?after.answer.endsWith(stage):!after.answer&&!after.accept)&&
       !h.calls.length&&!h.runs.length&&!outbox(ctx)&&!grants(ctx))
     log('restarts',{kind:ctx.kind,stage,before:cut.state,after:after.state,delivered:cut.delivered,additional:h.runs.length,
       attempt:anon(after.id),ack:receipt.receipt.ack})
   })
 }
}


async function retired(ctx){
 const h=localHost(),k=ctx.kind+' · ',owner=h.identity
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'撤回与晚到')
   const d=await raw(v,'第一次')
   const old=await send(v,d),run=await pending(h,old)
   const j=ticket(h,old)
   await work(v,'withdraw',scope(old))
   run.c.emit('disconnect')
   await settled(h,old,'unknown')
   h.login(randomUUID())
   const masked=await seen(v,old)
   check(D,k+'切换账号只保留状态，无原文、原生编号或可用授权',
      masked.restricted&&masked.receipt.state==='unknown'&&!masked.answer&&!masked.context&&!masked.remote&&!masked.dialog&&!grants(ctx))
   await refuse(D,k+'更换身份后同号不能取得旧的回执',()=>send(v,d),/AUTH_REQUIRED|SCOPE_DENIED/)
   await refuse(D,k+'新身份不能向原轮发起核对',()=>work(v,'reconcile',scope(old)),/AUTH_REQUIRED|SCOPE_DENIED/)
   h.login(owner)
   const r=await send(v,{...await raw(v,'另起一轮'),fresh:true,separate:true})
   const active=await pending(h,r),next=ticket(h,r)
   const oldLink=h.db.data.sessions.bound(old.attempt),current=h.db.data.sessions.bound(r.attempt)
   check(D,k+'用户明确另起一轮，代次增加，旧原生会话未续用',
     next.remote!==j.remote&&current.generation>oldLink.generation&&current.slot!==oldLink.slot&&!next.parentTurn)
   for(let i=0;i<2;i++){
     h.service.finish(j,'returned','到达太晚')
     h.service.finish({...next,epoch:next.epoch+1},'returned','非法代次')
   }
   const events=r=>h.db.data.events.attemptHistory(v.p.id,r.attempt).map(x=>x.kind)
   const before=events(old).filter(k=>k==='late.ignored').length
   const wrong=events(r).filter(k=>k==='generation.ignored').length
   check(D,k+'重复晚到只记一次，伪造代次不关闭新任务',
      before===1&&wrong===1&&ticket(h,r).state==='running'&&h.service.executors.has(r.attempt)&&
      !ticket(h,old).accept&&!ticket(h,old).answer&&grants(ctx)===1)
   active.finish('新结论')
   await settled(h,r)
   run.finish('撤回后的迟到回答')
   await work(v,'reconcile',scope(old))
   const history=ticket(h,old)
   check(D,k+'原轮仅归档，当前结论、授权和续聊不回退',history.state==='superseded'&&!history.answer&&
     history.archivedAnswer==='撤回后的迟到回答'&&!grants(ctx)&&!outbox(ctx)&&ticket(h,r).answer==='新结论'&&
     (await list(v)).dialog.previous===r.attempt&&h.runs.length===2)
   log('late',{kind:ctx.kind,before,wrong,priorState:history.state,after:ticket(h,r).state,from:oldLink.generation,to:current.generation})
   await localPage(origin,async(page,shot)=>{
     const row=page.locator('[data-attempt="'+r.attempt+'"]')
     await row.locator('.bdReceipt summary').click()
     check(D,k+'新结论可见，迟到回答不进入当前回答',
       (await row.innerText()).includes('新结论')&&!(await row.innerText()).includes('迟到回答'))
     await shot(ctx.kind+'-late')
   })
 })
}
async function restrictions(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'适配器受限')
   const d=await raw(v,'谁可以接收')
   h.capabilities={readOnly:true}
   const off=(await list(v)).dialog
   check(E,k+'只读适配器不能发出对话，未经验证的真实续聊默认关闭',
     !off.capabilities.start&&!off.ready&&!policy(h.db,{BOARDPILOT_CODEX_CHAT:'preview'}).resume)
   await refuse(E,k+'后端拦截只读适配器的启动',()=>send(v,d),/SCOPE|AUTH/)
   h.capabilities={steer:false,questions:false,interrupt:false,inspect:false,resume:false,tools:false,attach:false}
   const limited=(await list(v)).dialog
   await refuse(E,k+'伪造目标失败',()=>send(v,{...d,provider:'unused'}),/SCOPE/)
   await refuse(E,k+'伪造结束失败',()=>send(v,{...d,state:'returned',answer:'伪造'}),/SCOPE/)
   await refuse(E,k+'未开放的资料能力不能在后台预览',()=>work(v,'previewDialog',{session:d.session,selection:[]}),/SCOPE/)
   check(E,k+'非法命令没有发出，未吞掉草稿',!h.calls.length&&(await read(v)).thread.ui.draft===d.text)
   const r=await send(v,d)
   await pending(h,r)
   const more=await raw(v,'不能追加')
   const dialog=(await list(v)).dialog
   const sub={...dialog.control,session:more.session,consent:true,version:more.version,mode:'steer',text:more.text}
   await refuse(E,k+'绕开界面也不能中断',()=>work(v,'interrupt',scope(r)),/SCOPE/)
   await refuse(E,k+'禁止追加',()=>work(v,'followDialog',sub),/SCOPE|STALE/)
   await refuse(E,k+'不接受自行宣布完成',()=>work(v,'finish',{...scope(r),state:'returned'}),/SCOPE/)
   await localPage(origin,async(page,shot)=>{
     const row=page.locator('[data-attempt="'+r.attempt+'"]')
     await button(row,'仅停止接纳').waitFor()
     check(E,k+'无中断、补充能力，只显示本地撤回',!await button(page,'停止回答').count()&&!await button(page,'现在补充').count())
     await shot(ctx.kind+'-capabilities')
     await button(row,'仅停止接纳').click()
     await row.locator('[data-phase="unknown"]').waitFor()
     assert(!await button(row,'核对原任务').count())
   })
   await refuse(E,k+'不允许远程查历史',()=>work(v,'reconcile',scope(r)),/SCOPE/)
   const done=ticket(h,r)
   check(E,k+'撤回后远端状态未知，零补充或中断，未假报已停止',done.state==='unknown'&&!done.accept&&
     !done.answer&&!h.calls.some(x=>['turn/steer','turn/interrupt'].includes(x.method))&&
     h.runs.length===1&&h.external===0&&!h.service.executors.size&&!grants(ctx))
   log('adapterRestrictions',{kind:ctx.kind,readOnly:off.capabilities,limited:limited.capabilities,
      calls:h.calls.map(x=>x.method),external:h.external,end:done.state})
 })
}


async function reopen(ctx,x){
 const k=ctx.kind+' · '
 let currentBackup
 await ctx.latest(async(origin)=>{
   currentBackup=(await transition(origin,'backup')).plan.backup
 })
 const currentSummary=inventory(join(currentBackup,'v06'))
 assert(currentSummary.sessionKeys.length>12)
 const oldSummary=inventory(join(x.backup,'v06'))
 assert.equal(oldSummary.sessionKeys.length,0)
 const counts={}
 for(const [source,backup] of [['legacy',x.backup],['current',currentBackup]]){
   for(let n=1;n<=2;n++){
     const name='restored_'+source+n
     const profile=join(folder,name+'-'+ctx.kind),root=join(profile,'data-v06')
     const restored=await restoreExport(backup,root)
     assert.equal(restored.autoResend,false)
     const from=source==='legacy'?oldSummary:currentSummary
     const restoredFiles=inventory(root)
     assertPreserved(from,restoredFiles)
     const pg=ctx.pg
     await running({profile},async origin=>{
       const v=pg?await transition(origin,'postgres',pg.create(name)):await current(origin)
       assert.equal(v.state.storage.kind,ctx.kind)
       const tmp={pg,dbname:name,root}
       const rows=records(root,pg,name,'bp_attempts')
       const entries=rows.filter(x=>x.role==='dialog')
       const balance={slots:count(tmp,'bp_sessions'),links:count(tmp,'bp_session_turns'),archived:count(tmp,'bp_session_turns',"WHERE ownership='restored'"),
          ambiguous:count(tmp,'bp_session_turns',"WHERE ownership='ambiguous'"),grants:grants(tmp),open:outbox(tmp)}
       check(F,k+source+' · 第 '+n+' 次独立恢复，许可、队列、原生工作目录全部失效',
         balance.links===entries.length&&balance.slots>0&&balance.ambiguous===1&&balance.archived+1===entries.length&&
         entries.every(j=>j.recoveredAt&&!j.accept&&!j.workspace)&&!balance.grants&&!balance.open&&
         entries.find(j=>j.id===x.unknown.attempt).state==='unknown')
       if(source==='legacy')assert.deepEqual(balance,{slots:2,links:4,archived:3,ambiguous:1,grants:0,open:0})
       else assert.equal(balance.slots+balance.links,from.sessionKeys.length)
       if(counts[source])assert.deepEqual(counts[source],balance)
       counts[source]=balance
       await select(v,x.orphan)
       assert.equal(v.group.thread.ui.draft,x.draft)
       log('restoreChecks',{kind:ctx.kind,source,pass:n,balance,content:from.key,backup:jsonHash(from.sessionKeys),
         restoredContent:restoredFiles.key,restored:jsonHash(restoredFiles.sessionKeys)})
     })
     if(n===2){
       const h=localHost()
       h.identity=x.owner
       await serve({profile,root,pg,dbname:name},h,async(_,v)=>{
         await select(v,x.line)
         const last=await seen(v,x.two)
         check(F,k+source+' · 原始回答保留，已恢复的会话不能接着发或核对外部记录',
           last.receipt.archived&&last.receipt.ack&&last.answer.endsWith('去年的第二轮')&&!last.controls.inspect&&
           !(await list(v)).dialog.resumable&&!h.calls.length)
       })
     }
   }
 }
 log('sessionTotals',{kind:ctx.kind,counts})
}
async function receiptUX(ctx){
 const h=localHost()
 h.auto=true
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'核对这一次')
   const {r}=await say(h,v,'只核对当前回答')
   for(const [width,height] of [[1280,720],[1440,900],[390,844]]){
     const label=width+'×'+height
     const text='核对记录时保留我的草稿 '+width
     await save(v,text)
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿')
       const record=page.locator('[data-attempt="'+r.attempt+'"] .bdReceipt')
       const key=record.locator('summary')
       try{
         await box.focus()
         await box.dispatchEvent('compositionstart',{data:'我'})
         await box.press('Enter')
         await box.dispatchEvent('compositionend',{data:'我'})
         await box.fill(text)
         await key.focus()
         await key.press('Enter')
         await record.locator('small').waitFor()
         const visible=await key.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().bottom<=innerHeight&&
            el.getBoundingClientRect().top>=0&&getComputedStyle(el).outlineStyle!=='none')
         check(A,label+' · 中文候选未发出，键盘一次查看原轮，焦点可见',
            visible&&(await record.innerText()).includes('模拟')&&h.runs.length===1)
         await shot(ctx.kind+'-record-'+width)
         await page.context().setOffline(true)
         await key.press('Space')
         await record.locator('small').waitFor({state:'hidden'})
         await box.fill(text+'离线')
         if(width===390)await key.tap()
         else await key.click()
         await record.locator('small').waitFor()
         check(A,label+' · 断网查看原记录，不换页、不覆盖草稿',
           await box.inputValue()===text+'离线'&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)&&h.runs.length===1)
         await shot(ctx.kind+'-record-offline-'+width)
         await page.context().setOffline(false)
       }catch(e){await shot(ctx.kind+'-record-error-'+width);throw e}
     },{viewport:{width,height},touch:width===390})
   }
 })
}
async function run(ctx,prep){
 await oldRows(ctx,prep.earlier)
 await saved.restore(ctx,prep)
 await routes(ctx)
 await dedupe(ctx)
 await exits(ctx)
 await retired(ctx)
 await restrictions(ctx)
 await receiptUX(ctx)
 await reopen(ctx,prep.earlier.history)
}
async function after(){
 const [a,b]=logs.sessionTotals
 assert.deepEqual(a.counts,b.counts)
 check(F,'SQLite 与临时 PostgreSQL 旧格式、升级和两次恢复的会话数及授权归一化一致',true)
}

await suite('0.8.15','0.8.14','sessions',{prime,before,upgraded,run,after})
