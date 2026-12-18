// Deterministic scheduling fault ONLY in this test process. The rule engine,
// queue, revocation, HTTP endpoints, UI and persisted receipts are unchanged.
import {mock} from 'node:test'
import {run,button} from './support.mjs'
import {Work} from '../../server/agents/work.mjs'

const C='0.8.8-3',D='0.8.8-4'
const gate=Promise.withResolvers(),release=gate.resolve
const execute=Work.prototype.run
let starts=0
const hook=mock.method(Work.prototype,'run',function(j){
  execute.call(this,j)
  if(!j.review||j.provider!=='local')return
  starts++
  if(starts!==1)return
  const {engine}=this.executors.get(j.id)
  const start=engine.start
  engine.start=async()=>{await gate.promise;return start.call(engine)}
})
try{
  await run('review-stop',async({page,visit,click,check,shot,receipt,group,app,p})=>{
    receipt.scheduling='Injected queue delay until after stop request. No simulated result.'
    const origin=group.turns.at(-1).id
    const first=page.locator('[data-turn="'+origin+'"]')
    const side=page.getByLabel('工程区',{exact:true})
    const card=page.locator('.prTurn').first()
    const pulse=(scope,state)=>scope.locator('.prStatus[data-phase="'+state+'"]')
    const mark=page.locator('.bpPadMark[data-pin="43"]:not([hidden])')
    const label='U1.43 · SDA1 · board.h 第 5 行'
    const queue=page.getByRole('dialog',{name:'待处理'})
    const list=()=>app.act('work',p.id,p.seq,{op:'list',v:1,thread:group.thread.id})
    const exact=async()=>await mark.isVisible()&&await side.locator('.ixLine[data-line="5"]').isVisible()&&
      (await side.innerText()).includes(label)&&!await page.locator('.bpPadMark[data-pin="42"]').count()
    await visit()
    await click('2 处引脚冲突',first)
    await page.locator('.ixLine[data-line="4"]').waitFor()
    await click('下一处',side)
    await mark.waitFor()
    await click('请复核',side)
    await click('确认本机复核')
    await pulse(side,'running').waitFor()
    await click('停止复核',side)
    await pulse(side,'stopping').waitFor()
    const read=async()=>(await list()).list[0].items[0].attempts[0]
    const j=await read()
    check(C,'已撤去本轮许可，执行器未确认时仅显示正在停止',
      starts===1&&j.state==='stopping'&&!j.accept&&await exact()&&
      (await side.innerText()).includes('正在停止')&&!(await side.innerText()).includes('已停止'))
    await shot('01-stopping')
    await page.reload()
    await pulse(card,'stopping').waitFor()
    await click(label,card)
    await mark.waitFor()
    check(C,'在停止过程中刷新页面，仍为本轮原脚，没有重新运行',
      await exact()&&await pulse(side,'stopping').isVisible()&&starts===1&&(await read()).id===j.id)
    release()
    await pulse(side,'interrupted').waitFor()
    check(C,'本机执行器确认原轮次中断后才显示已停止，记录未丢失',
      (await read()).state==='interrupted'&&(await read()).id===j.id&&await exact()&&
      (await side.innerText()).includes('已停止')&&await pulse(card,'interrupted').isVisible())
    await shot('02-stopped')
    await click('关闭并返回原句',side)
    await page.keyboard.press('F8')
    await click('复核记录',queue)
    await pulse(queue,'interrupted').waitFor()
    await click('查看原处',queue)
    await mark.waitFor()
    check(D,'停止后的记录可直接回到原第 43 脚和第 5 行',await exact()&&await pulse(side,'interrupted').isVisible())
    await click('请复核',side)
    const consent=page.getByRole('dialog',{name:'复核范围'})
    await button(consent,'确认本机复核').waitFor()
    check(C,'下一轮先展示新的授权，不复用第一轮许可',starts===1&&(await consent.innerText()).includes('第 2 轮'))
    await click('确认本机复核',consent)
    await pulse(side,'returned').waitFor()
    const latest=await read()
    check(C,'同一任务重新明确授权，轮次独立，静态核对完成但工程冲突仍在',
      starts===2&&latest.id!==j.id&&latest.requirement===j.requirement&&latest.epoch===2&&
      latest.finding?.state==='conflict'&&await exact()&&(await side.innerText()).includes('引脚冲突仍在'))
    await click('关闭并返回原句',side)
    await card.locator('.prHistory>summary').click()
    await card.locator('[data-round="1"]').click()
    await mark.waitFor()
    check(C,'查看已中断的第一轮不会被第二轮结论覆盖',
      await exact()&&await pulse(side,'interrupted').isVisible()&&await pulse(card,'returned').isVisible()&&
      await side.locator('.prActivity').getAttribute('data-attempt')===j.id)
    await shot('03-rounds')
  })
}finally{release();hook.mock.restore()}
