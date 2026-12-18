// All profiles originate under tests/updates/helpers.folder.
// The only Codex account used here is an in-process status replay.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {cpSync} from 'node:fs'
import {folder,dir,check,api,official,running,version} from '../updates/helpers.mjs'
import {unpack} from '../../server/updates/release.mjs'
import {current,localPage} from './workbench.mjs'
import {fresh,ask,read,save} from './scenarios.mjs'
import {localHost,serve,waitFor} from './dialog-host.mjs'
import {button,click,count,base,list} from './gates.mjs'

const [A,B,C,D]=[1,2,3,4].map(n=>'0.8.14-'+n)
const plain='上电前，要向原设计者确认哪三件事？'
const input=page=>page.getByLabel('对话草稿')
const focused=page=>page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
  [...document.querySelectorAll('.ixOpen,.ixTrial,.dBar')].every(r=>!r.clientWidth||r.scrollWidth<=r.clientWidth+1))
const query=async(page,word)=>{
  await page.keyboard.press('Control+k')
  const field=page.getByLabel('搜索内容')
  await field.fill(word)
  await page.locator('[data-highlighted="true"]').waitFor()
  return field
}
const enter=async(page,word)=>{
  const field=await query(page,word)
  await field.press('Enter')
  await field.waitFor({state:'hidden'})
}
async function question(origin,page,label,text,reason,shot){
  const box=input(page)
  const before=await current(origin),prior=await list(before)
  await page.locator('.dUnder').getByText(/本机查资料 · 不外发/).waitFor()
  await box.fill(text)
  await box.press('Enter')
  const help=page.locator('.bpReplyHelp').last()
  await help.waitFor()
  const turn=(await read(before)).turns.at(-1)
  check(A,label+' · 普通问题保留原文，明确未回答且不外发',
    turn.text===text&&turn.reply.unanswered&&(await help.innerText()).includes('未外发')&&
    (await list(before)).list.length===prior.list.length&&(await current(origin)).state.agenda.total===before.state.agenda.total)
  await help.locator('button').first().click()
  const panel=page.locator('.dPop')
  await panel.waitFor()
  check(A,label+' · 原问题带回输入框，连接说明与状态相符',
    await box.inputValue()===text&&reason.test(await panel.innerText())&&
    (reason.source.includes('仅发正文')||!await button(panel,'选择 Codex · 仅发正文').count()))
  await shot(label+'-question')
  await click(panel,reason.source.includes('仅发正文')?'取消':'本机查资料')
  await panel.waitFor({state:'hidden'})
}
async function teaching(origin,page,label,shot){
  const before=await current(origin),expected=await input(page).inputValue()
  await enter(page,'示例')
  const confirm=button(page,'打开教学板')
  await confirm.waitFor()
  assert.equal((await current(origin)).p.id,before.p.id)
  await confirm.click()
  const start=page.locator('.dWelcome button').first()
  await page.locator('dialog[open]').waitFor({state:'hidden'})
  await page.locator('.dWelcome button, article[data-turn] .bpEstimate').first().waitFor()
  const v=await current(origin)
  check(A,label+' · 主动打开教学板，不凭空增加待处理',v.p.kit==='K1'&&!v.p.pending&&!v.p.tasks.length&&
    v.state.agenda.total===before.state.agenda.total&&v.group.starter&&(v.group.turns.length>0||(await start.innerText()).includes(v.p.ref)))
  const original=await v.act('threads',before.p.id,before.p.seq,{thread:before.group.thread.id})
  assert(expected.trim())
  assert.equal(original.thread.ui.draft,expected)
  await enter(page,'示例')
  await click(page,'打开教学板')
  await page.locator('dialog[open]').waitFor({state:'hidden'})
  const repeat=await current(origin)
  check(A,label+' · 同一份示例再次打开，工程和对话都不复制',
    repeat.p.id===v.p.id&&repeat.group.thread.id===v.group.thread.id&&repeat.state.projects.length===v.state.projects.length)
  if(!v.group.turns.length){
    await start.click()
    await input(page).press('Enter')
  }else assert.equal(repeat.group.turns.length,v.group.turns.length)
  await page.locator('article[data-turn] .bpEstimate').waitFor()
  const calc=(await read(v)).turns.at(-1).reply.calculation
  const row=v.p.parts.find(i=>i.ref===calc.ref)
  check(A,label+' · 核算使用教学单据，局部定位不足不会报原件丢失',
    calc.quantity===v.p.lot&&calc.gap===Math.max(0,row.qty*v.p.lot-row.stock)&&
    !/原件缺失|原件丢失/.test(await page.locator('.dScroll').innerText()))
  await shot(label+'-lesson')
}
export async function firstRun(){
  const first=unpack(official().zip,join(folder,'welcome-program'),'0.8.13',version)
  cpSync(join(dir,'node_modules'),join(first.dir,'node_modules'),{recursive:true})
  const opts={dir:first.dir,profile:join(folder,'welcome-profile')}
  await running(opts,async origin=>{
    assert.notEqual(new URL(origin).port,'7426')
    const call=await api(origin)
    await localPage(origin,async(page,shot)=>{
      await page.setViewportSize({width:390,height:844})
      const start=await call('launch')
      const text=await page.locator('.bpFirst').innerText()
      check(A,'空白安装 · 无演示工程、虚构待办或强制接入',start.welcome&&!start.projects.length&&
        text.includes('试用示例')&&text.includes('草稿不外发')&&await noOverflow(page))
      await click(page,'打开工程')
      await page.getByLabel('选择工程目录').waitFor({state:'attached'})
      await click(page,'关闭')
      assert((await call('launch')).welcome)
      await page.locator('#first-question').fill(plain)
      await shot('first-open')
      await click(page,'带入对话')
      await focused(page)
      const v=await current(origin)
      check(A,'第一问只带入，不擅自发送',!v.group.turns.length&&v.group.thread.ui.draft===plain&&
        !v.p.tasks.length&&!v.state.agenda.total&&await input(page).inputValue()===plain)
      await question(origin,page,'first',plain,/未启用/,shot)
      for(const [word,action] of [['第43脚','读取嘉立创工程'],['报价表','补报价表'],['试算','补报价表'],['导出 BOM','导入装配 BOM']]){
        await enter(page,word)
        const b=button(page.locator('dialog[open]'),action)
        await b.waitFor()
        check(C,'空白项目 · '+word+' 说明缺什么、去哪里补',await b.isEnabled()&&await input(page).inputValue()===plain)
        await page.keyboard.press('Escape')
      }
      await teaching(origin,page,'first',shot)
    },{welcome:true})
  })
  await running(opts,async origin=>{
    const v=await current(origin)
    const prev=v.state.projects.find(p=>p.id!==v.p.id)
    const t=await v.act('threads',prev.id,prev.seq)
    check(A,'从同一入口重开，问题与示例分别保存',v.p.kit==='K1'&&t.thread.ui.draft===plain&&t.turns.at(-1).text===plain&&!v.state.welcome)
  })
}

