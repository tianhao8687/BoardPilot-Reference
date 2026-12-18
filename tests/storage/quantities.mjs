// Expected results are calculated from the original CSV, independently of
// both application backends. The old bugs are exercised in their signed build.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {check,write,refuse} from '../updates/helpers.mjs'
import {hash} from '../../server/updates/release.mjs'
import {desk} from '../refactor/helpers.mjs'
import {localPage,transition} from './workbench.mjs'
import {work,fresh,ask,save,read,pinDraft,upgrade,pair} from './scenarios.mjs'
const [A,B,C,D,E]=[1,2,3,4,5].map(i=>'0.8.5-'+i)
const raw=readFileSync('fixtures/refactor/Qwiic-C8-exercise.csv')
const file=hash(raw),line=raw.toString().split(/\r?\n/)[1],fields=line.split(',')
const each=Number(fields[4]),stock=Number(fields[6]),gap=n=>Math.max(0,n*each-stock)
assert(fields[0]==='C8'&&each===1&&stock===200)
const base='按 360 块板核算 C8 缺料',plus='再加 120 块呢'
const cases=[
  ['那改成 480 块板呢',480],[plus,480],['那少做 60 块板呢',300],
  ['加到 120 块呢',120],['减到 60 块呢',60],
  ['如果改成 1,200 块板呢',1200],['如果改成 １，２００ 块板呢',1200],
  ['如果改成 1200 块板呢',1200],['如果改成 1,20 块板呢',null],
  ['新一批 120 块也算一下',null],[plus,480,'再减 60 块呢',420],['再加 120 颗呢',null]
]
const plan=(v,t)=>work(v,'continueEstimate',{turn:t.id,confirm:true})
const select=async(v,thread)=>{v.group=await v.call('threads',{thread,select:true});assert.equal(v.group.thread.id,thread)}
const calc=t=>t.reply.calculation
const valid=(c,n,prev)=>c?.quantity===n&&c.ref==='C8'&&c.unit==='块板'&&c.line===2&&c.file===file&&c.stock===stock&&
  c.gap===gap(n)&&(prev==null?c.prior===null&&c.delta===null:c.prior.quantity===prev&&c.prior.gap===gap(prev)&&c.delta===gap(n)-gap(prev))
const order=(r,n)=>r?.estimate.quantity===n&&r.plan.supply.rows[0].lot===n&&r.plan.supply.rows[0].rows[0].gap===gap(n)&&
  r.plan.supply.rows[0].file===file&&r.plan.supply.rows[0].rows[0].line===2
