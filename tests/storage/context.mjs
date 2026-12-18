// npm run verify:context. Two isolated upgrades. UI measurements are automated,
// not a claim that a human has completed the exercise or approved a real board.
import {readFileSync} from 'node:fs'
import {check,refuse,logs,connection,running,version} from '../updates/helpers.mjs'
import {hash} from '../../server/updates/release.mjs'
import {current,localPage,fixtureAt} from './workbench.mjs'
import {pair,read,upgrade,pinDraft,save,ask,fresh} from './scenarios.mjs'

const A='0.8.7-1',B='0.8.7-2',C='0.8.7-3',D='0.8.7-4'
const label43='U1.43 · SDA1 · board.h 第 5 行',label42='U1.42 · SCL1 · board.h 第 4 行'
const original=readFileSync('fixtures/refactor/qwiic/project/pcb/Board1_4_PCB.epcb2')
const fw=readFileSync('fixtures/refactor/qwiic/board.h')
const button=(page,name)=>page.getByRole('button',{name,exact:true}).first()
const frame=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
const pin=async(page,no,line)=>{
  await page.locator('.ixLine[data-line="'+line+'"]').waitFor()
  await page.locator('.bpPadMark[data-pin="'+no+'"]:not([hidden])').waitFor()
  await frame(page)
}
const ctrl=async(page,q,op)=>{
  await page.keyboard.press('Control+k')
  const field=page.getByLabel('搜索内容')
  await field.fill(q)
  const choice=page.locator('.dMatches button').first()
  const found=await choice.getAttribute('data-action')
  if(found!==op)throw Error('搜索 '+q+' 预期 '+op+'，首项是 '+found)
  await choice.click()
}
const guard=async(origin,name,run)=>localPage(origin,async(page,shot)=>{
  page.setDefaultTimeout(7300)
  page.on('request',r=>{
    if(r.method()!=='POST'||!r.url().endsWith('/api'))return
    const {cmd,body}=r.postDataJSON(),op=body?.op
    if(cmd==='copy'&&op==='history'){logs.copyHistoryReads++;return}
    if(['apply','agent','import','order','export','approve','handoff','deliver'].includes(cmd)||cmd==='copy'||
      cmd==='work'&&!['list','inbox','permissions'].includes(op)||cmd==='updates'&&!['status','backupInfo'].includes(op)||
      ['fwBuild','population','annotations'].includes(cmd)&&op!=='list')logs.writes.push([cmd,op])
  })
  try{await run(page,n=>shot(name+'-'+n))}
  catch(e){await shot(name+'-fault');throw e}
})
async function carry(origin,v,kind){
  const {thread,turns}=v.group,linked=turns.at(-1)
  const phrase='请保留这里选中的字和后文'
  await guard(origin,kind,async(page,shot)=>{
    const article=page.locator('[data-turn="'+linked.id+'"]')
    const side=page.getByLabel('工程区',{exact:true})
    const draft=page.getByLabel('对话草稿')
    const content=page.locator('.dScroll')
    const scroll=()=>content.evaluate(e=>e.scrollTop)
    const open=button(article,'2 处引脚冲突')
    await open.waitFor()
    check(A,kind+' · 旧对话直接显示混合结论，普通视野不自动开板',!await side.isVisible()&&await button(article,'160').isVisible())
    await draft.fill(phrase)
    await draft.evaluate(e=>e.setSelectionRange(3,8,'backward'))
    await open.scrollIntoViewIfNeeded()
    const prior=await scroll()
    await open.click()
    await pin(page,42,4)
    check(A,kind+' · 一击到原 PCB 的 U1.42 与固件第 4 行',
      (await side.innerText()).includes(label42)&&(await side.locator('.ixLine').innerText()).includes(fw.toString().split(/\r?\n/)[3]))
    await button(page,'下一处').click()
    await pin(page,43,5)
    const proof=await page.locator('.ixChosen').getAttribute('data-proof')
    await shot('43')
    await button(page,'带回草稿').click()
    const chips=page.locator('.dCitations')
    await button(chips,label43).waitFor()
    // Saving the verified citation can outlast two animation frames. Wait for
    // the confirmed return, then assert the original focus, selection and scroll.
    await side.waitFor({state:'hidden'})
    await frame(page)
    check(B,kind+' · 引用第 43 脚后原稿、反向选区、焦点和滚动不变',
      await draft.inputValue()===phrase&&await draft.evaluate(e=>document.activeElement===e&&e.selectionStart===3&&e.selectionEnd===8&&e.selectionDirection==='backward')&&
      Math.abs(await scroll()-prior)<3&&!await side.isVisible())
    await open.click()
    await pin(page,42,4)
    await button(page,'带回草稿').click()
    await button(chips,label42).waitFor()
    await side.waitFor({state:'hidden'})
    await page.reload()
    for(const [name,no,line] of [[label43,43,5],[label42,42,4]]){
      await button(chips,name).click()
      await pin(page,no,line)
      check(B,kind+' · 重开后只显示所选焊盘 '+no+' 及对应原行',
        (await side.innerText()).includes(name)&&await side.locator('.bpPadMark').count()===1&&
        await side.locator('.ixLine').count()===1&&!await button(page,'下一处').count())
      await button(page,'关闭并返回原句').click()
    }
    const g=await read(v),[legacy,r,s]=g.thread.ui.refs
    check(B,kind+' · 继承文件引用并独立保存两脚、消息、版次和原件指纹',
      g.thread.ui.draft===phrase&&legacy.fileHash===v.p.files.parts.hash&&r.proof===proof&&r.projectId===v.p.id&&
      r.thread===thread.id&&r.revision===v.p.rev&&r.message.turn===linked.id&&r.line===5&&r.net==='SDA1'&&
      r.pad.id==='e146'&&r.pad.linkLine===2477&&r.pad.padLine===975&&r.firmware===hash(fw)&&r.fileHash===hash(original)&&
      r.archiveHash===v.p.files.source.hash&&s.pad.id==='e145'&&s.line===4&&r.objectId!==s.objectId)
    await shot('draft')
    for(const [field,patch] of [
      ['引用串到相邻脚',{pointer:{...r.pointer,net:'SCL1',line:4}}],
      ['焊盘对象',{pad:s.pad}],['原件行',{line:4}],['工程版次',{revision:'outside'}],['来源消息',{pointer:{...r.pointer,turn:'other'}}],
      ['固件指纹',{firmware:'0'.repeat(64)}],['替换标签',{label:label42}]
    ])await refuse(B,kind+' · 拒绝篡改'+field,()=>v.call('thread',{op:'cite',thread:thread.id,ref:{...r,...patch}}),/STALE_BASE|SCOPE_DENIED|VERIFY_FAILED|引用/)
    // A stale request is injected on the isolated loopback, never into a live store.
    const invalid=async route=>{
      const msg=route.request().postDataJSON()
      if(msg.cmd!=='inspectReference')return route.continue()
      await route.continue({postData:JSON.stringify({...msg,body:{...msg.body,expected:s.proof}})})
    }
    await page.route('**/api',invalid)
    await button(chips,label43).click()
    await side.locator('[role="alert"]').waitFor()
    check(B,kind+' · 错配时说明失效，绝不改用首脚或邻脚',
      /换版|核对/.test(await side.innerText())&&!await side.locator('.ixLine,.bpPadMark,.ixChosen').count())
    await shot('stale')
    await page.unroute('**/api',invalid)
    await button(page,'关闭并返回原句').click()
  })
  const originalGroup=await read(v),ref=originalGroup.thread.ui.refs[1]
  const other=await fresh(v,thread.title)
  await refuse(B,kind+' · 同名对话也不能代替原对话',()=>v.call('thread',{op:'cite',thread:other,ref}),/SCOPE_DENIED/)
  await refuse(B,kind+' · 直接保存跨对话引用也拒绝',()=>save(v,'跨对话','U1',[ref]),/SCOPE_DENIED/)
  v.group=await v.call('threads',{thread:thread.id,select:true})
  const turn=await ask(v,'仅核对这条引脚定义','U1',[ref])
  check(B,kind+' · 发送后的引用仍锁定这条源码和网络',
    turn.refs[0].proof===ref.proof&&turn.reply.trace?.length===1&&turn.reply.trace[0].name===ref.net)
  await guard(origin,kind+'-turn',async page=>{
    await button(page.locator('[data-turn="'+turn.id+'"]'),label43).click()
    await pin(page,43,5)
    check(B,kind+' · 消息引用回看仍是同一个对象',await page.locator('.ixChosen').getAttribute('data-proof')===ref.proof)
  })
}
async function quantity(origin,v,kind,width){
  const title='换批量 '+width
  await fresh(v,title)
  const label=kind+' '+width
  await guard(origin,kind+'-'+width,async(page,shot)=>{
    await page.setViewportSize({width,height:width<500?844:768})
    const draft=page.getByLabel('对话草稿'),side=page.getByLabel('工程区',{exact:true})
    const turns=page.locator('[data-turn]'),q=page.getByLabel('试算批量')
    await page.evaluate(()=>{
      window.pathClicks=[]
      document.addEventListener('click',e=>{
        const t=e.target.closest('button,input,textarea')
        if(e.isTrusted&&t)window.pathClicks.push(t.getAttribute('aria-label')||t.innerText)
      },true)
    })
    await draft.click()
    await draft.fill('看 360 块缺多少 C8')
    await button(page,'发送').click()
    const one=turns.first(),short=button(one,'160')
    await short.waitFor()
    const summary=await one.innerText()
    check(A,label+' · 只问数量就显示缺口、用量、库存与限制，没有无关引脚或图',
      /缺\s*160/.test(summary)&&/库存\s*200/.test(summary)&&!summary.includes('引脚')&&
      summary.includes('教学库存')&&!await side.isVisible()&&!await one.locator('.ixRisk').count())
    await shot('360')
    await short.click()
    await q.waitFor()
    const row=side.locator('.ixLine[data-line="2"]')
    check(A,label+' · 点 160 到原件第 2 行，数量和实际文件可核对',
      /C8,CL05A105KA5NQNC,.*200/.test(await row.innerText())&&(await side.innerText()).includes('360 × 1 − 200 = 160')&&
      !!await side.locator('[title="'+v.p.files.parts.hash+'"]').count())
    await q.click()
    await q.fill('480')
    await button(page,'采用 480 块').waitFor()
    check(D,label+' · 试算 480 缺 280，没有额外问题或改写上笔',/280/.test(await side.innerText())&&
      (await read(v)).turns.length===1)
    await shot('quote')
    await button(page,'采用 480 块').click()
    await button(turns.nth(1),'280').waitFor()
    await frame(page)
    const clicks=await page.evaluate(()=>window.pathClicks)
    const after=await read(v)
    logs.paths.push({kind,width,clicks,turns:after.turns.length,thread:after.thread.id,manualTest:false})
    check(D,label+' · 包括两次输入定位共五击，零额外对话，零模式切换',
      clicks.length===5&&clicks[2]==='160'&&clicks[4]==='采用 480 块'&&after.thread.title===title&&after.turns.length===2&&
      !!after.turns.at(-1).adoption&&!await side.isVisible()&&await draft.isVisible()&&
      await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await shot('480')
    await draft.fill('保留没发的内容')
    const link=button(turns.nth(1),'查看库存 200 颗的原行')
    const scroll=()=>page.locator('.dScroll').evaluate(e=>e.scrollTop)
    await link.scrollIntoViewIfNeeded()
    const top=await scroll()
    await draft.evaluate(el=>el.setSelectionRange(1,4,'backward'))
    await link.click()
    await row.waitFor()
    await button(page,'关闭并返回原句').click()
    await frame(page)
    // Pointer users resume typing. Keyboard readers retain the exact link.
    await side.waitFor({state:'hidden'})
    check(D,label+' · 库存一击到依据，鼠标返回草稿原选区与同一滚动位置',
      await draft.evaluate(e=>e===document.activeElement&&e.selectionStart===1&&e.selectionEnd===4&&e.selectionDirection==='backward')&&
      Math.abs(await scroll()-top)<3&&!await side.isVisible()&&await draft.inputValue()==='保留没发的内容')
    await link.press('Enter')
    await row.waitFor()
    await page.keyboard.press('Escape')
    await side.waitFor({state:'hidden'})
    check(D,label+' · 库存一击到依据，一击返回同一句，原稿、键盘焦点与滚动恢复',
      await link.evaluate(e=>e===document.activeElement)&&Math.abs(await scroll()-top)<3&&
      !await side.isVisible()&&await draft.inputValue()==='保留没发的内容')
  })
}
async function commands(origin,v,kind){
  const title='查找工程操作'
  const id=await fresh(v,title)
  await save(v,'从这里继续')
  await guard(origin,kind+'-tools',async(page,shot)=>{
    const side=page.getByLabel('工程区',{exact:true}),draft=page.getByLabel('对话草稿')
    const full=button(page,'回到工程对话')
    const modal=page.locator('dialog[open]')
    const paths=[
      ['历史 操作日志 历史记录 日志','history','dialog','操作记录'],
      ['导出 导出生产包 交付 试产','release','full','生产交付'],
      ['复测 重测 调试 样机','bench','full','测量与复测'],
      ['备份 数据备份 恢复 存储','backup','dialog','备份当前资料'],
      ['更新 升级 检查更新','update','dialog','选择本地更新包'],
      ['报价表 报价单 库存表','quote','quote','原件预览'],
      ['原理图 电路图','schematic','side','选择图页'],
      ['PCB 批注','pcb','side','图层'],
      ['变更 差异','changes','side','变更与核验'],
      ['工程资料 原件','assets','side','工程资料'],
      ['版本 变体','projects','full','项目与版本'],
      ['审批 决策中心','decisions','full','决策中心'],
      ['连接 接入','settings','dialog','连接与资料'],
      ['预算 约束','plan','full','需求与方案'],
      ['固件 构建','signals','full','原理图与固件'],
      ['物料与采购 替代料','parts','full','物料与采购'],
      ['经验 故障','library','full','经验库'],
      ['任务 Agent','tasks','full','Agent 协作'],
      ['资料与接入','tools','full','资料与接入'],
      ['固定 归档','thread','dialog','管理当前对话'],
      ['待处理 待办','queue','dialog','待处理']
    ]
    for(const [words,op,mode,text] of paths){
      for(const word of words.split(' ')){
        console.log('find',word)
        await ctrl(page,word,op)
        const el=mode==='full'?page.locator('.bpFullTool[data-page="'+op+'"] main:visible').first():mode==='dialog'?modal:side
        if(op==='schematic')await el.getByLabel(text).waitFor()
        else if(op==='pcb')await button(el,text).waitFor()
        else await el.getByText(text,{exact:false}).first().waitFor()
        if(mode==='full')await full.click()
        else if(mode==='dialog'){
          if(op==='backup'){
            await button(page,'备份当前资料').waitFor()
            if(word==='备份')await shot('backup')
          }
          await page.keyboard.press('Escape')
          await modal.waitFor({state:'hidden'})
        }else if(mode==='quote'){
          await side.getByLabel('报价原件').locator('[data-line="2"]').filter({hasText:'C8,'}).waitFor()
          if(word==='报价表')await shot('quote')
          await button(page,'关闭并返回原句').click()
        }else await button(page,'收起工程区').click()
        await draft.waitFor()
        await frame(page)
        check(C,kind+' · '+word+' 进入'+text+'，一次返回原对话',!await side.isVisible()&&
          await draft.inputValue()==='从这里继续'&&await page.locator('.dCurrentName').innerText()===title)
      }
    }
    await page.keyboard.press('F8')
    await modal.getByText('待处理',{exact:true}).first().waitFor()
    await page.keyboard.press('Escape')
    await modal.waitFor({state:'hidden'})
    check(C,kind+' · F8 原入口保留，返回没有切换对话',(await read(v)).thread.id===id)
    check(C,kind+' · 查看副本历史没有触发执行或副本写入',logs.copyHistoryReads>0&&!logs.writes.length)
  })
}
async function empty(){
  const {profile}=await fixtureAt('missing')
  await running({profile},async origin=>{
    const seed=await current(origin)
    await seed.call('create',{name:'空白工程',kit:'',rev:'A',variant:'默认'})
    const v=await current(origin)
    await guard(origin,'blank',async(page,shot)=>{
      for(const [q,k,op,why] of [['报价表','quote','补报价表','没有报价表'],['PCB','pcb','读取嘉立创工程','缺少可定位的图纸']]){
        await ctrl(page,q,k)
        const box=page.locator('dialog[open]')
        await box.getByText(new RegExp(why)).waitFor()
        await button(box,op).waitFor()
        await shot(k)
        await button(box,op).click()
        await box.waitFor()
        check(C,q+' 缺资料说明原因并进入单项补充，未代替用户导入',
          !v.p.files.parts&&!v.p.g&&!logs.writes.length&&!(await box.innerText()).includes(why))
        await page.keyboard.press('Escape')
        await box.waitFor({state:'hidden'})
      }
    })
  })
}
logs.paths=[]
logs.copyHistoryReads=0
await pair('0.8.6','0.8.5','context',async({kind,older,latest,zip,rows,pg,root})=>{
  const counts=()=>['bp_requests','bp_attempts','bp_grants','bp_outbox','bp_native_plans','bp_native_heads','bp_native_log'].map(table=>pg?
    +pg.psql('context','SELECT count(*) FROM boardpilot.'+table):
    connection(root,c=>c.prepare('SELECT count(*) n FROM '+table).get().n))
  const before=await older(async(origin,v)=>{
    const before=counts()
    await pinDraft(v,'旧稿与报价引用')
    const saved=v.group.thread.id
    const next=await upgrade(origin,v,zip,A)
    check(A,kind+' · 升级后保留原工程和旧引用，未重放权限或启动任务',next.group.thread.id===saved&&
      !next.group.thread.ui.right&&next.p.files.geometry.hash===hash(original)&&next.p.files.fw.hash===hash(fw)&&
      String(before)===String(counts()))
    return before
  })
  await latest(async(origin,v)=>{
    await carry(origin,v,kind)
    for(const width of [1366,390])await quantity(origin,v,kind,width)
    await commands(origin,v,kind)
    const after=await current(origin)
    check(C,kind+' · 只看只查，运行、授权、发件和工程指纹未变',
      after.p.files.geometry.hash===hash(original)&&after.p.files.fw.hash===hash(fw)&&after.p.seq===v.p.seq&&
      String(before)===String(counts())&&!logs.writes.length&&after.state.runtime.version===version)
  })
},{after:empty})
