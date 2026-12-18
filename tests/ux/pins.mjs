import {run,button} from './support.mjs'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {desk} from '../refactor/helpers.mjs'
await run('pins',async({page,group,p,app,visit,root,check,click,shot,receipt})=>{
  const turn=group.turns.at(-1)
  const request={project:p.id,board:p.board,revision:p.rev,variant:p.variant,doc:p.g.doc,stamp:group.stamp,
    kind:'pins',thread:group.thread.id,turn:turn.id,geometry:p.files.geometry.hash,firmware:p.files.fw.hash,net:'SCL1',line:4,conflicts:true}
  const view=d=>app.request('inspectReference',p.id,p.seq,d)
  const thread=page.locator('[data-turn="'+turn.id+'"]')
  await visit()
  if(await button(page,'打开工程区').isVisible())await click('打开工程区')
  await page.locator('.dSpotText b').filter({hasText:'C8'}).waitFor()
  const link=button(thread,'2 处引脚冲突')
  await link.scrollIntoViewIfNeeded()
  const draft=await page.getByLabel('对话草稿').inputValue()
  const camera=async zoom=>page.locator('iframe').first().evaluate((iframe,zoom)=>{
    const cam=iframe.contentWindow.__ev.shell.camera
    if(zoom)cam.zoomAt(155,210,1.4)
    return cam.getView()
  },zoom)
  await camera(true)
  const before=await camera()
  const top=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
  const scroll=await top()
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'),{readOnly:true})
  const counts=()=>['projects','bp_turns','bp_attempts','bp_grants','bp_requests'].map(t=>db.prepare('SELECT count(*) n FROM '+t).get().n)
  const old=counts()
  receipt.before=before
  await link.click()
  const line=n=>page.locator('.ixLine[data-line="'+n+'"]')
  await line(4).waitFor()
  const panel=page.locator('.ixOpen')
  await panel.getByText(/已定位器件 U1/).waitFor()
  const body=()=>panel.innerText()
  const text=await body()
  check('U01','单击看到首处板端、控制器、原始来源与定位精度',text.includes('SCL1')&&text.includes('PB6')&&text.includes('U1.42')&&text.includes('第 42 脚 · 焊盘 e145')&&await panel.locator('.bpPadMark[data-pin="42"]').isVisible()&&text.includes('board.h')&&(await line(4).innerText()).includes('#define BP_SCL_PIN PB7'))
  await shot('01-SCL1')
  await click('下一处')
  await line(5).waitFor()
  await panel.locator('.bpPadMark[data-pin="43"]').waitFor()
  check('U02','单击下一处到 SDA1',/SDA1/.test(await body())&&(await body()).includes('U1.43')&&await panel.locator('.bpPadMark[data-pin="43"]').isVisible()&&(await line(5).innerText()).includes('#define BP_SDA_PIN PB6'))
  await shot('02-SDA1')
  await click('上一处')
  await line(4).waitFor()
  await click('关闭并返回原句')
  await page.locator('.dSpotText b').filter({hasText:'C8'}).waitFor()
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
  const after=await camera()
  receipt.after=after
  check('U02','恢复视野、选区、原段落与草稿',Math.abs(await top()-scroll)<2&&Object.keys(before).every(k=>Math.abs(before[k]-after[k])<.01)&&draft===await page.getByLabel('对话草稿').inputValue())
  await shot('03-return')
  await link.press('Enter')
  await line(4).waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>document.activeElement?.innerText==='2 处引脚冲突')
  check('U02','键盘阅读仍返回原引用',await link.evaluate(el=>document.activeElement===el))
  for(const [why,extra]of [
    ['旧版次',{revision:'A2'}],['其他工程',{project:'another'}],['其他对话',{thread:'foreign'}],
    ['相同板名不同文件',{geometry:'0'.repeat(64)}],['旧快照',{stamp:'0'.repeat(64)}],['未授权行',{line:7}],
    ['非本次网络',{net:'SCL2'}],['指定文件路径',{path:'other.h'}],['伪造来源',{turn:'missing'}]
  ]){
    const bad=await view({...request,...extra})
    check('U05',why,bad.httpStatus===400&&!bad.code&&!bad.ends&&!bad.error.includes('#define'))
  }
  check('U06','定位没有增加任务、工程或权限',JSON.stringify(old)===JSON.stringify(counts())&&(await app.act('state',p.id)).p.seq===p.seq)
  db.close()
  // Same board and file hashes, different project and conversation. The scoped turn cannot travel.
  const fixture=new DatabaseSync(join(root,'boardpilot.sqlite'))
  const twin={...p,id:randomUUID()}
  fixture.prepare('INSERT INTO projects VALUES (?,?,?)').run(twin.id,twin.seq,JSON.stringify(twin))
  fixture.close()
  const other=await app.act('threads',twin.id,twin.seq)
  const wrong=await app.request('inspectReference',twin.id,twin.seq,{...request,project:twin.id,thread:other.thread.id,stamp:other.stamp})
  check('U05','同名同版工程有自己的线程，拒绝前一工程的原句',wrong.httpStatus===400&&!wrong.code)
  const d=await desk(app,p,group.thread.id)
  const req=await d.plan('本机核对 I2C1 固件引脚',{controller:'I2C1',nets:['SCL1','SDA1']},'local')
  const task=req.items.find(x=>x.role==='signal')
  await d.work('start',{item:task.id,epoch:0})
  const {item,job}=await d.end(task.id)
  const {turn:unused,...base}=request
  const scoped={...base,item:task.id,attempt:job.id,epoch:item.epoch,input:item.input}
  check('U01','本机委托与对话指向相同声明',(await view(scoped)).focus?.pin==='42')
  check('U05','旧轮次不可读取',(await view({...scoped,epoch:0})).httpStatus===400)
  await page.reload()
  await button(page.locator('[data-request="'+req.id+'"]'),'2 处引脚冲突').click()
  await line(4).waitFor()
  check('U01','委托正文也能直达',/SCL1/.test(await body()))
  const next=(await app.act('firmware',p.id,p.seq,{target:'BP_I2C2',keep:'pcb'})).p
  const changed=await app.request('inspectReference',p.id,next.seq,request)
  check('U05','真实换分支后不可搭用旧行号',changed.httpStatus===400&&!changed.code)
})