export async function accounts(ctx){
  for(const label of ['existing','offline','expired']){
    const h=localHost()
    h.enabled=label!=='offline'
    await serve(ctx,h,async(origin,v)=>{
      if(label==='expired')h.db.data.providers.save({provider:'codex',status:'ready',alias:'replay',
        account:h.identity,model:'mock',reasoningEffort:'medium',at:'2001-01-01T01:00:00.000Z',version:'replay'})
      const thread=await fresh(v,'普通首问 · '+label)
      if(label==='expired'){
        const t=(await read(v)).thread
        await v.call('thread',{op:'save',thread,version:t.version,ui:{...t.ui,model:'codex',draft:plain}})
      }
      const reason=label==='expired'?/过期/:h.enabled?/仅发正文/:/未启用/
      const a=count(ctx,'bp_attempts')
      await localPage(origin,async(page,shot)=>{
        page.setDefaultTimeout(6500)
        const user=ctx.kind+'-'+label
        if(label==='expired'){
          const receipt=page.locator('.dPop')
          await button(page,'查看 Codex 连接').waitFor()
          await input(page).press('Enter')
          await receipt.waitFor()
          check(A,user+' · 旧对话保留接收者，账号失效不改派、不外发',
            (await receipt.innerText()).includes('过期')&&!(await read(v)).turns.length&&
            await input(page).inputValue()===plain&&!h.runs.length)
          await click(receipt,'本机查资料')
        }
        await question(origin,page,user,label==='expired'?'如何向原设计者确认需求？':plain,reason,shot)
        await teaching(origin,page,user,shot)
        check(A,user+' · 未启用外发、未改变待执行数',!h.runs.length&&!h.external&&count(ctx,'bp_attempts')===a)
      })
      // The original project remains current for the next status probe.
      await v.act('switch',v.p.id,v.p.seq,{})
    })
  }
}

