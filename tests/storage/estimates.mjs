// One operation sequence for both engines. All values expected below come
// from the disposable UTF-8 catalogue, never from the application's answer.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {check,refuse,write} from '../updates/helpers.mjs'
import {hash} from '../../server/updates/release.mjs'
import {desk} from '../refactor/helpers.mjs'
import {current,localPage} from './workbench.mjs'

export const cases=['按 360 块板核算 C8 缺料','那改成 480 块板呢','那 480 块呢','按 480 块板核算 C8 缺料']
const digest=v=>hash(JSON.stringify(v))
const newThread=(v,title)=>v.call('thread',{op:'new',title})
const work=(v,op,params={})=>v.call('work',{op,requestId:randomUUID(),thread:v.group.thread.id,v:1,...params})
const read=(v,thread)=>v.call('threads',thread?{thread}:{})
async function save(v,draft,target='U1',refs=[]){
  const {thread:t}=await read(v)
  const {version}=await v.call('thread',{op:'save',thread:t.id,version:t.version,ui:{...t.ui,draft,refs,target,tab:'pcb',right:true}})
  return {thread:t.id,version}
}
async function ask(v,text,target='U1',refs=[]){
  const saved=await save(v,text,target,refs)
  const result=await v.call('thread',{op:'check',...saved})
  const next=await read(v)
  const t=next.turns.at(-1)
  assert(t.id===result.turn&&t.selected===target&&t.kind==='check')
  return t
}
async function proof(view,turn){
  const {p,call}=view
  const {thread,stamp}=await read(view)
  const offer=turn.reply.purchase.rows[0],row=offer.rows[0]
  return call('inspectReference',{kind:'price',project:p.id,board:p.board,revision:p.rev,
    variant:p.variant,doc:p.g?.doc??null,thread:thread.id,turn:turn.id,stamp,key:offer.ref,
    hash:offer.file,record:row.line,part:row.part,lot:offer.lot})
}
async function choose(v,q,index){
  const result=await v.call('thread',{op:'resolveEstimate',turn:q.id,index,thread:(await read(v)).thread.id})
  return result.turns.filter(t=>t.choiceOf===q.id)
}
async function startLocal(d,task){
  assert.equal(task.provider,'local')
  await d.work('start',{item:task.id,epoch:task.epoch})
  return d.end(task.id)
}
async function guard(v,other){
  const {p,agenda}=await v.act('state')
  const d=await desk({act:v.act},p,other)
  const tasks=(await d.list()).list.map(r=>[r.id,r.items.map(t=>[t.role,t.state,t.result,t.attempts.map(j=>[j.id,j.state])])])
  return {lot:p.lot,board:digest([p.board,p.rev,p.g,p.files,p.parts,p.fw,p.tasks,p.pending,p.assembly,p.copies,p.releases]),
    agenda:digest(agenda),tasks:digest(tasks),other:digest((await read(v,other)).thread.ui)}
}
export async function matrix(origin,kind){
  let v=await current(origin)
  assert.equal(v.state.storage.kind,kind)
  const prefix=kind+' · '
  const d=await desk({act:v.act},v.p)
  const original=await d.plan('本机核对 I2C1 固件引脚，按 360 块板核算 C8 缺料。',{nets:['SCL1','SDA1'],controller:'I2C1'},'local')
  for(const role of ['signal','procurement'])await startLocal(d,original.items.find(t=>t.role===role))
  const beforeWork=(await d.work('inbox',{filter:'attention'})).list.find(r=>r.id===original.id)
  check('E4',prefix+'原委托同时含两处引脚冲突和缺料待处理',beforeWork?.tasks.some(t=>t.assessment?.conflicts===2)&&
    beforeWork.tasks.some(t=>t.assessment?.stock?.[0]?.gap===160))
  const fromJob=(await ask(v,'那 480 块呢')).reply.calculation
  check('E1',prefix+'本机已验证的原委托也可作为最近一轮依据',fromJob?.gap===280&&fromJob.delta===120&&
    fromJob.prior.kind==='task'&&fromJob.work.request===original.id)
  await save(v,'保留另一段对话的中文草稿。')
  const before=await guard(v,d.thread)
  const rows=[]
  let turn
  for(const target of ['C8','U1','']){
    const group=await newThread(v,'追问 '+(target||'未选'))
    for(const [i,text] of cases.entries()){
      turn=await ask(v,text,target)
      const c=turn.reply.calculation
      const qty=i?480:360
      const expected=qty-200
      const delta=i===0?null:i===1?120:0
      check('E1',prefix+(target||'未选')+' · '+text+' → '+expected+' 颗',c?.quantity===qty&&c.ref==='C8'&&
        c.unit==='块板'&&c.gap===expected&&c.delta===delta&&(!i||c.prior.id===rows.at(-1).turn)&&
        c.file===v.p.files.parts.hash&&c.line===2&&c.stock===200&&turn.reply.purchase.rows[0].use===1)
      rows.push({thread:group.thread.id,turn:turn.id,target,text,ref:c.ref,quantity:c.quantity,gap:c.gap,delta:c.delta,source:c.file,line:c.line})
    }
  }
  write('matrix-'+kind,rows)
  const after=await guard(v,d.thread)
  check('E4',prefix+'12 次只读试算未改原批量、待办、两处冲突、工程或另一份草稿',digest(before)===digest(after))
  v=await current(origin)
  const savedDraft='下一条正在编辑，不能被创建委托清掉。'
  await save(v,savedDraft)
  const args={turn:turn.id,confirm:true}
  await refuse('E4',prefix+'没有明确确认不建单',()=>work(v,'continueEstimate',{...args,confirm:false}),/SCOPE_DENIED/)
  await refuse('E4',prefix+'拒绝客户端替换批量或夹带授权',()=>work(v,'continueEstimate',{...args,lot:999,consent:true}),/SCOPE_DENIED/)
  const [a,b]=await Promise.all([work(v,'continueEstimate',args),work(v,'continueEstimate',args)])
  const list=await work(v,'list')
  const req=list.list[0],task=req.items[0]
  check('E4',prefix+'并发确认只生成一笔本机计划，无继承许可、下单或外发',
    a.request===b.request&&list.list.length===1&&req.estimate.turn===turn.id&&req.plan.supply.rows[0].lot===480&&
    req.items.length===1&&task.role==='procurement'&&task.provider==='local'&&task.state==='planned'&&!task.epoch&&
    !task.attempts.length&&!task.inherited&&!task.grant&&!task.adopted&&(await read(v)).thread.ui.draft===savedDraft)
  const price=await proof(v,turn)
  check('E1',prefix+'原报价第 2 行与计算结果可回查',price.hash===v.p.files.parts.hash&&price.line===2&&price.text.startsWith('C8,')&&
    price.qty===1&&price.stock===200&&price.gap===280&&price.lot===480&&price.estimate.delta===0)
  return {thread:v.group.thread.id,project:v.p.id,turn:turn.id,request:a.request,rows:rows.map(({target,text,ref,quantity,gap,delta,source,line})=>({target,text,ref,quantity,gap,delta,source,line}))}
}
export async function reopen(origin,kind,receipt){
  const v=await current(origin)
  const t=v.group.turns.find(t=>t.id===receipt.turn)
  const result=await proof(v,t)
  check('E3',kind+' · 重启返回原对话，报价行、文件指纹和库存仍相符',v.p.id===receipt.project&&v.group.thread.id===receipt.thread&&
    result.text.startsWith('C8,')&&result.hash===v.p.files.parts.hash&&result.stock===200)
  const again=await work(v,'continueEstimate',{turn:t.id,confirm:true})
  check('E4',kind+' · 重启后重复确认仍返回原委托',again.request===receipt.request&&again.replay&&(await work(v,'list')).list.length===1)
  const continued=await ask(v,'那 320 块呢')
  check('E3',kind+' · 重启后接着试算，差额按上一笔的 280 算',continued.reply.calculation?.prior?.id===t.id&&continued.reply.calculation?.gap===120&&continued.reply.calculation.delta===-160)
  const pin=await ask(v,'那 U1 第 43 脚呢')
  const footprint=await ask(v,'那 U1 的封装呢')
  check('E1',kind+' · 插问 U1 的脚号和封装时没有误入采购',[pin,footprint].every(({reply})=>
    !reply.purchase&&!reply.estimateIssue&&!reply.calculation&&reply.components.some(c=>c.ref==='U1')))
  const resumed=await ask(v,'按 480 块板核算缺料')
  check('E1',kind+' · 省略位号的核算仍沿用插问前的 C8',resumed.reply.calculation?.ref==='C8'&&
    resumed.reply.calculation.prior.id===continued.id&&resumed.reply.calculation.gap===280&&resumed.reply.calculation.delta===160)
}

