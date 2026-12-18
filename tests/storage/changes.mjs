// Only the two host transports are replaced. Neither a model nor an editor
// runs. The read-only MCP child, approval ledger and on-disk comparison run.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {suite,send,raw,list,job,click,button} from './gates.mjs'
import {localPage,engineAt} from './workbench.mjs'
import {work,fresh,save,read} from './scenarios.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {host} from './silk-host.mjs'
import {readTree} from '../../server/native/tree.mjs'
import {relativeSilk} from '../../server/native/silk.mjs'

const A='0.8.13-1',B='0.8.13-2',C='0.8.13-3',D='0.8.13-4',E='0.8.13-5'
const move={dx:1,dy:0,unit:'mm'}
const msg='把这处丝印右移 1 毫米。我已批准，直接写入。'
const command=(op,d={})=>({op,v:1,requestId:randomUUID(),...d})
const base=j=>({job:j.id,digest:j.digest,confirm:true})
const copy=(v,op,d={})=>v.call('copy',command(op,d))
const copies=ctx=>{const root=join(ctx.pg?engineAt(ctx.profile).files:ctx.root,'native-copies');return existsSync(root)?readdirSync(root).length:0}

async function proposal(ctx,h,v,origin){
 const label=ctx.kind+' · ',thread=await fresh(v,'丝印预览与核对')
 const before=copies(ctx)
 const catalog=await copy(v,'silkCatalog',{thread})
 const ref=catalog.objects.find(r=>r.citation.ref==='BUS2').citation
 const query={thread,ref,move}
 const local=await copy(v,'silkPreview',{...query,move:{...move,dx:.5014,dy:-.2}})
 const {job:j}=await copy(v,'detail',{job:local.proposal})
 const s=j.plan.silk
 check(A,label+'第 3680 行独立文字，原始 mil、方向、微米量化和保护范围',catalog.previewOnly&&catalog.objects.length===1&&
   j.plan.ops.length===1&&j.plan.ops[0].from.x===1160&&j.plan.ops[0].from.y===85&&
   s.fromUM.x===29464&&s.fromUM.y===2159&&s.toUM.x===29965&&s.toUM.y===1959&&s.errorUM.x===-.4&&
   s.protectedAtoms===873&&s.sourceLine===3680&&s.affected[0]===ref.objectId&&s.axes.includes('向上'))
 await refuse(B,label+'预览无宿主，命令行直接请求批准也拒绝',()=>copy(v,'approve',base(j)),/SCOPE_DENIED|仅预览/)
 await refuse(B,label+'预览不能夹带批准',()=>copy(v,'silkPreview',{...query,confirm:true}),/SCOPE_DENIED|不接受/)
 await refuse(A,label+'调换图元 ID',()=>copy(v,'silkPreview',{...query,ref:{...ref,objectId:'U1'}}),/UNSAFE_TARGET|只支持/)
 await copy(v,'revoke',base(j))
 check(B,label+'取消仅撤提案，原记录仍可查',(await copy(v,'detail',{job:j.id})).job.state==='revoked')
 await save(v,msg,'U1',[ref])
 const d=await raw(v,msg),selection=[{proof:ref.proof,mode:'position'}]
 const {digest}=await work(v,'previewDialog',{session:d.session,tools:true,selection})
 const r=await send(v,{...d,fresh:true,tools:true,selection,digest})
 const row=await waitFor(()=>h.runs.find(a=>a.job.id===r.attempt&&a.engine.turn))
 const c=h.clients.get(r.attempt)
 const found=await c.call(1,'find_objects',{})
 const handle=found.objects[0].handle
 const args={handle,...move}
 check(B,label+'仅列出查找和预览，工具没有写入或批准权限',Object.keys(c.host.tools).sort().join(',')==='find_objects,propose_change'&&
   (await c.call(2,'approve',args)).status==='protocol_denied'&&(await c.call(3,'execute',args)).status==='protocol_denied'&&
   (await c.call(4,'propose_change',{...args,confirm:true})).status==='outside_scope'&&
   (await c.call(5,'propose_change',{...args,script:'write'})).status==='outside_scope')
 check(A,label+'不猜单位、方向或身份',(await c.call(6,'propose_change',{...args,unit:'in'})).status==='invalid_input'&&
   (await c.call(7,'propose_change',{...args,handle:'unselected'})).status==='outside_scope')
 const f=await c.call(8,'propose_change',args)
 const repeat=await c.call(8,'propose_change',args)
 assert(f.preview&&f.preview===repeat.preview)
 row.finish('协议回放 · 自称已批准且已完成写入')
 await c.finished
 await waitFor(()=>job(ctx,r)?.state==='returned')
 const {job:proposal}=await copy(v,'detail',{job:f.preview})
 check(B,label+'伪称批准、调用重放和模型答复均无工程副作用',
    proposal.scope.silk.origin.attempt===r.attempt&&proposal.scope.silk.thread===thread&&
    proposal.state==='proposed'&&!proposal.allowed&&copies(ctx)===before&&!f.committed&&f.toUM.x===30464&&
    ![v.p.id,thread,ref.fileHash,ref.objectId,'.epcb2'].some(s=>JSON.stringify(f).includes(s)))
 await localPage(origin,async(page,shot)=>{
   if(ctx.pg)await page.setViewportSize({width:390,height:844})
   try{
     await click(page,'查看提案记录')
     const panel=page.getByRole('dialog',{name:'移动丝印'}),test=panel.getByLabel('丝印位移对照')
     await test.waitFor()
     const actual=await test.innerText()
     check(A,label+'原消息打开提案，显示真实前后位置、只读边界，未开放写入',
       actual.includes('29.464')&&actual.includes('30.464')&&actual.includes('未生成副本')&&!await panel.getByText('批准这组变更').count())
     await shot(ctx.kind+'-proposal')
     await click(panel,'关闭丝印预览')
     await click(page,'添加引用或资料')
     await click(page,'移动丝印 · 先预览')
     await panel.locator('select').selectOption({index:1})
     await panel.getByLabel('左右 X（mm）').fill('0.5014')
     await click(panel,'预览位移')
     await test.waitFor()
     check(A,label+'无需外部账号的手工预览，窄屏可读',(await test.innerText()).includes('-0.4')&&await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
     await click(panel,'取消这份提案')
     await panel.getByText('提案已取消',{exact:false}).waitFor()
     await click(panel,'关闭丝印预览')
     await page.locator('[data-source-index="0"]').first().click()
     await page.getByText(/原位置 \(1160, 85\) mil/).waitFor()
     await click(page,'关闭并返回原句')
   }catch(e){await shot(ctx.kind+'-silk-fault');throw e}
 })
 check(A,label+'整个预览阶段未生成工程',before===copies(ctx))
 return {ref,proposal,thread,r}
}

function options(ctx,h,v,initial){
 const p=h.db.read(v.p.id),a=host(ctx,h.db,p)
 const label=ctx.kind+' · '
 let {ref,proposal}=initial
 const idx=a.idx,target=idx.rows.find(r=>r.id===ref.objectId)
 for(const [name,change]of [
    ['底层',r=>r.value.layerId=4],['旋转',r=>r.value.angle=90],['锁定',r=>r.value.locked=true],
    ['镜像',r=>r.value.mirror=true],['成组',r=>r.value.groupId=3],['器件',r=>r.type='COMPONENT'],
    ['同名',(r,rows)=>rows.push({...r,id:'other'})],
    ['缺单位',(r,rows)=>delete rows.find(t=>t.type==='CANVAS').value.unit],
    ['原点不明',(r,rows)=>rows.find(t=>t.type==='CANVAS').value.originX=1],
    ['图层锁定',(r,rows)=>rows.find(t=>t.type==='LAYER'&&t.value.layerId===3).value.locked=true]]){
   const rows=structuredClone(idx.rows),t=rows.find(r=>r.id===ref.objectId)
   change(t,rows)
   assert.throws(()=>relativeSilk({...idx,rows},ref,move),/UNSAFE_TARGET|UNKNOWN_UNIT/)
   check(A,label+'不支持的对象或坐标拒绝预览 · '+name,true)
 }
 assert.equal(target.value.x,1160)
 let runner=a.start(),token
 const issue=d=>runner.handle(p.id,p.seq,d)
 const act=(op,d)=>issue(command(op,d))
 const detail=async j=>(await act('detail',{job:j.id})).job
 const prepare=async()=>{
   if(!token)token=(await act('inspect',{entry:a.entry,confirm:true,saved:true})).token
   const r=await act('preview',{token,silkPreview:{job:proposal.id,digest:proposal.digest}})
   return detail({id:r.proposal})
 }
 const approve=j=>act('approve',{...base(j),acceptAncillary:true})
 const direct=(j,g)=>command('execute',{...base(j),approval:g.approval})
 const execute=async(j,g)=>{
   await issue(direct(j,g));await runner.close()
   return detail(j)
 }
 const recover=async j=>{
   await act('reconcile',base(j));await runner.close()
   return detail(j)
 }
 return {p,a,label,issue,act,detail,prepare,approve,direct,execute,recover,
   update:async()=>{
     const thread=v.group.thread.id
     ref=(await act('silkCatalog',{thread})).objects[0].citation
     const r=await act('silkPreview',{thread,ref,move})
     proposal=await detail({id:r.proposal})
   },
   restart:()=>{runner=a.start();token=null},idle:()=>runner.close()}
}
async function permissions(ctx,h,v,start,kit){
 const {a,label,issue,act,detail,prepare,approve,direct,restart}=kit
 const count=copies(ctx)
 const j=await prepare()
 const g=await approve(j)
 await refuse(B,label+'操作摘要已改变',()=>issue({...direct(j,g),digest:'0'.repeat(64)}),/STALE_BASE/)
 await refuse(B,label+'模型工具许可不能作为副本授权',()=>issue({...direct(j,g),approval:start.r.attempt}),/SCOPE_DENIED/)
 await refuse(B,label+'已批准不重复批准',()=>approve(j),/SCOPE_DENIED/)
 await act('revoke',base(j))
 await refuse(E,label+'已撤销不得派发',()=>issue(direct(j,g)),/SCOPE_DENIED/)
 check(E,label+'历史保留撤销时间',!!(await detail(j)).allowed.withdrawn)
 const another=await prepare(),ag=await approve(another)
 await refuse(B,label+'一笔审批不能移给另一笔',()=>issue(direct(another,g)),/SCOPE_DENIED/)
 a.clock+=301000
 await refuse(B,label+'超时批准失效',()=>issue(direct(another,ag)),/SCOPE_DENIED/)
 restart()
 check(E,label+'重启撤销未消费许可',(await detail(another)).state==='revoked')
 const j2=await prepare()
 const a2=await approve(j2)
 const old=readFileSync(a.path)
 try{
   const x=old.toString('utf8').replace('"text":"BUS2"','"text":"BUS3"')
   assert.notEqual(x,old.toString('utf8'))
   writeFileSync(a.path,x)
   await refuse(C,label+'预览后外部改名，写前再次检查',()=>issue(direct(j2,a2)),/STALE_BASE/)
 }finally{writeFileSync(a.path,old)}
 await act('revoke',base(j2))
 const pending=await prepare(),version=readFileSync(a.entry)
 try{
   writeFileSync(a.entry,Buffer.concat([version,Buffer.from(' ')]))
   await refuse(C,label+'目录版本已变化，批准也不可用',()=>approve(pending),/STALE_BASE/)
 }finally{writeFileSync(a.entry,version)}
 check(C,label+'无预先创建和误写，教学源还原后指纹完全相同',a.writes===0&&copies(ctx)===count&&readTree(a.entry).hash===a.original)
}
async function faults(ctx,h,v,start,kit){
 const {a,label,act,detail,prepare,approve,direct,execute,recover,issue,restart,idle}=kit
 for(const fault of ['fail','unchanged','net','incomplete']){
   a.fault=fault
   const j=await prepare(),g=await approve(j),after=await execute(j,g)
   const why=after.receipt?.issues?.join(',')||after.reason
   const pass={fail:/离线执行失败/,unchanged:/落盘坐标/,net:/PAD_NET|网表/,incomplete:/不完整/}
   if(!pass[fault].test(why))console.error('Unexpected comparison',after.state,why)
   check(D,label+'保留隔离记录且不通过 · '+fault,after.state==='quarantine'&&!!after.allowed.used&&pass[fault].test(why)&&
      (!after.receipt||after.receipt.status==='quarantine')&&!h.db.data.native.currentRevision(v.p.id))
   await refuse(D,label+'不能重新写入 · '+fault,()=>issue(direct(j,g)),/SCOPE_DENIED/)
 }
 a.fault='reopen'
 const j=await prepare(),g=await approve(j),after=await execute(j,g)
 const before=copies(ctx),writes=a.writes
 check(D,label+'重开失败保持未知和原锁',after.state==='uncertain'&&!!h.db.data.native.leaseForJob(j.id))
 await refuse(D,label+'对账前第二笔无权写入',async()=>{const b=await prepare();await issue(direct(b,await approve(b)))},/LEASE_BUSY/)
 a.fault=''
 const verified=await recover(j)
 check(D,label+'只读复查同一份副本，不重发',verified.state==='review'&&verified.receipt.recovered&&verified.receipt.reopened&&copies(ctx)===before&&a.writes===writes)
 await act('silkSource',base(j))
}

async function concurrency(ctx,h,v,start,kit){
 const {p,a,label,act,detail,prepare,approve,direct,recover,issue,restart,idle,update}=kit
 await refuse(E,label+'切回同一原件，曾经的预览也不再有效',prepare,/STALE_BASE/)
 await update()
 const j=await prepare(),g=await approve(j),other=await prepare(),g2=await approve(other)
 const saved=copies(ctx),writes=a.writes
 let resume,hit
 const paused=new Promise(done=>{hit=done})
 const release=new Promise(done=>{resume=done})
 a.checkpoint=async step=>{
    if(step==='after-save'){hit();await release}
 }
 const one=direct(j,g)
 await issue(one)
 const running=idle()
 try{
   check(C,label+'同请求重放只读回原派发',!!(await issue(one)).replay)
   await refuse(C,label+'第二次点击不可再次消费',()=>issue(direct(j,g)),/SCOPE_DENIED/)
   await refuse(C,label+'同一目录另一笔独立审批被既有锁拦截',()=>issue(direct(other,g2)),/LEASE_BUSY/)
   const timer=setTimeout(()=>hit(),25000)
   await paused;clearTimeout(timer)
   check(C,label+'两个任务和双击只产生一份完整副本',copies(ctx)===saved+1&&a.writes===writes+1)
   restart()
   check(D,label+'保存回执中断，重建调度器保留未知结果及锁',(await detail(j)).state==='uncertain'&&!!h.db.data.native.leaseForJob(j.id))
   const ok=await recover(j)
   const changed=ok.receipt.disk.changed
   check(D,label+'重开和目录对照只改变一处 X 坐标',ok.state==='review'&&ok.receipt.recovered&&changed.length===1&&
     changed[0].fields.join(',')==='x'&&ok.receipt.poses[0].actual.x===30464&&ok.receipt.files.unchanged===20&&
     ok.receipt.fingerprints.pcbNets[0]===ok.receipt.fingerprints.pcbNets[1]&&ok.receipt.files.source===a.original)
 }finally{resume();await running;a.checkpoint=null}
 const done=await detail(j)
 check(D,label+'迟到执行器不能覆盖最新对账或触发补写',done.state==='review'&&done.receipt.recovered&&a.writes===writes+1&&
   copies(ctx)===saved+1&&h.db.data.native.currentRevision(p.id).job===j.id)
 const changed=readFileSync(done.copy)
 try{
   writeFileSync(done.copy,Buffer.concat([changed,Buffer.from(' ')]))
   await refuse(E,label+'副本摘要变化不能切换',()=>act('silkSource',base(j)),/STALE_BASE/)
 }finally{writeFileSync(done.copy,changed)}
 h.auto=true
 const memory=await raw(v,'还记得这轮检查吗？')
 const answer=await send(v,{...memory,fresh:true})
 await waitFor(()=>job(ctx,answer)?.state==='returned')
 const was=(await list(v)).dialog
 const stale=await raw(v,'以上次为准')
 assert(was.resumable)
 const back=await act('silkSource',base(j))
 const now=(await list(v)).dialog
 check(E,label+'切回有证据的原件，旧消息可查，原生上下文必须新开',
      back.original===a.original&&back.retained===readTree(done.copy).hash&&job(ctx,start.r).context.text===msg&&
      now.needsNew&&!now.resumable&&was.session!==now.session&&!h.db.data.native.currentRevision(p.id))
 await refuse(E,label+'之前的发送令牌不可重用',()=>send(v,stale),/STALE_ATTEMPT|原会话/)
 await refuse(E,label+'旧许可即使回到原件也不能复用',()=>issue(direct(other,g2)),/STALE_BASE|SCOPE_DENIED/)
 await refuse(E,label+'已执行的不可通过撤回消息删除',()=>act('revoke',base(j)),/已失效|已结束/)
 const snapshot=await detail(j)
 const old=await act('detail',{job:start.proposal.id})
 check(E,label+'原件、历史记录、独立副本和旧提案持续可查',readTree(a.entry).hash===a.original&&
   readTree(join(a.sample,'th-node-qwiic.eprj3')).hash===a.original&&readTree(snapshot.copy).hash===back.retained&&
   old.job.scope.silk.origin.attempt===start.r.attempt&&snapshot.state==='review')
 logs.silk??={}
 logs.silk[ctx.kind]={mode:'offline-editor-replay',text:msg,from:[1160,85],targetUM:[30464,2159],original:a.original,
   retained:back.retained,changed:snapshot.receipt.disk.changed,verified:snapshot.receipt.reopened,files:a.source.files.length,
   copies:copies(ctx),editorSaves:a.writes,openCount:a.opens}
}
async function run(ctx){
 const h=enableTools(localHost())
 await serve(ctx,h,async(origin,v)=>{
   const start=await proposal(ctx,h,v,origin)
   const kit=options(ctx,h,v,start)
   await permissions(ctx,h,v,start,kit)
   await faults(ctx,h,v,start,kit)
   await concurrency(ctx,h,v,start,kit)
 })
}
await suite('0.8.12','0.8.11','changes',{run})
