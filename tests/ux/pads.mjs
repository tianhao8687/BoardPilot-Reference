// npm run ui:pads. The oracle below is independent of the production parser,
// pad resolver and viewer object table. These line numbers belong ONLY to the fixture.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {run,button,sha} from './support.mjs'

const original=readFileSync('fixtures/refactor/qwiic/project/pcb/Board1_4_PCB.epcb2')
const lines=original.toString().split(/\r?\n/)
const pinFile=readFileSync('fixtures/refactor/qwiic/board.h','utf8').split(/\r?\n/)
const record=n=>{
  const line=lines[n-1],mid=line.indexOf('||')
  return {...JSON.parse(line.slice(0,mid)),data:JSON.parse(line.slice(mid+2,-1))}
}
const component=record(2483)
const oracle=[973,974,975,976].map((line,i)=>{
  const atom=record(line),link=record(2475+i)
  const [,instance,number,pad]=JSON.parse(link.id)
  if(component.type!=='COMPONENT'||component.data.angle!==0||component.data.layerId!==1||
     atom.type!=='PAD'||link.type!=='PAD_NET'||atom.id!==pad||atom.data.num!==number||
     component.id!==instance||atom.data.padAngle!==0||atom.data.defaultPad.padType!=='OVAL')throw Error('核对样例已变化')
  return {number,pad,net:link.data.padNet,linkLine:2475+i,padLine:line,fwLine:3+i,
    x:component.data.x+atom.data.centerX,y:component.data.y+atom.data.centerY,
    width:atom.data.defaultPad.width,height:atom.data.defaultPad.height}
})
const ticks=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))))
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
const sameView=(a,b)=>['scale','cx','cy'].every(k=>Math.abs(a[k]-b[k])<.01)
const same=(a,b)=>sameView(a.view,b.view)&&a.select===b.select&&a.doc===b.doc&&eq(a.layers,b.layers)
const snapshot=(frame,adjust)=>frame.evaluate((el,adjust)=>{
  const w=el.contentWindow,s=w.__ev.shell,v=w.easyedaViewer
  if(adjust){
    s.camera.zoomAt(161,119,1.3)
    const layer=v.listLayers().find(t=>t.visible&&t.id==='3')
    if(layer)v.setLayerVisible(layer.id,false)
  }
  return {view:s.camera.getView(),doc:v.getContext().currentDocument.id,select:s.selected?.id,
    layers:v.listLayers().map(t=>[t.id,t.visible])}
},adjust)
function protectedData(root,p){
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'),{readOnly:true})
  try{
    const tables=['projects','jobs','bp_turns','bp_requirements','bp_requests','bp_attempts','bp_outbox','bp_grants',
      'bp_fw_runs','bp_native_plans','bp_native_log','bp_native_heads']
    const data=Object.fromEntries(tables.map(t=>[t,sha(JSON.stringify(db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()))]))
    for(const key of ['geometry','source','fw'])data[key]=sha(readFileSync(join(root,'objects',p.files[key].hash)))
    return data
  }finally{db.close()}
}
async function measure(page,index){
  return page.evaluate(({rows,index})=>{
    const fr=document.querySelector('iframe'),win=fr.contentWindow
    const cam=win.__ev.shell.camera,view=cam.getView(),host=cam.el
    const canvas=host.querySelector('.leafer-canvas-view'),rect=canvas.getBoundingClientRect()
    const offset=fr.getBoundingClientRect(),mark=document.querySelector('.bpPadMark:not([hidden])')
    if(!mark)throw Error('缺少临时标记')
    const b=mark.getBoundingClientRect(),mx=b.left+b.width/2,my=b.top+b.height/2
    const ox=offset.left+rect.left,oy=offset.top+rect.top
    // Invert the camera from the DOM measurement (CSS px). No renderer pad geometry is consulted.
    const x=(mx-ox-host.clientWidth/2)/view.scale+view.cx
    const y=-((my-oy-host.clientHeight/2)/view.scale+view.cy)
    const contains=r=>{
      const half=r.height/2,straight=(r.width-r.height)/2
      return Math.hypot(Math.max(0,Math.abs(x-r.x)-straight),y-r.y)<=half
    }
    const r=rows[index]
    const cx=(r.x-view.cx)*view.scale+host.clientWidth/2
    const cy=(-r.y-view.cy)*view.scale+host.clientHeight/2
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    // Sample a narrow strip away from the white number, directly on the unmodified
    // top-copper canvas. The marker is a sibling of the iframe, never in this bitmap.
    const sx=canvas.width/rect.width,sy=canvas.height/rect.height
    const px=Math.round((cx-.21*r.width*view.scale)*sx)
    const top=Math.floor((cy-r.height*view.scale*.7)*sy)
    const scan=ctx.getImageData(px,top,1,Math.ceil(1.4*r.height*view.scale*sy))
    const copper=[]
    for(let i=0;i<scan.height;i++){
      const [red,green,blue]=scan.data.slice(i*4,i*4+3)
      if(red>215&&green<65&&blue<65)copper.push((i+top+.5)/sy)
    }
    const bounds=[copper[0],copper.at(-1)]
    return {net:r.net,pin:mark.dataset.pin,pad:mark.dataset.pad,view,frame:[rect.width,rect.height],
      deviceScale:devicePixelRatio,screen:[mx,my],expected:[cx+ox,cy+oy],error:Math.hypot(cx+ox-mx,cy+oy-my),
      native:[x,y],inside:contains(r),neighbours:[rows[index-1],rows[index+1]].filter(contains).map(t=>t.number),
      visible:cx>0&&cx<rect.width&&cy>0&&cy<rect.height&&mx>0&&mx<innerWidth&&my>0&&my<innerHeight,
      copperBoundsY:bounds.map(v=>v+oy),copperHeight:copper.length/sy,expectedHeight:r.height*view.scale,
      copperCenterError:copper.length?Math.abs((bounds[0]+bounds[1])/2+oy-my):null}
  },{rows:oracle,index})
}