const within=el=>el.evaluate(node=>{
  const r=node.getBoundingClientRect()
  if(!r.width||!r.height||r.top<0||r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1)return false
  for(const x of [r.left+2,r.right-2])for(const y of [r.top+2,r.bottom-2]){
    const top=document.elementFromPoint(x,y)
    if(!node.contains(top)&&!top?.contains(node))return false
  }
  return true
})
const place=async(field,from=2,to=4)=>field.evaluate((el,[i,j])=>{el.focus();el.setSelectionRange(i,j)},[from,to])
async function checkPin(page){
  const panel=page.locator('.ixOpen')
  await panel.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
  const row=panel.locator('.ixLine[data-line="5"]')
  await row.waitFor()
  return (await row.innerText()).includes('SDA')&&(await panel.innerText()).includes('U1.43')&&await noOverflow(page)
}
export async function screens(ctx){
  await ctx.latest(async(origin,v)=>{
    for(const [width,height] of ctx.pg?[[390,844]]:[[1280,720],[1440,900]]){
      const label=width+' × '+height+' · '
      await fresh(v,'从答案继续输入 '+width)
      const q=await ask(v,base),pin=await ask(v,'核对 I2C1 引脚和固件')
      const before=await read(v),jobs=count(ctx,'bp_requests')
      await localPage(origin,async(page,shot)=>{
        page.setDefaultTimeout(7200)
        try{
          await page.setViewportSize({width,height})
          const box=input(page),price=page.locator('[data-turn="'+q.id+'"]'),pads=page.locator('[data-turn="'+pin.id+'"]')
          const gap=button(price,'160')
          const side=page.locator('.ixOpen')
          await box.fill('之前中文之后')
          await place(box)
          await gap.click()
          const raw=side.locator('.ixLine[data-line="2"]')
          await raw.waitFor()
          check(B,label+'点 160 查到原件第 2 行和计算式',
            /C8/.test(await raw.innerText())&&/360 × 1 − 200 = 160/.test(await side.innerText()))
          const trial=page.getByLabel('试算批量')
          await trial.fill('480')
          const use=button(side,'采用 480 块'),plan=button(side,'按 480 块生成本机计划')
          await use.waitFor()
          await plan.waitFor()
          await shot('estimate-'+width)
          check(B,label+'试算和采用操作均完整可见，无溢出、无提前采用',
            await within(trial)&&await within(use)&&await within(plan)&&await noOverflow(page)&&
            /还缺 280 颗/.test(await side.innerText())&&(await read(v)).turns.length===before.turns.length)
          await page.keyboard.press('Escape')
          await focused(page)
          await page.keyboard.insertText('甲')
          check(B,label+'退出没有新核算，光标和原选区保留',await box.inputValue()==='之前甲之后'&&(await read(v)).turns.length===before.turns.length)
          await place(box,2,3)
          await gap.click()
          await trial.fill('480')
          await use.click()
          await focused(page)
          await page.keyboard.insertText('乙')
          const adopted=(await read(v)).turns.at(-1).reply.calculation
          check(B,label+'明确采用才产生 480 块、缺 280 颗的新依据，未改工程批量或建单',
            adopted.quantity===480&&adopted.gap===280&&adopted.line===2&&await box.inputValue()==='之前乙之后'&&
            (await current(origin)).p.lot===v.p.lot&&count(ctx,'bp_requests')===jobs)
          await place(box,2,3)
          await click(pads,'board.h 第 5 行')
          check(B,label+'一次进入 U1 第 43 脚与固件原行',await checkPin(page))
          check(B,label+'新打开的依据导航不被上次确认挡住',
            !await page.locator('.toast:not(.error)').count()&&await within(button(side,'关闭并返回原句')))
          await shot('pad-'+width)
          await click(page,'关闭并返回原句')
          await focused(page)
          await page.keyboard.insertText('丙')
          check(B,label+'关掉依据后直接接写草稿',await box.inputValue()==='之前丙之后'&&await noOverflow(page))
        }catch(e){await shot('interaction-fault-'+width);throw e}
      })
    }
  })
}

