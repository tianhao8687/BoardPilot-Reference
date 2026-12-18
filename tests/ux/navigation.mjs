import {run,button,sha} from './support.mjs'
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
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
const tools=[["projects","项目与版本"],["tasks","Agent 协作"],["decisions","决策中心"],["plan","需求与方案"],["board","PCB 布局"],["signals","原理图与固件"],["parts","物料与采购"],["bench","样机与验证"],["release","生产交付"],["library","经验库"],["tools","资料与接入"]]

await run('navigation',async({page,app,p,group,root,visit,click,check,receipt,shot})=>{
  const d=await desk(app,p,group.thread.id)
  const req=await compute(d,instructions)
  const old=await d.call('thread',{op:'new',title:'方向复核'})
  const saved=await desk(app,p,old.thread.id)
  const archived=await saved.plan('归档核对 I2C1 固件引脚',scope,'local')
  const prior=archived.items[0]
  const {attempt}=await saved.work('start',{item:prior.id,pause:true})
  await saved.work('handoff',{item:prior.id,attempt,epoch:1,provider:'human',reason:'离线复核传感器方向',confirm:true})
  await saved.call('thread',{op:'archive',thread:saved.thread})
  await app.act('threads',p.id,p.seq,{thread:group.thread.id,select:true})
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'))
  const twin={...p,id:randomUUID()}
  db.prepare('INSERT INTO projects VALUES(?,?,?)').run(twin.id,twin.seq,JSON.stringify(twin))
  db.close()
  const other=await desk(app,twin)
  // Keep the ambiguous form as a negative check before confirming the total.
  let blocked=false
  try{await other.plan('另一组按 480 块板核算 C8 库存。',{},'local')}catch(e){blocked=String(e).includes('AMBIGUOUS_TARGET')}
  check('U05','核算前的多余限定不能绕过明确总数确认',blocked&&!(await other.list()).list.length)
  const theirs=await other.plan('按 480 块板核算 C8 库存。',{},'local')
  const protectedData=()=>{
    const db=new DatabaseSync(join(root,'boardpilot.sqlite'),{readOnly:true})
    try{
      const tables=['projects','jobs','bp_attempts','bp_outbox','bp_grants','bp_fw_runs','bp_native_plans','bp_native_log','bp_native_heads']
      return Object.fromEntries(tables.map(t=>[t,sha(JSON.stringify(db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()))]))
    }finally{db.close()}
  }
  receipt.before=protectedData()
  const active=async id=>page.locator('[data-project="'+id+'"] .dProject.own').waitFor()
  const queue=page.getByRole('dialog',{name:'待处理'})
  const task=id=>queue.locator('[data-queue-item="'+id+'"]')
  const selected=id=>page.waitForFunction(id=>document.activeElement?.dataset.item===id,id)
  const close=()=>click('关闭面板',queue)
  const draft=page.getByLabel('对话草稿')
  const scroll=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
  const ticket=req.items.find(t=>t.role==='signal')
  const show=key=>page.locator('.bpFullTool[data-page="'+key+'"]')
  await visit()
  await active(p.id)
  await draft.fill('保留这条草稿')
  check('U09','只有一个常驻待处理入口',await button(page,'待处理').isVisible()&&
    !await page.locator('.dLeftActions').getByRole('button',{name:/Agent 协作|项目委托|决策中心/}).count())
  await click('待处理')
  await task(ticket.id).waitFor()
  check('U05','同名同版工程只能看到自己的委托',!(await task(theirs.items[0].id).count())&&(await task(ticket.id).innerText()).includes('2 处冲突'))
  await shot('01-inbox')
  await task(ticket.id).click()
  await selected(ticket.id)
  check('U08','两步回到原消息的具体问题',await page.locator('[data-request="'+req.id+'"] [data-item="'+ticket.id+'"] .bpCause').isVisible())
  await page.keyboard.press('F8')
  await queue.waitFor()
  await click('进行中',queue)
  await queue.getByText('当前筛选下没有委托。').waitFor()
  await click('全部',queue)
  await queue.getByLabel('搜索委托').fill('I2C1')
  await task(ticket.id).waitFor()
  check('U09','F8 直达，切换状态并按原话筛选',await button(queue,'全部').getAttribute('aria-pressed')==='true')
  await click('批量分派',queue)
  await show('tasks').waitFor()
  await click('返回待处理')
  await task(ticket.id).waitFor()
  check('U09','批量分派返回筛选和搜索词',await queue.getByLabel('搜索委托').inputValue()==='I2C1'&&await button(queue,'全部').getAttribute('aria-pressed')==='true')
  await queue.getByLabel('搜索委托').fill('')
  await task(ticket.id).waitFor()
  await close()
  await click('连接与资料')
  const settings=page.getByRole('dialog',{name:'连接与资料'})
  check('U09','资料、连接和模型入口统一',await button(settings,'查看工程资料').isVisible()&&await button(settings,'资料与接入').isVisible()&&await button(settings,'检测外部 Agent').isVisible())
  await click('关闭面板',settings)
  const article=page.locator('[data-request="'+req.id+'"]')
  await article.evaluate(el=>el.scrollIntoView({block:'start'}))
  const y=await scroll()
  receipt.tools=[]
  for(const [i,[key,name]] of tools.entries()){
    await click('工程工具')
    await page.locator('.dMatches button').filter({has:page.getByText(name,{exact:true})}).click()
    const main=show(key)
    await main.locator('main').waitFor()
    const text=await main.locator('main').innerText()
    check('N'+String(i+1).padStart(2,'0'),name+' 原页面可操作且没有第二侧栏',
      !!text.trim()&&await main.locator('main button,main input,main select,main a').count()>=1&&
      !(await main.locator('aside.side').count())&&(await main.locator('.bpToolTitle').innerText())===name)
    receipt.tools.push([name,key,text.trim().split('\n')[0].slice(0,64)])
    if(key==='parts')await shot('02-full-bom')
    if(key==='release')await shot('03-release')
    await click('回到工程对话')
    await draft.waitFor()
    check('U09',name+' 返回原段落、草稿和已展开任务',await draft.inputValue()==='保留这条草稿'&&
      Math.abs(await scroll()-y)<3&&await article.locator('.bpRecords').first().evaluate(el=>el.open))
  }
  await page.keyboard.press('Control+k')
  await page.getByLabel('搜索内容').fill('采购')
  await page.getByLabel('搜索内容').press('Enter')
  await show('parts').waitFor()
  await page.keyboard.press('F8')
  await task(ticket.id).waitFor()
  check('U09','工具视图的 F8 和对话的 Ctrl+K 均可用',await queue.isVisible())
  await close()
  const sibling=page.locator('[data-project="'+twin.id+'"]')
  await sibling.locator('.dProject').click()
  await sibling.locator('[data-thread="'+other.thread+'"] .dTitle').click()
  await active(twin.id)
  await click('待处理')
  await task(theirs.items[0].id).waitFor()
  check('U05','切换到同名工程只见 480 块的原话',await queue.getByText(/480 块板/).count()===1&&!await task(ticket.id).count())
  await task(theirs.items[0].id).click()
  await selected(theirs.items[0].id)
  check('U05','同位号进入准确的任务，草稿互不覆盖',await draft.inputValue()!=='保留这条草稿'&&!await page.locator('[data-request="'+req.id+'"]').count())
  const parent=page.locator('[data-project="'+p.id+'"]')
  await parent.locator('.dProject').click()
  await parent.locator('[data-thread="'+group.thread.id+'"] .dTitle').click()
  await active(p.id)
  await draft.waitFor()
  check('U05','回到原工程仍是原草稿',await draft.inputValue()==='保留这条草稿')
  await page.goto(app.origin+'/?mode=tools&page=parts')
  await show('parts').waitFor()
  check('U09','旧工具链接可达',await button(page,'回到工程对话').isVisible())
  await page.goto(app.origin+'/?mode=tools&page=release&project='+twin.id)
  await draft.waitFor()
  check('U05','错板旧链接拒绝套用',!await show('release').count()&&await page.getByText(/旧链接属于另一工程/).count()===1)
  await click('待处理')
  const archivedCard=queue.locator('[data-queue="'+archived.id+'"]')
  await archivedCard.waitFor()
  check('U09','归档条目仍显示需要人工接管',/已归档/.test(await archivedCard.innerText())&&/工程师本人/.test(await archivedCard.innerText())&&/待处理/.test(await task(prior.id).innerText()))
  await click('恢复对话并查看委托',archivedCard)
  await selected(prior.id)
  const handoff=page.locator('[data-item="'+prior.id+'"]')
  await handoff.getByText(/离线复核传感器方向/).first().click()
  check('U09','恢复原委托并展开转交记录，旧轮次不重启',await button(handoff,'保存本机交接记录').isVisible()&&
    (await saved.list()).list[0].items[0].attempts[0].state==='superseded')
  await click('待处理')
  const row=queue.locator('[data-agenda]').first()
  await row.waitFor()
  const agendaId=await row.getAttribute('data-agenda')
  const agenda=(await app.act('state')).agenda.rows.find(v=>v.id===agendaId)
  await row.click()
  await page.waitForFunction(()=>!document.querySelector('dialog.waQueue[open]'))
  check('U05','工程待办通过原有版本校验打开对应项目',(await app.act('state')).p.id===agenda.project)
  receipt.after=protectedData()
  check('U06','原始工程、任务、授权、固件运行及原生副本记录逐表一致',JSON.stringify(receipt.after)===JSON.stringify(receipt.before))
  check('U06','没有写板或新增授权',receipt.mutations.length===0&&(await app.act('state',p.id)).p.seq===p.seq)
})
