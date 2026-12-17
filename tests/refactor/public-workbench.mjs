import {uiCheck} from '../studio-support.mjs'
import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {sha} from '../../server/eda.mjs'
import {runLog} from './log.mjs'
process.env.BOARDPILOT_OFFLINE='1'
process.env.BOARDPILOT_EDA='off'
process.env.BOARDPILOT_CODEX='off'
const group=runLog('M26','public-workbench','node tests/refactor/public-workbench.mjs')
mkdirSync(group.folder,{recursive:true})
const csv='fixtures/refactor/Qwiic-C8-exercise.csv'
const text='请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。请 Codex 核对 I2C1 固件引脚。本地算 360 块板的 C8 缺料。只给我看方案。不要改固件。'
await group.test('GH07',async(expect,out)=>{
  const log=await uiCheck('工程工作台',async ctx=>{
    const {app,click,shot,page,test,restart}=ctx
    const menu=(label)=>page.getByRole('button',{name:label,exact:true}).first()
    const requests=[]
    const track=({cmd,body})=>{if(['work','fwBuild','copy'].includes(cmd))requests.push([cmd,body?.op])}
    page.on('request',r=>{if(r.url().endsWith('/api')&&r.method()==='POST')track(r.postDataJSON())})
    await page.goto(app.origin)
    await click('新建项目')
    await page.locator('select').filter({has:page.locator('option[value=QWIIC]')}).first().selectOption('QWIIC')
    await click('创建并打开')
    await menu('创建并打开').waitFor({state:'hidden'})
    const {p}=await app.act('state')
    test('原生 PCB 和原理图记录来自同一项目',p.index.pages.length===3&&p.sch.length===140&&p.pcb.length===104&&p.observation.recorded)
    const files=Object.fromEntries(Object.entries(p.files).map(([k,f])=>[k,f.hash]))
    await page.getByLabel('对话草稿').fill(text)
    await page.getByLabel('对话草稿').press('Enter')
    await click('生成分工清单')
    const req=page.locator('[data-request]').first()
    await menu('同时补两项').waitFor()
    const first=await req.getAttribute('data-request')
    const preview=async node=>/30\.800 → 30\.720/.test(await node.innerText())&&/29\.464 → 29\.584/.test(await node.innerText())
    await req.locator('details.bpRecords>summary').click()
    test('几何预览有两个独立锚点，单位毫米',await preview(req))
    await click('同时补两项')
    const modal=page.getByRole('region',{name:'补充委托资料'})
    await modal.getByLabel('本次构建目标').selectOption('BP_I2C1')
    await modal.getByLabel('补充报价 CSV').setInputFiles(resolve(csv))
    await click('预览资料变化',modal)
    await menu('保存并接续原委托').waitFor()
    await page.getByText('已创建项目',{exact:true}).waitFor({state:'hidden'})
    test('预览显示同一对网络、代码行、库存与缺口',/SCL1、SDA1/.test(await modal.innerText())&&/4、5/.test(await modal.innerText())&&/缺 160/.test(await modal.innerText()))
    await shot('inputs')
    await click('保存并接续原委托',modal)
    await modal.waitFor({state:'hidden'})
    const latest=page.locator('[data-request]:not([data-request="'+first+'"])').first()
    await latest.locator('details.bpRecords>summary').click()
    await click('本机复算',latest.locator('[aria-label="核算采购"]'))
    await latest.getByText(/缺 160/).first().waitFor()
    await restart()
    await latest.getByText(/缺 160/).first().waitFor()
    const after=await ctx.app.act('state')
    test('断开并重启仍在原工程，两轮委托和预览均可核对',after.p.id===p.id&&await page.locator('[data-request]').count()===2&&await preview(latest))
    test('原始工程文件和代码不变，补入的报价逐字节相同',Object.entries(files).every(([k,h])=>after.p.files[k].hash===h)&&after.p.files.parts.hash===sha(readFileSync(csv)))
    test('本机只复算一次，未申请批准、提交模型或执行改板',requests.filter(([,op])=>op==='start').length===1&&!requests.some(([,op])=>['probe','approve','attach','execute','permissionProbe'].includes(op)))
    await latest.locator('details.bpRecords>summary').click()
    await latest.getByText('原生锚点预览 · X 向右为正',{exact:true}).scrollIntoViewIfNeeded()
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>f.contentWindow?.easyedaViewer))
    await page.evaluate(()=>document.fonts.ready)
    await page.locator('.dDrawing .dOverlay').waitFor({state:'hidden'})
    await latest.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}))
    await shot('workbench')
    out.example=sha(text);out.inputs=files;out.commands=requests.filter(([,op])=>!['list','inbox','history','inputs'].includes(op))
  },{evidence:group.folder+'/',width:1520,height:1040})
  out.ui=log
  expect('公开样板可在独立工作区完成委托并重开',log.pass)
})
group.done()
