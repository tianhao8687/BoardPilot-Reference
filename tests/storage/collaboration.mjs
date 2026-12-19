// No external accounts. The two protocol peers must both enter running
// before either may finish. User message IDs and fields are checked at the boundary.
import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {logs,check,refuse} from '../updates/helpers.mjs'
import {work,read,ask,save,fresh} from './scenarios.mjs'
import {suite,button,click,raw,send,scope,select,list,cite,outbox,grants} from './gates.mjs'
import {localPage,current} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {enableTools} from './tool-host.mjs'
import {waitFor} from './dialog-host.mjs'
import {actors,ended,item,peerOf,preview,wire,owner,hand,start,say,short} from './handoff-host.mjs'
import {collaborate,part,pair,division,askOne,draft,plan,confirmed,commit,invite,groupOf,control,retry,explain,arrive,endPeer,awaitAll} from './collaboration-host.mjs'

const A='19-01',B='19-02',C='19-03',D='19-04',E='19-05',F='19-06'
const saved=retained('0.8.19-G2')
const token=()=>randomUUID().slice(0,12)
const proof=(name,data)=>(logs[name]??=[]).push(data)
const state=(h,r)=>item(h,r).state
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const tally=(h,c)=>[h.runs.length,c.runs.length]
const summary=async(v,g)=>(await groupOf(v,g)).group.summary
const one=(h,j)=>h.db.data.events.attemptHistory(j.project,j.id).filter(e=>e.kind==='group.reduced')
const ready=(h,c,g)=>Promise.all(g.jobs.map(r=>arrive(h,c,r)))

async function ui(ctx,sizes=[[1280,720],[1440,900],[390,844]]){
 await collaborate(ctx,actors(),async({origin,h,c,v,k})=>{
   h.auto=true
   for(const [width,height] of sizes){
     const tag=ctx.kind+'-'+width,question='一起核对 U1.43 吗？ '+width
     const ref=await draft(v,question)
     const [b,n]=tally(h,c)
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿'),at=page.locator('.bpAt'),pop=page.locator('.bpInvites')
       const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
         [...document.querySelectorAll('.bpGroup,.bpInvites,.dBar')].every(x=>x.scrollWidth<=x.clientWidth+1))
       const focus=()=>page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿',null,{timeout:4000})
       const together=async()=>{
         await at.click();await click(pop,'一起核对 U1.43')
         await pop.locator('.bpGroupSend').waitFor({timeout:6000})
       }
       try{
         await at.press('Enter')
         await click(pop,'@ Claude Code')
         await pop.getByText('仅发给 Claude Code').waitFor({timeout:5000})
         await page.keyboard.press('Escape')
         await focus()
         await box.dispatchEvent('compositionstart',{data:'输入法'})
         await box.press('Enter')
         await box.dispatchEvent('compositionend',{data:'输入法'})
         await box.fill(question);await box.blur()
         await together()
         await shot(tag+'-invite')
         check(A,k+width+' · 单问取消、中文候选与一起核对预览均不发，按 Esc 焦点还给输入框',
           b===h.runs.length&&n===c.runs.length&&(await pop.innerText()).includes('模拟')&&await fit()&&await box.inputValue()===question)
         await click(pop,'互换板端与固件分工')
         await pop.locator('.bpDivision').first().getByText(/固件行/).waitFor({timeout:4000})
         await click(pop,'取消')
         await focus()
         await together()
         const go=button(pop,'确认并启动 2 项')
         if(width===390)await go.tap()
         else await go.press('Enter')
         const record=page.locator('.bpGroup')
         await record.locator('.bpComparison').waitFor({timeout:10500})
         await page.waitForFunction(()=>!document.querySelector('[aria-label="对话草稿"]').value,null,{timeout:5000})
         const progress=await record.locator('.bpGroupLine').innerText()
         check(B,k+width+' · 主线一行进度，问题只写一次，两个原文链接和独立本机对照',
           b+1===h.runs.length&&n+1===c.runs.length&&await record.count()===1&&progress.includes('2/2')&&
           await record.locator('.bdQuestion').count()===1&&await record.locator('.bpComparison .ixLink').count()===2&&await fit())
         await shot(tag+'-joint')
         await record.locator('.bpGroupLine').press('Enter')
         check(C,k+width+' · 展开恰有两项，分开显示摘录方式，无内部执行按钮',await record.locator('.bpGroupPart').count()===2&&
            await record.locator('.bpGroupPart .bpGroupActions button').count()===0&&await fit())
         await record.locator('.bpGroupLine').click()
         const side=page.getByLabel('工程区',{exact:true})
         for(const i of [0,1]){
           await box.fill('继续查 '+width)
           await record.locator('.bpComparison .ixLink').nth(i).click()
           await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor({timeout:4500})
           check(C,k+width+' · 原文入口 '+(i+1)+' 一步回到第 43 脚和第 5 行',
             await side.locator('.ixLine[data-line="5"]').isVisible()&&await side.locator('[data-proof="'+ref.proof+'"]').isVisible())
           await click(side,'关闭并返回原句')
           await focus()
           assert.equal(await box.inputValue(),'继续查 '+width)
         }
         await box.fill('断网也要保留 '+width)
         await box.blur()
         await click(record,'请 Codex 解释 · 另发 1 次')
         await record.locator('.bpGroupSend').waitFor({timeout:6000})
         await page.context().setOffline(true)
         await click(record,'取消')
         await focus()
         check(F,k+width+' · 离线取消额外解释，草稿保留，没有第三次发送',await fit()&&
           await box.inputValue()==='断网也要保留 '+width&&h.runs.length===b+1&&c.runs.length===n+1)
         await page.context().setOffline(false)
       }catch(e){await shot(tag+'-joint-fault');throw e}
     },{viewport:{width,height},touch:width===390})
   }
 })
}

