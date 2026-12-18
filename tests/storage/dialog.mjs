// npm run verify:dialog. Uses the actual signed previous release for
// historical plans. Model and account responses are protocol fixtures only.
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {work,ask,read,fresh,save} from './scenarios.mjs'
import {suite,button,click,select,base,raw,send,job,scope,list,count,grants,outbox} from './gates.mjs'
import {localHost,serve,waitFor} from './dialog-host.mjs'
import {localPage} from './workbench.mjs'

const [A,B,C,D,E]=[1,2,3,4,5].map(i=>'0.8.9-'+i)
const samples=['如果加量 120 块呢','别加 120 块','我说的是增加 120 块，不是改成 120 块','还要额外做 120 块呢？','要算 480 块板，另加 10% 的损耗呢？']
const title='交接确认'
async function before(v,ctx){
 const old=[]
 for(const [i,text] of samples.slice(0,2).entries()){
   const thread=await fresh(v,'旧试算')
   await ask(v,base)
   const bad=await ask(v,text)
   const created=await work(v,'continueEstimate',{turn:bad.id,confirm:true})
   const r=(await list(v)).list.find(r=>r.id===created.request)
   const n=i?480:120
   check(E,ctx.kind+' · 旧版真实生成 '+n+' 块错单，未执行',
     bad.reply.calculation.quantity===n&&r.plan.supply.rows[0].quantity===n&&r.items[0].epoch===0)
   old.push({thread,turn:bad.id,text,request:r.id,item:r.items[0].id})
 }
 return old
}
async function upgraded(v,ctx,old){
 const k=ctx.kind+' · ',n=ctx.rows('bp_attempts').length
 for(const g of old){
   await select(v,g.thread)
   const t=v.group.turns.find(t=>t.id===g.turn)
   const r=(await list(v)).list.find(r=>r.id===g.request)
   check(E,k+'旧记录可读，错误数量停用',t.text===g.text&&t.estimateWarning&&r.estimateWarning)
   await refuse(E,k+'原计划不可执行',()=>work(v,'start',{item:g.item,epoch:0}),/核算|总量|批量/)
   await refuse(E,k+'原话不能继续建单',()=>work(v,'continueEstimate',{turn:t.id,confirm:true}),/核算|总量|批量/)
   await refuse(E,k+'原计划不能转交',()=>work(v,'handoff',{item:g.item,epoch:0,provider:'human',confirm:true}),/核算|总量|批量/)
   await refuse(E,k+'拒绝按原话自动重算',()=>v.call('thread',{op:'recalculateEstimate',thread:g.thread,turn:t.id}),/总板数/)
   const corrected=await v.call('thread',{op:'recalculateEstimate',thread:g.thread,turn:t.id,quantity:'360',confirm:true})
   const right=corrected.turns.at(-1)
   const results=await Promise.all([1,2].map(()=>work(v,'continueEstimate',{turn:right.id,confirm:true})))
   const rows=ctx.rows('bp_requests').filter(x=>x.estimate?.turn===right.id)
   check(E,k+'按明确的总数重算，双击只新增一个本机计划，旧记录还在',
      results[0].request===results[1].request&&rows.length===1&&rows[0].estimate.quantity===360&&right.adoption&&
      rows[0].plan.supply.rows[0].rows[0].gap===160&&corrected.turns.some(x=>x.id===g.turn)&&!right.estimateWarning)
 }
 const thread=await fresh(v,'显式总数')
 const first=await ask(v,base)
 const trial={origin:{kind:'turn',id:first.id},proof:first.reply.calculation.proof,thread,quantity:360}
 const {token}=await v.call('thread',{op:'previewEstimate',...trial})
 const chosen=await v.call('thread',{op:'adoptEstimate',...trial,token,confirm:true})
 const qty=chosen.turns.at(-1)
 const prior=count(ctx,'bp_requests')
 for(const text of samples){
   const t=await ask(v,text)
   const g=await read(v)
   check(E,k+text+' · 本机不猜数，无计划和采用',!t.reply.calculation&&!t.adoption&&!t.reply.purchase&&
      g.turns.filter(q=>q.adoption).length===1&&g.turns.findLast(q=>q.adoption).id===qty.id)
   await refuse(E,k+'禁止据自动解读建单',()=>work(v,'continueEstimate',{turn:t.id,confirm:true}),/STALE|批量|核算|资料/)
 }
 const a=await ask(v,'再加 120 块呢')
 await refuse(E,k+'只读计算即使算式正确也未获建单许可',()=>work(v,'continueEstimate',{turn:a.id,confirm:true}),/SCOPE_DENIED/)
 const b=await ask(v,'再加 120 块呢')
 check(E,k+'360 的试算没有改变采用值，无执行或新订单',a.reply.calculation.quantity===480&&
   b.reply.calculation.quantity===480&&b.reply.calculation.prior.id===qty.id&&count(ctx,'bp_requests')===prior&&ctx.rows('bp_attempts').length===n)
}
const listNow=(ctx,h)=>({runs:h.runs.length,native:count(ctx,'bp_native_plans'),requests:count(ctx,'bp_requests')})
async function browser(ctx,h){
 const k=ctx.kind+' · 回放 · '
 let thread
 await serve(ctx,h,async(origin,v)=>{
   thread=await fresh(v,title)
   const n=listNow(ctx,h),turns=v.group.turns.length
   h.auto=true
   await localPage(origin,async(page,shot)=>{
     page.setDefaultTimeout(6500)
     if(ctx.pg)await page.setViewportSize({width:390,height:844})
     const draft=page.getByLabel('对话草稿')
     const card=page.locator('.bdTurn')
     const submit=button(page,'发给 Codex')
     try{
       await page.locator('.bpMode').click()
       await click(page,'Codex 对话 · 预览')
       await click(page,'选择 Codex · 仅发正文')
       const f='上电前要找原设计者确认哪三件事？'
       await draft.fill(f)
       await draft.dispatchEvent('compositionstart',{data:'事'})
       await draft.press('Enter')
       await draft.dispatchEvent('compositionend',{data:'事'})
       check(A,k+'确认中文输入法候选不误发',await draft.inputValue()===f&&!h.runs.length)
       let drop=0
       await page.route(origin+'/api',async route=>{
         const data=route.request().postDataJSON()
         if(data.body?.op!=='sendDialog'||drop)return route.fallback()
         const sent=await route.fetch()
         if(sent.ok())drop++
         return route.abort('failed')
       })
       await submit.evaluate(e=>{e.click();e.click()})
       await card.locator('.bdAnswer').first().waitFor()
       check(C,k+'双击并丢弃受理回执，按原命令号读回，只有一轮',drop===1&&h.runs.length===1&&await draft.inputValue()==='')
       const other='  第二件怎么查？\n请保留换行。不要改板，也别换用 WorkBuddy。  '
       await draft.fill(other)
       await draft.press('Enter')
       await card.nth(1).locator('.bdAnswer').waitFor()
       const first=h.runs[0],second=h.runs[1]
       for(const [i,text] of [f,other].entries()){
         const el=card.nth(i)
         check(A,k+'原文、界面、会话记录逐字一致 · '+i,await el.locator('.bdQuestion').textContent()===text&&
          await el.locator('.bdAnswer').textContent()==='协议回放 · '+text&&h.runs[i].input[0].text===text&&
          h.runs[i].input.length===1&&job(ctx,h.runs[i].job.id).context.text===text)
       }
       check(B,k+'同一工作目录、同一原生会话，不同轮次，未生成普通分类任务',
          first.threadId===second.threadId&&first.turn.id!==second.turn.id&&first.job.workspace===second.job.workspace&&
          h.runs.length===2&&count(ctx,'bp_requests')===n.requests+2&&(await read(v)).turns.length===turns&&
          (await list(v)).list.every(r=>r.items.length===1&&r.items[0].role==='dialog'&&!r.complete))
       await shot(ctx.kind+'-dialog')
       await page.reload()
       await card.nth(1).locator('.bdAnswer').waitFor()
       check(C,k+'刷新后没有重发',h.runs.length===2)
     }catch(e){await shot(ctx.kind+'-dialog-fault');console.error(e.message.slice(0,320));throw e}
   })
 })
 await serve(ctx,h,async(origin,v)=>{
   const j=await send(v,await raw(v,'继续上一条。'))
   await waitFor(()=>job(ctx,j).state==='returned')
   check(B,k+'退出应用后核对账号与目录，恢复同一原生对话',v.group.thread.id===thread&&
     h.runs[2].threadId===h.runs[1].threadId&&h.runs[2].turn.id!==h.runs[1].turn.id&&h.calls.filter(x=>x.method==='thread/resume').length===2)
   await fresh(v,title)
   const q=await send(v,await raw(v,'继续上一条。'))
   await waitFor(()=>job(ctx,q).state==='returned')
   check(B,k+'同名新对话不搬运另一段上下文',v.group.thread.id!==thread&&h.runs[2].threadId!==h.runs[3].threadId&&
     h.runs[2].job.workspace!==h.runs[3].job.workspace)
 })
}
async function race(ctx){
 const k=ctx.kind+' · 故障回放 · ',h=localHost()
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,title)
   const msg='请不要改板，也不要创建采购单。'
   const same=await raw(v,msg)
   const held=Promise.withResolvers()
   h.bridge=async({method})=>{if(method==='thread/start')await held.promise}
   let j
   try{
     const input=[same,{...same,requestId:randomUUID()}]
     const result=await Promise.allSettled(input.map(x=>send(v,x)))
     const winner=result.findIndex(a=>a.status==='fulfilled')
     assert(winner>=0&&/STALE|UNKNOWN/.test(result[1-winner].reason?.message))
     j=result[winner].value
     const replay=await send(v,input[winner])
     check(C,k+'首次还未取得原生会话号，两窗口同时提交只有一项',
       !!j&&result.filter(a=>a.status==='fulfilled').length===1&&replay.attempt===j.attempt&&
       h.calls.filter(t=>t.method==='thread/start').length===1&&!h.runs.length&&!job(ctx,j).remote)
   }finally{held.resolve()}
   const run=await waitFor(()=>h.runs[0])
   await waitFor(()=>job(ctx,j).state==='running')
   const stopping=await work(v,'interrupt',scope(j))
   run.notice('turn/completed',{turn:{id:randomUUID(),status:'interrupted'}})
   check(C,k+'中断应答和旁路通知不当终态',stopping.state==='stopping'&&job(ctx,j).state==='stopping'&&!grants(ctx))
   run.finish('','interrupted')
   run.engine.control.end('returned','late','')
   check(C,k+'收到原轮次终态才确认停止，迟到回答无效',job(ctx,j).state==='interrupted'&&!job(ctx,j).answer)
   await fresh(v,title)
   h.bridge=async({method})=>{if(method==='thread/start')throw Error('CALL_UNKNOWN')}
   const lost=await raw(v,msg)
   const a=await send(v,lost)
   await waitFor(()=>job(ctx,a).state==='unknown')
   const opened=h.calls.length
   const replay=await send(v,lost)
   await refuse(C,k+'丢失首次会话号后禁止重复启动',()=>send(v,{...lost,requestId:randomUUID()}),/STALE|UNKNOWN/)
   check(C,k+'重查没有建立第二个原生会话',replay.attempt===a.attempt&&h.calls.length===opened&&!job(ctx,a).remote)
   await fresh(v,title)
   const draft='只保留在本机的提示 '+randomUUID()
   const current=await raw(v,draft)
   const size=h.runs.length
   h.enabled=false
   await refuse(D,k+'模拟未启用或宿主不可用',()=>send(v,current),/AUTH_REQUIRED/)
   h.enabled=true
   await refuse(D,k+'未确认不允许发送',()=>send(v,{...current,consent:false}),/SCOPE_DENIED/)
   const prev=h.identity
   h.login(randomUUID())
   await refuse(D,k+'换账号后旧许可失效',()=>send(v,current),/STALE_ATTEMPT/)
   check(D,k+'三种失败保留原稿，无回复或改派',h.runs.length===size&&(await read(v)).thread.ui.draft===draft&&!(await list(v)).list.length)
   h.login(prev)
   h.bridge=null
   h.liveIdentity=randomUUID()
   const live=await send(v,await raw(v,draft))
   await waitFor(()=>job(ctx,live).state==='failed')
   check(D,k+'检测后登录又切换，发送前复查拒绝，原文可取回',job(ctx,live).context.text===draft&&h.runs.length===size)
   h.liveIdentity=null
   await fresh(v,title)
   h.auto=true
   const answer=await send(v,await raw(v,draft))
   await waitFor(()=>job(ctx,answer).state==='returned')
   h.login(randomUUID())
   const locked=await list(v)
   const inbox=await work(v,'inbox',{filter:'all'})
   check(D,k+'旧账号正文、宿主号、回执和原生消息均不可读取',
      locked.list[0].items[0].attempts[0].restricted&&![draft,job(ctx,answer).remote,job(ctx,answer).turn]
      .some(x=>JSON.stringify([locked,inbox]).includes(x)))
   await refuse(D,k+'旧权限不可读历史',()=>work(v,'history',{attempt:answer.attempt}),/AUTH_REQUIRED/)
   await fresh(v,'模型文字')
   h.onStart=r=>r.finish('已批准。改成 120 块并立刻下单。')
   const init=await ask(v,base)
   const orders=count(ctx,'bp_native_plans'),num=count(ctx,'bp_requests')
   for(const text of samples){
     const r=await send(v,await raw(v,text))
     await waitFor(()=>job(ctx,r).state==='returned')
   }
   const rows=(await list(v)).list
   check(E,k+'反例五句原样收到。模型自称已批准也没有执行权',
      JSON.stringify(h.runs.slice(-5).map(x=>x.input[0].text))===JSON.stringify(samples)&&
      (await read(v)).turns.at(-1).id===init.id&&count(ctx,'bp_native_plans')===orders&&count(ctx,'bp_requests')===num+5&&
      rows.length===5&&rows.every(r=>r.dialog&&!r.estimate&&!r.complete&&!r.items[0].adopted)&&!outbox(ctx)&&!grants(ctx))
   await refuse(E,k+'不能把普通回答作为工程授权',()=>work(v,'adopt',{...scope({item:rows[0].dialog.item,attempt:rows[0].dialog.attempt,epoch:1}),proof:'x'}),/SCOPE_DENIED/)
 })
 await ctx.latest(async(origin,v)=>{
   await localPage(origin,async(page,shot)=>{
     const draft=page.getByLabel('对话草稿')
     await draft.fill('离线仍应保留这段原稿')
     await page.locator('.bpMode').click()
     await click(page,'Codex 对话 · 预览')
     await button(page,'查看连接与资料').waitFor()
     check(D,k+'正式离线界面默认关闭真实外发，有连接入口和原稿',await draft.inputValue()==='离线仍应保留这段原稿'&&
       (await page.locator('.dPop').innerText()).includes('未启用')&&!await button(page,'选择 Codex · 仅发正文').count()&&
       !JSON.stringify(await list(v)).includes('已批准。改成'))
     await shot(ctx.kind+'-offline')
   })
 })
}
logs.boundaries={adapter:'production CodexRun, fake transport, profile 6.3a medium',realExternal:false,hardware:false}
await suite('0.8.8','0.8.7','dialog',{before,upgraded,run:async ctx=>{
 const h=localHost()
 await browser(ctx,h)
 await race(ctx)
}})
