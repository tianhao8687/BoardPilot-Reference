// Real command routes, drafts, UI, signed upgrades and databases. The only
// recipients here are offline protocol peers under temporary profiles.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mock} from 'node:test'
import {check,refuse,logs,folder,running,version,api} from '../updates/helpers.mjs'
import {work,ask,fresh,save,read,records} from './scenarios.mjs'
import {suite,job,raw,send,button,click,grants,outbox,base,list,select} from './gates.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {localPage,current,transition,engineAt} from './workbench.mjs'
import {quotePointer,pinAddress,pinMatches,pinPointer,suggestion} from '../../core/object-key.mjs'
import {importSource} from '../../server/project.mjs'
import {inventory,assertPreserved} from '../../server/updates/safety.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {policy} from '../../server/agents/connection.mjs'
import {binding} from '../../server/updates/library.mjs'

const A='15-02',B='15-03',C='15-04',D='15-05',E='15-06',F='15-07'
const question='做 480 块板，C8 还差几颗？'
const rootOf=(v,pointer)=>({project:v.p.id,board:v.p.board,doc:v.p.g?.doc??null,revision:v.p.rev,
  variant:v.p.variant,thread:v.group.thread.id,stamp:v.group.stamp,...pointer})
const examine=(v,pointer,pick=false)=>v.call('inspectReference',{...rootOf(v,pointer),...pick?{pick:true}:{}})
const choose=async(v,pointer)=>(await examine(v,pointer,true)).citation
const view=page=>page.getByLabel('对话草稿')
const textOf=async page=>page.locator('.dPop').innerText()
const input=async(page,word)=>{
 await page.keyboard.press('Control+k')
 const field=page.getByLabel('搜索内容')
 await field.fill(word)
 await page.locator('[data-highlighted="true"]').waitFor()
 await field.press('Enter')
 await field.waitFor({state:'hidden'})
}
const copy=(v,op,fields)=>v.call('copy',{op,v:1,requestId:randomUUID(),...fields})
async function before(v,ctx){
 const thread=await fresh(v,'上一版只读提案')
 const draft='请核对这个位移，暂时不要写入。'
 await save(v,draft)
 const {objects}=await copy(v,'silkCatalog',{thread})
 const ref=objects.find(o=>o.citation.ref==='BUS2').citation
 const {proposal}=await copy(v,'silkPreview',{thread,ref,move:{dx:1,dy:0,unit:'mm'}})
 const {job}=await copy(v,'detail',{job:proposal})
 check(F,ctx.kind+' · 上版保留 BUS2 只读预览和独立草稿',job.scope.previewOnly&&job.state==='proposed')
 return {thread,draft,proposal,digest:job.digest,tree:job.tree.hash}
}
async function previewRecord(v,s,label){
 const original=v.group.thread.id
 await select(v,s.thread)
 const {job}=await copy(v,'detail',{job:s.proposal})
 check(F,label+' · 引用同一份丝印，草稿和树摘要不变，旧预览无写入权',job.state==='revoked'&&job.digest===s.digest&&
   job.tree.hash===s.tree&&job.scope.previewOnly&&!job.grant&&!job.copy&&v.group.thread.ui.draft===s.draft)
 await refuse(F,label+' · 没有沿用旧版授权',()=>copy(v,'approve',{job:s.proposal,digest:s.digest,confirm:true}),/仅预览|SCOPE_DENIED|许可/)
 await select(v,original)
}
async function restore(ctx,{earlier:s,g}){
 const {kind,pg}=ctx,profile=join(folder,'first-restored-'+kind),root=join(profile,'data-v06')
 let backup,attempts
 await ctx.latest(async(origin,v)=>{
   attempts=ctx.rows('bp_attempts').length
   await previewRecord(v,s,kind+' · 重开')
   backup=(await transition(origin,'backup')).plan.backup
 })
 const b=inventory(join(backup,'v06'))
 await restoreExport(backup,root)
 const after=inventory(root)
 assertPreserved(b,after)
 await running({profile},async origin=>{
   const dbname='first_restored'
   const v=pg?await transition(origin,'postgres',pg.create(dbname)):await current(origin)
   await previewRecord(v,s,kind+' · 恢复')
   await select(v,g.thread)
   const rows=records(root,pg,dbname,'bp_attempts')
   const t=v.group.thread,price=v.group.turns.find(x=>x.id===g.turn)?.reply.purchase.rows[0]
   const pin=await examine(v,{...g.ref.pointer,expected:g.ref.proof})
   const q=await examine(v,{kind:'price',turn:g.turn,key:price.ref,record:price.rows[0].line,hash:price.file,part:price.rows[0].part,lot:price.lot})
   const state={kind,pg,root,dbname}
   check(F,kind+' · 还原到隔离新库，旧消息、引脚与原行不变。无自动补发',v.state.runtime.version===version&&
     v.state.storage.kind===kind&&binding(profile).path!==binding(ctx.profile).path&&
     (!pg||engineAt(profile).target.database===dbname)&&t.ui.refs[0].proof===g.ref.proof&&pin.citation.number==='43'&&
     pin.line===5&&q.line===2&&q.gap===160&&t.ui.draft===g.draft&&rows.length===attempts&&!grants(state)&&!outbox(state))
   ;(logs.restored??=[]).push({kind,before:b.key,restored:after.key,attempts,grant:grants(state),queued:outbox(state),draft:jsonHash(t.ui.draft),tree:s.tree})
 })
}
async function preferences(ctx,label){
 const h=localHost()
 h.preference=true
 const draft='保留草稿 · '+label
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'连接与取消')
   await save(v,draft,'')
   await localPage(origin,async(page,shot)=>{
     page.setDefaultTimeout(7000)
     const menu=async()=>{await page.locator('.bpMode').click();await click(page,'Codex 对话 · 预览')}
     try{
       await menu()
       assert.match(await textOf(page),/启用只检查账号/)
       await click(page,'取消')
       assert(!(await list(v)).dialog.enabled)
       await menu()
       await shot(label+'-before-enable')
       await click(page,'启用 Codex 对话')
       await button(page,'选择 Codex · 仅发正文').waitFor()
       const state=(await list(v)).dialog
       check(B,label+' · 应用内开启文字与安全接续，不要求专用登录，不发消息',
         state.ready&&state.capabilities.resume&&!state.tools&&h.runs.length===0&&!h.calls.length&&await view(page).inputValue()===draft)
       await shot(label+'-enabled')
       await click(page,'取消')
       ;(logs.recording??=[]).push({label,video:(await page.video().path()).split(/[\\/]/).at(-1)})
     }catch(e){await shot(label+'-failure');throw e}
   },{record:true,viewport:{width:1280,height:720}})
 })
 await serve(ctx,h,async(origin,v)=>{
   check(B,label+' · 重启后偏好持久、原稿未丢，授权为零',(await list(v)).dialog.ready&&(await read(v)).thread.ui.draft===draft&&!h.runs.length)
   for(const env of [{BOARDPILOT_CODEX_CHAT:'off'},{BOARDPILOT_CODEX:'off'},{BOARDPILOT_OFFLINE:'1'}])
     assert.equal(policy(h.db,env).enabled,false)
   h.banned=true
   await localPage(origin,async(page,shot)=>{
     await page.locator('.bpMode').click()
     await click(page,'Codex 对话 · 预览')
     assert.match(await textOf(page),/策略禁止/)
     await shot(label+'-policy')
     check(B,label+' · 禁令优先，不能在界面绕过，退出后仍有原稿',!await button(page,'启用 Codex 对话').count()&&await view(page).inputValue()===draft)
   })
   await refuse(B,label+' · 服务端也拒绝固定禁令',()=>work(v,'connectCodex',{enable:true,consent:true}),/SCOPE_DENIED/)
   h.banned=false
   await work(v,'connectCodex',{enable:false,consent:true})
   assert(!(await list(v)).dialog.enabled&&!h.runs.length)
 })
}
async function blank(){
 const profile=join(folder,'first-empty')
 await running({profile},async origin=>{
   const call=await api(origin)
   assert((await call('launch')).welcome)
   await call('firstProject',null,0,{op:'question',draft:'刚打开'})
 })
 await preferences({profile,root:join(profile,'data-v06')},'initial')
}

