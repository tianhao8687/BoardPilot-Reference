import {run,button} from './support.mjs'
import {desk} from '../refactor/helpers.mjs'
import {DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'

await run('input',async({page,app,p,group,visit,check,shot,click,root})=>{
  const drafts=page.getByLabel('对话草稿')
  const last=page.locator('[data-turn]').last()
  const query=async text=>{await drafts.fill(text);await drafts.press('Enter')}
  const refresh=()=>app.act('state',p.id)
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'))
  const total=table=>Number(db.prepare('SELECT count(*) n FROM bp_'+table).get().n)
  const started=()=>total('attempts')+total('grants')
  const count=total('turns')
  const requests=[]
  page.on('request',r=>{
    if(r.method()==='POST'&&r.url().endsWith('/api')){
      const {cmd,body}=r.postDataJSON()
      if(cmd==='thread'&&body?.op==='check'||cmd==='work'&&body?.op==='plan'||cmd==='threadPlan')requests.push(cmd)
    }
  })
  await visit()
  check('U07','输入区只有添加、处理方式和发送',await page.locator('.dBar button').count()===3&&await button(page,'本机核对').isVisible())
  await drafts.fill('按 360 块板核算 C8 库存，不改板，不外发')
  await drafts.dispatchEvent('compositionstart')
  await drafts.press('Enter')
  await drafts.dispatchEvent('compositionend')
  await drafts.evaluate(e=>e.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,isComposing:true,key:'Enter'})))
  await drafts.press('Shift+Enter')
  check('U07','选字不发，Shift+Enter 仅换行',(await drafts.inputValue()).endsWith('\n')&&requests.length===0&&total('turns')===count)
  await drafts.press('Enter')
  await page.locator('[data-turn]').nth(group.turns.length).waitFor()
  await button(last,'160').waitFor()
  check('U07','回车直接查一次库存，没有菜单或任务',total('turns')===count+1&&requests.join()==='thread'&&
    !await page.locator('.dPop,dialog[open]').count()&&total('requests')===0)
  await shot('01-local')
  for(const [text,expected]of [
    ['请 Codex 核对 I2C1 固件引脚。',/Codex.+未接通/],
    ['把 J2 左移 0.080 mm，申请改板。',/副本/],
    ['请把报价表外发给供应商。',/不会上传附件/]
  ]){
    await query(text)
    const preview=page.getByRole('dialog',{name:'新建委托'})
    await preview.getByRole('button',{name:'生成分工清单'}).waitFor()
    if(/Codex/.test(text)){
      await preview.getByText(/第 4、5 行/).waitFor()
      await shot('02-permissions')
    }
    check('U07',text+' 单独预览',expected.test(await preview.innerText())&&requests.length===1&&started()===0)
    await click('返回草稿',preview)
    check('U06','取消预览保留输入',await drafts.inputValue()===text)
  }
  await query('请 Codex 核对 I2C1 固件引脚。')
  await click('生成分工清单')
  await page.locator('[data-request]').last().waitFor()
  const first=await desk(app,p,group.thread.id)
  const item=(await first.list()).list[0].items.find(t=>t.role==='signal')
  check('U07','离线仅生成清单，点名 Codex 不改派',item.provider==='codex'&&!item.attempts.length&&started()===0)
  // Change only this disposable copy. A deliberately missing quote must not block the firmware path.
  const data=JSON.parse(db.prepare('SELECT json FROM projects WHERE id=?').get(p.id).json)
  data.fw.target='BP_I2C2'
  data.parts=[]
  delete data.files.parts
  data.seq++
  db.prepare('UPDATE projects SET seq=?,json=? WHERE id=?').run(data.seq,JSON.stringify(data),p.id)
  await page.reload()
  const question='请核对 I2C1 固件引脚。按 360 块板核算 C8 库存。'
  // Verify the original delegated route separately from local questions, without starting any provider.
  await query('请 Codex 核对 I2C1 固件引脚。按 360 块板核算 C8 库存。')
  await click('生成分工清单')
  const assignment=page.locator('[data-request]').last()
  await click('同时补两项',assignment)
  const form=assignment.getByRole('region',{name:'补充委托资料'})
  await form.getByLabel('本次构建目标').selectOption('BP_I2C1')
  await form.getByLabel('补充报价 CSV').setInputFiles(resolve('fixtures/refactor/Qwiic-C8-exercise.csv'))
  await click('预览资料变化',form)
  await button(form,'保存并接续原委托').waitFor()
  check('U06','委托保留联合预览，含引脚行和缺料数量',/4、5/.test(await form.innerText())&&/缺 160/.test(await form.innerText()))
  await click('返回修改',form)
  check('U06','回退保留两项输入',await form.getByLabel('本次构建目标').inputValue()==='BP_I2C1'&&(await form.getByLabel('补充报价 CSV').inputValue()).endsWith('exercise.csv'))
  await click('取消',form)
  check('U06','取消联合预览不生成接续或外发',total('requests')===2&&!started()&&(await refresh()).p.seq===data.seq)
  await query(question)
  await button(last,'补固件配置').waitFor()
  const turn=await last.getAttribute('data-turn')
  const session=await desk(app,data,group.thread.id)
  const base=(await session.list()).base
  check('U04','两个缺项分别可点，没有把 I2C2 错当目标',await button(last,'补报价表').isVisible()&&!await last.locator('.ixLink[data-kind="net"]').count())
  const draft='下一条草稿保留'
  await drafts.fill(draft)
  await click('补固件配置',last)
  const panel=last.getByRole('region',{name:'补充委托资料'})
  const select=panel.getByLabel('本次构建目标')
  await select.selectOption('BP_I2C2')
  const alert=await panel.getByRole('alert').innerText()
  check('U04','同处列出两组控制器、网络和原行',/I2C1.*I2C2/.test(alert)&&alert.includes('SCL1 / SDA1')&&alert.includes('SCL2 / SDA2')&&alert.includes('7、8'))
  check('U04','错误目标不能提交，修固件无需报价',await button(panel,'预览资料变化').isDisabled()&&!await panel.getByLabel('补充报价 CSV').count())
  const visible=await panel.getByRole('alert').evaluate(el=>{
    const r=el.getBoundingClientRect(),pane=el.closest('.dScroll').getBoundingClientRect()
    return r.bottom<=pane.bottom&&r.top>=pane.top&&el.contains(document.elementFromPoint(r.left+12,r.bottom-14))
  })
  check('U04','差异与修正按钮都在可读区域',visible)
  await shot('03-mismatch')
  const bad=await session.work('reviewQuestion',{previous:turn,base,materials:{target:'BP_I2C2'}},true)
  check('U04','绕过界面提交错误目标时服务端拒绝',bad.httpStatus===400&&/I2C1.+I2C2/.test(bad.error))
  await click('选择 I2C1 对应配置',panel)
  await click('预览资料变化',panel)
  await button(panel,'保存并重新核对').waitFor()
  check('U06','预览显示正确行号，未更改资料',(await panel.innerText()).includes('4、5')&&(await refresh()).p.fw.target==='BP_I2C2'&&started()===0)
  const test={base,previous:turn,materials:{target:'BP_I2C1'}}
  const staged=await session.work('reviewQuestion',test)
  for(const extra of [{confirm:false},{ticket:'mismatch'},{previous:group.turns.at(-1).id}]){
    const invalid=await session.work('commitQuestion',{...test,ticket:staged.ticket,confirm:true,...extra},true)
    check('U06','拒绝未确认、错误凭据或旧问题 · '+Object.keys(extra)[0],invalid.httpStatus===400&&(await refresh()).p.seq===data.seq)
  }
  await click('返回修改',panel)
  await click('取消',panel)
  check('U06','取消保留原问题与下条草稿',await drafts.inputValue()===draft&&await last.getAttribute('data-turn')===turn)
  await click('补固件配置',last)
  await click('选择 I2C1 对应配置',panel)
  await click('预览资料变化',panel)
  await click('保存并重新核对',panel)
  await button(last,'2 处引脚冲突').waitFor()
  const after=(await refresh()).p
  check('U04','只改目标后同一问题重新核对，报价仍可另补',after.fw.target==='BP_I2C1'&&!after.files.parts&&
    after.files.fw.hash===p.files.fw.hash&&await button(last,'补报价表').isVisible()&&await drafts.inputValue()===draft)
  await click('补报价表',last)
  await panel.getByLabel('补充报价 CSV').setInputFiles(resolve('fixtures/refactor/Qwiic-C8-exercise.csv'))
  await click('预览资料变化',panel)
  await button(panel,'保存并重新核对').waitFor()
  check('U06','报价单独核对且预览不保存',!await select.count()&&(await panel.innerText()).includes('缺 160')&&!(await refresh()).p.files.parts)
  await click('保存并重新核对',panel)
  await button(last,'160').waitFor()
  const final=(await refresh()).p
  check('U06','仅明确确认后保存报价并复算，未创建任务或写板',final.files.parts.hash===p.files.parts.hash&&
    final.files.geometry.hash===p.files.geometry.hash&&started()===0&&total('requests')===2&&await drafts.inputValue()===draft)
  await shot('04-recheck')
  db.close()
})