const highlighted=page=>page.locator('[data-highlighted="true"]').getAttribute('data-action')
const backToEdit=async page=>{
  await page.keyboard.press('Escape')
  await focused(page)
}
async function direct(page,v,shot,kind){
  await enter(page,'C8 库存')
  const area=page.locator('.ixOpen')
  await area.locator('.ixLine[data-line="2"]').waitFor()
  check(C,kind+' · 新对话可从原行开始试算，无虚构批量和默认缺口',
    (await area.innerText()).includes('C8')&&await area.locator('.ixTrial').isVisible()&&
    await area.getByLabel('试算批量').inputValue()===''&&!await area.locator('.ixCurrent').count()&&!(await read(v)).turns.length)
  await backToEdit(page)
  await enter(page,'试算')
  const action=button(page,'查看物料与采购')
  await action.waitFor()
  await action.click()
  const full=page.locator('.bpFullTool[data-page="parts"]')
  await full.waitFor()
  check(C,kind+' · 未核算时先到已有物料和采购条件',(await full.innerText()).includes('C8'))
  await click(page,'回到工程对话')
  await enter(page,'第43脚')
  const ok=await checkPin(page)
  check(C,kind+' · 无历史也可按当前资料定位，不能伪造原消息凭据',
    ok&&await button(area,'用这个提问').isVisible()&&!await button(area,'带回草稿').count()&&!await button(area,'请复核').count()&&!(await read(v)).turns.length)
  await shot(kind+'-bare-pin')
  await backToEdit(page)
}
async function shortcuts(page,v,kind,shot){
  const box=input(page),area=page.locator('.ixOpen')
  await place(box)
  const field=await query(page,'C8')
  const which=await highlighted(page)
  await field.dispatchEvent('compositionstart',{data:'库'})
  await field.press('ArrowDown')
  await field.press('Enter')
  await field.press('Escape')
  await field.dispatchEvent('compositionend',{data:'库存'})
  check(C,kind+' · 中文输入法确认、翻页和取消不会误打开项目',await field.isVisible()&&which===await highlighted(page))
  await backToEdit(page)
  await page.keyboard.insertText('留')
  check(C,kind+' · 关闭搜索后恢复原选区',await box.inputValue()==='保留留继续')
  await place(box,2,3)
  await page.keyboard.insertText('原稿')
  await waitFor(async()=>(await read(v)).thread.ui.draft==='保留原稿继续')
  await query(page,'C8')
  assert(which.startsWith('ref-'))
  await field.press('ArrowDown')
  const second=await highlighted(page)
  assert(second.startsWith('refsch-'))
  await field.press('ArrowUp')
  assert.equal(await highlighted(page),which)
  await field.press('ArrowDown')
  await shot(kind+'-highlight')
  await field.press('Enter')
  await waitFor(async()=>{const ui=(await read(v)).thread.ui;return ui.tab==='sch'&&ui.target==='C8'})
  check(C,kind+' · 回车进入高亮的第二项，原理图定位 C8',await box.inputValue()==='保留原稿继续')
  await page.reload()
  await box.waitFor()
  const modal=page.locator('dialog[open]')
  const close=async()=>{
    await page.keyboard.press('Escape')
    await modal.waitFor({state:'hidden'})
  }
  for(const word of ['历史','备份','更新','连接','导出 BOM']){
    await enter(page,word)
    await modal.waitFor()
    let ok=false
    if(word==='历史'){
      await modal.locator('tbody tr').first().waitFor()
      const hash=v.state.events.find(x=>x.hash)?.hash
      ok=!!hash&&(await modal.innerText()).includes(hash.slice(0,10))
    }
    if(word==='备份'){
      await modal.locator('.bpStorage[open]').waitFor()
      ok=await button(modal,'备份当前资料').isEnabled()&&
        (await modal.innerText()).includes(kind==='postgres'?'PostgreSQL':'SQLite')
    }
    if(word==='更新'){
      await modal.getByText('正在运行 v'+version,{exact:false}).first().waitFor()
      const text=await modal.innerText()
      ok=text.includes('已准备')&&text.includes('已发布')&&!await modal.locator('.bpStorage[open]').count()
    }
    if(word==='连接')ok=/Codex/.test(await modal.innerText())&&/只接收本次授权/.test(await modal.innerText())
    if(word==='导出 BOM'){
      const f=v.p.files.bom
      ok=f?(await modal.innerText()).includes(f.hash.slice(0,10))&&await button(modal,'下载 BOM 原件').isEnabled():
        (await modal.innerText()).includes('没有已核对')&&await button(modal,'导入装配 BOM').isEnabled()
    }
    check(word==='连接'?D:C,kind+' · '+word+' 显示对应的本机资料或下一步条件',ok)
    await close()
  }
  for(const [word,tool,match] of [['复测','bench',/下一步验证|实装/],['导出','release',/交付|导出/],
    ['审批','decisions',/决定|待确认/],['项目与版本','projects',/温湿度节点/]]){
    await enter(page,word)
    const main=page.locator('.bpFullTool[data-page="'+tool+'"] main')
    await main.waitFor()
    check(['复测','导出'].includes(word)?C:D,kind+' · '+word+' 进入保留的工程视图',match.test(await main.innerText()))
    await click(page,'回到工程对话')
    await box.waitFor()
  }
  await enter(page,'工程资料')
  const files=page.getByLabel('工程区',{exact:true})
  await files.getByText(v.p.files.parts.name,{exact:true}).first().waitFor()
  check(D,kind+' · 报价和固件沿用实际文件名与摘要',
    [v.p.files.fw,v.p.files.parts].every(f=>!!f.name)&&(await files.innerText()).includes(v.p.files.fw.hash.slice(0,10)))
  for(const word of ['报价表','C8 库存','试算','第43脚','草稿']){
    await enter(page,word)
    if(word==='草稿'){
      await focused(page)
      check(C,kind+' · 草稿回到输入框，不替换文字',await box.inputValue()==='保留原稿继续')
      continue
    }
    if(word==='第43脚')check(C,kind+' · 引脚关联原来的固件行和焊盘',await checkPin(page))
    else{
      const line=area.locator('[data-line="2"]')
      await line.waitFor()
      const price=await line.innerText()
      check(C,kind+' · '+word+' 直达第 2 行和对应操作',
        price.includes('C8')&&price.includes('200')&&(word==='报价表'?
        (await area.innerText()).includes(v.p.files.parts.name):await area.locator('.ixTrial').isVisible()&&/缺 160 颗/.test(await area.innerText())))
    }
    await backToEdit(page)
  }
}