async function diagnosis(ctx){
 const h=enableTools(localHost())
 const k=ctx.kind+' · 回放 · '
 h.manualProbe=true
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'独立检查范围')
   const ref=await choose(v,quotePointer(v.p,v.p.parts[0]))
   await save(v,question,'U1',[ref])
   const command=await raw(v,question)
   const selection=[{proof:ref.proof,mode:'both'}]
   const preview=()=>work(v,'previewDialog',{tools:true,session:command.session,selection})
   const blocked=[['auth',{login:false,ref:null}],['mismatch',{ref:randomUUID()}],['expired',{at:Date.now()-301000}],
     ['model',{model:'different'}],['unsafe',{isolated:false}],['unsafe',{inventory:[]}]]
   for(const [status,sample]of blocked){
     h.measurement=sample
     await work(v,'probeTools')
     const d=(await list(v)).dialog
     check(A,k+'普通对话可用，专用检测 '+status+'，不开放查板',d.allowed&&d.enabled&&d.ordinary&&d.ready&&!d.tools&&d.toolState===status)
     await refuse(A,k+'拒绝无效预览 '+status,preview,/SCOPE_DENIED/)
     if(!ctx.pg&&['auth','mismatch','expired'].includes(status))await localPage(origin,async(page,shot)=>{
       await page.locator('.bpMode').click();await click(page,'Codex 对话 · 预览')
       assert((await textOf(page)).includes(d.queryReason))
       await shot('connection-'+status)
       ;(logs.recording??=[]).push({label:status,video:(await page.video().path()).split(/[\\/]/).at(-1)})
     },{record:true})
   }
   h.measurement={}
   await work(v,'probeTools')
   const first=await preview()
   assert((await list(v)).dialog.tools)
   h.dedicated=randomUUID()
   await refuse(A,k+'检测和发送之间换号，未签发新许可',()=>send(v,{...command,selection,digest:first.digest,tools:true,fresh:true}),/SCOPE|AUTH/)
   check(A,k+'无会话启动和资料传输，换号保留原稿',!h.runs.length&&!h.calls.length&&!(await list(v)).dialog.tools&&
     (await read(v)).thread.ui.draft===question&&!grants(ctx)&&!outbox(ctx))
   h.dedicated=null
   await work(v,'probeTools')
   const valid=await preview()
   assert.equal(valid.tools.length,3)
   const r=await send(v,{...command,selection,digest:valid.digest,tools:true,fresh:true,requestId:randomUUID()})
   const round=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
   const peer=h.clients.get(r.attempt)
   assert.deepEqual(round.input,[{type:'text',text:question}])
   const found=await peer.call(1,'find_objects',{query:'C8'})
   const {handle}=found.objects[0]
   const result=await peer.call(2,'estimate_material',{handle,boardCount:480})
   check(A,k+'初始正文无答案。受控接收端主动读取了精确报价并试算',result.shortagePieces===280&&result.stockPieces===200&&result.perBoard===1&&
     result.line===2&&job(ctx,r).tools.calls.length===2)
   h.liveIdentity=randomUUID()
   round.finish('换号后迟到答复')
   await waitFor(()=>job(ctx,r).state==='unknown')
   check(A,k+'换号后拒绝接纳迟到结论，也没有补发',!job(ctx,r).answer&&h.runs.length===1&&!grants(ctx))
   await peer.finished
   ;(logs.diagnosis??=[]).push({db:ctx.kind,blocked:blocked.map(r=>r[0]),beforeGrantSends:0,commands:h.calls.map(t=>t.method),replay:h.runs.length,real:0})
 })
}
async function accuracy(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'主动引用')
   const snapshot=()=>jsonHash(h.db.read(v.p.id)),initial=snapshot()
   const before=[ctx.rows('bp_requests').length,ctx.rows('bp_attempts').length]
   const addresses=['U1.43','U1 43','U1 第43脚'].map(x=>pinAddress(x))
   for(const a of addresses)assert.deepEqual(a,{ref:'U1',pin:'43'})
   const p=v.p
   const found=pinMatches(p,addresses[0])
   assert.equal(found.length,1)
   const ambiguous={...p,pcb:[...p.pcb,{...found[0],ref:'U2',name:'OTHER'}]}
   check(C,k+'只匹配已知焊盘，多个第 43 脚均保留',pinMatches(ambiguous,pinAddress('第43脚')).some(t=>t.ref==='U2')&&
     pinMatches(ambiguous,addresses[0]).length===1)
   const pins=pinPointer(p,found[0]),quote=quotePointer(p,p.parts[0])
   assert.deepEqual(suggestion(p,'U1.43 和固件一致吗？').pointer,pins)
   assert.deepEqual(suggestion(p,question).pointer,quote)
   assert(!suggestion(p,'这块板上电前，要向原设计者确认哪三件事？')&&!suggestion(p,'C8、C9 库存'))
   for(const pointer of [pins,quote]){
     const shown=await examine(v,pointer)
     assert(!shown.citation&&shown.pick)
     const ref=await choose(v,pointer)
     const saved=await v.call('thread',{op:'cite',thread:v.group.thread.id,ref})
     const exact=ref.type==='pin'?ref.message.selected==='current'&&ref.number==='43'&&ref.line===5&&ref.net==='SDA1'&&
        ref.lineHash&&ref.pad&&shown.code.length===1:ref.selected==='current'&&ref.line===2&&ref.lineHash
     check(C,k+ref.type+' · 先只读，主动引用才有证据，无伪造消息',exact&&ref.proof===saved.proof&&ref.thread===v.group.thread.id&&
       !ref.pointer.turn&&!ref.pointer.attempt&&!(await read(v)).turns.length&&!(await read(v)).thread.ui.refs.length)
     await refuse(C,k+'篡改来源拒绝',()=>v.call('thread',{op:'cite',thread:v.group.thread.id,ref:{...ref,line:47}}),/STALE|SCOPE/)
     await refuse(C,k+'不能混入虚构历史',()=>examine(v,{...pointer,turn:randomUUID()},true),/STALE|SCOPE/)
     const get=h.db.read
     const changed=mock.method(h.db,'read',function(key){return {...get.call(this,key),rev:'later'}})
     try{await refuse(C,k+'换版后原选区拒绝',()=>examine(v,{...ref.pointer,expected:ref.proof}),/STALE/)}
     finally{changed.mock.restore()}
     ;(logs.objects??=[]).push({type:ref.type,proof:ref.proof,line:ref.line,source:ref.fileHash,board:ref.board,revision:ref.revision,stamp:ref.pointer.stamp,origin:'current'})
   }
   const trial=await examine(v,quote)
   const cmd={thread:v.group.thread.id,origin:trial.trial.origin,proof:trial.trial.proof,quantity:'480'}
   const peek=await v.call('thread',{op:'previewEstimate',...cmd})
   check(C,k+'空会话从报价原件开始试算，没有历史也不要求原缺口',peek.offer.lot===480&&peek.offer.rows[0].gap===280&&!(await read(v)).turns.length)
   await v.call('thread',{op:'adoptEstimate',...cmd,token:peek.token,confirm:true})
   const next=await ask(v,'再加 120 块呢')
   check(C,k+'明确采用后从 480 继续，工程不动',next.reply.calculation.quantity===600&&next.reply.calculation.prior.quantity===480&&snapshot()===initial)
   for(const text of ['上电前，要向原设计者确认哪三件事？','这块板上电前，要向原设计者确认哪三件事？',question,'做 480 块板，C8 还缺多少颗？','U1.43 和固件一致吗？','别加 120 块','如果加量 120 块呢']){
     await fresh(v,'独立首问')
     const t=await ask(v,text,'C1')
     const a=t.reply,calc=a.calculation
     const ok=text.includes('上电')?a.unanswered&&!a.needQuote&&!a.purchase&&!a.components.length:
       text.includes('480')?calc?.quantity===480&&calc.gap===280&&calc.line===2&&calc.stock===200&&a.purchase.rows[0].use===1:
       text.includes('U1')?a.trace?.length===1&&a.trace[0].name==='SDA1'&&a.trace[0].line===5&&!a.purchase:
       !t.adoption&&!a.purchase&&!calc&&!!a.estimateIssue
     check(D,k+text+' · 不写工程、无自动任务',ok&&snapshot()===initial&&!h.runs.length)
     ;(logs.firstQuestions??=[]).push({text,db:ctx.kind,trial:a.lots,answer:calc?.gap,stock:calc?.stock,line:calc?.line,scope:a.trace?.map(r=>r.name),issue:a.estimateIssue?.message,original:initial,after:snapshot()})
   }
   await fresh(v,'采用与试填')
   const first=await ask(v,base)
   const args={thread:v.group.thread.id,origin:{kind:'turn',id:first.id},quantity:'480',proof:first.reply.calculation.proof}
   const trial480=await v.call('thread',{op:'previewEstimate',...args})
   const more=await ask(v,'再加 120 块呢')
   check(D,k+'试填 480 后再加 120 仍从 360 起算',trial480.base.quantity===360&&more.reply.calculation.quantity===480&&more.reply.calculation.prior.quantity===360)
   await v.call('thread',{op:'adoptEstimate',...args,token:trial480.token,confirm:true})
   const after=await ask(v,'再加 120 块呢')
   check(D,k+'采用 480 后再加 120 从 480 起算',after.reply.calculation.prior.quantity===480&&after.reply.calculation.quantity===600&&snapshot()===initial)
   assert.deepEqual([ctx.rows('bp_requests').length,ctx.rows('bp_attempts').length],before)
 })
}