async function routes(ctx){
 await collaborate(ctx,actors(),async({h,c,v,k})=>{
   h.auto=true
   const sameText='核对这处资料 '+token()
   const first=await start(h,v,sameText)
   const old=await ended(h,first,'returned')
   check(A,k+'普通文字只到当前负责人',same(tally(h,c),[1,0])&&wire(h.runs[0])[0].text===sameText)
   await save(v,sameText)
   const sendOnce=await confirmed(v,askOne('claude'))
   check(A,k+'邀请、仅看范围和拒绝均零派发',same(tally(h,c),[1,0])&&(await read(v)).thread.ui.draft===sameText)
   await refuse(A,k+'不能将单问改成多人',()=>commit(v,{...sendOnce,parts:pair()}),/SCOPE/)
   const [x,y]=await Promise.all([commit(v,sendOnce),commit(v,sendOnce)])
   const g=x.replay?y:x
   const [privateTurn]=await awaitAll(h,g)
   const receipt=await work(v,'dialogReceipt',{command:sendOnce.requestId})
   const before=await list(v)
   check(A,k+'双击单问只发一份，重新读取原凭证，主会话和负责人不变',
     x.group===y.group&&!!x.replay!==!!y.replay&&receipt.group===g.group&&
     same(tally(h,c),[1,1])&&wire(c.runs[0])[0].text===sameText&&!c.runs[0].input.resume&&
     privateTurn.remote!==old.remote&&before.owner.provider==='codex'&&before.dialog.previous===old.id&&before.total===2)
   const again=await say(h,v,'继续 '+token())
   check(A,k+'单问之后仍可接回原生文字会话',item(h,again).remote===old.remote&&item(h,again).dialog.previous===first.attempt)
   const ref=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id)
   await save(v,'可以怎样分工','U1',[ref])
   const d=await raw(v,'可以怎样分工'),selection=[{proof:ref.proof,mode:'net'}]
   const prepared=await work(v,'previewDialog',{session:d.session,selection})
   h.onStart=r=>r.finish(JSON.stringify({suggest:'check',parts:pair()}))
   const proposed=await send(v,{...d,selection,fresh:true,digest:prepared.digest})
   await ended(h,proposed,'returned')
   delete h.onStart
   const hint=(await list(v)).list[0].items[0].attempts[0].suggestion
   assert(hint&&hint.from===proposed.attempt&&hint.proof===ref.proof)
   await save(v,sameText,'U1',[ref])
   const proposedPlan={kind:'check',parts:hint.parts,from:hint.from}
   const preparedGroup=await confirmed(v,proposedPlan)
   await refuse(C,k+'假冒负责人建议和临时加人拒绝',()=>plan(v,{...proposedPlan,from:privateTurn.id}),/STALE/)
   await refuse(C,k+'批准后不得扩张次数',()=>commit(v,{...preparedGroup,count:3}),/STALE/)
   await save(v,sameText+'?','U1',[ref])
   await refuse(A,k+'改一字后旧预览失效',()=>commit(v,preparedGroup),/STALE/)
   check(A,k+'有明确来源的结构化分工也只产生预览',same(tally(h,c),[3,1]))
   await save(v,sameText,'U1',[ref])
   const group=await invite(v,proposedPlan)
   const [a,b]=await awaitAll(h,group)
   const {list:visible,total,owner:main}=await work(v,'list',{limit:2})
   check(A,k+'分工确认后各自收到原问题一次，隔离两份新会话，分页只有主线',
     same(tally(h,c),[4,2])&&[wire(h.runs[3]),wire(c.runs[1])].every(x=>x.filter(t=>t.text===sameText).length===1)&&
     [a,b].every(j=>!j.parentTurn&&j.remote!==old.remote&&j.remote!==privateTurn.remote)&&
     main.epoch===0&&main.provider==='codex'&&total===5&&visible[0].id===group.group&&visible[1].id===proposed.request)
   await refuse(C,k+'子请求不能以锚点单独插入主线',()=>work(v,'list',{anchor:a.request}),/SCOPE/)
   await refuse(C,k+'子项不能继续委派',()=>work(v,'followDialog',{...scope(aToR(a)),text:'再请人',mode:'steer',consent:true}),/SCOPE/)
   await save(v,'我想换负责人')
   const view=await preview(v)
   // 22-04 permits one locally verified, unselected comparison in the
   // picker. No branch text or result may enter the automatic delivery.
   const extras=view.options.filter(x=>x.seq>3)
   const selected=view.options.filter(x=>view.selected.includes(x.key)||view.delivered.includes(x.key))
   check(A,k+'换负责人不把支线塞进主线交接',extras.length===1&&
     extras[0].report?.group===group.group&&extras[0].kind==='协作核对结果'&&
     extras[0].value.includes('PB6')&&extras[0].value.includes('PB7')&&
     !extras[0].value.includes(sameText)&&selected.every(o=>o.seq<=3&&!o.report))
   const delivered=await hand(v,'claude','我想换负责人')
   await ended(h,delivered,'returned')
   const rx=wire(c.runs.at(-1))
   const actual=JSON.parse(rx[0].text).items
   assert.deepEqual(actual,view.delivered.map(key=>view.options.find(x=>x.key===key)).map(x=>[x.kind,x.value]))
   check(A,k+'未授权的协作结果没有进入接收进程',rx.length===2&&
     rx[1].text==='我想换负责人'&&!rx[0].text.includes('PB6')&&!rx[0].text.includes('协作核对结果'))
   proof('routes',{db:ctx.kind,initial:short(old.remote),ask:short(privateTurn.remote),
     participants:[a,b].map(j=>[j.provider,short(j.remote),short(j.context)]),sends:tally(h,c),total})
 })
}
const aToR=j=>({item:j.requirement,attempt:j.id,epoch:j.epoch})
async function overlap(ctx,n=10){
 const host=actors()
 host.c.mode='hold'
 await collaborate(ctx,host,async({v,h,c,k})=>{
   for(const order of [[0,1],[1,0]])for(let i=0;i<n;i++){
     const text='按本项核对 '+token()
     const ref=await draft(v,text,i%3===1?42:43)
     const g=await invite(v),r=g.jobs
     const peers=await ready(h,c,g)
     const starts=peers.map(x=>x.start)
     const original=r.map(q=>item(h,q))
     const end=[]
     assert(original.every(j=>j.turn&&j.state==='running'&&j.sources.length===1&&j.sources[0].ref.proof===ref.proof&&
       j.baseline===original[0].baseline&&j.epoch===1&&j.accept))
     const req=peers.map(x=>wire(x.peer))
     assert(req.every(x=>x.length===2&&x[0].text===text))
     const [pad,fw]=req.map(t=>JSON.parse(t[1].text)[0])
     const pin=ref.number==='43'?'PB7':'PB6',other=ref.number==='43'?'PB6':'PB7'
     assert(pad.pad==='U1.'+ref.number&&pad.net===ref.net&&pad.port===pin&&!pad.firmware&&
       fw.firmware.line===ref.line&&fw.firmware.text.endsWith(other)&&Object.keys(fw).length===1&&!JSON.stringify(req[0]).includes(other))
     const values=[token(),token()]
     for(const index of order){
       // Last time verified running, before allowing the result frame.
       assert.equal(state(h,r[index]),'running')
       end[index]=performance.now()
       endPeer(r[index],peers[index],values[index])
       const j=await ended(h,r[index],'returned')
       assert.equal(j.answer,values[index])
       if(index===order[0]){
         assert.equal(state(h,r[order[1]]),'running')
         assert.equal(await summary(v,g),null)
         assert.equal(one(h,original[0]).length,0)
       }
     }
     const delta=Math.min(...end)-Math.max(...starts)
     const s=await summary(v,g)
     h.service.finish(original[0],'returned','重复')
     h.service.finish({...original[1],epoch:9},'returned','迟到')
     const events=one(h,original[0])
     check(B,k+order.join('→')+' #'+(i+1)+' · 实际重叠，部分不汇总，重复及迟到不增加汇总',
       delta>0&&s.state==='conflict'&&s.board===pin&&s.firmware===other&&s.line===ref.line&&s.pad===pad.pad&&
       events.length===1&&JSON.parse(events[0].body).key===s.key&&same(await summary(v,g),s)&&
       new Set(original.map(j=>j.workspace)).size===2&&new Set(original.map(j=>j.remote)).size===2)
     proof('overlap',{db:ctx.kind,order,clock:'performance.now (ms)',starts,end,delta,base:short(original[0].baseline),
       proof:short(ref.proof),actors:original.map(j=>({provider:j.provider,turn:short(j.turn),input:short(j.context),session:short(j.remote)})),
       key:short(s.key),effective:events.length})
   }
   check(B,k+'两位各执行 '+n*2+' 次，无额外参与者或汇总派发',same(tally(h,c),[2*n,2*n])&&!h.external)
 })
}