const selected=process.argv.slice(2)
for(const [name,options] of [['desktop',{}],['zoom',{zoom:1.25}],['phone',{width:390,height:844,touch:true}]]){
  if(selected.length&&!selected.includes(name))continue
  await run('pads-'+name,async({page,p,group,root,app,visit,click,check,shot,receipt,folder})=>{
    const turn=group.turns.at(-1),article=page.locator('[data-turn="'+turn.id+'"]')
    const link=button(article,'2 处引脚冲突'),frame=page.locator('iframe').first()
    const draft=page.getByLabel('对话草稿')
    receipt.before=protectedData(root,p)
    const selectedView=async()=>{await page.locator('.dDrawing:not(.dOff) .dSpotText b').filter({hasText:'C8'}).waitFor();await ticks(page)}
    const measurements=[]
    receipt.coordinates=measurements
    const capture=async(index,label,id)=>{
      const r=oracle[index]
      await page.locator('.ixLine[data-line="'+r.fwLine+'"]').waitFor()
      await page.locator('.bpPadMark[data-pin="'+r.number+'"]:not([hidden])').waitFor()
      await ticks(page)
      const m={label,...await measure(page,index)}
      measurements.push(m)
      console.log(label,m.pin,JSON.stringify(m.screen),m.error.toFixed(3),m.copperCenterError?.toFixed(3))
      check(id,label+' · 标记落入独立原件坐标范围，排除相邻两脚',
        m.visible&&m.inside&&!m.neighbours.length&&m.error<.75&&m.pad===r.pad&&m.pin===r.number&&
        await page.locator('.bpPadMark').count()===1)
      check(id,label+' · 实际画布铜色上下边界与标记中心相符',m.copperCenterError!=null&&m.copperCenterError<1.5&&
        Math.abs(m.copperHeight-m.expectedHeight)<2.5)
      return m
    }
    await visit()
    const initialDraft=await draft.inputValue()
    receipt.viewport=await page.evaluate(()=>[innerWidth,innerHeight,outerWidth,devicePixelRatio])
    check('C4','当前库是未替换的教学原件',receipt.before.geometry===sha(original)&&p.files.geometry.hash===sha(original)&&
      p.files.fw.hash===sha(readFileSync('fixtures/refactor/qwiic/board.h')))
    if(!options.touch){
      if(await button(page,'打开工程区').isVisible())await click('打开工程区')
      await selectedView()
    }
    await link.scrollIntoViewIfNeeded()
    const before=!options.touch?await snapshot(frame,true):null
    const scroll=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
    const first=await scroll()
    if(options.touch)await link.tap()
    else await link.click()
    const A=await capture(1,'01-SCL1','C1')
    const content=()=>page.locator('.ixOpen').innerText()
    async function evidence(n,pcb,fw){
      const r=oracle[n],s=await content(),line=page.locator('.ixLine[data-line="'+r.fwLine+'"]')
      check('C1',r.net+' · 网络、物理引脚、封装原行、固件原行同时对应',s.includes('板端 '+pcb)&&s.includes('固件 '+fw)&&
        s.includes('U1.'+r.number)&&s.includes('PCB 第 '+r.linkLine+' 行')&&s.includes('封装第 '+r.padLine+' 行')&&
        (await line.innerText()).includes(pinFile[r.fwLine-1].trim())&&
        await line.evaluate(e=>{const b=e.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}))
    }
    await evidence(1,'PB6','PB7')
    await shot('01-SCL1')
    // Let both resize observers run while a local reference is in flight. Fitting the
    // board on either edge of that layout change used to erase the pad-level view.
    if(options.touch){
      const gate=Promise.withResolvers(),held=Promise.withResolvers()
      const wait=async route=>{
        const msg=route.request().postDataJSON()
        if(msg.cmd!=='inspectReference'||msg.body.net!=='SDA1')return route.fallback()
        const reply=await route.fetch()
        held.resolve()
        await gate.promise
        await route.fulfill({response:reply})
      }
      await page.route('**/api',wait)
      const timeout=setTimeout(()=>held.reject(Error('未收到下一条定位响应')),6500)
      try{
        await button(page,'下一处').tap()
        await held.promise
        await ticks(page)
        check('C1','窄屏换行等待时已清除原标记，没有自动缩回整板',
          !await page.locator('.bpPadMark').count()&&Math.abs((await snapshot(frame)).view.scale-A.view.scale)<.001)
      }finally{clearTimeout(timeout);gate.resolve()}
    }else await click('下一处')
    const B=await capture(2,'02-SDA1','C1')
    await evidence(2,'PB7','PB6')
    await shot('02-SDA1')
    check('C1','两张截图同一视野，标记准确移动一个引脚间距',sameView(A.view,B.view)&&eq(A.frame,B.frame)&&Math.min(A.expectedHeight,B.expectedHeight)>10&&
      Math.abs(B.screen[0]-A.screen[0])<.5&&Math.abs(B.screen[1]-A.screen[1]-(oracle[1].y-oracle[2].y)*A.view.scale)<.75)
    if(name==='zoom')check('C2','浏览器原生 125% 缩放',B.deviceScale===1.25&&receipt.viewport[2]===1366)
    if(!options.touch){
      await page.mouse.move(...B.screen)
      await page.mouse.wheel(0,-125)
      await page.waitForFunction(scale=>document.querySelector('iframe').contentWindow.__ev.shell.camera.scale>scale,B.view.scale)
      const zoom=await capture(2,'03-zoom','C2')
      await page.mouse.move(...zoom.screen)
      await page.mouse.down()
      await page.mouse.move(zoom.screen[0]+27,zoom.screen[1]-21,{steps:5})
      await page.mouse.up()
      const pan=await capture(2,'04-pan','C2')
      check('C2','实际滚轮和拖动改变缩放与中心',zoom.view.scale>B.view.scale&&Math.abs(zoom.screen[0]-pan.screen[0])>15)
      await shot('03-zoom-pan')
      await page.getByRole('separator',{name:'调整对话和图纸宽度'}).press('ArrowLeft')
      const resized=await capture(2,'05-resize','C2')
      check('C2','实际改变分栏宽度',Math.abs(resized.frame[0]-pan.frame[0])>10)
      await click('上一处')
      const back=await capture(1,'06-prev','C2')
      check('C2','手调视野内切回上一处不重置画布',sameView(back.view,resized.view))
      await shot('04-resize')
      await frame.evaluate(f=>f.contentWindow.__ev.shell.camera.panBy(1600,40))
      await button(page,'回到焊盘').waitFor()
      check('C2','平移出界不贴边冒充，能主动回到目标',!await page.locator('.bpPadMark').isVisible())
      await click('回到焊盘')
      await capture(1,'07-recenter','C2')
      await page.getByRole('separator',{name:'调整对话和图纸宽度'}).press('Enter')
    }
    await click('关闭并返回原句')
    if(!options.touch)await selectedView()
    await ticks(page)
    check('C2','关闭清除标记，恢复原句、草稿与焦点',!await page.locator('.bpPadMark').count()&&
      await draft.evaluate(e=>e===document.activeElement)&&await draft.inputValue()===initialDraft&&Math.abs(await scroll()-first)<3)
    if(!options.touch){
      receipt.restored={before,after:await snapshot(frame)}
      check('C2','恢复原视野、器件、图页、图层',same(before,receipt.restored.after))
      await click('固定图纸')
      await ticks(page)
      const pinned=await snapshot(frame)
      await link.click()
      await page.locator('.ixLine[data-line="4"]').waitFor()
      await ticks(page)
      receipt.pinned={before:pinned,after:await snapshot(frame)}
      check('C2','固定图纸保留相机与原选择',same(pinned,receipt.pinned.after)&&await button(page,'取消固定并定位').isVisible())
      await shot('05-pinned')
      await click('下一处')
      await page.locator('.ixLine[data-line="5"]').waitFor()
      await ticks(page)
      receipt.pinned.next=await snapshot(frame)
      check('C2','固定图纸切换引脚不移动原视野',same(pinned,receipt.pinned.next))
      await click('关闭并返回原句')
      await ticks(page)
      await click('取消固定图纸')
      const chosen=await frame.evaluate(el=>{
        const s=el.contentWindow.__ev.shell
        const obj=s.objects.find(v=>v.kind==='track')
        s.select(obj)
        return obj.id
      })
      await link.click()
      await page.locator('.bpPadMark:not([hidden])').waitFor()
      await click('关闭并返回原句')
      await page.getByText('已恢复手选走线').waitFor()
      check('C2','返回时也能恢复手选走线，不会误引用原来的 C8',(await snapshot(frame)).select===chosen&&
        !await button(page,'引用 C8').count())
    }
    receipt.after=protectedData(root,p)
    check('C4','未改图、固件、任务、授权、批注或外发',eq(receipt.before,receipt.after)&&
      !receipt.network.length&&!receipt.mutations.length&&(await app.act('state',p.id)).p.seq===p.seq)
    writeFileSync(join(folder,'coordinates.json'),JSON.stringify({oracle,source:sha(original),mode:receipt.mode,viewport:receipt.viewport,
      unit:'mil (PCB, Y up) and CSS px (display, Y down)',measurements},null,2)+'\n')
  },options)
}
if(!selected.length||selected.includes('fallback'))await run('pads-fallback',(await import('./pad-cases.mjs')).padCases)
