process.env.BOARDPILOT_OFFLINE='1'
process.env.BOARDPILOT_EDA='off'
process.env.BOARDPILOT_CODEX='off'
import{runLog}from'./log.mjs'
import{uiCheck}from'../studio-support.mjs'
import{briefCase}from'./brief-case.mjs'
import{mkdirSync}from'node:fs'
import{desk}from'./helpers.mjs'
const suite=runLog('M23','authorised-queue','node tests/refactor/queue-qwiic.mjs')
mkdirSync(suite.folder,{recursive:true})
const log=await uiCheck('timeline',async ctx=>{
 const {app,page,click,wait,shot,restart,test}=ctx
 const {p,d}=await briefCase(app,false)
 const pinScope={nets:['SDA1','SCL1'],controller:'I2C1'}
 const request=await d.plan('请核对 I2C1 固件引脚',pinScope,'local')
 const t=request.items[0]
 const {attempt}=await d.work('start',{item:t.id,pause:true})
 await d.work('handoff',{item:t.id,attempt,epoch:1,provider:'human',reason:'现场核对传感器方向后再继续',confirm:true})
 await d.call('thread',{op:'archive',thread:d.thread})
 await restart();await wait('.dSidebar')
 await click('待处理')
 const modal=page.getByRole('dialog',{name:'待处理'})
 await modal.getByText('已归档',{exact:true}).waitFor()
 test('原轮次停用，转交待处理',await modal.locator('.waTaskLines').getByText('待处理',{exact:true}).first().isVisible()&&(await ctx.app.act('work',p.id,p.seq,{v:1,op:'list',thread:d.thread})).list[0].items[0].attempts[0].state==='superseded')
 await page.getByLabel('搜索委托').fill('方向后再继续')
 await page.getByText('当前筛选下没有委托。').waitFor()
 test('仅见交接备注的内容不参与委托标题搜索',await modal.getByText('当前筛选下没有委托。').isVisible())
 await page.getByLabel('搜索委托').fill('传感器')
 await modal.getByRole('button',{name:'恢复对话并查看委托'}).waitFor()
 test('标题命中归档对话',await modal.getByText(/核对传感器引脚/).isVisible())
 await page.getByLabel('搜索委托').fill('I2C1')
 await modal.getByRole('button',{name:'恢复对话并查看委托'}).waitFor()
 test('重启后检索归档任务，可见人工接管',await page.getByRole('dialog',{name:'待处理'}).getByText('工程师本人').isVisible())
 await shot('01-委托队列')
 await click('恢复对话并查看委托')
 const section=page.locator('[data-request="'+request.id+'"]')
 await section.waitFor()
 await section.getByText('现场核对传感器方向后再继续',{exact:false}).click()
 const download=page.waitForEvent('download')
 await click('保存本机交接记录')
 const v=await download
 const buf=[]
 for await(const chunk of await v.createReadStream())buf.push(chunk)
 const body=JSON.parse(Buffer.concat(buf).toString())
 test('原文仍可读且没有票据',body.note.includes('传感器')&&body.original===request.plan.source&&!body.grant&&!body.adoption&&!body.account&&!body.raw)
 await shot('02-原委托')
 test('返回正确委托且只有旧轮次',await section.isVisible()&&(await (await desk(ctx.app,p,d.thread)).list()).list[0].items[0].attempts.length===1)
},{evidence:suite.folder+'/'})
await suite.test('R06-queue',async(expect,out)=>{out.audit=log;expect('浏览器恢复并导出本机交接',log.pass)})
suite.done()