async function scopes(ctx){
 const host=actors()
 enableTools(host.h)
 host.c.mode='split'
 await collaborate(ctx,host,async({h,c,v,k})=>{
    const text='分别查证 '+token()
    const ref=await draft(v,text)
    const spec=division(pair('query'))
    await refuse(C,k+'不能把任一方改成两侧可读',()=>plan(v,division([part('codex','both'),part('claude','line')])),/SCOPE/)
    await refuse(C,k+'临时增加未登记参与者被拒绝',()=>plan(v,division([...spec.parts,part('extra','net')])),/SCOPE/)
    await refuse(C,k+'没有子任务委派选项',()=>plan(v,division([{...spec.parts[0],invite:true},spec.parts[1]])),/SCOPE/)
    const x=await confirmed(v,spec)
    await refuse(C,k+'确认前互换字段需要新预览',()=>commit(v,{...x,parts:spec.parts.map(q=>({...q,field:q.field==='line'?'net':'line'}))}),/STALE/)
    const g=await commit(v,x)
    const [a,b]=g.jobs
    const [left,right]=await ready(h,c,g)
    const rpc=h.clients.get(a.attempt)
    const u=await rpc.call(1,'find_objects',{})
    const t=await waitFor(()=>right.peer.events.find(e=>e.kind==='tool'&&e.name==='find_objects'))
    const mine=u.objects[0].handle,theirs=t.output.objects[0].handle
    const channels=[left,right]
    const binding=j=>({instance:j.dialog.instance,remote:j.remote,turn:j.turn})
    for(const i of [0,1]){
      const wrong=binding(item(h,g.jobs[1-i]))
      const peek={id:803,name:'inspect_pin',arguments:{handle:i===0?mine:theirs}}
      assert.throws(()=>channels[i].peer.engine.control.query(wrong,peek),/SCOPE_DENIED/)
    }
    const cross=await rpc.call(2,'inspect_pin',{handle:theirs})
    const both=await rpc.call(3,'inspect_pin',{handle:mine,mode:'both'})
    const actual=await rpc.call(4,'inspect_pin',{handle:mine})
    right.peer.peer.send({other:mine})
    await ended(h,b)
    left.peer.finish(token())
    const [x1,y1]=await awaitAll(h,g)
    const calls=right.peer.events.filter(x=>x.kind==='tool').map(x=>x.output)
    const clipped=calls.slice(1,3)
    const all=[cross,both,...clipped]
    check(C,k+'两种工具通道互换会话凭证、对象句柄和扩读 both 均拒绝',
      mine!==theirs&&calls.length===4&&all.every(o=>o.status==='outside_scope'&&!o.sourceId&&!o.port&&!o.firmware))
    check(C,k+'实际首包只有原文，工具返回限各自字段。板端 PB7，固件第 5 行 PB6',
      channels.every(r=>same(wire(r.peer),[{type:'text',text}]))&&
      actual.port==='PB7'&&actual.pad==='U1.43'&&calls[3].firmware.line===5&&calls[3].firmware.text.endsWith('PB6')&&
      !/board\.h|PB6|define/.test(JSON.stringify([u,cross,both,actual]))&&!/PB7|SDA1|U1\.43/.test(JSON.stringify(calls)))
    const summaryKey=(await summary(v,g))?.key
    check(C,k+'只认可真实工具路径的两份字段回执，引用同一个对象与快照',summaryKey&&[x1,y1].every(j=>
      j.partProof.call&&j.partProof.via==='query'&&j.partProof.calls===4&&j.partProof.object===ref.proof&&!j.context.facts))
    proof('split',{db:ctx.kind,key:short(summaryKey),object:short(ref.proof),rejected:all.map(q=>q.status),
       wrongSession:2,wire:channels.map(v=>short(wire(v.peer))),fields:[Object.keys(actual),Object.keys(calls[3])],counts:[x1,y1].map(j=>j.partProof.calls)})
    c.mode='normal'
    h.auto=true
    await draft(v)
    const gap=await invite(v,division([spec.parts[0],pair()[1]]))
    const rejected=await ended(h,gap.jobs[0])
    await ended(h,gap.jobs[1],'returned')
    check(C,k+'工具轮只有文字自称已查，缺实际回执，不得汇总',rejected.state==='rejected'&&!rejected.answer&&
       rejected.reason.includes('读取回执')&&!await summary(v,gap))
 })
}


