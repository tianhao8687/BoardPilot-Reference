import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {randomUUID} from 'node:crypto'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {work,save,read,ask,fresh} from './scenarios.mjs'
import {localPage,current as view} from './workbench.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {CodexTransport} from '../../server/agents/codex-transport.mjs'
import {suite,job,raw,send,click,button,cite,list,scope,select,menu,grants,base} from './gates.mjs'
const A='0.8.12-1',B='0.8.12-2',C='0.8.12-3',D='0.8.12-4',E='0.8.12-5'
const label=ctx=>ctx.kind+' · '
const currentRun=async(h,v,text='提问',fields={})=>{
  const r=await send(v,{...await raw(v,text),...fields})
  const run=await waitFor(()=>h.runs.find(x=>x.job.id===r.attempt&&x.engine.turn))
  return {r,run}
}
const more=async(v,text,mode='queue')=>{
  const d=await raw(v,text),s=(await list(v)).dialog
  return {...s.control,session:s.session,consent:true,version:d.version,text,mode}
}
const add=async(v,...a)=>work(v,'followDialog',await more(v,...a))
function prompt(run,n,kind='question'){
  const {c,threadId,turn}=run
  const emitted=run.answers??=[]
  c.send=x=>emitted.push(x)
  const params={threadId,turnId:turn.id,itemId:'call-'+n}
  if(kind==='question')params.questions=[{id:'ref',question:'本次核对哪一个引脚？',options:[{label:'U1.43'},{label:'U1.42'}]}]
  CodexTransport.prototype.challenge.call(c,{id:n,method:kind==='question'?'item/tool/requestUserInput':
    kind==='permission'?'item/permissions/requestApproval':'item/fileChange/requestApproval',params})
  return run.engine.questions.visible().at(-1)
}
const reply=(r,o,choice='answer')=>({...scope(r),token:o.token,turn:o.turn,instance:o.instance,choice,consent:true,
  ...(choice==='answer'?{answers:['U1.43']}:{})})
