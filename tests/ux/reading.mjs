import {run,button} from './support.mjs'
import {desk} from '../refactor/helpers.mjs'
const instructions='请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。本机核对 I2C1 固件引脚。本地算 360 块板的 C8 缺料。只给我看方案。不要改固件。'
const scope={controller:'I2C1',nets:['SCL1','SDA1']}
async function compute(d,text){
  const req=await d.plan(text,scope)
  for(const role of ['signal','procurement']){
    const item=req.items.find(t=>t.role===role)
    await d.work('start',{item:item.id,epoch:0})
    await d.end(item.id)
  }
  return (await d.list()).list.find(r=>r.id===req.id)
}
const visible=el=>el.evaluate(e=>{
  const box=e.getBoundingClientRect(),p=e.closest('.dScroll').getBoundingClientRect()
  return box.top>=p.top&&box.bottom<=p.bottom&&box.height>0
})

await run('reading',async({page,app,p,group,visit,check,shot,click,receipt})=>{
  const d=await desk(app,p,group.thread.id)
  const four=await compute(d,instructions)
  const five=await compute(d,instructions+'查一下样机记录。')
  const article=req=>page.locator('[data-request="'+req.id+'"]')
  const locate=async req=>{
    const a=article(req)
    await a.waitFor()
    await a.evaluate(e=>e.scrollIntoView({block:'start'}))
    return a
  }
  await visit()
  for(const req of [four,five]){
    const card=await locate(req)
    const n=req===four?4:5
    const findings=card.locator('.bpOutcome')
    check('U09','声明 '+n+' 项且逐项可达',await findings.locator('[data-task]').count()===n&&await card.locator('.waItem').count()===n)
    const pins=button(findings,'2 处引脚冲突'),gap=button(findings,'160')
    check('U09',n+' 项首屏看清冲突和缺料数',await visible(pins)&&await visible(gap)&&
      (await findings.innerText()).includes('固件未改')&&!(await findings.innerText()).includes('已解决')&&!req.complete)
    check('U09','执行记录和转交默认折叠',!await card.locator('.bpRecords').first().evaluate(e=>e.open)&&!await card.locator('.waHistory').first().isVisible())
    if(n===5){
      receipt.visible=[await visible(pins),await visible(gap)]
      await shot('01-five')
      await pins.click()
      await page.locator('.ixLine[data-line="4"]').waitFor()
      check('U01','结论链接直接到证据',await page.locator('.ixHead').innerText().then(s=>s.includes('SCL1')))
      await click('关闭并返回原句')
      await gap.click()
      check('U03','缺口直达 360 颗用料及 200 颗库存',(await page.locator('.ixMath').innerText()).includes('360 × 1 − 200 = 160'))
      await click('关闭并返回原句')
    }
  }
  const card=article(five)
  const line=role=>card.locator('[data-task="'+five.items.find(t=>t.role===role).id+'"]')
  const item=role=>card.locator('[data-item="'+five.items.find(t=>t.role===role).id+'"]')
  await line('signal').click()
  const log=item('signal').locator('details').filter({hasText:'运行记录'}).first()
  await log.locator('summary').first().click()
  check('U09','从具体问题找到该轮日志',await log.locator('.waHistory').isVisible()&&(await log.innerText()).includes(five.items.find(t=>t.role==='signal').attempts[0].id))
  const position=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
  // Compare the same column width before and after focus mode.
  if(await button(page,'打开工程区').isVisible())await click('打开工程区')
  await log.locator('summary').first().evaluate(e=>e.scrollIntoView({block:'center'}))
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  const before=await position()
  const y=async()=>Math.round((await log.locator('summary').first().boundingBox()).y)
  const lineBefore=await y()
  await click('专注看板')
  await click('恢复对话')
  check('U09','专注看板返回原始段落',await log.locator('.waHistory').isVisible()&&Math.abs(await position()-before)<3&&Math.abs(await y()-lineBefore)<3)
  // Reproduce terminal and ambiguous provider events only in the browser. No external executor is started.
  let scenario='offline'
  receipt.eventSource='synthetic offline UI events'
  await page.route('**/api',async route=>{
    const data=route.request().postDataJSON()
    if(data.cmd!=='work'||data.body?.op!=='list')return route.fallback()
    const response=await route.fetch()
    const json=await response.json()
    const selected=json.list.find(r=>r.id===five.id)
    if(!selected)return route.fulfill({response})
    const task=role=>selected.items.find(t=>t.role===role)
    const fixture=(role,state,stage,reason)=>{
      const t=task(role)
      Object.assign(t,{state,reason,result:null,provider:'codex',epoch:stage?1:0,
        attempts:!stage?[]:[{id:'offline-'+role,provider:'codex',role,state:stage,epoch:1,created:five.at,input:'offline-only',reason}]})
    }
    fixture('layout','blocked',null,'AUTH_REQUIRED · 离线样例，当前账号缺少授权')
    fixture('silk','blocked','failed','VERIFY_FAILED · 丝印证据不完整')
    fixture('signal','blocked','unknown','TIMEOUT · 未收到终态回执')
    task('procurement').state='stale'
    fixture('bench','active',scenario==='offline'?'running':'stopping','离线界面状态')
    return route.fulfill({response,json})
  })
  await page.reload()
  await line('signal').filter({hasText:'先核对执行记录'}).waitFor()
  await locate(five)
  check('U08','首屏保留运行中停止入口',await visible(button(card,'停止本地接纳')))
  check('U08','失效轮次无本版库存或旧冲突',!await card.locator('.bpOutcome .ixLink').count()&&(await line('procurement').innerText()).includes('已失效'))
  check('U08','并列显示未授权、失败和状态未知',/未授权/.test(await line('layout').innerText())&&/失败/.test(await line('silk').innerText())&&/先核对执行记录/.test(await line('signal').innerText()))
  await shot('02-offline-events')
  for(const [role,reason] of [['layout','当前账号缺少授权'],['silk','丝印证据不完整'],['signal','未收到终态回执']]){
    await line(role).click()
    const row=item(role)
    check('U08','一次点到实际原因 · '+role,await row.evaluate(el=>el===document.activeElement)&&
      (await row.innerText()).includes(reason)&&await visible(row.locator('.bpCause')))
  }
  check('U08','超时先对账，禁止直接执行或加预算',await button(item('signal'),'核对原生历史').isVisible()&&!await item('signal').getByRole('button',{name:/复算|预算|再次|外发范围/}).count())
  scenario='stopping'
  await card.locator('.bpRunning').filter({hasText:'远端状态未知'}).waitFor()
  check('U08','收到中断请求与远端停止明确区分',/等待停止回执/.test(await card.locator('.bpRunning').innerText())&&!/已停止运行/.test(await card.locator('.bpRunning').innerText()))
  check('U06','离线复核未发外部任务，未写板',receipt.mutations.length===0&&(await app.act('state',p.id)).p.seq===p.seq)
})
