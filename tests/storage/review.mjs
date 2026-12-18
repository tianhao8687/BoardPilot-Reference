// npm run verify:review. Only the checked-in teaching profile, throwaway
// workspaces and an independent loopback PostgreSQL instance are used.
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {readFileSync} from 'node:fs'
import {hash} from '../../server/updates/release.mjs'
import {check,logs,refuse,connection} from '../updates/helpers.mjs'
import {localPage,current} from './workbench.mjs'
import {pair,fresh,ask,save,work,read,upgrade} from './scenarios.mjs'
import {contract,address,fields} from './review-contract.mjs'

const A='0.8.8-1',B='0.8.8-2',C='0.8.8-3',D='0.8.8-4'
const board=hash(readFileSync('fixtures/refactor/qwiic/project/pcb/Board1_4_PCB.epcb2'))
const fw=hash(readFileSync('fixtures/refactor/qwiic/board.h'))
const title='打样前检查',secret='不得发送的草稿'
const label=no=>no===43?'U1.43 · SDA1 · board.h 第 5 行':'U1.42 · SCL1 · board.h 第 4 行'
const select=async(v,t)=>v.group=await v.call('threads',{thread:t,select:true})
async function prepare(v,no){
  const thread=await fresh(v,title)
  const source=await ask(v,'核对 I2C1 固件引脚，按 360 块板核算 C8 缺料。')
  const {p}=v
  const pointer={kind:'pins',project:p.id,board:p.board,revision:p.rev,variant:p.variant,doc:p.g.doc,turn:source.id,thread,
    geometry:board,firmware:fw,net:no===43?'SDA1':'SCL1',line:no===43?5:4,stamp:v.group.stamp,conflicts:true}
  const {citation:ref}=await v.call('inspectReference',pointer)
  const other=await ask(v,'其他消息 · 再核对一次 I2C1 固件引脚')
  await save(v,secret+no,'U1',[ref])
  return {no,thread,ref,turn:source.id,other:other.id}
}
const button=(scope,name)=>scope.getByRole('button',{name,exact:true}).first()
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
const dbTask=({item,attempt,epoch})=>({item,attempt,epoch})
const until=async(v,j)=>{
  const limit=Date.now()+9000
  do{
    const row=(await work(v,'list')).list.find(r=>r.id===j.request)
    const t=row?.items.find(t=>t.id===j.item),a=t?.attempts.find(a=>a.id===j.attempt)
    if(a&&!['sending','queued','running','stopping'].includes(a.state))return {row,t,a}
    await wait(45)
  }while(Date.now()<limit)
  throw Error('本轮本机核对没有终态')
}
async function verify(v,x,raw,kind){
  const result=await until(v,raw)
  const {a,t,row}=result
  const record=await work(v,'pinRecord',address(raw))
  const ref=record.ref
  check(B,kind+' · 本机任务第 '+raw.epoch+' 轮精确指向 '+label(x.no),
    record.epoch===raw.epoch&&record.attempt===a.id&&record.state==='returned'&&record.item===t.id&&row.thread===x.thread&&
    record.thread===x.thread&&record.request===row.id&&ref.projectId===v.p.id&&ref.revision===v.p.rev&&ref.proof===x.ref.proof&&
    ref.fileHash===board&&ref.firmware===fw&&ref.message.turn===x.turn&&ref.message.turn!==x.other&&
    a.review.source.turn===x.turn&&a.review.objectId===ref.objectId&&ref.label===label(x.no)&&
    a.finding?.line===ref.line&&a.finding.net===ref.net&&t.result.checks.length===1&&
    t.result.checks[0].pads.length===1&&t.result.checks[0].pads[0].pin===String(x.no))
  check(D,kind+' · 执行完成而冲突仍在，没有签收、改板、批准或下单',
    !row.complete&&t.state==='verified'&&t.result.checks[0].state==='conflict'&&a.finding.state==='conflict'&&
    a.provider==='local'&&a.review.readOnly&&!t.adopted&&!row.nativeOrder)
  return address(raw)
}
async function direct(v,x,kind){
  const prepare=()=>work(v,'previewPin',{provider:'local',ref:x.ref})
  const args=fields(x.ref,await prepare())
  const requestId=randomUUID()
  const first=await work(v,'runPin',{...args,requestId})
  const a=await verify(v,x,first,kind)
  const replay=await work(v,'runPin',{...args,requestId})
  check(C,kind+' · 响应丢失后相同请求编号只读旧回执，未重发',replay.replay&&replay.attempt===a.attempt)
  await refuse(A,kind+' · 换请求号不能重放第一轮授权',()=>work(v,'runPin',args),/SCOPE_DENIED|STALE_ATTEMPT/)
  await refuse(A,kind+' · 普通启动不能绕过范围确认',()=>work(v,'start',dbTask(a)),/SCOPE_DENIED/)
  await refuse(A,kind+' · 不能把该授权转交给其他执行方',()=>work(v,'handoff',{...dbTask(a),provider:'codex',confirm:true}),/SCOPE_DENIED/)
  await refuse(A,kind+' · 不能对单脚复核使用整体变更授权',()=>work(v,'adopt',{...dbTask(a),proof:x.ref.proof}),/SCOPE_DENIED/)
  const next=await prepare()
  check(A,kind+' · 轮次改变要重新核对授权',next.epoch===2&&next.prior.attempt===a.attempt&&next.ticket!==args.ticket)
  const b=await verify(v,x,await work(v,'runPin',fields(x.ref,next)),kind)
  x.jobs=[a,b]
}
async function browser(origin,name,fn){
  return localPage(origin,async(page,shot)=>{
    page.setDefaultTimeout(8800)
    const sends=[]
    page.on('request',r=>{
      if(r.method()!=='POST'||!r.url().endsWith('/api'))return
      const {cmd,body}=r.postDataJSON(),op=body?.op
      if(cmd==='work'&&op==='runPin')sends.push(body)
      if(['agent','import','order','approve','apply','copy','fwBuild','dispatch'].includes(cmd)||
        cmd==='work'&&(!['inbox','list','previewPin','runPin','pinRecord','history'].includes(op)||
          op==='runPin'&&body.provider!=='local'))logs.writes.push([cmd,op])
    })
    const side=page.getByLabel('工程区',{exact:true}),draft=page.getByLabel('对话草稿')
    const queue=page.getByRole('dialog',{name:'待处理'})
    const consent=page.getByRole('dialog',{name:'复核范围'})
    const click=(word,scope=page)=>button(scope,word).click()
    const snap=word=>shot(name+'-'+word)
    try{await fn({page,click,side,queue,draft,consent,sends,snap})}
    catch(e){await snap('fault');console.log('UI',e.message.slice(0,330));throw e}
  })
}
async function normal(origin,v,x,kind,rows){
  const next=()=>work(v,'previewPin',{ref:x.ref,provider:'local'})
  const number=rows('bp_attempts').length
  await refuse(A,kind+' · 离线明确拒绝使用 Codex',()=>work(v,'previewPin',{provider:'codex',ref:x.ref}),/AUTH_REQUIRED/)
  const allowed=await next()
  const payload=fields(x.ref,allowed)
  await refuse(A,kind+' · 挑邻脚与原标签不符，拒绝执行',()=>work(v,'runPin',{...payload,ref:{...x.ref,line:4}}),/STALE_BASE/)
  await refuse(A,kind+' · 未确认不能派发',()=>work(v,'runPin',{...payload,consent:false}),/SCOPE_DENIED/)
  check(A,kind+' · 准备阶段无任务、无外发，只包含一脚和一行',
    !allowed.connection.ready&&allowed.scope.lines.length===1&&allowed.scope.lines[0].line===5&&
    allowed.scope.networks.length===1&&allowed.scope.networks[0].pads.join()==='U1.43'&&
    !/SCL1|U1\.42|BP_SCL_PIN|草稿/.test(JSON.stringify(allowed.scope))&&number===rows('bp_attempts').length)
  await browser(origin,kind,async({page,side,click,consent,draft,sends,snap})=>{
    const first=page.locator('[data-turn="'+x.turn+'"]')
    await draft.evaluate(e=>e.setSelectionRange(2,5))
    await click('2 处引脚冲突',first)
    await side.locator('.ixLine[data-line="4"]').waitFor()
    await click('下一处',side)
    await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
    await click('请复核',side)
    await button(consent,'确认本机复核').waitFor()
    const scope=await consent.innerText()
    check(A,kind+' · 授权前清楚显示实际执行方、费用、只读范围和未连接状态',
      /本机规则/.test(scope)&&scope.includes('Codex 未连接')&&scope.includes('无外部调用费用')&&scope.includes('只读')&&
      scope.includes('U1.43')&&scope.includes('#define BP_SDA_PIN PB6')&&!/SCL1|U1\.42|BP_SCL_PIN|不得发送/.test(scope)&&
      !sends.length&&rows('bp_attempts').length===number)
    await snap('scope')
    await click('取消',consent)
    check(A,kind+' · 取消后保持第 43 脚，未派发或改写草稿',
      !sends.length&&rows('bp_attempts').length===number&&await draft.inputValue()===secret+43&&
      await side.locator('.ixLine[data-line="5"]').isVisible())
    x.jobs=[]
    for(const i of [1,2]){
      await click('请复核',side)
      await consent.getByText(new RegExp('第 '+i+' 轮')).first().waitFor()
      await click('确认本机复核',consent)
      const activity=side.locator('.prActivity').filter({hasText:'第 '+i+' 轮'})
      await activity.locator('[data-phase="returned"]').waitFor()
      const job=rows('bp_attempts').find(a=>a.thread===x.thread&&a.review?.proof===x.ref.proof&&a.epoch===i)
      const raw={item:job.requirement,request:job.request,thread:x.thread,attempt:job.id,epoch:i}
      check(A,kind+' · 第 '+i+' 轮确认只发一次本机请求，原稿未包含在内',
        sends.length===i&&job.review.ticket===sends[i-1].ticket&&sends[i-1].epoch===i&&rows('bp_attempts').length===number+i&&
        !JSON.stringify(sends).includes(secret)&&await draft.inputValue()===secret+43&&
        (await activity.innerText()).includes('引脚冲突仍在')&&(await activity.innerText()).includes('复核完成'))
      x.jobs.push(await verify(v,x,raw,kind))
    }
    await snap('outcome')
    await click('查看复核记录',side)
    const card=page.locator('[data-request="'+x.jobs[0].request+'"]')
    await card.locator('.prHistory>summary').click()
    await card.locator('[data-round="1"]').click()
    await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
    check(B,kind+' · 原对话的第一轮独立回看，第二轮未覆盖',
      await side.locator('.prActivity').getAttribute('data-attempt')===x.jobs[0].attempt&&
      await card.locator('[data-epoch="2"]').count()===1)
    await snap('first')
    await click('回到原消息',side)
    await frame(page)
    check(B,kind+' · 返回精确消息，仍为原对话及草稿',await first.evaluate(e=>e===document.activeElement)&&
      await draft.inputValue()===secret+43&&(await read(v)).thread.id===x.thread)
  })
}
async function cross(origin,v,x,y,kind){
  const denied=/SCOPE_DENIED|STALE_ATTEMPT/
  const list=(await work(v,'inbox',{filter:'attention'})).list
  for(const focus of [x,y]){
    const [first,next]=focus.jobs
    check(B,kind+' · 第 '+focus.no+' 脚两轮共用原任务，不混用运行编号',
      first.item===next.item&&first.request===next.request&&first.attempt!==next.attempt&&first.epoch===1&&next.epoch===2&&
      list.some(r=>r.id===first.request&&r.thread===focus.thread&&r.title===title&&r.tasks[0].conflicts===1))
  }
  check(D,kind+' · 有结果与待我确认可同时看到未解决冲突',
    (await work(v,'inbox',{filter:'results'})).list.filter(r=>r.pinReview).length===2&&
    (await work(v,'inbox',{filter:'closed'})).list.every(r=>!r.pinReview)&&x.jobs[0].request!==y.jobs[0].request)
  for(const diff of [
    {thread:y.thread},{request:y.jobs[0].request},{item:y.jobs[0].item},{epoch:2},{attempt:x.jobs[1].attempt}
  ])await refuse(B,kind+' · 拒绝错配记录 '+Object.keys(diff)[0],()=>work(v,'pinRecord',{...x.jobs[0],...diff}),denied)
  await browser(origin,kind+'-switch',async({page,side,draft,queue,click,sends,snap})=>{
    for(const [target,idx,width] of [[x,0,1366],[y,1,390],[x,1,390],[y,0,1366]]){
      await page.setViewportSize({width,height:width===390?844:768})
      const job=target.jobs[idx]
      if(idx===0){
        await page.keyboard.press('F8')
        await click('复核记录',queue)
      }else{
        await page.keyboard.press('Control+k')
        await page.getByLabel('搜索内容').fill('复核记录')
        await page.locator('[data-action="records"]').click()
      }
      const row=queue.locator('[data-queue="'+job.request+'"]')
      await row.waitFor()
      await row.locator('summary').first().click()
      await row.locator('[data-round="'+job.epoch+'"]').click()
      await side.locator('.bpPadMark[data-pin="'+target.no+'"]:not([hidden])').waitFor()
      const active=side.locator('.prActivity')
      const turns=page.locator('[data-turn="'+target.turn+'"]')
      check(B,kind+' · '+width+' 像素，'+(idx?'搜索记录':'F8')+' 从另一同名对话回到 '+label(target.no)+' 第 '+job.epoch+' 轮',
        await active.getAttribute('data-attempt')===job.attempt&&await active.getAttribute('data-request-id')===job.request&&
        await side.locator('.ixLine[data-line="'+target.ref.line+'"]').isVisible()&&
        await side.locator('.ixChosen').getAttribute('data-proof')===target.ref.proof&&
        await turns.count()===1&&(await read(v)).thread.id===target.thread&&
        await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await snap('pin-'+target.no+'-'+job.epoch)
      await click('回到原消息',side)
      await frame(page)
      check(B,kind+' · 返回到原消息并接回各自草稿，无新增轮次',await turns.evaluate(e=>e===document.activeElement)&&
        await draft.inputValue()===secret+target.no&&!sends.length)
    }
    await page.keyboard.press('F8')
    await click('有结果',queue)
    await queue.locator('[data-queue="'+x.jobs[0].request+'"]').waitFor()
    check(D,kind+' · 有结果中保留冲突、批量分派和跨项目会审入口',
      await queue.locator('.prInbox').count()===2&&await button(queue,'批量分派').isVisible()&&
      await button(queue,'跨项目审批与会审').isVisible()&&(await queue.innerText()).includes('引脚冲突仍在'))
    await snap('results')
  })
}
async function lostAck(origin,v,kind,rows){
  const z=await prepare(v,43)
  const prior=rows('bp_attempts').length
  await browser(origin,kind+'-lost',async({page,click,consent,side,sends,snap})=>{
    const card=page.locator('.prTurn')
    let dropped=0
    await page.route(origin+'/api',async route=>{
      const {cmd,body}=route.request().postDataJSON()
      if(cmd!=='work'||body.op!=='runPin'||dropped)return route.continue()
      const response=await route.fetch()
      if(response.ok())dropped++
      await route.abort('failed')
    })
    await click(label(43),page.locator('.dCitations'))
    await click('请复核',side)
    await click('确认本机复核',consent)
    await consent.getByText(/未确认本轮是否受理/).waitFor()
    await snap('no-ack')
    await click('核对任务记录',consent)
    await card.locator('[data-phase="returned"]').waitFor()
    await page.reload()
    await card.locator('[data-phase="returned"]').waitFor()
    const jobs=rows('bp_attempts')
    check(C,kind+' · 注入异常 · 仅丢弃已受理的 HTTP 回执，重查、刷新不重复派发',
      sends.length===1&&dropped===1&&jobs.length===prior+1&&jobs.filter(j=>j.thread===z.thread).length===1&&
      await card.locator('[data-source="'+z.turn+'"]').count()===1&&(await read(v)).thread.ui.draft===secret+43)
  })
}
logs.boundaries={local:'Real rules and original teaching assets',adapter:'CodexRun protocol with offline transport fixture only',
  faults:'Dropped response, rejection, disconnect, late receipt, revocation, restart and reconciliation',realHost:false}
await pair('0.8.7','0.8.6','pinreview',async ctx=>{
  const {kind,older,latest,zip,rows,root,pg}=ctx
  const security=()=>{
    const counts=['bp_grants WHERE withdrawn IS NULL','bp_outbox WHERE status<>\'closed\'','bp_native_plans','bp_native_heads','bp_native_log']
    return counts.map(table=>pg?Number(pg.psql('pinreview','SELECT count(*) FROM boardpilot.'+table)):
      connection(root,c=>c.prepare('SELECT count(*) n FROM '+table).get().n))
  }
  const {x,y,original,total}=await older(async(origin,v)=>{
    const y=await prepare(v,42),x=await prepare(v,43)
    const original=security(),total=rows('bp_attempts').length
    const n=await upgrade(origin,v,zip,B)
    check(B,kind+' · v0.8.7 的精确脚、稿、原件和原对话升级后接续',n.group.thread.ui.refs[0].proof===x.ref.proof&&
      n.group.thread.id===x.thread&&n.group.thread.ui.draft===secret+43&&n.p.files.fw.hash===fw&&n.p.files.geometry.hash===board&&
      rows('bp_attempts').length===total&&String(original)===String(security()))
    return {x,y,original,total}
  })
  await latest(async(origin,v)=>{
    await normal(origin,v,x,kind,rows)
    await select(v,y.thread)
    await direct(v,y,kind)
    check(B,kind+' · 同名对话四轮分别保存，两个任务均未占用其他授权',
      rows('bp_attempts').length===total+4&&String(original)===String(security()))
  })
  await latest(async(origin,v)=>{
    check(C,kind+' · 服务退出重开无自动派发，仍在原对话',
      rows('bp_attempts').length===total+4&&v.group.thread.id===y.thread&&v.group.thread.ui.refs[0].proof===y.ref.proof)
    await cross(origin,v,x,y,kind)
    await lostAck(origin,v,kind,rows)
    const after=await current(origin)
    check(D,kind+' · 本机实跑五轮，未改工程、固件、授权、外发或生产记录',
      rows('bp_attempts').length===total+5&&after.p.seq===v.p.seq&&after.p.files.fw.hash===fw&&after.p.files.geometry.hash===board&&
      JSON.stringify(after.p.pending)===JSON.stringify(v.p.pending)&&String(original)===String(security())&&!logs.writes.length)
  })
  await contract({...ctx,ref:x.ref})
  check(C,kind+' · 契约测试结束没有活动许可、发件或新增副本',String(original)===String(security()))
})