async function browser(ctx){
 const k=label(ctx),h=localHost(),sent=[]
 h.bridge=async({method,v})=>{
   if(method==='turn/steer'){sent.push(v);return {turnId:v.expectedTurnId}}
 }
 const item=randomUUID()
 h.onStart=run=>{
   if(h.runs.length===1){
     for(const [sequence,delta] of [[2,'查'],[0,'核'],[1,'查'],[1,'查']])
       run.notice('item/agentMessage/delta',{itemId:item,sequence,delta})
   }
 }
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'消息控制')
   await localPage(origin,async(page,shot)=>{
     if(ctx.pg)await page.setViewportSize({width:390,height:844})
     page.setDefaultTimeout(6500)
     const box=page.getByLabel('对话草稿'),area=page.locator('.bdTurn').first()
     try{
       await page.locator('.bpMode').click()
       await click(page,'Codex 对话 · 预览')
       await click(page,'选择 Codex · 仅发正文')
       await box.fill('先核对这部分')
       await click(page,'发给 Codex')
       await area.locator('.bdStreaming').waitFor()
       const run=h.runs[0]
       check(B,k+'通知先到。按分片序号重排，重复通知去重，内容相同的不同片段保留',
         (await area.locator('.bdStreaming').innerText()).startsWith('核查查')&&job(ctx,run.job.id).live.item===item)
       await box.fill('只看这一脚')
       await click(page,'现在补充')
       await area.locator('[data-follow="confirmed"]').waitFor()
       check(A,k+'追加确认的原生会话和轮次与发送正文一致',sent.length===1&&sent[0].expectedTurnId===run.turn.id&&
         sent[0].threadId===run.threadId&&sent[0].input[0].text==='只看这一脚'&&h.runs.length===1)
       await box.fill('排队的问题')
       await box.press('Enter')
       const waiting=area.locator('[data-follow="waiting"]')
       await click(waiting,'编辑')
       await page.getByLabel('编辑待发消息').fill('排队后修改')
       await click(area,'保存待发消息')
       await waiting.getByText('排队后修改').waitFor()
       await box.fill('撤回的问题')
       await click(page,'等这轮结束再发')
       await click(waiting.filter({hasText:'撤回的问题'}),'撤回')
       await area.locator('[data-follow="withdrawn"]').waitFor()
       check(A,k+'队中编辑和撤回均没有派发。原补充只发一次',h.runs.length===1&&sent.length===1&&await waiting.count()===1)
       prompt(run,28)
       await page.locator('.bdNative select').selectOption('U1.43')
       await shot(ctx.kind+'-waiting')
       await click(area,'答复这一轮')
       await waitFor(()=>run.answers.length)
       check(C,k+'原消息内答复，只向原请求返回已选选项',run.answers[0].id===28&&same(run.answers[0].result,{answers:{ref:{answers:['U1.43']}}}))
       prompt(run,29,'file')
       await click(area,'拒绝此次请求')
       await waitFor(()=>run.answers.length===2)
       check(C,k+'拒绝操作不需要跳转设置，未附任何文件权限',same(run.answers[1],{id:29,result:{decision:'decline'}}))
       await box.fill('尚未提交的其他草稿')
       await box.blur()
       await waitFor(async()=>(await read(v)).thread.ui.draft==='尚未提交的其他草稿')
       run.notice('item/completed',{item:{id:item,type:'agentMessage',text:'主机先前的完整片段'}})
       await area.getByText('主机先前的完整片段',{exact:false}).waitFor()
       run.notice('item/completed',{item:{id:item,type:'agentMessage',text:'主机改写了片段'}})
       run.turn.items.push({id:item,type:'agentMessage',phase:'final_answer',text:'最终改写，无重复。'})
       run.finish('')
       const later=await waitFor(()=>h.runs[1]?.engine.turn&&h.runs[1])
       check(A,k+'只转交编辑后的队首，原会话串行且新草稿不受影响',
          later.threadId===run.threadId&&later.turn.id!==run.turn.id&&h.runs.length===2&&later.input[0].text==='排队后修改'&&
          (await read(v)).thread.ui.draft==='尚未提交的其他草稿')
       run.notice('item/agentMessage/delta',{itemId:item,delta:'迟到正文'})
       later.notice('turn/completed',{turn:{id:randomUUID(),status:'completed',items:[]}})
       check(D,k+'子任务结束不能终结主任务',job(ctx,later.job.id).state==='running')
       await page.reload()
       await area.locator('.bdAnswer').waitFor()
       check(B,k+'换页重连使用最终回执，旧轮迟到的增量没有覆盖新轮',
         await area.locator('.bdAnswer').textContent()==='最终改写，无重复。'&&!(await area.locator('.bdStreaming').count())&&
         await box.inputValue()==='尚未提交的其他草稿')
       await click(page.locator('.bdTurn').last(),'停止回答')
       await waitFor(()=>job(ctx,later.job.id).state==='stopping')
       check(D,k+'中断应答仍显示正在停止，许可已撤销',!grants(ctx)&&await page.locator('[data-phase="stopping"]').isVisible())
       later.finish('','interrupted')
       await page.locator('[data-phase="interrupted"]').waitFor()
       await shot(ctx.kind+'-stopped')
     }catch(e){await shot(ctx.kind+'-fault');console.error(e.message.slice(0,260),(await page.locator('body').innerText()).slice(-240));throw e}
   })
 })
}
async function questions(ctx){
 const k=label(ctx),h=localHost()
 let late,old,second,secondThread
 await serve(ctx,h,async(origin,v)=>{
   const firstThread=await fresh(v,'同名')
   const one=await currentRun(h,v)
   const q1=prompt(one.run,8)
   secondThread=await fresh(v,'同名')
   const two=await currentRun(h,v)
   const q2=prompt(two.run,8)
   second=two.r
   check(C,k+'同一原生请求号，两个执行实例各有自己的问题',q1.instance!==q2.instance&&q1.token!==q2.token&&
     (await list(v)).list[0].items[0].attempts[0].questions[0].token===q2.token)
   await refuse(C,k+'不能借同名对话的请求号',()=>work(v,'answerDialog',reply(two.r,q1)),/STALE|SCOPE/)
   await refuse(C,k+'不能制造原生选项或把普通选择改成授权',()=>work(v,'answerDialog',{...reply(two.r,q2),answers:['approve all']}),/STALE|SCOPE/)
   const d={...reply(two.r,q2),requestId:randomUUID()}
   const ack=await work(v,'answerDialog',d)
   const repeat=await work(v,'answerDialog',d)
   check(C,k+'重复点击只送达指定原进程一次',ack.requested&&repeat.replay&&two.run.answers.length===1&&!one.run.answers.length)
   await refuse(C,k+'已应答编号不可换请求重放',()=>work(v,'answerDialog',reply(two.r,q2)),/STALE/)
   const perm=prompt(two.run,9,'permission')
   await refuse(C,k+'无权追加文件许可',()=>work(v,'answerDialog',reply(two.r,perm)),/STALE|SCOPE/)
   await work(v,'answerDialog',reply(two.r,perm,'decline'))
   check(C,k+'拒绝原权限请求，仅有空权限',same(two.run.answers[1],{id:9,result:{permissions:{},scope:'turn'}}))
   const timed=prompt(two.run,10)
   two.run.engine.questions.expire(10)
   await refuse(C,k+'到期的原生问题不可继续',()=>work(v,'answerDialog',reply(two.r,timed)),/STALE/)
   await select(v,firstThread)
   one.run.c.emit('notice','serverRequest/resolved',{threadId:two.run.threadId,requestId:8})
   check(C,k+'其他线程的同号关闭通知无效',one.run.engine.questions.visible().length===1)
   one.run.c.emit('notice','serverRequest/resolved',{threadId:one.run.threadId,requestId:8})
   await refuse(C,k+'原主机确认已解决后不可继续',()=>work(v,'answerDialog',reply(one.r,q1)),/STALE/)
   one.run.finish('回放 · 第一条已答')
   await select(v,secondThread)
   old=prompt(two.run,11)
   late=two.run
   await add(v,'重开后仍未发送')
   await save(v,'原对话另有中文草稿')
 })
 await serve(ctx,h,async(origin,v)=>{
   await refuse(C,k+'重启时旧请求没有迁往新进程',()=>work(v,'answerDialog',reply(second,old)),/STALE|SCOPE/)
   const prior=job(ctx,second)
   check(D,k+'重开时暂停队列，原任务未知，原草稿保留，授权均已失效',
     prior.state==='unknown'&&prior.followUps[0].state==='paused'&&!grants(ctx)&&
     h.runs.length===2&&(await read(v)).thread.ui.draft==='原对话另有中文草稿')
   late.turn.status='interrupted'
   await work(v,'reconcile',scope(second))
   check(C,k+'重开核对只读原任务，未新发提问或审批',h.runs.length===2&&job(ctx,second).state==='interrupted')
   const sent=await work(v,'changeFollow',{...scope(second),entry:prior.followUps[0].id,revision:prior.followUps[0].revision,
     change:'send',session:(await list(v)).dialog.session,fresh:true,consent:true})
   const next=await waitFor(()=>h.runs.find(t=>t.job.id===sent.attempt&&t.engine.turn))
   check(A,k+'用户明确确认后发出暂停的一条，原草稿仍在',next.input[0].text==='重开后仍未发送'&&next.threadId!==late.threadId&&
     (await read(v)).thread.ui.draft==='原对话另有中文草稿')
   next.finish('已确认')
 })
}
async function longHistory(ctx){
 const k=label(ctx),h=localHost(),pages=[]
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'长历史')
   const {run,r}=await currentRun(h,v)
   run.notice('item/agentMessage/delta',{itemId:'a',delta:'临时'})
   await waitFor(()=>job(ctx,r).live)
   run.c.emit('disconnect')
   run.turn.status='completed'
   run.turn.items.push({id:randomUUID(),type:'agentMessage',phase:'final_answer',text:'由原生分页找回，且仅有这一段。'})
   h.bridge=async({method,v,cached})=>{
     if(method==='thread/read')return {thread:{...cached,turns:[]}}
     if(method!=='thread/turns/list')return
     assert(v.threadId===run.threadId&&v.sortDirection==='desc'&&v.itemsView==='full')
     pages.push(v.cursor)
     return v.cursor?{data:[run.turn],nextCursor:null}:{data:Array.from({length:50},()=>({id:randomUUID(),status:'completed',items:[]})),nextCursor:'older'}
   }
   await work(v,'reconcile',scope(r))
   const j=job(ctx,r)
   check(B,k+'第 51 轮内容由分页取回。断线后只读归档，不自动采纳，不补发',
     pages.length===2&&j.archivedAnswer==='由原生分页找回，且仅有这一段。'&&!j.live&&j.state==='superseded'&&h.runs.length===1)
   await refuse(D,k+'完成后再停止不会改终态',()=>work(v,'interrupt',scope(r)),/STALE|中断/)
 })
}
async function races(ctx){
 const k=label(ctx),h=localHost()
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'不支持追加')
   h.capabilities={steer:false,resume:false}
   const no=await currentRun(h,v)
   await refuse(A,k+'不支持追加就保留草稿',async()=>add(v,'不支持时的原稿','steer'),/STALE|SCOPE/)
   check(A,k+'不发支持范围以外的追加，草稿仍在',(await read(v)).thread.ui.draft==='不支持时的原稿'&&!h.calls.some(x=>x.method==='turn/steer'))
   await add(v,'不支持接续时暂停')
   no.run.finish('已答')
   const status=(await list(v)).dialog
   check(E,k+'不支持原生恢复明确要求新会话，保留待发原文',status.needsNew&&!status.resumable&&job(ctx,no.r).followUps[0].state==='paused')
   await localPage(origin,async(page,shot)=>{
     if(ctx.pg)await page.setViewportSize({width:390,height:844})
     await page.locator('.bpMode').click()
     await click(page,'Codex 对话 · 预览')
     await click(page,'预览接续摘要')
     check(E,k+'不支持恢复时摘要仅预览，文字不会隐式进入下一条消息',
       (await page.locator('.bdPreview').innerText()).includes('已答')&&!(await page.getByLabel('对话草稿').inputValue())&&h.runs.length===1)
     await click(page,'带入新会话草稿')
     await waitFor(async()=>(await read(v)).thread.ui.draft.includes('已答'))
     check(E,k+'显式取回节选只到草稿，不会补发',h.runs.length===1)
     await shot(ctx.kind+'-summary')
   })
   await refuse(E,k+'不能自动延续旧会话',async()=>send(v,await raw(v,'继续')),/AUTH_REQUIRED/)
   const blank=await currentRun(h,v,'仅发新的正文',{fresh:true})
   check(E,k+'新会话无旧历史、旧材料或旧补充',blank.run.threadId!==no.run.threadId&&same(blank.run.input,[{type:'text',text:'仅发新的正文'}]))
   blank.run.finish('已答')
   h.capabilities={}
   await fresh(v,'原轮已结束')
   const gone=await currentRun(h,v)
   const message=await more(v,'轮次结束前最后一句','steer')
   gone.run.finish('已经完成')
   await refuse(A,k+'原轮已结束，原稿保留，不转下一轮',()=>work(v,'followDialog',message),/STALE|SCOPE/)
   check(A,k+'追加目标消失没有自动另发',h.runs.length===3&&(await read(v)).thread.ui.draft===message.text)
   const late=await currentRun(h,v)
   const hold=Promise.withResolvers(),start=Promise.withResolvers()
   h.bridge=async({method})=>{if(method==='turn/steer'){start.resolve();await hold.promise;return {turnId:randomUUID()}}}
   await add(v,'收到错误回执不要自动再发','steer')
   await start.promise
   late.run.finish('抢先返回')
   hold.resolve()
   await waitFor(()=>job(ctx,late.r).followUps[0].revision>=3)
   check(A,k+'发送中原轮结束且追加回执号不匹配，仅标记结果未知',job(ctx,late.r).followUps[0].state==='uncertain'&&h.runs.length===4)
   const before=Promise.withResolvers(),open=Promise.withResolvers()
   h.bridge=async({method})=>{if(method==='thread/start'){open.resolve();await before.promise}}
   await fresh(v,'未发送')
   const first=await send(v,await raw(v,'尚未发出'))
   await open.promise
   try{
     await add(v,'排队文字也暂停')
     await work(v,'interrupt',scope(first))
   }finally{before.resolve()}
   check(D,k+'发送前取消，后续排队暂停，未启动外部轮次',job(ctx,first).state==='cancelled'&&job(ctx,first).followUps[0].state==='paused'&&h.runs.length===4)
   h.bridge=null
   await fresh(v,'抢先完成的回答')
   const stopped=await currentRun(h,v)
   await add(v,'停止后不能再发')
   await work(v,'interrupt',scope(stopped.r))
   stopped.run.finish('返回的建议不能采纳')
   const record=job(ctx,stopped.r)
   check(D,k+'中断后已返回仅归档，不自动派发下一条',record.state==='superseded'&&!record.answer&&record.followUps[0].state==='paused'&&h.runs.length===5)
 })
}
async function stopInFlight(ctx){
 const k=label(ctx),h=enableTools(localHost())
 await serve(ctx,h,async(_,v)=>{
   await fresh(v,'读取途中撤权')
   const ref=await cite(v,(await ask(v,'核对 I2C1 引脚及固件')).id)
   await save(v,'只看此脚','U1',[ref])
   const d=await raw(v,'只看此脚'),selection=[{proof:ref.proof,mode:'both'}]
   const {digest}=await work(v,'previewDialog',{session:d.session,selection,tools:true})
   const r=await send(v,{...d,fresh:true,selection,tools:true,digest})
   const run=await waitFor(()=>h.runs[0]?.engine.turn&&h.runs[0])
   const client=h.clients.get(r.attempt)
   const found=await client.call(1,'find_objects',{})
   const hold=Promise.withResolvers(),seen=Promise.withResolvers()
   const original=run.c.account
   run.c.account=async()=>{seen.resolve();await hold.promise;return original()}
   const pending=client.call(2,'inspect_pin',{handle:found.objects[0].handle})
   await seen.promise
   try{await work(v,'interrupt',scope(r))}finally{hold.resolve()}
   await client.finished
   check(D,k+'工具回传途中停止，管道关闭，不交付任何原行',
     (await pending).status==='closed'&&job(ctx,r).tools.calls.length===1&&!grants(ctx))
   run.finish('','interrupted')
 })
 const g=localHost()
 await serve(ctx,g,async(_,v)=>{
   const seen=Promise.withResolvers(),hold=Promise.withResolvers()
   g.bridge=async({method})=>{if(method==='turn/start'){seen.resolve();await hold.promise}}
   await fresh(v,'发出后等待应答')
   const r=await send(v,await raw(v,'发出后等待应答'))
   await seen.promise
   try{
     await work(v,'interrupt',scope(r))
     check(D,k+'请求发出但还没绑定轮次时只撤权不猜终态',job(ctx,r).state==='stopping'&&!grants(ctx))
   }finally{hold.resolve()}
   await waitFor(()=>g.calls.some(c=>c.method==='turn/interrupt'))
   const run=g.runs[0]
   check(D,k+'收到轮次编号后才按该编号中断，未开启其他轮次',g.runs.length===1&&job(ctx,r).turn===run.turn.id)
   run.finish('','interrupted')
 })
}
async function back(ctx){
 const k=label(ctx),h=localHost(),draft='原来的中文稿'
 h.auto=true
 const identity=h.identity
 let r,ref,thread
 await serve(ctx,h,async(origin,v)=>{
   thread=await fresh(v,'第 43 脚')
   ref=await cite(v,(await ask(v,'核对 I2C1 引脚及固件')).id)
   await save(v,'核对这行','U1',[ref])
   const d=await raw(v,'核对这行'),selection=[{proof:ref.proof,mode:'both'}]
   const {digest}=await work(v,'previewDialog',{session:d.session,selection})
   r=await send(v,{...d,selection,digest})
   await waitFor(()=>job(ctx,r).state==='returned')
   await save(v,draft,'U1')
   const other=v.state.projects.find(p=>p.id!==v.p.id)
   await v.act('switch',other.id,other.seq,{})
   const w=await view(origin)
   await w.act('switch',v.p.id,v.p.seq,{})
   const current=await view(origin)
   check(E,k+'切换工程后回到原对话和中文稿',current.group.thread.id===thread&&current.group.thread.ui.draft===draft)
   await work(current,'lockCodex',{confirm:true,alias:identity.slice(0,9)})
   const record=async()=>work(current,'dialogRecord',{...scope(r),request:r.request,index:0,proof:ref.proof})
   await refuse(E,k+'锁定账号后原引用不可读',record,/SCOPE|AUTH/)
   h.login(randomUUID())
   check(E,k+'新账号看不到原始引用及普通对话',!(await menu(current,'records')).list.some(t=>t.id===r.request)&&
      (await list(current)).list[0].items[0].attempts[0].restricted)
   h.login(identity)
 })
 await serve(ctx,h,async(origin,v)=>{
   await localPage(origin,async(page,shot)=>{
     if(ctx.pg)await page.setViewportSize({width:390,height:844})
     const box=page.getByLabel('对话草稿')
     const queue=page.getByRole('dialog',{name:'待处理'})
     await page.keyboard.press('F8')
     await click(queue,'复核记录')
     await queue.locator('[data-queue="'+r.request+'"] [data-source-index]').click()
     await page.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
     check(E,k+'原身份重开，F8 仍定位第 43 脚和原行',await page.locator('.ixLine[data-line="5"]').isVisible())
     await shot(ctx.kind+'-resume')
     await click(page,'关闭并返回原句')
     await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
     const latest=(await read(v)).thread
     check(E,k+'保留工作视野和草稿，完全没有补发',latest.id===thread&&latest.ui.target==='U1'&&
       latest.ui.tab==='pcb'&&await box.inputValue()===draft&&h.runs.length===1)
   })
 })
}
async function run(ctx){
 await browser(ctx)
 await questions(ctx)
 await longHistory(ctx)
 await races(ctx)
 await stopInFlight(ctx)
 await back(ctx)
}
await suite('0.8.11','0.8.10','live',{run})
