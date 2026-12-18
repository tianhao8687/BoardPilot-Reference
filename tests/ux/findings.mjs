// npm run ui:findings. Each scenario uses an independent copy of the teaching library.
import {readFileSync} from 'node:fs'
import {run,button} from './support.mjs'
import {desk} from '../refactor/helpers.mjs'
import {review,stockFindings} from '../../core/findings.mjs'
import {purchase} from '../../core/request.mjs'
import {parseParts} from '../../core/sources.mjs'

const plain='本地算 360 块板的 C8 缺料。'
const five='请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。本机核对 I2C1 固件引脚。'+plain+'只给我看方案。不要改固件。查一下样机记录。'
const scope={controller:'I2C1',nets:['SCL1','SDA1']}
const task=(r,role)=>r.items.find(t=>t.role===role)
const read=async(d,id)=>(await d.list()).list.find(r=>r.id===id)
async function execute(d,t){
  if(t.provider!=='local')throw Error('Offline local task required')
  await d.work('start',{item:t.id,epoch:t.epoch})
  return d.end(t.id)
}
async function compute(d,source){
  const r=await d.plan(source,scope)
  for(const t of r.items)if(['signal','procurement'].includes(t.role))await execute(d,t)
  return read(d,r.id)
}
const tag=(root,key,id)=>root.locator('[data-'+key+'="'+id+'"]')
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
const seen=node=>node.evaluate(el=>{
  const a=el.getBoundingClientRect(),b=el.closest('.dScroll,.waQueue>div')?.getBoundingClientRect()
  const top=b?.top??0,bottom=b?.bottom??innerHeight
  return a.width>0&&a.top>=top-1&&a.bottom<=bottom+1&&a.left>=0&&a.right<=innerWidth&&el.contains(document.elementFromPoint(a.left+a.width/2,a.top+a.height/2))
})
function view(page){
  return page.evaluate(()=>{
    const w=document.querySelector('iframe')?.contentWindow
    if(!w?.__ev?.shell?.camera)return null
    return {camera:w.__ev.shell.camera.getView(),selection:w.__ev.shell.selected?.id,layers:w.easyedaViewer.listLayers().map(t=>[t.id,t.visible])}
  })
}
const allowed=process.argv.slice(2)
for(const [name,screen] of [['desktop',{}],['zoom',{zoom:1.25}],['touch',{width:390,height:844,touch:true}]]){
  if(allowed.length&&!allowed.includes(name))continue
  await run('findings-'+name,async({page,app,p,group,visit,check,shot,receipt})=>{
    const d=await desk(app,p,group.thread.id)
    const solo=await compute(d,plain),req=await compute(d,five)
    const buyer=task(req,'procurement'),pins=task(req,'signal')
    const inbox=await d.work('inbox',{filter:'attention'})
    const supply=id=>inbox.list.find(r=>r.id===id)?.tasks.find(t=>t.role==='procurement')
    check('B1','只核算采购也留在待我确认，执行记录仍为已核对',
      !solo.complete&&task(solo,'procurement').state==='verified'&&supply(solo.id)?.assessment.stock[0].gap===160)
    check('B1','同轮问题摘要来自同一份资料',JSON.stringify(supply(req.id).assessment)===JSON.stringify(review(buyer))&&
      review(pins).conflicts===2&&buyer.result.rows[0].rows[0].stock===200)
    const draft='需保留的装配草稿。'
    const saved=(await d.call('threads',{thread:d.thread})).thread
    await d.call('thread',{thread:d.thread,version:saved.version,op:'save',ui:{...saved.ui,draft}})
    await visit()
    const card=tag(page,'request',req.id),outcome=card.locator('.bpOutcome')
    const detail=tag(card,'item',buyer.id),gap=button(outcome,'160')
    const focus=async node=>{await node.evaluate(e=>e.scrollIntoView({block:'start'}));await frame(page)}
    const press=async node=>screen.touch?node.tap():node.click()
    const click=async(text,root=page)=>press(button(root,text))
    const scroll=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
    const draftUI=page.getByLabel('对话草稿')
    const dialog=page.getByRole('dialog',{name:'待处理',exact:true})
    const assertQuote=async root=>{
      const formula=root.locator('.ixMath')
      await formula.waitFor()
      const source=root.locator('.ixLine[data-line="2"]')
      return (await formula.innerText()).includes('360 × 1 − 200 = 160')&&/C8,.*200,12/.test(await source.innerText())
    }
    receipt.screen=await page.evaluate(()=>[outerWidth,innerWidth,innerHeight,devicePixelRatio])
    await gap.waitFor()
    if(page.viewportSize()?.width!==390&&await page.locator('iframe').count())
      await page.waitForFunction(()=>!!document.querySelector('iframe')?.contentWindow?.__ev?.shell?.camera&&!document.querySelector('.dDrawing:not(.dOff) .dOverlay'))
    await focus(card)
    const text=await outcome.innerText()
    check('B1','聊天同时看见冲突、C8 缺 160 颗与执行记录',text.includes('2 处引脚冲突')&&/C8\s*缺\s*160\s*颗/.test(text)&&text.includes('已核对'))
    check('B4','五项只核对两项，首屏明确剩余三项未执行',text.includes('已核对 2 项，另有 3 项尚未执行')&&
      await seen(outcome.locator('.bpCount span'))&&await seen(gap)&&await seen(button(outcome,'2 处引脚冲突')))
    const prior=await scroll(),camera=await view(page)
    await shot('01-status')
    await press(gap)
    check('B2','点聊天数字一次看到算式和报价第 2 行',await assertQuote(page))
    await click('关闭并返回原句')
    await frame(page)
    check('B2','原句、焦点、草稿、图纸和滚动位置保持',
      await draftUI.evaluate(e=>document.activeElement===e)&&Math.abs(await scroll()-prior)<3&&
      (await card.locator('.dRequest').innerText())===five&&await draftUI.inputValue()===draft&&JSON.stringify(await view(page))===JSON.stringify(camera))
    await press(tag(card,'task',buyer.id))
    check('B1','原任务单列核算与缺料，不用绿色通过图标',/C8\s*缺\s*160\s*颗/.test(await detail.innerText())&&
      (await detail.innerText()).includes('已核对')&&!await detail.locator('.waGreen').count())
    await click('160',detail)
    check('B2','原任务数字也能直接打开报价',await assertQuote(page))
    await click('关闭并返回原句')
    await click('待处理')
    const pending=tag(dialog,'queue',req.id),single=tag(dialog,'queue',solo.id)
    const num=button(pending,'160')
    await num.waitFor()
    check('B1','仅查采购和多项委托均能从待处理找到缺口',await button(single,'160').isVisible()&&/C8\s*缺\s*160\s*颗/.test(await pending.innerText())&&
      (await tag(dialog,'queue-item',buyer.id).innerText()).includes('已核对'))
    check('B2','优先待处理问题，其他任务默认折叠且仍能进入原委托',await tag(dialog,'queue-item',pins.id).isVisible()&&
      await pending.locator('.bpRecords:not([open])').count()===1&&await button(pending,'进入原委托').isVisible())
    await num.scrollIntoViewIfNeeded()
    await frame(page)
    await shot('02-inbox')
    const y=()=>dialog.evaluate(el=>el.firstElementChild.scrollTop)
    const original=await y()
    await press(num)
    const quote=page.getByRole('dialog',{name:'缺口与报价原行'})
    check('B2','待处理数字一次进入原行，未换对话',await assertQuote(quote))
    await shot('03-calculation')
    await click('返回待处理',quote)
    await frame(page)
    check('B2','返回待处理保留原卡片位置、焦点与草稿',Math.abs(await y()-original)<3&&
      await num.evaluate(e=>e===document.activeElement)&&await draftUI.inputValue()===draft)
    await press(tag(dialog,'queue-item',buyer.id))
    await page.waitForFunction(id=>document.activeElement.dataset.item===id,buyer.id)
    check('B2','待处理原任务入口跳到正确记录',await detail.evaluate(e=>document.activeElement===e))
    await failures({page,card,req,shot,check,receipt,focus})
    check('B4','没有派发外部任务、改板、写入批注或更改版次',!receipt.mutations.length&&(await app.act('state',p.id)).p.seq===p.seq)
  },screen)
}