async function variants(ctx){
 const h=localHost(),k=ctx.kind+' · '
 await serve(ctx,h,async(origin,v)=>{
   const original=h.db.read(v.p.id),before=jsonHash(original)
   const prove=(n,qty,stock)=>Math.max(0,n*qty-stock)
   for(const [ref,n,qty,stock,mode] of [
     ['C8',480,1,6,'ok'],['C8',480,1,500,'ok'],['R37',272,3,513,'ok'],['C29',102,2,490,'ok'],
     ['R32',950,1,2,'no-date'],['R33',100,1,4,'expired'],['R34',90,1,4,'dnp'],
     ['R2',116,3,410,'missing-qty'],['R22',142,1,19,'missing-stock'],['C42',128,2,181,'missing-assembly']]){
     const p=structuredClone(original)
     p.board='offline-'+ref
     p.rev='T-'+mode
     p.exampleSource=null;p.kit=null
     const csv='ref,part,package,nominal,qty,fitted,stock,unit_fen,source,status,valid_until\n'+
       [ref,'LAB1','0402','1uF',qty,mode==='dnp'?'no':'yes',stock,4,'匿名教学快照','catalog',
         mode==='no-date'?'':mode==='expired'?'2000-01-01':'2099-12-31'].join(',')+'\n'
     importSource(h.db,p,'parts','classroom.csv',Buffer.from(csv))
     if(mode==='missing-qty')p.parts[0].qty=null
     if(mode==='missing-stock')p.parts[0].stock=null
     const input=ref+' 还差几颗？做 '+n+(mode==='missing-assembly'?' 套':' 块板')
     const get=h.db.read
     const patch=mock.method(h.db,'read',function(id){return id===p.id?structuredClone(p):get.call(this,id)})
     try{
       await fresh(v,'新条件')
       const t=await ask(v,input)
       const message=t.reply.estimateIssue?.message||t.reply.error||''
       const labels={'no-date':/日期/,'missing-qty':/用量/,'missing-stock':/库存/,'missing-assembly':/装配/,'expired':/过期/,'dnp':/未装配/}
       const expected=mode==='ok'?prove(n,qty,stock):null
       check(D,k+ref+' · '+mode+' · '+(expected??message),mode==='ok'?t.reply.calculation?.gap===expected&&
         t.reply.calculation.quantity===n&&t.reply.calculation.ref===ref:!t.reply.calculation&&labels[mode].test(message))
       if(mode==='ok'){
         await fresh(v,'同条件换问法')
         const q=await ask(v,input.replace('还差几颗','够不够'))
         check('22-08',k+ref+' · '+n+' 块 · 库存 '+stock+' · 两种问法都得到缺口 '+expected,
           !q.adoption&&q.reply.calculation?.gap===expected&&q.reply.calculation.ref===ref&&q.reply.calculation.quantity===n)
       }
       if(['no-date','expired','dnp','missing-qty','missing-stock'].includes(mode)){
         p.assembly={boards:1,source:'教学定义'}
         for(const phrase of [ref+' 库存','查 '+ref,ref+' 还差几颗？']){
           await fresh(v,'缺少可靠基准')
           const q=await ask(v,phrase)
           check(D,k+phrase+' · 无可信库存或用量时不借工程默认数给缺口',
             !q.reply.purchase?.total&&!q.reply.calculation&&labels[mode].test(q.reply.estimateIssue?.message||q.reply.error))
         }
       }
       ;(logs.variants??=[]).push({kind:ctx.kind,board:p.board,mode,input,qty:p.parts[0].qty,stock:p.parts[0].stock,expected,
         actual:t.reply.calculation?.gap??null,message,noWrite:!t.adoption})
     }finally{patch.mock.restore()}
   }
   await fresh(v,'缺少信息')
   for(const input of ['做 420 块板还差几颗？','C8 做 480 还缺多少颗？','按 90 块板查 R999 缺料']){
     const t=await ask(v,input)
     check(D,k+input+' · 不代选位号与单位',!t.reply.calculation&&!t.reply.purchase?.total&&!!(t.reply.estimateIssue||t.reply.error))
   }
   assert(jsonHash(h.db.read(v.p.id))===before&&!h.runs.length)
 })
}
const visible=async item=>item.evaluate(el=>{
 const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
 return r.width>0&&r.height>0&&x>=0&&x<=innerWidth&&y>=0&&y<=innerHeight&&el.contains(document.elementFromPoint(x,y))
})
const safeWidth=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
 [...document.querySelectorAll('.ixOpen,.ixTrial,.dBar,.bpQuestionHint,.dComposer')].every(r=>!r.clientWidth||r.scrollWidth<=r.clientWidth+1))