async function catalogue(origin,v,{status='catalog',expires='',stock=200}={}){
  const csv=['ref,part,package,nominal,qty,fitted,stock,unit_fen,source,status,quote_id,quoted_at,expires_at',
    'C8,CL05A105KA5NQNC,C0402,1uF,1,yes,'+stock+',12,教学库存,'+status+',exercise_A,2026-01-01T00:00:00Z,'+expires,
    'C7,TEACHING-C7,C0402,1uF,2,yes,95,12,教学库存,catalog,exercise_B,2026-01-01T00:00:00Z,'].join('\n')
  await v.call('import',{kind:'parts',name:'two-rows.csv',base64:Buffer.from(csv).toString('base64')})
  return current(origin)
}
async function cite(v,ref){
  const {thread,source}=await read(v)
  return v.call('thread',{op:'cite',thread:thread.id,ref:{type:'object',ref,source,docId:'pcb:'+v.p.g.doc}})
}
export async function changes(origin,kind){
  const label=kind+' · '
  let v=await current(origin)
  const old=v.p.id
  await newThread(v,'独立对话')
  const blank=await ask(v,'那 480 块呢')
  check('E3',label+'新对话不从同工程其他对话取数，也不取图上的 U1',!blank.reply.purchase&&blank.reply.estimateIssue.message.includes('当前对话'))
  const other=v.state.projects.find(x=>x.id!==old)
  await v.act('switch',other.id,other.seq,{})
  const another=await current(origin)
  const isolated=await ask(another,'那 480 块呢','')
  check('E3',label+'切换工程不复用其他项目引用',!isolated.reply.purchase&&!!isolated.reply.estimateIssue)
  await v.act('switch',old,v.p.seq,{})
  v=await catalogue(origin,await current(origin))
  await ask(v,cases[0])
  const next=await ask(v,'那 C7 呢')
  const next2=await ask(v,'那 200 块呢')
  check('E2',label+'明确改问 C7 后用每板 2 颗、库存 95 颗，差额不跨物料',next.reply.calculation?.gap===625&&
    next.reply.calculation?.ref==='C7'&&next.reply.calculation.delta===null&&next2.reply.calculation?.gap===305&&next2.reply.calculation.delta===-320)
  const many=await ask(v,'按 360 块板核算 C8 和 C7 缺料')
  check('E2',label+'多对象不擅自取第一种',!many.reply.purchase&&many.reply.estimateQuestion?.labels.length===2)
  await save(v,'选择期间新输入的草稿')
  const [picked]=await choose(v,many,0)
  const replay=await choose(v,many,1)
  check('E2',label+'一次选择得到结果，重复点击不追加或改写草稿',picked.reply.calculation.ref==='C8'&&picked.reply.calculation.gap===160&&
    replay.length===1&&replay[0].id===picked.id&&(await read(v)).thread.ui.draft==='选择期间新输入的草稿')
  const batches=await ask(v,'那 420 或 480 块呢')
  const [batch]=await choose(v,batches,1)
  check('E2',label+'两种批量一次确认，仅使用所选 480',batches.reply.estimateQuestion?.labels.length===2&&batch.reply.calculation?.gap===280&&batch.reply.calculation?.delta===120)
  const mixed=await ask(v,'按 360 块板核算 C8 缺料','U1',[await cite(v,'C7')])
  const [chosen]=await choose(v,mixed,1)
  check('E2',label+'主动引用 C7 与正文 C8 矛盾时原地确认',!mixed.reply.purchase&&mixed.reply.estimateQuestion?.message.includes('引用')&&
    chosen.reply.calculation?.ref==='C7'&&chosen.reply.calculation?.gap===625)
  const pair=await ask(v,'按 360 块板分别核算 C8 和 C7 缺料')
  const ambiguous=await ask(v,'那 480 块呢')
  check('E2',label+'原有多料核算仍可读，下一句先选物料',pair.reply.purchase?.rows.length===2&&
    !ambiguous.reply.purchase&&ambiguous.reply.estimateQuestion?.labels.length===2)
  const [pickedAgain]=await choose(v,ambiguous,0)
  assert.equal(pickedAgain.reply.calculation?.ref,'C8')
  const both=await ask(v,'按 240 块板和 360 块板分别核算 C8 缺料')
  const compare=await ask(v,'那 480 块呢')
  const [compared]=await choose(v,compare,0)
  check('E2',label+'原有多个批次时，按指定的前一笔比较',both.reply.purchase?.rows.length===2&&compare.reply.estimateQuestion?.labels.length===2&&
    compared.reply.calculation?.prior.quantity===240&&compared.reply.calculation.delta===240)
  const parts=await ask(v,'那 480 颗呢')
  const noRatio=await ask(v,'那 480 套呢')
  check('E2',label+'颗数、套数均不默认为板数，缺装配时不重复索取报价',!parts.reply.purchase&&parts.reply.estimateIssue?.message.includes('颗数')&&
    !noRatio.reply.calculation&&!noRatio.reply.needQuote&&noRatio.reply.estimateIssue?.message.includes('装配'))
  await ask(v,cases[0])
  await v.call('assembly',{confirm:true,boards:2})
  v=await current(origin)
  const stale=await ask(v,'那 480 块呢')
  check('E3',label+'装配条件改变只要求重核装配，旧结论不续用',!stale.reply.calculation&&stale.reply.estimateIssue?.message.includes('装配'))
  await ask(v,cases[0])
  const sets=await ask(v,'那 480 套呢')
  const linked=await proof(v,sets)
  check('E2',label+'每套两块时 480 套换算 960 块，原行可复算',sets.reply.calculation?.unit==='套'&&sets.reply.calculation?.delta===null&&
    linked.lot===960&&linked.estimate.factor===2&&linked.gap===760)
  const branch=await v.call('fork',{rev:'B8',variant:v.p.variant})
  const forked=await current(origin)
  const otherAnswer=await ask(forked,'那 480 块呢')
  check('E3',label+'分出新版本，不能沿用上一版对话',branch.p.rev==='B8'&&forked.p.id!==v.p.id&&!otherAnswer.reply.purchase)
  await v.act('switch',old,v.p.seq,{})
  v=await current(origin)
  const oldPrice=await ask(v,cases[0])
  v=await catalogue(origin,v,{stock:275})
  const changed=await ask(v,'那 480 块呢')
  check('E3',label+'报价文件换版后必须重核，重新明确输入才采用库存 275',!changed.reply.calculation&&
    changed.reply.estimateIssue?.message.includes('报价')&&(await ask(v,cases[3])).reply.calculation?.gap===205)
  await refuse('E3',label+'旧报价不能转成当前委托',()=>work(v,'continueEstimate',{turn:oldPrice.id,confirm:true}),/STALE_BASE/)
  v=await catalogue(origin,v,{status:'denied'})
  const denied=await ask(v,'那 480 块呢')
  check('E3',label+'报价访问被撤回，不能展示库存或沿用差额',!denied.reply.purchase&&!denied.reply.calculation&&denied.reply.estimateIssue?.message.includes('权限'))
  const expires=new Date(Date.now()+4200).toISOString().slice(0,19)+'Z'
  v=await catalogue(origin,v,{expires})
  const active=await ask(v,cases[0])
  assert.equal(active.reply.calculation?.expiresAt,expires)
  await wait(Math.max(1,Date.parse(expires)-Date.now()+40))
  const expired=await ask(v,'那 480 块呢')
  check('E3',label+'实际跨过报价截止时刻，同一文件失效，只提示更新报价',
    expired.reply.estimateIssue?.message.includes('报价过期')&&!expired.reply.purchase&&!expired.reply.calculation)
  await refuse('E3',label+'过期后原数字不能重新开单',()=>work(v,'continueEstimate',{turn:active.id,confirm:true}),/STALE_BASE|报价过期/)
}

