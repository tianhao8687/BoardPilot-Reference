import {run,ask,button} from './support.mjs'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {csvRecord} from '../../server/references.mjs'
import {parseParts,quote} from '../../core/sources.mjs'
import {requirements} from '../../core/request.mjs'
import {desk} from '../refactor/helpers.mjs'

await run('links',async({page,app,p,root,group,visit,click,check,shot})=>{
  const turn=group.turns.at(-1),section=id=>page.locator('[data-turn="'+id+'"]')
  const t=section(turn.id),object=page.locator('.ixObject')
  const back=async()=>{await click('关闭并返回原句');await object.waitFor({state:'hidden'})}
  const body=()=>object.innerText()
  const request={project:p.id,board:p.board,revision:p.rev,variant:p.variant,doc:p.g.doc,stamp:group.stamp,
    thread:group.thread.id,turn:turn.id,kind:'price',hash:p.files.parts.hash,record:2,lot:360,part:p.parts[0].part,key:'C8'}
  const view=d=>app.request('inspectReference',p.id,p.seq,d)
  await visit()
  if(await button(page,'打开工程区').isVisible())await click('打开工程区')
  await page.locator('.dSpotText b').filter({hasText:'C8'}).waitFor()
  await click('C8',t)
  await page.locator('.ixOpen .dSpotText b').filter({hasText:'已定位器件 C8'}).waitFor()
  check('U03','点击位号显示 C8 的坐标和对应 PCB',/X 8.77 mm/.test(await body())&&await page.locator('.ixOpen iframe').isVisible())
  await shot('01-C8')
  await back()
  for(const label of ['160','报价记录 2',p.parts[0].part]){
    // The duplicate part number now lives inside the original quote details.
    // Gap and source record still open in a single click from the conclusion.
    if(label===p.parts[0].part){
      const details=t.locator('details.bpRecords').filter({hasText:label}).first()
      check('U03','料号只显示在明细，缺口与原行保留直达',!await button(t,label).isVisible()&&await button(t,'160').isVisible()&&await button(t,'报价记录 2').isVisible())
      await details.locator('summary').first().click()
    }
    await click(label,t)
    const text=await body()
    check('U03',label+' 一次直达算式和报价原行',text.includes('360 × 1 − 200 = 160')&&text.includes('教学库存')&&
      text.includes('原件第 2 行')&&text.includes('C8,'+p.parts[0].part)&&text.includes('200,12')&&!await page.locator('.ixOpen iframe').isVisible())
    if(label==='160')await shot('02-quote')
    await back()
  }
  await click('SCL1',t)
  const net=await body()
  check('U03','网络列出本板端点',net.includes('U1.42')&&net.includes('R3.2')&&!net.includes('U1.43'))
  await back()
  await t.locator('.dReceipt summary').filter({hasText:'本机只读核对'}).click()
  await click('board.h',t)
  check('U03','原件回到获准证据行',/原件第 4 行/.test(await body())&&(await body()).includes('PB7'))
  await back()
  await click(p.files.parts.name,t)
  check('U03','表格文件直达本次使用的记录',(await body()).includes('C8,'+p.parts[0].part))
  await back()
  for(const [what,d] of [
    ['旧版次',{revision:'old'}],['其他板号',{board:'other'}],['错误摘要',{hash:'0'.repeat(64)}],
    ['超范围报价行',{record:3}],['改算数量',{lot:35}],['臆造路径',{path:'fake.txt'}],['伪造网址',{url:'https://example.org/'}]
  ]){
    const r=await view({...request,...d})
    check('U05',what+' 被拒绝',r.httpStatus===400&&!r.text&&!r.file&&!r.focus)
  }
  const {lot,record,part,...base}=request
  const bad=await view({...base,kind:'part',hash:p.files.geometry.hash,key:'R99',object:p.g.parts.find(v=>v.ref==='C8').id})
  check('U05','R99 不落到 C8',bad.httpStatus===400&&!bad.focus)
  const csv='\uFEFF\r\nref,part,comment\r\n\r\nR1,A,"first\r\npart"\r\nC8,B,test\r\n'
  const lines=parseParts(csv).map(v=>csvRecord(csv,v.line))
  check('U03','空白行和跨行引号仍能找到原文',lines[0].line===4&&lines[0].text.includes('\r\n')&&lines[1].line===6&&lines[1].text==='C8,B,test')
  for(const row of [{stock:null},{date:'2000-01-01'},{status:'denied'}]){
    const [r]=quote([{...p.parts[0],...row}],p.ref,1)
    check('U03','未知、过期与被拒记录不可当作足量 · '+Object.keys(row)[0],r.stock===null&&r.gap===null&&!r.availability.includes('足量'))
  }
  const scoped=requirements(p,'参考 https://example.org/Codex/C1，按 360 块板核算 C8 库存。不要改板。')
  check('U05','网址不指定模型或对象，保留网址后的明确位号',scoped.supply?.total===1&&scoped.supply.rows[0].ref==='C8'&&scoped.requirements.every(r=>r.provider!=='codex'))
  // The browser saves its reading position after scrolling. Leave that page and
  // let its final save finish before the independent fixture client edits the draft.
  const park=()=>page.goto('about:blank',{waitUntil:'networkidle'})
  await park()
  const d=await desk(app,p,group.thread.id)
  const req=await d.plan('按 360 块板核算 C8 库存。',{},'local')
  const item=req.items.find(t=>t.role==='procurement')
  await d.work('start',{item:item.id,epoch:0})
  await d.end(item.id)
  await visit()
  await button(page.locator('[data-request="'+req.id+'"]'),'160').click()
  check('U03','委托报价同样由已返回的本机轮次核验',(await body()).includes('360 × 1 − 200 = 160'))
  await back()
  await park()
  const q=await ask(app,p,'按 360 块板核算 R99 库存。https://example.org/C8.txt')
  await visit()
  const r99=section(q.turn)
  await r99.waitFor()
  check('U03','缺失位号不会回退到对话选区，普通网址不变成工程链接',
    !await r99.locator('[data-kind="part"],[data-kind="price"],a').count()&&/R99/.test(await r99.innerText()))
  // Synthetic records exist only in this disposable copy. They do not represent a physical test.
  await park()
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'))
  const old=JSON.parse(db.prepare('SELECT json FROM projects WHERE id=?').get(p.id).json)
  old.samples=['B01','B02'].map(id=>({id,ref:'C8',part:'A',build:'fw-1',rev:p.rev,variant:p.variant,epoch:1,changes:[]}))
  old.logs=old.samples.map((s,i)=>({sample:s.id,part:s.part,build:s.build,epoch:s.epoch,condition:'离线样例',result:'示例条目-'+i,linked:true,line:2+i,file:'offline.csv'}))
  db.prepare('UPDATE projects SET json=? WHERE id=?').run(JSON.stringify(old),p.id)
  db.close()
  const next=await ask(app,p,'查样机板号')
  await visit()
  await click('B02 · fw-1',section(next.turn))
  const recordBody=await body()
  check('U03','板号 B02 只显示本台记录',recordBody.includes('示例条目-1')&&!recordBody.includes('示例条目-0'))
  await shot('03-sample')
  await back()
  check('U05','实时换版后旧引用失效',!(await button(t,'160').count())&&(await view(request)).httpStatus===400)
  check('U06','未写板、未外发',(await app.act('state',p.id)).p.seq===p.seq)
})