async function touchpaths(ctx){
 const h=enableTools(localHost())
 await serve(ctx,h,async(origin,v)=>{
  for(const [width,height]of ctx.pg?[[390,844]]:[[1280,720],[1440,900]]){
   const k=ctx.kind+'-'+width,screen={width,height}
   await fresh(v,'三个入口')
   const t=await ask(v,question)
   const thread=v.group.thread.id
   const draft='继续追问，保留原句'
   await save(v,draft)
   const size=h.runs.length
   await localPage(origin,async(page,shot)=>{
     const area=page.locator('.ixOpen'),box=view(page)
     page.setDefaultTimeout(7500)
     const position=()=>box.evaluate(el=>{el.focus();el.setSelectionRange(2,5)})
     const focused=()=>page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
     try{
       const link=button(page.locator('[data-turn="'+t.id+'"]'),'280')
       await link.waitFor()
       for(const mode of ['mouse','keyboard','touch']){
         await position()
         if(mode==='keyboard')await link.press('Enter')
         else if(mode==='touch')await link.tap()
         else await link.click()
         await area.locator('.ixLine[data-line="2"]').waitFor()
         const back=button(area,'关闭并返回原句')
         assert(await visible(back)&&await safeWidth(page))
         await shot(k+'-'+mode+'-price')
         if(mode==='keyboard')await page.keyboard.press('Escape')
         else if(mode==='touch')await back.tap()
         else await back.click()
         await area.waitFor({state:'hidden'})
         if(mode!=='keyboard')await focused()
         else await page.waitForFunction(()=>document.activeElement?.classList.contains('ixLink')||document.activeElement?.tagName==='TEXTAREA')
         const [from,to,active]=await box.evaluate(e=>[e.selectionStart,e.selectionEnd,document.activeElement.tagName])
         check(E,k+' · '+mode+' 一步开、一步关，保留正文、光标与键盘焦点',from===2&&to===5&&await box.inputValue()===draft&&await safeWidth(page))
         ;(logs.focus??=[]).push({width,height,mode,open:1,close:1,from,to,active})
       }
       await position()
       await box.dispatchEvent('compositionstart',{data:'查'})
       await box.press('Enter')
       await box.dispatchEvent('compositionend',{data:'查'})
       assert((await read(v)).turns.length===1&&h.runs.length===size)
       for(const word of ['U1.43','U1 43','U1 第43脚','查 C8','C8 库存']){
         await position()
         await input(page,word)
         const pad=word.startsWith('U1'),line=pad?5:2
         if(pad)await area.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
         await area.locator('.ixLine[data-line="'+line+'"]').waitFor()
         const add=button(area,'用这个提问')
         assert(await visible(add)&&await safeWidth(page))
         const before=await read(v)
         assert(before.thread.ui.refs.length===0&&before.turns.length===1&&h.runs.length===size)
         if(word==='U1.43')await shot(k+'-pin')
         await add.click()
         await area.waitFor({state:'hidden'})
         await focused()
         check(E,k+' · '+word+' 引用后选区重新可用',await visible(box)&&await box.evaluate(e=>e.selectionStart===2&&e.selectionEnd===5))
         const ref=await waitFor(async()=>(await read(v)).thread.ui.refs[0])
         check(C,k+' · '+word+' 点击一次才引用，保留当前原行、原稿及范围',ref.thread===thread&&ref.line===line&&
           (pad?ref.number==='43'&&ref.message.selected==='current':ref.ref==='C8'&&ref.selected==='current')&&
           h.runs.length===size&&await box.inputValue()===draft&&(await read(v)).turns.length===1)
         await click(page,'移除引用 '+ref.label)
         await waitFor(async()=>!(await read(v)).thread.ui.refs.length)
       }
       await page.context().setOffline(true)
       await box.fill('断线时仍可写')
       await box.blur()
       await page.getByText(/未保存|保存在本机|本地草稿|保存失败|未连接到|无法连接|已在本机/).first().waitFor({timeout:3500}).catch(()=>{})
       assert.equal(await box.inputValue(),'断线时仍可写')
       await page.context().setOffline(false)
       await box.fill(question)
       await page.locator('.bpMode').click()
       await click(page,'Codex 对话 · 预览')
       await click(page,'选择 Codex · 仅发正文')
       const go=button(page,'允许并提问')
       await go.waitFor()
       check(E,k+' · 中文候选未误发，断网无派发，恢复后显示本轮范围',h.runs.length===size&&
         await visible(go)&&await visible(button(page,'仅发文字'))&&await safeWidth(page))
       await shot(k+'-ask')
       await go.click()
       const r=await waitFor(()=>h.runs[size]?.engine.turn&&h.runs[size])
       assert.deepEqual(r.input,[{type:'text',text:question}])
       const channel=h.clients.get(r.job.id)
       const obj=await channel.call(1,'find_objects',{query:'C8'})
       const a=await channel.call(2,'estimate_material',{handle:obj.objects[0].handle,boardCount:480})
       r.finish('模拟回答 · 按本轮试算还缺 '+a.shortagePieces+' 颗。')
       await channel.finished
       await page.locator('.bdTools').last().getByText(/仅核对/).waitFor()
       check(E,k+' · 仅明确同意才传正文，回放工具调用后出现原行',a.shortagePieces===280&&h.runs.length===size+1&&
          job(ctx,r.job.id).tools.calls.length===2&&!grants(ctx))
       await shot(k+'-evidence')
       const answer=page.locator('.bdTurn').last()
       await answer.locator('[data-source-index="0"]').click()
       await area.locator('.ixLine[data-line="2"]').waitFor()
       check(E,k+' · 工具结论一次点击开到当前报价行',/200/.test(await area.innerText())&&await safeWidth(page))
       await click(area,'关闭并返回原句')
       await area.waitFor({state:'hidden'})
       await box.fill('U1.43 和固件一致吗？')
       await button(page,'仅发文字').click()
       const plain=await waitFor(()=>h.runs[size+1]?.engine.turn&&h.runs[size+1])
       check(E,k+' · 仅发文字不携带工程、旧工具或历史',!plain.job.tools&&!plain.job.sources&&plain.input.length===1&&
         plain.input[0].text==='U1.43 和固件一致吗？'&&!plain.job.parentTurn&&!plain.job.context.facts)
       plain.finish('模拟 · 仅收到文字')
       await waitFor(()=>job(ctx,plain.job.id).state==='returned')
     }catch(e){await shot(k+'-fault');throw e}
   },{viewport:screen,touch:true})
  }
 })
}
async function boardSelection(ctx){
 await ctx.latest(async(origin,v)=>{
  const thread=await fresh(v,'板图核对')
  const draft='保留板图草稿'
  await save(v,draft)
  await localPage(origin,async(page,shot)=>{
   page.setDefaultTimeout(7500)
   await input(page,'U1')
   const pin=button(page,'第 43 脚')
   await pin.waitFor()
   const key=ctx.kind+'-board'
   await shot(key)
   await pin.click()
   const area=page.locator('.ixOpen')
   await area.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
   await area.locator('.ixLine[data-line="5"]').waitFor()
   await shot(key+'-43')
   assert((await read(v)).thread.ui.refs.length===0)
   await click(area,'用这个提问')
   await area.waitFor({state:'hidden'})
   await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
   check(E,ctx.kind+' · 从板图引用后直接回到输入框，可接着打字',await visible(view(page))&&await view(page).inputValue()===draft&&await safeWidth(page))
   await shot(key+'-draft')
   const ref=await waitFor(async()=>(await read(v)).thread.ui.refs[0])
   const g=await read(v)
   check(C,ctx.kind+' · 空白对话从板图选单脚，保留草稿且未创建消息',ref.thread===thread&&ref.number==='43'&&
     ref.line===5&&ref.message.selected==='current'&&/SDA1/.test(ref.label)&&!g.turns.length&&g.thread.ui.draft===draft&&g.thread.ui.refs.length===1)
  },{viewport:ctx.pg?{width:390,height:844}:{width:1280,height:720}})
 })
}
async function run(ctx,prep){
 await restore(ctx,prep)
 if(!ctx.pg)await blank()
 await preferences(ctx,ctx.kind+'-existing')
 await diagnosis(ctx)
 await accuracy(ctx)
 await variants(ctx)
 await touchpaths(ctx)
 await boardSelection(ctx)
}
await suite('0.8.14','0.8.13','first',{before,upgraded:(v,ctx,s)=>previewRecord(v,s,ctx.kind+' · 自动升级'),run})