const fault=(r,p)=>r.provider==='codex'?p.peer.finish('','failed'):p.peer.peer.send({fail:true})
async function localControl(ctx,conditions=['pause','stop','timeout','retry']){
 const host=actors()
 await collaborate(ctx,host,async({h,c,v,k})=>{
   for(const kind of conditions)for(const provider of ['codex','claude']){
      const ordered=pair().sort(x=>x.provider===provider?1:-1)
      const detail=k+provider+' · '+kind+' · '
      c.mode=kind==='stop'&&provider==='claude'?'known-stop':'hold'
      h.service.concurrency=kind==='pause'?1:2
      const initial=tally(h,c)
      await draft(v)
      const timeouts=[]
      const timer=globalThis.setTimeout
      const trap=mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
         if(ms===150000)timeouts.push(fn)
         return timer(fn,ms,...args)
      })
      let g
      try{g=await invite(v,division(ordered))}finally{trap.mock.restore()}
      const [a,b]=g.jobs
      const left=await arrive(h,c,a)
      if(kind==='pause'){
         assert.equal(state(h,b),'queued')
         await control(v,g,b,'pause')
         endPeer(a,left)
         await ended(h,a,'returned')
         check(D,detail+'暂停排队不占执行位，另一项先完成',state(h,b)==='paused'&&
           h.service.executors.size===0&&!item(h,b).started&&!await summary(v,g))
         await control(v,g,b,'continue')
         const right=await arrive(h,c,b)
         endPeer(b,right)
         await ended(h,b,'returned')
         check(D,detail+'继续排队仅启动尚未运行的项',!!await summary(v,g)&&same(tally(h,c),initial.map(x=>x+1)))
      }else{
         const right=await arrive(h,c,b)
         const base=item(h,b)
         endPeer(a,left,'先完成 '+token())
         const accepted=await ended(h,a,'returned')
         const stamp=await groupOf(v,g)
         await refuse(D,detail+'运行中的项不能假暂停',()=>control(v,g,b,'pause'),/仅允许/)
         const hold=await preview(v,'claude')
         check(D,detail+'协作未收尾，交接不派发',!!hold.blocked&&hold.group===g.group)
         if(kind==='stop'){
            const stopped=await control(v,g,b,'interrupt')
            assert.equal(stopped.results[0].state,'stopping')
            if(provider==='codex')right.peer.finish('','interrupted')
            const j=await ended(h,b,'interrupted')
            h.service.finish(base,'returned','迟到结果')
            check(D,detail+'仅目标项中断成功，迟到不能采纳',!j.accept&&!j.answer&&!await summary(v,g)&&state(h,b)==='interrupted')
         }else if(kind==='timeout'){
            assert.equal(timeouts.length,2)
            // Exercise the same timeout handler as production, including process close.
            timeouts.forEach(fn=>fn())
            const j=await ended(h,b,'unknown')
            h.service.finish(base,'returned','迟到的未知项')
            await refuse(D,detail+'未知结果禁止重发',()=>plan(v,retry(g,b)),/STALE/)
            check(D,detail+'结果未明时不得补发、派第三人、交接或汇总',!j.accept&&j.reason.includes('TIMEOUT')&&
               state(h,b)==='unknown'&&!await summary(v,g)&&(await preview(v,'claude')).blocked)
         }else{
            fault(b,right)
            await ended(h,b,'failed')
            await refuse(D,detail+'不允许重试已完成项',()=>plan(v,retry(g,a)),/STALE/)
            await refuse(F,detail+'缺一项不得追加汇总',()=>plan(v,explain(g)),/STALE/)
            const packet=await confirmed(v,retry(g,b))
            assert(!await summary(v,g)&&same(tally(h,c),initial.map(x=>x+1)))
            await refuse(D,detail+'失败后需重新确认',()=>commit(v,{...packet,consent:false}),/STALE/)
            const [again,duplicate]=await Promise.all([commit(v,packet),commit(v,packet)])
            const r=again.jobs[0],p=await arrive(h,c,r)
            assert.equal(duplicate.jobs[0].attempt,r.attempt)
            await refuse(D,detail+'旧轮控制不能停止新轮',()=>work(v,'groupAction',{stamp:stamp.group.stamp,group:g.group,
              action:'interrupt',key:b.key,runId:b.attempt,confirm:true}),/STALE/)
            h.service.finish(base,'returned','旧代的回执')
            assert.equal(state(h,r),'running')
            endPeer(r,p)
            await ended(h,r,'returned')
            const current=await groupOf(v,g),t=current.items.find(x=>x.key===b.key)
            check(D,detail+'新会话仅补失败项，第 1 次失败仍可查，本机汇总一次',
               t.epoch===2&&t.attempts.length===2&&t.attempts[1].state==='failed'&&r.attempt!==b.attempt&&
               item(h,r).remote!==base.remote&&current.group.summary?.state==='conflict'&&one(h,accepted).length===1)
         }
         check(D,detail+'已结束的一方不受影响，派发数与授权相同',same(item(h,a),accepted)&&
           same(tally(h,c),initial.map((x,i)=>x+1+(kind==='retry'&&['codex','claude'][i]===provider?1:0))))
      }
      proof('controls',{db:ctx.kind,kind,provider,phases:(await groupOf(v,g)).items.map(t=>t.phase),
        issued:tally(h,c).map((x,i)=>x-initial[i]),left:short(item(h,a).receiveHash),target:short(b.attempt)})
   }
   h.service.concurrency=2
   c.mode='known-stop'
   await draft(v)
   const all=await invite(v),p=await ready(h,c,all)
   await control(v,all,null,'stopGroup')
   p[0].peer.finish('','interrupted')
   const stopped=await Promise.all(all.jobs.map(q=>ended(h,q,'interrupted')))
   check(D,k+'整组停止单独命令，等待两个中断回执，无假汇总',stopped.every(j=>!j.accept)&&!await summary(v,all))
   c.mode='hold'
   await draft(v)
   const drop=await invite(v),both=await ready(h,c,drop)
   await control(v,drop,drop.jobs[0],'withdraw')
   both[0].peer.finish('返回与撤回交错')
   both[1].peer.peer.send({answer:'另一项'})
   const [a,b]=await Promise.all(drop.jobs.map(q=>ended(h,q)))
   check(D,k+'单独撤回接纳许可，即使迟到成功也不采纳',!a.accept&&!a.answer&&b.state==='returned'&&
     !await summary(v,drop)&&!grants(ctx)&&!outbox(ctx))
 })
}


