import {run,button} from './support.mjs'
import {desk} from '../refactor/helpers.mjs'
const snapshot=async(page,action)=>page.locator('iframe').first().evaluate((frame,action)=>{
 const w=frame.contentWindow,v=w.easyedaViewer,c=w.__ev.shell.camera
 const layers=()=>v.listLayers().map(({id,visible})=>[id,visible])
 if(action){
   c.zoomAt(165,125,1.45)
   const first=v.listLayers().find(r=>r.visible)
   if(first)v.setLayerVisible(first.id,false)
 }
 const view=c.getView(),doc=v.getContext().currentDocument?.id
 return {view,doc,layers:layers(),title:document.querySelector('.dSpotText b')?.innerText}
},action)
const difference=(a,b)=>Math.max(...Object.keys(a.view).map(k=>Math.abs(a.view[k]-b.view[k])))
const sameLayers=(a,b)=>JSON.stringify(a.layers)===JSON.stringify(b.layers)
const settle=async page=>{
 await page.locator('.dDrawing:not(.dOff) .dSpotText b').filter({hasText:'C8'}).first().waitFor()
 await page.waitForFunction(()=>document.querySelector('.dDrawing:not(.dOff) .dOverlay')===null)
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
}
async function measure(page,t,click){
 if(await button(page,'打开工程区').isVisible())await click('打开工程区')
 await settle(page)
 const base=await snapshot(page,true)
 const times=[]
 const pins=button(t,'2 处引脚冲突')
 for(let i=0;i<3;i++){
   await page.evaluate(()=>{
     window.measureRef=null
     const watch=()=>{
       const start=performance.now()
       const observer=new MutationObserver(()=>{
         if(!document.querySelector('.ixHead'))return
         observer.disconnect()
         const feedback=performance.now()-start
         requestAnimationFrame(()=>{window.measureRef={feedback,frame:performance.now()-start}})
       })
       observer.observe(document.querySelector('.dEngineering'),{subtree:true,childList:true})
     }
     document.addEventListener('click',watch,{once:true,capture:true})
   })
   await pins.click()
   await page.locator('.ixLine[data-line="4"]').waitFor()
   await page.waitForFunction(()=>!!window.measureRef)
   times.push(await page.evaluate(()=>window.measureRef))
   await click('关闭并返回原句')
   await settle(page)
 }
 const after=await snapshot(page)
 await click('工程工具')
 await page.locator('.dMatches button').filter({has:page.getByText('物料与采购',{exact:true})}).click()
 await page.locator('.bpFullTool .page').waitFor()
 await click('回到工程对话')
 await settle(page)
 const returned=await snapshot(page)
 return {base,after,returned,times,closingError:difference(base,after),roundTripError:difference(base,returned),layers:sameLayers(base,returned)}
}

