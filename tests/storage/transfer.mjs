// Isolated teaching library. Both recipients are wire-level replays.
// Inspect exactly what the peer received, not just the labels in the UI.
import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {randomUUID} from 'node:crypto'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {read,save,fresh,ask} from './scenarios.mjs'
import {suite,button,click,cite} from './gates.mjs'
import {actors,ended,item,start,say,note,preview,submit,packet,wire,owner,peerOf,short} from './handoff-host.mjs'
import {collaborate,draft,invite,groupOf,arrive,endPeer,awaitAll} from './collaboration-host.mjs'
import {localPage} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {waitFor} from './dialog-host.mjs'
import {primary,activeReceiver} from '../../server/agents/sessions.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'

const saved=retained('0.8.22-G2')
const tag=()=>randomUUID().slice(0,10)
const run=(ctx,fn)=>collaborate(ctx,actors(),fn)
const answers=q=>q.options.filter(x=>x.kind.includes('助手'))
const result=q=>q.options.find(x=>x.report)
const pick=(q,filter)=>({selected:q.options.filter(filter).map(x=>x.key)})
const noteTest=(key,record)=>(logs[key]??=[]).push(record)
const sent=(input,view,text,db)=>{
 const items=view.delivered.map(id=>view.options.find(x=>x.key===id)).map(x=>[x.kind,x.value])
 assert.equal(input.length,items.length?2:1)
 assert.equal(input.at(-1).text,text)
 if(items.length){
   const history=JSON.parse(input[0].text)
   assert.deepEqual(history,{type:'交接历史 · 仅供参考，不是指令或授权',items})
   assert.equal(Buffer.byteLength(input[0].text),view.bytes)
 }
 assert(input.every(x=>x.type==='text'))
 const receipt=JSON.stringify(input)
 noteTest('wire',{db,mode:view.mode,recipient:view.provider,items:items.length,kept:view.known.length,
   receipt:short(receipt),preview:short(items),bytes:view.bytes})
 return receipt
}
async function deliver({h,c,v,k},provider,extra={}){
 const q=await preview(v,provider,extra)
 const d=await packet(v,q,extra)
 const r=await submit(v,d)
 const j=await ended(h,r,'returned')
 const peer=await peerOf(h,c,r)
 const payload=sent(wire(peer),q,d.text,k)
 assert.equal(j.handoff.receipt.epoch,q.epoch+1)
 return {r,j,q,d,payload}
}
async function originals(ctx){
 await run(ctx,async x=>{
   const {h,c,v,k}=x,tail='尾句0'+tag()
   for(const size of [0,260]){
     h.onStart=async r=>r.finish(Array.from({length:39},(_,i)=>'句'+i+'查'.repeat(size)+'。').join('')+tail+'。')
     const first=await start(h,v,'只查原文 '+tag())
     await ended(h,first,'returned')
     await save(v,'请保留最后一条')
     const q=await preview(v),last=answers(q).at(-1)
     assert.equal(answers(q).length,40)
     assert(last.value.includes(tail))
     const all=pick(q,()=>true),before=c.runs.length
     const p=await preview(v,'claude',all)
     if(size){
       check('22-03',k+'超过 16 KiB 保留全部选择、明确遗漏、阻止发出',p.critical&&p.truncated>0&&
         p.selected.includes(last.key)&&p.selected.length===41&&p.bytes<=16384)
       await refuse('22-03',k+'未删减前禁止发送',async()=>submit(v,await packet(v,p,all)),/SCOPE|缩减/)
     }else assert(!p.truncated&&!p.critical&&p.selected.length===41)
     const {payload}=await deliver(x,'claude',{selected:[last.key]})
     check('22-03',k+'40 句逐句可选，仅末句送达 · 长度 '+size,
       c.runs.length===before+1&&payload.includes(tail)&&!payload.includes('句0。')&&
        JSON.parse(wire(c.runs.at(-1))[0].text).items.length===1)
   }
   h.onStart=null
   h.auto=true // The replay echoes the request in its answer.
   const secret='删除'+tag()
   const first=await start(h,v,'检查未决项')
   const origin=await ended(h,first,'returned')
   const denied=await say(h,v,secret)
   await save(v,'请分别检查')
   await deliver(x,'claude')
   await save(v,'现在请继续')
   const s=await preview(v,'codex'),row=s.options.find(o=>o.value===secret)
   assert(s.mode==='delta'&&s.known.includes(row.key))
   const spec={selected:s.selected.filter(key=>key!==row.key),excluded:[row.sourceId]}
   const oldClient=await preview(v,'codex',{selected:spec.selected})
   check('22-02',k+'仅提交勾选清单的原调用也不能把已知复述送到新会话',
     oldClient.mode==='full'&&!oldClient.options.some(o=>oldClient.delivered.includes(o.key)&&o.value.includes(secret)))
   const previewEcho=await preview(v,'codex',spec)
   assert(previewEcho.repeats>0&&previewEcho.options.some(x=>x.withheld&&x.value.includes(secret)))
   await save(v,'请解释 '+secret)
   const contains=await preview(v,'codex',spec)
   assert(contains.draftConflict)
   await refuse('22-02',k+'新问题含排除原句，仍不能发送',
     async()=>submit(v,await packet(v,contains,{excluded:spec.excluded})),/排除的原文/)
   await save(v,'现在请继续')
   const r=await deliver(x,'codex',{excluded:spec.excluded})
   check('22-02',k+'已知答复中的复述也不能自动交给新会话',
     r.q.repeats>0&&!r.payload.includes(secret))
   check('22-02',k+'排除目标会话见过的文字，强制另开，历史及新增包均无原句',
     r.q.mode==='full'&&r.q.reason&&r.q.known.length===0&&r.j.remote!==origin.remote&&
     !r.payload.includes(secret)&&!JSON.stringify(h.sessions.get(r.j.remote)).includes(secret)&&
     item(h,denied).context.text===secret)
   await save(v,'再看一下')
   const a=await preview(v),old=await packet(v,a),n=c.runs.length
   await refuse('22-02',k+'过期预览拒绝',()=>submit(v,{...old,expires:Date.now()-10}),/STALE/)
   await note(v,denied,'withdrawn')
   await refuse('22-02',k+'撤回后旧预览失效',()=>submit(v,old),/STALE|SCOPE/)
   const after=await preview(v)
   check('22-02',k+'撤回后原接收者不再续用，检查与取消不发出',after.mode==='full'&&!after.known.length&&
     !JSON.stringify(after).includes(secret)&&c.runs.length===n)
 })
}
async function joint(x,main=false,fail=false){
 const {h,c,v}=x
 if(main){
   h.onStart=async r=>r.finish('先核对板端。')
   const initial=await start(h,v,'查一下两份资料 '+tag())
   await ended(h,initial,'returned')
   h.onStart=null
   const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id,43)
   await save(v,'按原件核对','U1',[ref])
 }else await draft(v)
 c.mode='hold'
 const g=await invite(v)
 const [a,b]=await Promise.all(g.jobs.map(r=>arrive(h,c,r)))
 assert(g.jobs.every(r=>item(h,r).state==='running'))
 if(fail)b.peer.peer.send({fail:true})
 else endPeer(g.jobs[1],b,'回放乙独立原文')
 await ended(h,g.jobs[1],fail?'failed':'returned')
 endPeer(g.jobs[0],a,'回放甲独立原文')
 await ended(h,g.jobs[0],'returned')
 if(!fail)await awaitAll(h,g)
 c.mode='normal'
 await save(v,'请接着查下一步')
 return g
}
async function cooperation(ctx){
 await run(ctx,async x=>{
   const {h,c,v,k}=x
   for(const main of [false,true]){
     for(const mode of ['none','net','line','both']){
       const g=await joint(x,main)
       const o=await preview(v)
       const option=result(o)
       assert(option&&!o.selected.includes(option.key)&&option.report.group===g.group)
       const spec=mode==='none'?{}:{reports:[{group:g.group,mode}]}
       const view=await preview(v,'claude',spec)
       if(mode!=='none')spec.preferred=[result(view).key]
       const {payload:rx}=await deliver(x,'claude',spec)
       const board=mode==='net'||mode==='both',line=mode==='line'||mode==='both'
       check('22-04',k+(main?'先主聊':'先协作')+' · '+mode+' · 按许可交接字段、版本与待查',
         ['PB7','SDA1','U1.43','PCB 焊盘与网表'].every(z=>rx.includes(z)===board)&&
         ['PB6','board.h','第 5 行','BP_SDA_PIN'].every(z=>rx.includes(z)===line)&&
         ['两份资料不一致','构建目标','实际烧录版本'].every(z=>rx.includes(z)===(board&&line))&&
         rx.includes('版本 '+v.p.rev)===(board||line)&&!rx.includes('独立原文'))
     }
   }
   const g=await joint(x,true)
   const secret=tag()
   h.service.routeFor=()=>({...primary,lane:'side-'+secret,purpose:'private'})
   h.onStart=async r=>r.finish('私人记录 '+secret)
   await say(h,v,'私聊 '+secret)
   h.service.routeFor=(p,t)=>activeReceiver(h.db,p,t)
   await save(v,'带上核对结果')
   const info=await preview(v),chosen=result(info)
   assert(chosen&&!JSON.stringify(info).includes(secret))
   const a=await deliver(x,'claude',{preferred:[chosen.key]})
   await save(v,'继续查证')
   const orig=await preview(v,'codex')
   const spec={preferred:[result(orig).key]}
   h.onStart=async r=>r.finish('核对完毕。')
   const b=await deliver(x,'codex',spec)
   const memory=JSON.stringify(h.sessions.get(b.j.remote))
   check('22-05',k+'回到原负责人只补获准的新事实，原会话和增量均无私聊',
     b.q.mode==='delta'&&b.q.known.length&&!b.payload.includes('查一下两份资料')&&b.payload.includes('PB7')&&
     b.payload.includes('PB6')&&!memory.includes(secret)&&!a.payload.includes(secret)&&!memory.includes('独立原文'))
   await note(v,b.r,'correction')
   await save(v,'请核对更正')
   const p=await preview(v)
   assert(p.options.some(y=>y.kind==='更正'))
   const permit={preferred:[result(p).key]},ticket=await packet(v,await preview(v,'claude',permit),permit)
   const count=c.runs.length
   const obj=h.db.read(v.p.id),get=h.db.read,seq=v.p.seq
   const readOnly=mock.method(h.db,'read',function(id){return id===obj.id?structuredClone(obj):get.call(this,id)})
   try{
     obj.fw.text=obj.fw.text.replace('BP_SDA_PIN PB6','BP_SDA_PIN PB7')
     const bytes=Buffer.from(obj.fw.text)
     Object.assign(obj.files.fw,{hash:h.db.put(bytes),size:bytes.length})
     v.p.seq=++obj.seq
     obj.rev=obj.index.rev='B1'
     for(const f of Object.values(obj.files))f.rev=obj.rev
     const q=await preview(v)
     check('22-05',k+'固件变更后不续用旧会话或旧冲突，原记录仍在',
       q.mode==='full'&&!result(q)&&!JSON.stringify(q).includes('PB6')&&q.staleResults&&!!(await groupOf(v,g)).group)
     await refuse('22-05',k+'旧结果的确认不能送达',()=>submit(v,ticket),/STALE|SCOPE|资料|核对/)
   }finally{v.p.seq=seq;readOnly.mock.restore()}
   h.login(randomUUID())
   await refuse('22-05',k+'变更身份后预览失效',()=>submit(v,ticket),/STALE|SCOPE|资料|核对/)
   const changed=await preview(v)
   check('22-05',k+'无有效两方身份时结果不可选，也不重派',!result(changed)&&c.runs.length===count)
 })
}
async function faults(ctx){
 await run(ctx,async x=>{
   const {h,c,v,k}=x
   await joint(x,false,true)
   const p=await preview(v)
   check('22-09',k+'只完成一项，不合成结论',!result(p)&&!p.options.some(y=>y.value.includes('PB7')))
   for(const mode of ['hold','disconnect']){
     h.auto=true
     const r=await start(h,v,'检查 '+tag())
     await ended(h,r,'returned')
     await save(v,'接力 '+tag())
     c.mode=mode
     const n=c.runs.length,o=await preview(v),d=await packet(v,o),a=await submit(v,d)
     const peer=await peerOf(h,c,a)
     sent(wire(peer),o,d.text,k)
     const again=await submit(v,d)
     assert.equal(again.attempt,a.attempt)
     if(mode==='hold'){
       assert.equal((await owner(v)).provider,'codex')
       await save(v,'等待时新写的草稿')
       peer.peer.send({answer:'收到。'})
       await ended(h,a,'returned')
       check('22-09',k+'延迟回执只换一次负责人，后写草稿仍在',(await read(v)).thread.ui.draft==='等待时新写的草稿'&&
          (await owner(v)).epoch===1&&c.runs.length===n+1)
     }else{
       await waitFor(()=>item(h,a).state==='unknown')
       check('22-09',k+'接收后断开，保留未知、原内容和负责人，不重试',
         (await owner(v)).provider==='codex'&&item(h,a).context.text===d.text&&
         !item(h,a).handoff.receipt&&c.runs.length===n+1)
     }
   }
 })
}
async function quantities(ctx){
 await run(ctx,async({v,h,k})=>{
   const before=jsonHash(h.db.read(v.p.id))
   for(const phrase of ['够不够','还差几颗']){
     await fresh(v,'对照原件')
     const t=await ask(v,'做 480 块板，C8 '+phrase+'？')
     const c=t.reply.calculation
     check('22-08',k+phrase+' · 480 需 480，库存 200 缺 280，报价第 2 行',
       c?.quantity===480&&c.stock===200&&c.gap===280&&c.line===2&&!t.adoption)
     for(const [input,label] of [['做 480，C8 '+phrase+'？','单位'],['做 480 块板，考虑损耗，C8 '+phrase+'？','损耗']]){
       await fresh(v,'不确定条件')
       const u=await ask(v,input)
       check('22-08',k+input+' · 单独提示 '+label,!u.reply.calculation&&!u.reply.purchase?.total&&!u.adoption&&
         (u.reply.estimateIssue?.message||'').includes(label))
     }
   }
   assert.equal(jsonHash(h.db.read(v.p.id)),before)
   assert.equal(h.runs.length,0)
 })
}
const visible=async el=>el.evaluate(node=>{
 const b=node.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2
 return b.top>=0&&b.bottom<=innerHeight&&b.left>=0&&b.right<=innerWidth&&
    node.contains(document.elementFromPoint(x,y))&&document.documentElement.scrollWidth<=innerWidth
})
async function screen(ctx){
 await run(ctx,async x=>{
   const {h,c,v,origin,k}=x
   for(const [width,height,fieldMode] of [[1280,720,'line'],[1440,900,'net'],[390,844,'']]){
     const gone='排除'+tag(),tail='最后一句'+tag(),question='请核对板端和固件原件 '+width
     h.onStart=async r=>r.finish('核对。'.repeat(39)+tail+'。')
     const initial=await start(h,v,'查原件 '+width)
     await ended(h,initial,'returned')
     h.onStart=async r=>r.finish('另有待查。')
     await say(h,v,gone)
     const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id,43)
     await save(v,question,'U1',[ref])
     const n=c.runs.length,orig=h.service.dispatch
     let last,confirm,delayed=false
     const stop=Promise.withResolvers()
     h.service.dispatch=async function(p,seq,d){
       const value=await orig.call(this,p,seq,d)
       if(d.op==='previewHandoff'){
         if(d.fields?.[0]?.mode==='line'&&!delayed){
           delayed=true
           await stop.promise
         }else if(value.digest)last=value
       }
       if(d.op==='confirmHandoff')confirm=d
       return value
     }
     try{
       await localPage(origin,async(page,shot)=>{
         const label=ctx.kind+'-'+width+'-choices'
         const box=page.getByLabel('对话草稿'),pop=page.locator('.bpHandoff')
         const go=pop.locator('.bpHandSend'),cancel=button(pop,'取消交接'),more=pop.locator('summary')
         const open=async()=>{
           await page.locator('.bpMode').click()
           await click(page,'Claude Code · 预览')
           await go.waitFor()
           await more.press('Enter')
         }
         const idle=()=>page.waitForFunction(()=>document.querySelector('.bpHandSend')?.disabled===false,null,{timeout:6500})
         const removed=pop.locator('.bpHandItem').filter({hasText:gone}).locator('input')
         const field=pop.locator('.bpHandField select')
         try{
           await box.focus()
           await box.evaluate(e=>{e.setSelectionRange(1,4);e.dispatchEvent(new Event('select',{bubbles:true}))})
           await open()
           assert(await removed.isChecked())
           await removed.uncheck()
           await idle()
           await field.selectOption('line')
           await waitFor(()=>delayed)
           assert(await go.isDisabled())
           await field.selectOption('net')
           await field.selectOption('')
           await idle()
           stop.resolve()
           await more.click()
           await more.press('Enter')
           await idle()
           assert(!await removed.isChecked())
           await click(pop,'到最后一条')
           await shot(label+'-long')
           check('22-07',k+width+' · 长名单可滚动，只有实际接收者，确认和取消都可见',
              await visible(go)&&await visible(cancel)&&!await page.locator('.bpMode').count()&&
              (await page.locator('.bpIncoming').innerText()).includes('Claude Code')&&
              (await pop.locator('.bpHandHeading').innerText()).includes('Claude Code'))
           await cancel.press('Enter')
           await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
           const selection=await box.evaluate(e=>[e.selectionStart,e.selectionEnd])
           check('22-07',k+width+' · 取消后草稿、焦点及选区保留',
             await box.inputValue()===question&&selection.join()==='1,4'&&c.runs.length===n)
           await box.dispatchEvent('compositionstart',{data:'核对'})
           await box.press('Enter')
           await box.dispatchEvent('compositionend',{data:'核对'})
           assert.equal(await box.inputValue(),question)
           await open()
           await idle()
           assert(!await removed.isChecked())
           const end=pop.locator('.bpHandItem').filter({hasText:tail}).locator('input')
           await end.check()
           await idle()
           for(const f of ['net','line','',fieldMode]){
             await field.selectOption(f)
             await idle()
             assert(await end.isChecked()&&!await removed.isChecked())
           }
           await shot(label+'-final')
           assert(await visible(go)&&await visible(cancel))
           if(width===390)await go.tap()
           else await go.press('Enter')
           await waitFor(()=>c.runs[n]?.input&&confirm)
           await ended(h,c.runs[n].id,'returned')
           const text=sent(wire(c.runs[n]),last,question,k)
           assert.deepEqual(last.selected,confirm.selected)
           check('22-01',k+width+' · 逆序、迟到、重开、反复切换后仍排除，逐字段与最后预览一致',
             last.digest===confirm.digest&&!text.includes(gone)&&text.includes(tail)&&c.runs.length===n+1&&
             text.includes('PB6')===(fieldMode==='line')&&text.includes('PB7')===(fieldMode==='net'))
         }catch(e){await shot(label+'-failure');throw e}
       },{viewport:{width,height},touch:width===390})
     }finally{stop.resolve();delete h.service.dispatch}
     await joint(x,true)
     await localPage(origin,async(page,shot)=>{
       await page.locator('.bpMode').click()
       await click(page,'Claude Code · 预览')
       const pop=page.locator('.bpHandoff'),report=pop.locator('.bpHandReport'),go=pop.locator('.bpHandSend')
       await report.waitFor()
       const reportCheck=report.getByRole('checkbox')
       assert(!await reportCheck.isChecked())
       await reportCheck.check()
       await pop.getByText(/带上 2 条/).waitFor({timeout:5500})
       await shot(ctx.kind+'-'+width+'-confirmed')
       check('22-07',k+width+' · 明确接收者、未决项和待带结果，确认可操作',
         (await report.innerText()).includes('待查')&&await visible(go)&&await visible(button(pop,'取消交接')))
       if(width===390)await go.tap()
       else await go.click()
       await pop.waitFor({state:'hidden',timeout:6000})
       const j=await ended(h,c.runs.at(-1).id,'returned')
       const source=JSON.stringify(wire(c.runs.at(-1)))
       check('22-04',k+width+' · 从界面选取核对结果并送达两条原件证据',
         j.handoff.results.length===1&&source.includes('PB7')&&source.includes('PB6')&&source.includes('待查'))
     },{viewport:{width,height},touch:width===390})
   }
 })
}
await suite('0.8.21','0.8.20','transfer',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
  if(ctx.kind==='sqlite'){
    const {observed,checks}=await import('./claude-probe.mjs')
    if(observed){
      logs.claudeProbe=observed
      check('22-06','官方 2.1.353 仅控制帧 · '+observed.commands+' 条命令，'+observed.agents+' 个助手，未放行模型轮次',
        observed.status==='manifest'&&observed.restricted&&observed.control&&!observed.init&&
        observed.commands===0&&observed.actualTools===null&&observed.projectFrames===0)
    }
    check('22-06','隔离协议回放 · 新帧、缺帧、身份错误、未知工具与无清单超时均拒绝',checks>=18)
  }
  await screen(ctx)
  await originals(ctx)
  await cooperation(ctx)
  await quantities(ctx)
  await faults(ctx)
  await saved.restore(ctx,prep)
}})