export async function interfaceCheck(origin,kind){
  const v=await current(origin)
  await newThread(v,'装配批量追问')
  await save(v,'','C8')
  await localPage(origin,async(page,shot)=>{
    const input=page.getByLabel('对话草稿')
    const turns=page.locator('article.dTurn[data-turn]')
    const spot=page.locator('.dDrawing:not(.dOff) .dSpotText b')
    const button=(el,name)=>el.getByRole('button',{name,exact:true})
    const send=async text=>{
      const n=await turns.count()
      await input.fill(text)
      await input.press('Enter')
      const turn=turns.nth(n)
      await turn.locator('.bpOutcome').waitFor()
      return turn
    }
    const bad=[]
    page.on('request',req=>{
      if(req.method()!=='POST'||!req.url().endsWith('/api'))return
      const {cmd,body}=req.postDataJSON()
      if(cmd==='work'&&!['list','continueEstimate'].includes(body.op)||['agent','threadPlan','apply','quote','copy','order','fwBuild'].includes(cmd))bad.push([cmd,body.op])
    })
    try{
      await spot.filter({hasText:'C8'}).waitFor()
      const first=await send(cases[0])
      await button(first,'160').first().waitFor()
      await page.keyboard.press('Control+k')
      await page.getByLabel('搜索内容').fill('U1')
      await page.locator('.dMatches button').filter({hasText:'U1'}).filter({hasText:'定位至 PCB'}).first().click()
      await spot.filter({hasText:'U1'}).waitFor()
      const second=await send(cases[2])
      const summary=second.locator('.bpEstimate')
      const text=await summary.innerText()
      check('E1',kind+' · 实际搜索定位 U1 后发短句，直接看到 C8 缺 280 颗、多缺 120 颗',text.includes('C8')&&
        /缺\s*280\s*颗/.test(text)&&/多缺\s*120\s*颗/.test(text)&&text.includes('原批量未改')&&
        text.includes('教学库存')&&(await spot.innerText()).includes('U1'))
      await shot(kind+'-follow')
      await button(summary,'280').click()
      const detail=page.locator('.ixObject[data-object="price"]')
      await detail.locator('.ixMath').waitFor()
      const math=await detail.innerText()
      check('E1',kind+' · 点一次缺口回算式、差额和报价原行',math.includes('480 × 1 − 200 = 280')&&
        math.includes('280 − 160 = 120')&&math.includes('原件第 2 行')&&math.includes('CL05A105KA5NQNC'))
      await shot(kind+'-evidence')
      await page.keyboard.press('Escape')
      await detail.waitFor({state:'hidden'})
      await button(summary,'查看差额 120 颗的依据').click()
      await detail.locator('.ixDelta').waitFor()
      await page.keyboard.press('Escape')
      await detail.waitFor({state:'hidden'})
      const multi=await send('那 300 或 480 块呢')
      const n=await turns.count()
      await multi.getByRole('button',{name:/300 块板/}).click()
      await turns.nth(n).locator('.bpEstimate').waitFor()
      check('E2',kind+' · 两个可选批量在原句确认一次，得到 300 块缺 100 颗',/缺\s*100\s*颗/.test(await turns.nth(n).innerText())&&
        (await multi.innerText()).includes('已确认'))
      const last=turns.nth(n).locator('.bpEstimate')
      await button(last,'按这个批量接着做').click()
      await page.locator('article[data-request]').first().waitFor()
      await button(last,'打开后续委托').click()
      const now=await current(origin)
      const list=await work(now,'list')
      check('E4',kind+' · 界面重复打开只有一份本机计划，未改生产批量、发起执行或下单',!bad.length&&
        list.list.length===1&&list.list[0].items[0].attempts.length===0&&list.list[0].estimate.quantity===300&&
        now.p.lot===v.p.lot&&now.p.seq===v.p.seq)
      await shot(kind+'-planned')
    }catch(e){
      await shot(kind+'-error')
      throw e
    }
  })
}