async function graph(ctx){
 const host=actors()
 host.c.mode='hold'
 await collaborate(ctx,host,async({h,c,v,k})=>{
   await draft(v)
   const items=[...pair(),part('codex','net','c',['a']),part('claude','line','d',['b']),part('codex','line','e')]
   const cycle=structuredClone(items)
   cycle[0].dependencies=['c']
   await refuse(E,k+'循环依赖在发送前拒绝',()=>plan(v,division(cycle)),/循环/)
   const duplicate=structuredClone(items)
   duplicate[2].key='a'
   await refuse(E,k+'重复键在发送前拒绝',()=>plan(v,division(duplicate)),/重复/)
   await refuse(E,k+'最多五个顶层子项',()=>plan(v,division([...items,part('claude','net','f')])),/SCOPE/)
   assert(same(tally(h,c),[0,0]))
   const spec=await confirmed(v,division(items))
   const count=[]
   const take=()=>count.push({ms:performance.now(),active:h.service.executors.size,sent:tally(h,c)})
   const g=await commit(v,spec)
   const [a,b,c1,d,e]=g.jobs
   const [left,right]=await Promise.all([a,b].map(q=>arrive(h,c,q)))
   take()
   check(E,k+'五项同组，前两项实跑，两个依赖项与一个无关项等待，容器不占位',
      g.jobs.length===5&&same(tally(h,c),[1,1])&&h.service.executors.size===2&&h.service.claim()===null&&
      [c1,d,e].every(q=>!item(h,q).started&&state(h,q)==='queued'))
   await refuse(E,k+'待前置的项目不能越过依赖',()=>control(v,g,d,'continue'),/CALL_UNKNOWN|仅允许/)
   // Reject one in the second slot, keep the first occupied. The unrelated
   // request must be dispatched before the occupied slot is released.
   const endB=performance.now()
   fault(b,right)
   const other=await arrive(h,c,e)
   take()
   const stopped=await ended(h,d,'failed')
   check(E,k+'前置失败不发送依赖项，说明原因，无关项立即得到空位',
     state(h,b)==='failed'&&stopped.reason.includes('前置')&&!stopped.started&&!item(h,c1).started&&
     state(h,a)==='running'&&h.service.executors.size===2)
   const endA=performance.now()
   endPeer(a,left)
   const next=await arrive(h,c,c1)
   take()
   const active=[a,c1,e].map(j=>item(h,j))
   const rows=g.jobs.map(j=>h.db.data.sessions.bound(j.attempt))
   check(E,k+'同一助手同一职责，两次独立请求且不串会话，前置完成后才启动',
     state(h,a)==='returned'&&state(h,e)==='running'&&
     new Set(active.map(j=>j.remote)).size===3&&new Set(rows.map(t=>t.slot)).size===5&&
     new Set(rows.map(t=>t.request)).size===5&&new Set(rows.map(t=>t.lane)).size===5&&
     rows.every(t=>t.purpose==='joint')&&next.start>endA)
   const endC=performance.now()
   endPeer(c1,next)
   await ended(h,c1,'returned')
   take()
   const endE=performance.now()
   endPeer(e,other)
   await ended(h,e,'returned')
   take()
   const windows=[[left.start,endA],[right.start,endB],[next.start,endC],[other.start,endE]]
   const peak=Math.max(...windows.map(([ms])=>windows.filter(([a,b])=>ms>=a&&ms<b).length))
   const row=await groupOf(v,g)
   check(E,k+'按运行区间计算并发峰值 2，失败清晰可查，未产生完整对照',
     peak===2&&count.every(x=>x.active<=2)&&count.at(-1).active===0&&row.group.complete===3&&
     !row.group.summary&&same(tally(h,c),[3,1])&&!outbox(ctx)&&!grants(ctx))
   proof('graphs',{db:ctx.kind,items,count,windows,peak,states:g.jobs.map(x=>state(h,x)),lanes:rows.map(t=>short(t.lane))})
 })
}
async function billing(ctx){
 await collaborate(ctx,actors(),async({v,h,c,k})=>{
   c.mode='hold'
   await draft(v)
   const g=await invite(v)
   const peers=await ready(h,c,g)
   endPeer(g.jobs[0],peers[0],'建议追加一次收费解释 '+token())
   await ended(h,g.jobs[0],'returned')
   await refuse(F,k+'未收到第二项前不启动汇总',()=>plan(v,explain(g)),/STALE/)
   endPeer(g.jobs[1],peers[1],'不是可分享内容 '+token())
   const results=await awaitAll(h,g)
   const report=await summary(v,g)
   const extra=await confirmed(v,explain(g))
   check(F,k+'仅两项原许可，建议与预览均不产生额外轮次。记录用量和未知费用',
     same(tally(h,c),[1,1])&&results.every(x=>!x.branch.share&&x.branch.allowed===1)&&
     extra.share&&extra.count===1&&!results[0].usage&&results[0].cost===null&&
     results[1].usage.totalTokens===17&&results[1].cost===0.013&&report.state==='conflict'&&!outbox(ctx))
   await refuse(F,k+'不授权两侧摘录则不发送',()=>commit(v,{...extra,share:false}),/STALE/)
   await refuse(F,k+'不得替换解释指令',()=>commit(v,{...extra,text:'重新问别人'}),/STALE/)
   h.auto=true
   const z=await commit(v,extra)
   const [explanation]=await awaitAll(h,z)
   const received=wire(h.runs.at(-1))
   const [facts]=JSON.parse(received[1].text)
   const replay=await commit(v,extra)
   await refuse(F,k+'同一组另一命令不再追加',()=>invite(v,explain(g)),/STALE/)
   check(F,k+'只多派给负责人一次，两份摘录只含获准一脚，不带前序回答，原证据未被改写',
      received.length===2&&received[0].text===extra.text&&replay.replay&&facts.port==='PB7'&&facts.firmware.line===5&&
      results.every(q=>!JSON.stringify(received).includes(q.answer))&&explanation.branch.result===report.key&&
      explanation.branch.share&&explanation.remote!==results[0].remote&&same(tally(h,c),[2,1])&&same(await summary(v,g),report))
   proof('budget',{db:ctx.kind,realCalls:0,realCost:null,counts:[2,3],simulated:results.map(j=>[j.provider,j.cost,j.usage]),
      extraScope:short(received),key:short(report.key)})
   c.mode='normal'
   await ended(h,await hand(v,'claude','继续下一项'),'returned')
   const old=await groupOf(v,g)
   check(F,k+'换负责人后原组冻结，保留旧对照，不再自动采纳',old.group.frozen?.key===report.key&&
       old.group.changed&&!old.group.summary&&!old.group.canExplain&&(await owner(v)).epoch===1)
 })
}
async function interrupted(ctx){
 const host=actors()
 host.c.mode='hold'
 let g,original,cmd
 await collaborate(ctx,host,async({v,h,k})=>{
   h.service.concurrency=1
   await draft(v)
   cmd=await confirmed(v)
   g=await commit(v,cmd)
   await arrive(h,host.c,g.jobs[0])
   await control(v,g,g.jobs[1],'pause')
   original=tally(h,host.c)
   check(D,k+'重启前一项运行一项暂停',state(h,g.jobs[0])==='running'&&state(h,g.jobs[1])==='paused')
 })
 await collaborate(ctx,host,async({h,c,v,k})=>{
   await select(v,g.thread)
   const record=await groupOf(v,g)
   const memo=await commit(v,cmd)
   check(D,k+'重开后已发未知、暂停未发取消，旧许可和待发清空，重读旧命令不派发',
     same(record.items.map(t=>t.phase),['unknown','cancelled'])&&memo.replay&&same(tally(h,c),original)&&
     !grants(ctx)&&!outbox(ctx)&&!record.group.summary)
   proof('restart',{db:ctx.kind,issued:original,phases:record.items.map(t=>t.phase),replay:memo.replay})
 })
}