const filter=process.argv[2]||''
const original=(page,group)=>page.locator('[data-turn="'+group.turns.at(-1).id+'"]')
const include=id=>!filter||filter===id
if(filter&&!['desktop','phone','wide','zoom','measure'].includes(filter))throw Error('未知尺寸 '+filter)
if(filter==='measure')await run('measure',async({page,group,visit,click,check,receipt})=>{
  await visit()
  receipt.measure=await measure(page,original(page,group),click)
  const {times,closingError,roundTripError,layers}=receipt.measure
  console.log({times,closingError,roundTripError,layers})
  check('U02','关闭依据后的视野一致',closingError<.01)
  check('U09','全宽工具返回后视野和图层一致',roundTripError<.01&&layers)
})
const twoFrames=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
const uncovered=locator=>locator.evaluate(el=>{
 const r=el.getBoundingClientRect()
 const points=[[.5,.5],[.1,.2],[.9,.8]]
 return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&points.every(([x,y])=>
   el.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)))
})
const front=async el=>{
 await el.scrollIntoViewIfNeeded()
 await el.evaluate(t=>t.scrollIntoView({block:'center',inline:'nearest'}))
 return uncovered(el)
}
const metric=page=>page.evaluate(()=>({width:innerWidth,height:innerHeight,scale:devicePixelRatio,outerWidth,outerHeight}))
const noOverflow=page=>page.evaluate(()=>[...document.querySelectorAll('html,.studio,.dTop,.dScroll,.dReading,.dEngineering,.bpInputDialog,.dBar,.ixHead,.ixObject')].every(e=>!e.clientWidth||e.scrollWidth<=e.clientWidth+2))
async function sizes({width,height,zoom=1,touch=false,label}){
  if(!include(label))return
  await run(label,async({page,app,visit,p,group,check,shot,receipt,click})=>{
    await visit()
    receipt.screen=await metric(page)
    check('U10','核验视窗与实际缩放 '+label,zoom===1?receipt.screen.width===width&&receipt.screen.height===height:
      receipt.screen.scale===1.25&&receipt.screen.outerWidth===width&&receipt.screen.outerHeight===height)
    if(touch){
      check('U10','窄屏首次打开对话不加载查看器',await page.locator('iframe').count()===0)
      check('U10','390 像素可辨识本例完整对话名',await page.locator('.dTop .dCurrentName').evaluate(el=>el.scrollWidth<=el.clientWidth))
    }
    const turn=original(page,group)
    const pins=button(turn,'2 处引脚冲突')
    const press=async el=>touch?el.tap():el.press('Enter')
    await press(pins)
    const line=page.locator('.ixLine[data-line="4"]')
    await line.waitFor()
    await page.locator('.ixOpen .dSpotText b').filter({hasText:'已定位器件 U1'}).waitFor()
    const next=button(page,'下一处')
    check('U10','上一步、下一处与代码行在可读区',await noOverflow(page)&&await uncovered(next)&&await front(line))
    await shot('01-pins')
    await press(next)
    await page.locator('.ixLine[data-line="5"]').waitFor()
    check('U02','一次到下一处',/SDA1/.test(await page.locator('.ixHead').innerText()))
    if(touch)await button(page,'关闭并返回原句').tap()
    else await page.keyboard.press('Escape')
    await page.locator('.ixHead').waitFor({state:'hidden'})
    await twoFrames(page)
    check('U10',touch?'触屏返回能立即打字':'键盘焦点回到触发引用',
      await (touch?page.getByLabel('对话草稿'):pins).evaluate(el=>el===document.activeElement))
    await press(button(turn,'160'))
    const raw=page.locator('.ixObject .ixLine')
    check('U03','报价原行与缺口数字可读',await front(raw)&&await noOverflow(page)&&(await raw.innerText()).includes('C8,CL05'))
    await shot('02-quote')
    await press(button(page,'关闭并返回原句'))
    const details=turn.locator('.bpRecords summary').first()
    await press(details)
    const table=turn.locator('.dDelta').first()
    await table.waitFor()
    check('U10','报价表按单元格换行且没有被裁掉',await table.evaluate(el=>[...el.querySelectorAll('th,td')].every(c=>c.scrollWidth<=c.clientWidth+2)))
    check('U10','表头、数据与报价原始行可滚入可见区域',await front(table))
    await shot('03-table')
    const draft=page.getByLabel('对话草稿')
    await draft.fill('请核对 I2C2 固件引脚。')
    if(touch)await button(page,'发送').tap()
    else await draft.press('Enter')
    const latest=page.locator('[data-turn]').last()
    await press(button(latest,'补固件配置'))
    const box=latest.locator('.bpCompare')
    const fix=button(box,'选择 I2C2 对应配置')
    await fix.waitFor()
    await twoFrames(page)
    check('U04','错误与修正动作同时可见，错误目标不能确认',await uncovered(box)&&await uncovered(fix)&&await button(latest,'预览资料变化').isDisabled())
    if(zoom!==1)check('U10','缩放后修正、取消与禁用的预览按钮均完整可见',
      await button(latest,'预览资料变化').evaluate(e=>{
        const rect=e.closest('.dActions').getBoundingClientRect(),view=e.closest('.dScroll').getBoundingClientRect()
        return rect.top>=view.top&&rect.bottom<=view.bottom
      }))
    await shot('04-mismatch')
    await press(fix)
    const review=button(latest,'预览资料变化')
    check('U10','可滚动到预览操作，底栏未遮挡',await front(review)&&await noOverflow(page))
    await press(review)
    const save=button(latest,'保存并重新核对')
    check('U06','可读预览但未保存或外发',await front(save)&&!(await app.act('state',p.id)).p.fw.target.endsWith('I2C2'))
    await shot('05-preview')
    await page.keyboard.press('Escape')
    await button(latest,'取消').waitFor()
    await press(button(latest,'取消'))
    check('U10','取消后回到原问题，最多一个图纸查看器',await button(latest,'补固件配置').isVisible()&&await page.locator('iframe').count()<=1)
    const sent=[]
    page.on('request',r=>{
      if(r.method()!=='POST'||!r.url().endsWith('/api'))return
      const {cmd,body}=r.postDataJSON()
      if(cmd==='thread'&&body?.op==='check'||cmd==='work'&&body?.op==='plan')sent.push(cmd)
    })
    const value=()=>draft.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e===document.activeElement])
    await draft.fill('中文选字')
    receipt.ime=[await value()]
    await draft.dispatchEvent('compositionstart')
    await draft.press('Enter')
    receipt.ime.push(await value())
    await draft.dispatchEvent('compositionend')
    await draft.press('Shift+Enter')
    receipt.ime.push(await value(),sent)
    console.log(label,receipt.screen,receipt.ime)
    check('U07','输入法选字没有发出提问',sent.length===0&&receipt.ime[1][0]==='中文选字')
    check('U07','Shift+Enter 插入一个换行',await draft.inputValue()==='中文选字\n')
  },{width,height,zoom,touch})
}
if(include('desktop'))await run('desktop',async({page,app,p,group,visit,click,check,receipt,shot})=>{
  await visit()
  const t=original(page,group)
  receipt.screen=await metric(page)
  receipt.measure=await measure(page,t,click)
  const {times,closingError,roundTripError,layers}=receipt.measure
  console.log('desktop',receipt.screen,{times,closingError,roundTripError,layers})
  check('U10','1366 × 768 下无横向溢出',receipt.screen.width===1366&&receipt.screen.height===768&&await noOverflow(page))
  check('U02','关闭引脚依据后恢复缩放、视野和图层',closingError<.01&&sameLayers(receipt.measure.base,receipt.measure.after))
  check('U09','全宽物料返回后仍是原视野、图层和位号',roundTripError<.01&&layers&&receipt.measure.returned.title.includes('C8'))
  await page.emulateMedia({reducedMotion:'reduce'})
  const draft=page.getByLabel('对话草稿')
  const scroll=page.locator('.dScroll')
  const read=()=>draft.evaluate(el=>({value:el.value,start:el.selectionStart,end:el.selectionEnd,active:el===document.activeElement,top:document.querySelector('.dScroll').scrollTop}))
  const checkFocus=el=>el.evaluate(b=>b===document.activeElement)
  const selected=()=>page.locator('iframe').evaluate(f=>f.contentWindow.__ev.shell.selected?.id)
  const component=ref=>p.g.parts.find(x=>x.ref===ref).id
  const esc=async()=>{await page.keyboard.press('Escape');await twoFrames(page)}
  const math=page.locator('.ixObject[data-object="price"] .ixMath')
  const source=button(t,'160')
  const divider=page.getByRole('separator',{name:'调整对话和图纸宽度'})
  const split=()=>divider.evaluate(e=>Number(e.ariaValueNow))
  const initial=await split()
  await divider.press('ArrowRight')
  await twoFrames(page)
  const width=await split()
  check('U10','键盘可调分栏，保留焦点',width>initial&&await checkFocus(divider))
  await click('固定图纸')
  const fixed=await snapshot(page)
  await click('2 处引脚冲突',t)
  await page.locator('.ixLine[data-line="4"]').waitFor()
  await page.locator('.bpPinned').waitFor()
  check('U02','固定图纸时核对 U1 不改选中的 C8',await selected()===component('C8')&&difference(fixed,await snapshot(page))<.01)
  await shot('01-pinned')
  await esc()
  await click('取消固定图纸')
  await settle(page)
  // Delay a local response without changing the resolver's answer.
  async function delayPart(){
    const gate=Promise.withResolvers(),held=Promise.withResolvers()
    const slow=async route=>{
      const {cmd,body}=route.request().postDataJSON()
      if(cmd!=='inspectReference'||body?.kind!=='part')return route.fallback()
      const response=await route.fetch()
      held.resolve()
      await gate.promise
      await route.fulfill({response})
    }
    await page.route('**/api',slow)
    await click('C8',t)
    await page.locator('.ixHead').waitFor()
    const timeout=setTimeout(()=>held.reject(Error('器件请求没有返回')),6500)
    try{await held.promise}finally{clearTimeout(timeout)}
    await click('160',t)
    await math.waitFor()
    return async()=>{
      const late=page.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().body?.kind==='part')
      gate.resolve()
      await (await late).finished()
      await twoFrames(page)
      await page.unroute('**/api',slow)
    }
  }
  const finish=await delayPart()
  check('U11','前一条器件请求挂起时，后点的缺口先显示',(await math.innerText()).includes('360 × 1 − 200 = 160'))
  await finish()
  check('U11','较早的 C8 迟到后不能盖掉缺口',await math.isVisible()&&!await page.locator('.ixObject[data-object="part"]').count())
  await click('SCL1',t)
  const net=page.locator('.ixObject[data-object="net"]')
  await net.waitFor()
  check('U03','新引用的板端正确，允许退回上一条依据',(await net.innerText()).includes('U1.42')&&await button(page,'返回上一条依据').isVisible())
  await click('进入网络核对')
  await page.locator('.bpFullTool .page').waitFor()
  await click('回到工程对话')
  await net.waitFor()
  check('U09','网络工具返回到同一条网络依据',(await net.innerText()).includes('U1.42'))
  await shot('02-history')
  await esc()
  await math.waitFor()
  check('U10','第一次 Esc 返回缺口，不跳回迟到的 C8',await button(page,'关闭并返回原句').isVisible())
  await esc()
  await settle(page)
  check('U10','第二次 Esc 关闭右栏依据并把焦点给原数字',await checkFocus(source)&&await split()===width)
  await page.keyboard.press('Tab')
  check('U10','原句可继续用键盘向下阅读',await t.evaluate(e=>e.contains(document.activeElement)&&document.activeElement.matches(':focus-visible')))
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await math.waitFor()
  await esc()
  await settle(page)
  check('U10','用 Tab、Enter 和 Esc 打开并返回同一引用',await checkFocus(source))
  const other=group.all.find(x=>x.project===p.id&&x.kind==='procurement')
  const choose=id=>page.locator('[data-thread="'+id+'"] .dTitle').click()
  await draft.fill('保留原来的引脚与选区')
  await draft.evaluate(e=>e.setSelectionRange(1,5))
  const context=page.getByText('查看工程初始检查',{exact:true})
  if(await context.isVisible())await context.click()
  await scroll.evaluate(e=>e.scrollTop=90)
  await twoFrames(page)
  const start=await read()
  await page.locator('iframe').evaluate(f=>f.contentWindow.easyedaViewer.selectByDesignators(['U1']))
  const first=await snapshot(page)
  check('U02','在查看器中另选 U1，保留非零滚动位置',await selected()===component('U1')&&start.top>0)
  await choose(other.id)
  await t.waitFor({state:'hidden'})
  if(await button(page,'打开工程区').isVisible())await click('打开工程区')
  await settle(page)
  const second=await snapshot(page)
  check('U05','另一个对话不继承原图层、选区和草稿',!sameLayers(first,second)&&await selected()===component('C8')&&await draft.inputValue()!==start.value)
  await draft.fill('采购的独立草稿')
  await draft.evaluate(e=>e.setSelectionRange(2,6))
  // Prepare a local plan in the inactive conversation. Only its list delivery is delayed.
  const d=await desk(app,p,group.thread.id)
  const req=await d.plan('按 360 块板核算 C8 库存。',{},'local')
  const saved=(await d.call('threads',{thread:d.thread})).thread
  await d.call('thread',{op:'save',thread:d.thread,version:saved.version,ui:{draft:start.value}})
  let reveal=false,delayed=false
  const delayList=async route=>{
    const {cmd,body}=route.request().postDataJSON()
    if(reveal||cmd!=='work'||body.op!=='list'||body.thread!==d.thread)return route.fallback()
    const response=await route.fetch()
    const json=await response.json()
    delayed=json.list.some(r=>r.id===req.id)
    json.list=json.list.filter(r=>r.id!==req.id)
    await route.fulfill({response,json})
  }
  await page.route('**/api',delayList)
  await choose(group.thread.id)
  await t.waitFor()
  await page.locator('.dSpotText b').filter({hasText:'U1'}).waitFor()
  await twoFrames(page)
  const back=await snapshot(page)
  const state=await read()
  receipt.switching={start,state,viewError:difference(first,back),layers:sameLayers(first,back)}
  console.log('switch',receipt.switching)
  check('U02','切换对话恢复人工选区、图层、视野和分栏',await selected()===component('U1')&&sameLayers(first,back)&&difference(first,back)<.01&&await split()===width)
  check('U11','切回后草稿、文字选区与对话滚动位置正确',state.value===start.value&&state.start===start.start&&state.end===start.end&&Math.abs(start.top-state.top)<2)
  const finishDuringEdit=await delayPart()
  await draft.focus()
  await draft.evaluate(e=>e.setSelectionRange(2,7))
  const before=await read()
  reveal=true
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  const arrived=page.locator('[data-request="'+req.id+'"]')
  await arrived.waitFor({state:'attached'})
  await page.locator('.dNewer').waitFor()
  await finishDuringEdit()
  check('U11','快速连点且有新任务到达，最后的缺口仍可读',await math.isVisible()&&!await page.locator('.ixObject[data-object="part"]').count())
  const after=await read()
  receipt.background={before,after,delayed}
  check('U11','后台计划到达时保留焦点、草稿、文字选区和滚动',delayed&&before.active&&JSON.stringify(before)===JSON.stringify(after))
  check('U10','新结果按钮不遮挡阅读区域和输入框',await page.locator('.dNewer').evaluate(e=>{
    const r=e.getBoundingClientRect()
    return r.top>=document.querySelector('.dScroll').getBoundingClientRect().bottom&&r.bottom<=document.querySelector('.dComposer').getBoundingClientRect().top
  }))
  await shot('03-background')
  await esc()
  await page.locator('.dSpotText b').filter({hasText:'U1'}).waitFor()
  await twoFrames(page)
  check('U02','乱序返回后原图纸仍为手选 U1 和原视野',await selected()===component('U1')&&difference(first,await snapshot(page))<.01)
  await click('有新结果')
  check('U11','主动查看才滚动到新卡片',await arrived.evaluate(e=>e.getBoundingClientRect().top<innerHeight)&&!await page.locator('.dNewer').count()&&(await read()).top>after.top)
  await choose(other.id)
  await t.waitFor({state:'hidden'})
  await settle(page)
  const again=await read()
  check('U05','第二个对话也保留本身的草稿、文字选择和视野',again.value==='采购的独立草稿'&&again.start===2&&again.end===6&&difference(second,await snapshot(page))<.01)
  const external=page.locator('.dProject:not(.own)').first()
  await external.click()
  const parent=page.locator('[data-project="'+p.id+'"]')
  await parent.locator('.dProject:not(.own)').waitFor()
  await draft.waitFor()
  check('U05','换工程后独立草稿与任务',await draft.inputValue()!==again.value&&!await arrived.count())
  await parent.locator('.dProject').click()
  await choose(group.thread.id)
  await t.waitFor()
  await page.locator('.dSpotText b').filter({hasText:'U1'}).waitFor()
  await twoFrames(page)
  const crossed=await snapshot(page)
  const restored=await read()
  receipt.crossed={restored,viewError:difference(first,crossed),layers:sameLayers(first,crossed)}
  check('U05','换工程再回到原板，恢复 U1 手动选区、视野和图层',await selected()===component('U1')&&sameLayers(first,crossed)&&difference(first,crossed)<.01)
  check('U11','换工程再回来保留草稿和文字选择',restored.value===after.value&&restored.start===after.start&&restored.end===after.end)
  check('U10','多次切换仅保留一个查看器',await page.locator('iframe').count()===1)
})
await sizes({width:390,height:844,touch:true,label:'phone'})
await sizes({width:1920,height:1080,label:'wide'})
await sizes({width:1366,height:768,zoom:1.25,label:'zoom'})