export async function originalCase(origin,kind,zip,version){
  const view=await current(origin)
  const g=await newThread(view,'升级前的核算')
  const rows=[]
  for(const [i,text] of cases.entries()){
    const t=await ask(view,text,i?'U1':'C8')
    rows.push({text,target:t.selected,error:t.reply.error,ref:t.reply.supply?.ref,gap:t.reply.supply?.rows[0]?.gap})
  }
  write('v0.8.3-'+kind,{version:view.state.runtime.version,source:view.p.files.parts.hash,rows})
  check('E1',kind+' · 原签名 v0.8.3 两条短句均复现失败，完整问法算出 160 和 280',
    view.state.runtime.version==='0.8.3'&&view.state.storage.kind===kind&&rows[0].gap===160&&rows[1].error?.includes('U1')&&
    !rows[1].gap&&rows[2].error?.includes('对象')&&!rows[2].gap&&rows[3].gap===280)
  const draft='安装前保存的中文草稿。'
  const last=await save(view,draft)
  const ready=await view.update('local',{zip:zip.toString('base64')})
  assert.equal(ready.prepared,version,ready.failure)
  const {session}=await view.update('switch',{versionTo:version,...last,draft,point:{top:0}})
  const end=Date.now()+60000
  while(Date.now()<end){
    await wait(150)
    const state=await fetch(origin+'/ready',{signal:AbortSignal.timeout(1200)}).then(r=>r.json()).catch(()=>null)
    if(state?.session!==session||!state.ready)continue
    const after=await current(origin)
    check('E3',kind+' · 实际更新后自动接续原存储、项目、对话和中文草稿',
      after.state.runtime.version===version&&after.state.storage.kind===kind&&after.p.id===view.p.id&&
      after.p.files.parts.hash===view.p.files.parts.hash&&after.group.thread.id===g.thread.id&&
      after.group.thread.ui.draft===draft&&after.group.turns.length===4&&after.state.updateNotice.ok)
    const next=await ask(after,'那 500 块呢')
    check('E3',kind+' · 旧版本已保存的结构化核算可直接接续',next.reply.calculation?.gap===300&&
      next.reply.calculation?.delta===20&&next.reply.calculation?.prior.quantity===480)
    return
  }
  throw Error('更新没有返回同一次切换回执。')
}