export async function search(ctx){
  const {kind}=ctx
  await ctx.latest(async(origin,v)=>{
    const effects=[]
    const watch=page=>{
      page.on('download',()=>effects.push('download'))
      page.on('request',req=>{
        if(!req.url().startsWith(origin+'/api')||req.method()!=='POST')return
        const {cmd,body}=req.postDataJSON()
        if((cmd==='updates'&&!['status','backupInfo'].includes(body?.op))||
          (cmd==='thread'&&!['save','cite'].includes(body?.op))||
          /export|apply|dispatch|download|decision|commit|accept|approve|grant|native|copy|deliver/i.test(cmd))effects.push([cmd,body?.op])
      })
    }
    const before=()=>['bp_requests','bp_attempts','bp_grants','bp_native_plans'].map(table=>count(ctx,table))
    const baseline=before()
    await fresh(v,'工程直查')
    await localPage(origin,async(page,shot)=>{
      watch(page)
      page.setDefaultTimeout(5800)
      try{await direct(page,v,shot,kind)}
      catch(e){await shot(kind+'-direct-fault');throw e}
    })
    await fresh(v,'搜索与返回')
    await ask(v,base)
    await ask(v,'核对 I2C1 固件引脚')
    await save(v,'保留原稿继续')
    const beforeTurns=(await read(v)).turns.map(r=>r.id)
    await localPage(origin,async(page,shot)=>{
      watch(page)
      page.setDefaultTimeout(6800)
      try{
        await shortcuts(page,v,kind,shot)
        await shot(kind+'-return')
      }catch(e){await shot(kind+'-find-fault');throw e}
    })
    if(effects.length)console.error('unexpected',effects.slice(0,4))
    const after=await current(origin)
    check(C,kind+' · 只导航和保存工作位置，没有执行、批准、派发、切库或下载',
      !effects.length&&JSON.stringify(before())===JSON.stringify(baseline)&&v.p.seq===after.p.seq&&
      JSON.stringify(after.group.turns.map(r=>r.id))===JSON.stringify(beforeTurns)&&after.group.thread.ui.draft==='保留原稿继续')
  })
}