async function protection(ctx){
 await collaborate(ctx,actors(),async({v,h,c,k,origin})=>{
    const home=h.identity,zero=tally(h,c)
    await draft(v)
    const old=await confirmed(v)
    h.service.groupEnabled=false
    await refuse(C,k+'协作总开关关闭后旧预览无效',()=>commit(v,old),/SCOPE/)
    h.service.groupEnabled=true
    const clock=Date.now,late=mock.method(Date,'now',()=>clock()+125000)
    try{await refuse(C,k+'未确认过期的邀请不能迟到执行',()=>commit(v,old),/STALE/)}
    finally{late.mock.restore()}
    c.state='offline'
    await refuse(C,k+'一项离线阻断整次新授权，不自动改派',()=>commit(v,old),/AUTH/)
    c.state='candidate'
    h.login(randomUUID())
    await refuse(C,k+'切换账号后原分工失效',()=>commit(v,old),/STALE|AUTH/)
    h.login(home)
    const a=v.group.thread.id
    const away=v.state.projects.find(p=>p.name==='便携记录仪')
    await v.act('switch',away.id,away.seq,{})
    const other=await current(origin)
    await fresh(other,'核对')
    await save(other,old.text)
    await refuse(C,k+'异工程同名对话不能承接旧凭证',()=>commit(other,old),/SCOPE|STALE/)
    await other.act('switch',v.p.id,v.p.seq,{})
    await select(v,a)
    check(C,k+'预览攻击均未派发，原文字和引用完整保留',same(zero,tally(h,c))&&
      (await read(v)).thread.ui.refs.length===1&&(await read(v)).thread.ui.draft===old.text)
    c.mode='wrong-id'
    h.auto=true
    const g=await invite(v)
    const [left,right]=await Promise.all(g.jobs.map(q=>ended(h,q)))
    check(C,k+'错号终态不能组成对照，另一份本机证据保留',left.partProof&&!right.partProof&&
      !right.answer&&right.state!=='returned'&&!await summary(v,g))
    c.mode='normal'
    await draft(v)
    const good=await invite(v)
    const [j1,j2]=await awaitAll(h,good)
    const s=await summary(v,good)
    h.login(randomUUID())
    const hidden=await groupOf(v,good)
    check(C,k+'换号隐藏原回答及合并对照，保留另一位自己的记录',
       !hidden.group.summary&&hidden.group.restricted&&!hidden.items[0].attempts[0].context&&hidden.items[1].attempts[0].answer===j2.answer)
    await refuse(C,k+'换号后不能读取原工具或摘录依据',()=>work(v,'dialogRecord',{...aToR(j1),request:j1.request,
      index:0,proof:j1.sources[0].ref.proof}),/SCOPE/)
    await refuse(F,k+'换号后不能使用已核对结果再派解释',()=>plan(v,explain(good)),/STALE/)
    h.login(home)
    check(C,k+'恢复原身份后原组与两条依据仍可查',same(s,await summary(v,good)))
    proof('negative',{db:ctx.kind,rejectedTurn:right.state,original:short(s.key),released:false,hidden:true})
 })
}

await suite('0.8.18','0.8.17','collaboration',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
  await routes(ctx)
  await overlap(ctx)
  await scopes(ctx)
  await localControl(ctx)
  await graph(ctx)
  await billing(ctx)
  await protection(ctx)
  await ui(ctx)
  await interrupted(ctx)
  await saved.restore(ctx,prep,async(a,b,before,after)=>{
    check('0.8.19-G2',ctx.kind+' · 还原后每个协作分支、来源和回执指纹一致',before.sessionKeys.length>100&&
       before.sessionKeys.every(h=>after.sessionKeys.includes(h)))
  })
}})