async function failures({page,card,req,shot,check,receipt,focus}){
  // Replay status events in this page only. Do not invoke any provider or interrupt any real job.
  receipt.events='synthetic browser status replay'
  await page.route('**/api',async route=>{
    const data=route.request().postDataJSON()
    if(data.cmd!=='work'||data.body?.op!=='list')return route.fallback()
    const response=await route.fetch(),json=await response.json()
    const one=json.list.find(r=>r.id===req.id)
    for(const [role,state,phase,reason] of [['layout','planned'],['silk','blocked','failed'],['signal','blocked','unknown','TIMEOUT'],
        ['procurement','active','stopping'],['bench','active','running']]){
      const t=task(one,role)
      Object.assign(t,{state,provider:'codex',reason,attempts:phase?[{id:'offline-'+role,provider:'codex',state:phase,role,created:req.at,reason}]:[]})
    }
    return route.fulfill({response,json})
  })
  await page.reload()
  const panel=card.locator('.bpOutcome')
  const stop=button(panel,'停止本地接纳')
  await stop.waitFor()
  await focus(card)
  check('B4','停止操作不依赖展开，停止中不宣称已停止',await seen(stop)&&
    (await panel.innerText()).includes('等待停止回执')&&!await button(panel,'160').count()&&
    !(await card.locator('.bpRecords').first().evaluate(e=>e.open)))
  for(const label of ['待授权','执行失败','先核对执行记录','等待停止回执']){
    const action=panel.locator('[data-task]').filter({hasText:label}).first()
    await action.scrollIntoViewIfNeeded()
    check('B4','明细收起仍可处理 · '+label,await seen(action))
  }
  check('B4','无横向溢出',await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.bpOutcome')].every(el=>el.scrollWidth<=el.clientWidth+2)))
  await shot('04-exceptions')
}

if(!allowed.length||allowed.includes('stock'))await run('findings-stock',async({page,app,p,group,visit,check,shot,click,receipt})=>{
  const d=await desk(app,p,group.thread.id)
  const req=await compute(d,five)
  const original=task(req,'procurement')
  const hidden=review({...original,restricted:true})
  check('B3','受限结果没有缺口数字或引用',!hidden.stock.length&&!hidden.checked&&hidden.open&&
    !review({...task(req,'signal'),attempts:[{state:'returned',restricted:true}]}).conflicts)
  const csv=readFileSync('fixtures/refactor/Qwiic-C8-exercise.csv','utf8')
  const fake=part=>stockFindings(purchase({...p,parts:[{...parseParts(csv)[0],...part}]},plain))[0]
  check('B3','拒绝报价不把原数字带回摘要',fake({status:'denied'}).label.includes('无权')&&!fake({status:'denied'}).row)
  const deadline=Date.now()+120000
  const temp=purchase({...p,parts:[{...p.parts[0],expiresAt:new Date(deadline).toISOString()}]},plain)
  const expired=stockFindings(temp,deadline)[0]
  check('B3','有效期边界立即撤掉原缺口与依据',stockFindings(temp,deadline-1)[0].gap===160&&
    expired.label.includes('过期')&&!expired.row&&expired.gap==null)
  const base=[...p.parts]
  let current=p
  async function amend(text){
    const data={kind:'parts',name:'teaching-quote.csv',base64:Buffer.from(text).toString('base64')}
    current=(await app.act('import',current.id,current.seq,data)).p
    return desk(app,current,d.thread)
  }
  const refresh=async(desk,prior)=>{
    const r=await desk.work('revise',{change:'refresh',previous:prior.id,base:(await desk.list()).base,confirm:true})
    return read(desk,r.request)
  }
  const changed=await amend(csv.replace(',200,12,',',400,12,'))
  const old=await read(changed,req.id)
  const info=review(task(old,'procurement'))
  check('B3','更换库存后只提示复核，原任务保留历史缺口',info.stock[0].label.includes('复核')&&info.stock[0].gap==null&&
    task(old,'procurement').result.rows[0].rows[0].gap===160&&review(task(old,'signal')).conflicts===2)
  const next=await refresh(changed,req)
  check('B3','新资料到来没有重发或擅自解除缺料',review(task(next,'procurement')).stock[0].label.includes('尚未解除')&&
    next.items.every(t=>!t.attempts.length)&&review(task(next,'signal')).conflicts===2)
  await visit()
  const block=id=>tag(page,'request',id).locator('.bpOutcome')
  await block(next.id).locator('.bpStock').filter({hasText:/缺料尚未解除/}).waitFor()
  await shot('01-recheck')
  await execute(changed,task(next,'procurement'))
  const after=await read(changed,next.id),latest=review(task(after,'procurement'))
  const queue=(await changed.work('inbox',{filter:'attention'})).list
  const found=queue.find(v=>v.id===next.id)
  check('B3','实算补齐只解除采购提醒，引脚问题仍需处理',!latest.open&&latest.stock[0].gap===0&&
    !queue.some(v=>v.id===req.id)&&found?.tasks.find(t=>t.role==='signal')?.conflicts===2&&
    !found.tasks.find(t=>t.role==='procurement').assessment.open&&!after.complete)
  await page.reload()
  const card=block(next.id)
  await card.getByText(/账面缺口 0 颗/).first().waitFor()
  check('B3','旧委托与原核算可回查，新结论不复用缺口',!await button(card,'160').count()&&
    (await tag(page,'request',req.id).innerText()).includes('历史委托')&&(await read(changed,req.id)).successor===next.id)
  await shot('02-restocked')
  await click('2 处引脚冲突',card)
  await page.locator('.ixLine[data-line="4"]').waitFor()
  check('B3','未变的本机引脚结果仍能打开原行，未授权重跑',task(after,'signal').inherited?.attempt===task(req,'signal').attempts[0].id)
  await click('关闭并返回原句')
  const enough=await compute(changed,plain)
  check('B3','只有新核算确实足量的纯采购委托进入已核验',enough.complete&&
    (await changed.work('inbox',{filter:'closed'})).list.some(v=>v.id===enough.id))
  const rows=['ref,part,qty,fitted,stock,unit_fen,source,status,valid_until',
    'C8,POOL,1,yes,400,12,教学库存,catalog,','C7,POOL,1,yes,400,12,教学库存,catalog,',
    'C6,UNKNOWN,1,yes,,12,教学库存,catalog,','C5,OLD,1,yes,5,12,教学库存,catalog,2000-01-01',
    'C4,DNP,1,no,,12,教学库存,catalog,']
  const pool=await amend(rows.join('\n'))
  const all=await compute(pool,'本地按 360 块板核算 C8、C7、C6、C5、C4 库存。')
  const facts=review(task(all,'procurement')).stock
  receipt.supply=facts.map(({refs,pooled,label})=>({refs,pooled,label}))
  const get=ref=>facts.find(v=>v.refs?.includes(ref))
  check('B3','多个位号共享同一份库存，720 颗需量只减一次 400',get('C8')?.pooled&&get('C8')===get('C7')&&
    get('C8').gap===320&&task(all,'procurement').result.rows.slice(0,2).every(o=>o.rows[0].gap===0))
  check('B3','未知与过期不作零，无需装配单列',get('C6')?.label==='库存未知'&&get('C6').gap===null&&
    get('C5')?.label.includes('过期')&&!get('C5').row&&get('C4')?.label==='无需装配'&&!get('C4').open)
  await page.reload()
  const combined=block(all.id)
  await button(combined,'320').waitFor()
  await combined.evaluate(e=>e.scrollIntoView({block:'center'}))
  const summary=await combined.innerText()
  check('B3','合并缺口、未知、过期、不装分开显示，无虚假足量结果',/合并库存/.test(summary)&&
    ['320','库存未知','报价过期','无需装配'].every(s=>summary.includes(s))&&!summary.includes('账面缺口 0 颗'))
  await shot('03-pool')
  await click('320',combined)
  const proof=page.locator('[data-object="price"]')
  check('B3','合并依据包含两条原文，不回落到单个库存',(await proof.innerText()).includes('360 × 2 − 400 = 320')&&
    (await proof.locator('.ixLine').allTextContents()).every((v,i)=>v.includes(i?'C7,POOL':'C8,POOL'))&&await proof.locator('.ixLine').count()===2)
  await shot('04-pool-lines')
  check('B3','只更新临时库教学报价，图纸固件与起始数据不变',
    current.files.fw.hash===p.files.fw.hash&&current.files.geometry.hash===p.files.geometry.hash&&base[0].stock===200&&
    !receipt.mutations.length)
})