async function seed(v,label){
  const items=[]
  for(const [i,[text,n,more,last]] of cases.entries()){
    const thread=await fresh(v,'历史核算 '+i)
    const initial=await ask(v,base)
    assert(valid(calc(initial),360))
    let t=await ask(v,text)
    if(more)t=await ask(v,more)
    if(!calc(t))continue
    const {request}=await plan(v,t)
    const r=(await work(v,'list')).list.find(q=>q.id===request)
    assert(r.items.length===1&&r.items[0].provider==='local'&&r.items[0].attempts.length===0)
    items.push({request,thread,turn:t.id,task:r.items[0].id,text:t.text,quantity:calc(t).quantity,expected:last??n})
  }
  const bad=items.filter(r=>r.quantity!==r.expected)
  check(D,label+'原签名 0.8.4 复现 10 份计划中 6 份错误，均未执行',items.length===10&&bad.length===6)
  await select(v,bad[0].thread)
  await pinDraft(v,'保留旧草稿和原报价，不发任务')
  return items
}
async function legacy(v,label,items){
  const queue=await work(v,'inbox',{filter:'all'})
  for(const old of items){
    await select(v,old.thread)
    const t=v.group.turns.find(t=>t.id===old.turn)
    const task=(await work(v,'list')).list.find(r=>r.id===old.request)
    assert(calc(t).quantity===old.quantity&&task.items[0].attempts.length===0)
    const bad=old.quantity!==old.expected
    // v0.8.9 separated an arithmetically correct estimate from permission
    // to start a plan. Audit all ten records, including the four correct ones.
    const listed=queue.list.find(r=>r.id===old.request)
    const warning=bad?/原话|基准/:/未.*采用|没有明确采用/
    check(D,label+'升级保留原话 '+old.text+' 和旧批量 '+old.quantity+(bad?'，拦截错单':'，可核对但未授权'),
      t.text===old.text&&!!t.estimateWarning===bad&&warning.test(task.estimateWarning)&&
      listed?.estimateWarning===task.estimateWarning&&!task.items[0].attempts.length)
    await refuse(D,label+'旧消息不能重复开单',()=>plan(v,t),/原话|基准|核算|采用/)
    await refuse(D,label+'未执行旧计划不可启动',()=>work(v,'start',{item:old.task,epoch:0}),/原话|基准|核算|批量/)
    if(!bad)continue
    if(old.expected===480){
      const original={op:'recalculateEstimate',thread:old.thread,turn:t.id}
      await refuse(D,label+'不得猜测旧错单总量',()=>v.call('thread',original),/总板数/)
      const fix=()=>v.call('thread',{...original,quantity:String(old.expected),confirm:true})
      const a=await fix(),b=await fix()
      const updated=b.turns.find(x=>x.id===b.addedTurn)
      check(D,label+'原话重算出 480 块，原消息、旧草稿和引用均保留，重复点击只追加一次',
        valid(calc(updated),480,null)&&updated.correctionOf===t.id&&updated.adoption&&!updated.estimateWarning&&a.addedTurn===b.addedTurn&&b.turns.length===3&&
        b.thread.ui.draft.includes('保留旧草稿')&&b.thread.ui.refs[0].fileHash===file)
      const {request}=await plan(v,updated)
      const next=(await work(v,'list')).list.find(r=>r.id===request)
      check(D,label+'纠正后生成独立计划，未沿用任何批准或派发记录',request!==old.request&&order(next,480)&&
        next.items[0].epoch===0&&next.items[0].state==='planned'&&!next.items[0].inherited&&!next.items[0].attempts.length)
    }
  }
}
async function matrix(v,label,orders){
  const results=[]
  for(const [i,[text,n,more,last]] of cases.entries()){
    const thread=await fresh(v,'核算 '+i)
    const initial=await ask(v,base)
    assert(valid(calc(initial),360))
    let t=await ask(v,text)
    if(more){
      assert(valid(calc(t),n,360))
      t=await ask(v,more)
    }
    const expected=last??n,c=calc(t)
    const correct=expected===null?!c&&!t.reply.purchase:valid(c,expected,more?480:360)&&!t.estimateWarning
    check(more?B:A,label+text+(more?' → '+more:'')+(c?' · '+c.quantity+' 块，缺 '+c.gap+' 颗':' · 不建单'),correct)
    results.push({text,more,thread,id:t.id,expected,qty:c?.quantity,gap:c?.gap,delta:c?.delta,prior:c?.prior,ref:c?.ref,line:c?.line,file:c?.file})
    if(expected!==null){
      await refuse(D,label+'独立只读试算没有建单权限',()=>plan(v,t),/采用明确总数/)
      assert.equal((await work(v,'list')).list.length,0)
      const proposal={origin:{kind:'turn',id:t.id},proof:c.proof,thread,quantity:String(expected)}
      const trial=await v.call('thread',{...proposal,op:'previewEstimate'})
      const confirmed=()=>work(v,'planTrial',{...proposal,token:trial.token,confirm:true})
      const [x,y]=await Promise.all([confirmed(),confirmed()])
      const used=(await read(v)).turns.filter(r=>r.id===x.addedTurn&&r.adoption)
      assert(used.length===1&&x.addedTurn===y.addedTurn&&valid(calc(used[0]),expected,expected))
      const tasks=(await work(v,'list')).list
      assert(x.request===y.request&&tasks.length===1&&order(tasks[0],expected)&&!tasks[0].estimateWarning)
      orders.set(x.request,expected)
    }else{
      await refuse(D,label+'直接调用也拒绝建单',()=>plan(v,t),/STALE_BASE|不能|核算/)
      if(i===9){
        const choice=index=>v.call('thread',{op:'resolveEstimate',turn:t.id,thread,index})
        assert(t.reply.estimateQuestion?.pair)
        const a=await choice(0),b=await choice(0)
        check(A,label+'只需原位点一次，重复点击不再追加',a.turns.length===3&&b.turns.length===3&&
          valid(calc(b.turns[2]),480,360)&&!b.turns[2].estimateWarning)
      }
    }
  }
  for(const [text,n] of [['加 120',480],['少做 60',300],['加到 120',120],['减到 60',60],['再增加 120 块呢',480]]){
    await ask(v,base)
    const t=await ask(v,text)
    check(A,label+text+' · 沿用原单位，识别增减与总量',valid(calc(t),n,360)&&!t.estimateWarning)
  }
  for(const [text,n] of [['只算这批',120],['合起来算',480]]){
    await fresh(v,'文字澄清')
    await ask(v,base)
    const q=await ask(v,cases[9][0])
    const t=await ask(v,text)
    check(A,label+'打字回复“'+text+'”只解释上一条问题',t.choiceOf===q.id&&valid(calc(t),n,360)&&!t.estimateWarning)
  }
  for(const text of ['-10','负 20','0','4.1','.5','1,20','1, 200','1..20','1,000,001','1000001']){
    const t=await ask(v,'那改成 '+text+' 块板呢')
    check(A,label+'拦截 '+text,!calc(t)&&!t.reply.purchase&&!t.reply.estimateQuestion)
  }
  for(const text of ['再减 360 块呢','再加 999999 块呢','120 颗和 480 块呢','加 120 套呢','再加 120 颗呢','C7 再加 120 块呢']){
    await ask(v,base)
    const t=await ask(v,text)
    check(A,label+text+' · 不猜物料、单位和数量',!calc(t)&&!t.reply.purchase)
  }
  for(const text of ['按 1,20 块板核算 C8 缺料','C8 再加 120 块呢','按 120 颗核算 C8 缺料']){
    const {version}=await save(v,text)
    await refuse(A,label+'委托入口也不接受 '+text,()=>work(v,'plan',{version,scope:{},provider:'local'}),/增减量|批量/)
  }
  return results
}
async function trial(v,label,orders){
  const thread=await fresh(v,'明确采用试算')
  const first=await ask(v,base)
  const args={thread,origin:{kind:'turn',id:first.id},proof:calc(first).proof,quantity:'４８０'}
  const preview=x=>v.call('thread',{op:'previewEstimate',...args,...x})
  const r=await preview()
  const use={...args,token:r.token,confirm:true}
  check(C,label+'试算只读，显示上次 360 与预期 480 的缺口',r.base.quantity===360&&r.offer.rows[0].gap===280&&
    (await read(v)).turns.length===1&&!(await work(v,'list')).list.length)
  await refuse(C,label+'无效分隔不能试算',()=>preview({quantity:'1,20'}),/整数/)
  await refuse(C,label+'篡改试算数量不能采用',()=>work(v,'planTrial',{...use,quantity:481}),/重新试算/)
  await refuse(C,label+'未明确采用时不能建单',()=>work(v,'planTrial',{...use,confirm:false}),/确认/)
  const [a,b]=await Promise.all([work(v,'planTrial',use),work(v,'planTrial',use)])
  orders.set(a.request,480)
  const turns=(await read(v)).turns
  check(C,label+'采用并建单原子提交，双击只有一笔可见记录和一份计划',a.request===b.request&&turns.length===2&&
    turns[1].id===a.addedTurn&&a.addedTurn===b.addedTurn&&!!turns[1].adoption&&valid(calc(turns[1]),480,360)&&
    order((await work(v,'list')).list[0],480))
  const after=await ask(v,plus)
  check(C,label+'计划后 480 加 120 → 600 块，缺 400 颗',valid(calc(after),600,480)&&calc(after).prior.id===a.addedTurn)
  await fresh(v,'隔离对话')
  await refuse(B,label+'另一对话不能接收旧试算',()=>work(v,'planTrial',use),/原工程|原对话/)
  await refuse(B,label+'换对话编号也不能取旧依据',()=>preview({thread:v.group.thread.id}),/原消息|当前对话/)
  await select(v,thread)
  return {thread,turn:a.addedTurn,request:a.request,use}
}
async function ui(origin,v,kind){
  await fresh(v,'查看报价和试算')
  await localPage(origin,async(page,shot)=>{
    const input=page.getByLabel('对话草稿')
    const turns=page.locator('article.dTurn[data-turn]')
    const send=async text=>{
      const n=await turns.count()
      await input.fill(text)
      await input.press('Enter')
      const t=turns.nth(n)
      await t.locator('.bpEstimate').waitFor()
      return t
    }
    const quote=page.locator('.ixObject[data-object="price"]')
    const open=async(turn,confirmed=360)=>{
      await turn.getByRole('button',{name:'160',exact:true}).click()
      await quote.locator('[data-line="2"]').waitFor()
      await quote.getByLabel('试算批量').fill('480')
      await quote.getByRole('button',{name:'采用 480 块',exact:true}).waitFor()
      const text=await quote.innerText()
      assert(/还缺\s*280/.test(text)&&text.includes('试算 360 块')&&text.includes('继续追问仍从 C8 的 '+confirmed+' 块板')&&text.includes('原件第 2 行'))
    }
    await open(await send(base))
    await shot(kind+'-trial')
    await page.keyboard.press('Escape')
    await quote.waitFor({state:'hidden'})
    const follow=await send(plus)
    check(C,kind+' · 报价第 2 行，试填后一次返回，追问仍按 360 加 120',
      /360 加 120，共 480/.test(await follow.innerText())&&await turns.count()===2)
    await open(await send(base))
    await input.fill('保留草稿')
    await quote.getByRole('button',{name:'采用 480 块',exact:true}).click()
    await turns.nth(3).getByText(/已采用 480/).first().waitFor()
    assert.equal(await input.inputValue(),'保留草稿')
    const last=await send(plus)
    const text=await last.innerText()
    check(C,kind+' · 明确采用后保留草稿，下一句 480 加 120，共 600，缺 400',
      /480 加 120，共 600/.test(text)&&/缺\s*400/.test(text))
    await shot(kind+'-adopt')
    await open(await send(base),480)
    await quote.getByRole('button',{name:/按 480 块生成本机计划/}).click()
    await page.locator('article[data-request]').waitFor()
    await turns.nth(6).getByText(/已采用 480/).first().waitFor()
    const next=await send(plus)
    check(C,kind+' · 一次采用并建单，原对话可见，追问从 480 开始',/480 加 120，共 600/.test(await next.innerText()))
    await shot(kind+'-plan')
  })
  return (await work(v,'list')).list[0].id
}
await pair('0.8.4','0.8.3','quantities',async({kind,older,latest,zip,rows,pg})=>{
  const label=kind+' · ',orders=new Map()
  const items=await older(async(origin,v)=>{
    assert.equal(v.p.files.parts.hash,file)
    const items=await seed(v,label)
    const after=await upgrade(origin,v,zip,D)
    await legacy(after,label,items)
    return items
  })
  const startCount=rows('bp_attempts').length
  const initial=new Set(rows('bp_requests').map(r=>r.id))
  const run=await latest(async(origin,v)=>{
    const results=await matrix(v,label,orders)
    orders.set(await ui(origin,v,kind),480)
    const receipt=await trial(v,label,orders)
    write(kind+'-quantities',{original:{file,line},results,items,orders:[...orders]})
    return {receipt,lot:v.p.lot,results}
  })
  const requests=rows('bp_requests').filter(r=>!initial.has(r.id)),turns=rows('bp_turns')
  for(const r of requests){
    const n=orders.get(r.id)
    assert(n&&order(r,n))
    const t=turns.find(t=>t.id===r.estimate.turn)
    assert(valid(calc(t),n,calc(t).prior.quantity))
  }
  const checks=run.results.every(r=>{
    const t=turns.find(t=>t.id===r.id)
    return r.expected===null?!calc(t)&&!t.reply.purchase:valid(calc(t),r.expected,r.more?480:360)
  })
  check(E,label+'独立读库重算原 12 组、'+orders.size+' 份新计划及来源，错误 0，未新增执行',checks&&orders.size===11&&
    requests.length===orders.size&&rows('bp_attempts').length===startCount)
  await latest(async(origin,v)=>{
    const {thread,use,request,turn}=run.receipt
    assert(v.p.lot===run.lot&&v.group.thread.id===thread)
    const made=await work(v,'planTrial',use)
    const list=(await work(v,'list')).list
    check(D,label+'重开保留同一笔计划、同一条消息和生产批量',made.request===request&&made.addedTurn===turn&&
      list.length===1&&!list[0].estimateWarning&&!list[0].items[0].attempts.length&&(await read(v)).turns.length===3)
    const d=await desk({act:v.act},v.p,thread)
    const task=list[0].items[0]
    await d.work('start',{item:task.id,epoch:0})
    const {item:finished,job}=await d.end(task.id)
    check(D,label+'明确启动一次真实本机核算，按采用的 480 块执行',job.state==='returned'&&finished.state==='verified'&&finished.result.rows[0].rows[0].gap===280)
    await fresh(v,'接续最近批量')
    const prior=await ask(v,base)
    const middle=await ask(v,plus)
    if(pg)v=await transition(origin,'sqlite')
    const next=await ask(v,'再减 60 块呢')
    check(B,label+(pg?'显式迁回 SQLite 后':'重开实例中')+' 360 → 480 → 420，保留各自证据',valid(calc(next),420,480)&&
      calc(next).prior.id===middle.id&&calc(middle).prior.id===prior.id&&valid(calc((await read(v)).turns[0]),360))
  })
  check(E,label+'独立读库确认只有明确启动的一次运行，旧错单运行次数仍为零',rows('bp_attempts').length===startCount+1&&
    !rows('bp_attempts').some(t=>items.some(r=>r.task===t.requirement)))
})
