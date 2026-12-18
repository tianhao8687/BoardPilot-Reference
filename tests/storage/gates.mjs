// Reusable release checks. Only copies of the already prepared teaching
// snapshot, the previous signed Git tag and independent loopback ports.
import {join} from 'node:path'
import {mock} from 'node:test'
import {readFileSync,readdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {check,refuse,folder,logs,official,running,version,connection} from '../updates/helpers.mjs'
import {hash,unpack} from '../../server/updates/release.mjs'
import {binding} from '../../server/updates/library.mjs'
import {fixtureAt,current,localPage} from './workbench.mjs'
import {work,ask,save,read,pair,fresh,readyAt,upgrade} from './scenarios.mjs'
import {waitFor,localHost,serve} from './dialog-host.mjs'

export const gate=n=>version+'-G'+n
export const button=(area,name)=>area.getByRole('button',{name,exact:true}).first()
export const click=(page,name)=>button(page,name).click()
export const select=async(v,thread)=>v.group=await v.call('threads',{thread,select:true})
export const base='按 360 块板核算 C8 缺料'
export const menu=(v,filter)=>work(v,'inbox',{filter})
export const list=v=>work(v,'list')
export const raw=async(v,text)=>{
 const {thread:t}=await read(v)
 const {version}=await v.call('thread',{op:'save',thread:t.id,version:t.version,ui:{...t.ui,model:'codex',draft:text}})
 const {dialog:s}=await list(v)
 return {text,version,consent:true,provider:'codex',alias:s.alias,session:s.session,previous:s.previous,fresh:false,requestId:randomUUID()}
}
export const send=(v,d)=>work(v,'sendDialog',d)
export const job=(ctx,id)=>ctx.rows('bp_attempts').find(t=>t.id===(id.attempt||id))
export const scope=({item,attempt,epoch})=>({item,attempt,epoch})
export const count=(ctx,table,where='')=>{
 assert(/^bp_[a-z_]+$/.test(table))
 const sql='SELECT count(*) n FROM '
 return ctx.pg?Number(ctx.pg.psql(ctx.dbname,sql+'boardpilot.'+table+' '+where)):
    connection(ctx.root,db=>db.prepare(sql+table+' '+where).get().n)
}
export const grants=ctx=>count(ctx,'bp_grants','WHERE withdrawn IS NULL')
export const outbox=ctx=>count(ctx,'bp_outbox',"WHERE status<>'closed'")
const board=hash(readFileSync('fixtures/refactor/qwiic/project/pcb/Board1_4_PCB.epcb2'))
const firmware=hash(readFileSync('fixtures/refactor/qwiic/board.h'))
export async function cite(v,turn,no=43){
 const {p}=v
 const ref=await v.call('inspectReference',{kind:'pins',project:p.id,board:p.board,revision:p.rev,variant:p.variant,
    doc:p.g.doc,turn,thread:v.group.thread.id,geometry:board,firmware,net:no===43?'SDA1':'SCL1',line:no===43?5:4,
    stamp:v.group.stamp,conflicts:true})
 return ref.citation
}
async function recover({old,zip}){
 const id=gate(3)
 const {files,pack}=official()
 delete files['server/start.mjs']
 await refuse(id,'签名包少一件，禁止切换',()=>unpack(pack(files),folder,old.version,version),/缺失|校验/)
 const previous=execFileSync('git',['archive','--format=zip','v'+old.version],{maxBuffer:32e6,windowsHide:true})
 await refuse(id,'拒绝把旧程序覆盖到新版本',()=>unpack(previous,folder,version,old.version),/版本新/)
 const {profile,root}=await fixtureAt('interrupted')
 let armed=false,hit=0
 const fault=stage=>{if(armed&&stage==='startup'){hit++;armed=false;throw Error('隔离注入 · 未通过启动核对')}}
 await running({profile,dir:old.dir,fault},async origin=>{
   assert.notEqual(new URL(origin).port,'7426')
   const v=await current(origin)
   const text='升级中断时仍需保留的中文稿'
   const title=await fresh(v,'中断前')
   const turn=await ask(v,base)
   const s=await save(v,text)
   const ready=await v.update('local',{zip:zip.toString('base64')})
   assert.equal(ready.prepared,version,ready.failure)
   armed=true
   const {session}=await v.update('switch',{versionTo:version,...s,draft:text,point:{top:0}})
   const n=await readyAt(origin,session),b=binding(profile)
   check(id,'模拟新程序已启动但未开放时中断，自动退回前版和匹配的资料',
     hit===1&&!n.state.updateNotice.ok&&n.state.runtime.version===old.version&&n.p.id===v.p.id&&
     b.version===old.version&&b.path===root&&n.group.thread.id===title&&n.group.thread.ui.draft===text&&n.group.turns.at(-1).id===turn.id)
 })
}
async function rollbackServer({pg,old,zip}){
 const {profile}=await fixtureAt('interrupted-postgres')
 const draft='重启失败，仍能回到这笔核算。'
 const id=gate(3)
 let armed=false,hit=0
 const fault=stage=>{if(armed&&stage==='startup'){hit++;armed=false;throw Error('隔离注入 · 新程序未就绪')}}
 const {transition,engineAt}=await import('./workbench.mjs')
 const dbname='failed_startup'
 await running({profile,dir:old.dir,fault},async origin=>{
  assert.notEqual(new URL(origin).port,'7426')
  const v=await transition(origin,'postgres',pg.create(dbname))
  assert.equal(v.state.storage.kind,'postgres')
  const token=engineAt(profile).token
  const original=binding(profile)
  const thread=await fresh(v,'PostgreSQL 切换故障')
  const turn=await ask(v,base)
  const saved=await save(v,draft)
  const prepared=await v.update('local',{zip:zip.toString('base64')})
  assert.equal(prepared.prepared,version,prepared.failure)
  armed=true
  const {session}=await v.update('switch',{versionTo:version,...saved,draft,point:{top:0}})
  const state=await readyAt(origin,session),b=binding(profile)
  const env={pg,dbname}
  check(id,'PostgreSQL · 注入新版启动异常后恢复旧程序、原库、草稿和原行，不派发',
    hit===1&&state.state.updateNotice.ok===false&&state.state.runtime.version===old.version&&b.version===old.version&&
    state.state.storage.kind==='postgres'&&engineAt(profile).token===token&&engineAt(profile).target.database===dbname&&
    b.path===original.path&&state.p.id===v.p.id&&state.group.thread.id===thread&&state.group.thread.ui.draft===draft&&
    state.group.turns.at(-1).id===turn.id&&state.group.turns.at(-1).reply.calculation.gap===160&&!grants(env)&&!outbox(env))
  logs.rollbackPg={from:old.version,candidate:version,actual:state.state.runtime.version,hit,draftHash:hash(draft),
    activeGrants:grants(env),pending:outbox(env)}
 })
}
async function seed(v,ctx){
 const thread=await fresh(v,'教学核对')
 const q=await ask(v,base)
 const pins=await ask(v,'核对 I2C1 固件引脚')
 const ref=await cite(v,pins.id)
 const preview=await work(v,'previewPin',{ref,provider:'local'})
 const {epoch,ticket,alias,digest}=preview
 const r=await work(v,'runPin',{ref,provider:'local',epoch,ticket,alias,digest,consent:true,confirm:true})
 await waitFor(async()=>(await list(v)).list.find(row=>row.id===r.request)?.items[0].state==='verified')
 const args=await save(v,'本机核对 I2C1 固件引脚。')
 const pending=await work(v,'plan',{version:args.version,scope:{controller:'I2C1',nets:['SCL1','SDA1']},provider:'local'})
 const t=(await list(v)).list.find(x=>x.id===pending.request).items[0]
 const paused=await work(v,'start',{item:t.id,epoch:0,pause:true})
 const draft='同一项目 · 待确认的中文草稿'
 await save(v,draft,'U1',[ref])
 check(gate(2),ctx.kind+' · 教学数量与原件行准确，保留一条尚未派出的旧许可',
    q.reply.calculation.quantity===360&&q.reply.calculation.gap===160&&q.reply.calculation.line===2&&
    ref.line===5&&ref.number==='43'&&ref.fileHash===board&&ref.firmware===firmware&&grants(ctx)===1&&!!paused.attempt)
 return {thread,turn:q.id,pins:pins.id,ref,draft,review:r,paused,attempts:ctx.rows('bp_attempts').length}
}
async function afterUpgrade(ctx,v,g){
 const {kind}=ctx
 const turns=v.group.turns
 const pin=await work(v,'pinRecord',Object.fromEntries(['thread','request','attempt','item','epoch'].map(k=>[k,g.review[k]])))
 check(gate(2),kind+' · 同一存储重开，旧引用、草稿、任务来源和数量不变',
    v.group.thread.id===g.thread&&v.group.thread.ui.draft===g.draft&&turns.find(t=>t.id===g.turn)?.reply.calculation.gap===160&&
    v.group.thread.ui.refs[0].proof===g.ref.proof&&pin.ref.message.turn===g.pins&&pin.ref.number==='43'&&pin.ref.line===5&&pin.state==='returned')
 check(gate(3),kind+' · 升级后旧授权不可用、队列不补发，原任务仍可查',
    grants(ctx)===0&&!outbox(ctx)&&ctx.rows('bp_attempts').length===g.attempts&&
    !job(ctx,g.paused).accept&&job(ctx,g.paused).state!=='running')
}
export async function preserve(ctx,h){
 const {pg,kind,profile}=ctx
 const id=gate(2),draft='断线期间的新中文稿 · '+version
 const n=ctx.rows('bp_attempts').length
 let file,tid,restore
 try{
   await serve(ctx,h,async(_,v)=>{
     const group=await read(v),t=group.thread
     tid=t.id
     const msg={op:'save',thread:tid,version:t.version,draftTicket:group.draftTicket,
       writer:randomUUID(),ui:{...t.ui,draft}}
     if(pg)pg.stop()
     else restore=mock.method(h.db,'read',()=>{throw Error('I/O error · temporary')})
     try{
       const saved=await v.call('thread',msg)
       assert(saved.localDraft,saved.reason)
     }finally{restore?.mock.restore()}
     const root=join(profile,'drafts')
     const paths=readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.json'))
     file=paths.map(f=>JSON.parse(readFileSync(join(root,f),'utf8')).record).find(d=>d.draft===draft)
     check(id,kind+(pg?' · 临时数据库真实停止':' · 注入 SQLite 读错误')+'，已保存的中文稿从本机独立读回',!!file)
   })
 }finally{if(pg)pg.start()}
 await ctx.latest(async(_,v)=>{
   check(id,kind+' · 重开仍在原工程、原库、原对话，恢复文字，外发为零',
     v.group.thread.id===tid&&v.group.thread.ui.draft===draft&&v.state.storage.kind===kind&&ctx.rows('bp_attempts').length===n)
 })
}
export async function pathTest(ctx,g){
 const width=ctx.pg?390:1366
 await ctx.latest(async(origin,v)=>{
   await select(v,g.thread)
   await localPage(origin,async(page,shot)=>{
     page.setDefaultTimeout(8500)
     await page.setViewportSize({width,height:ctx.pg?844:800})
     const draft=page.getByLabel('对话草稿')
     const side=page.getByLabel('工程区',{exact:true})
     const first=page.locator('[data-turn="'+g.turn+'"]')
     const pin=page.locator('[data-turn="'+g.pins+'"]')
     const queue=page.getByRole('dialog',{name:'待处理'})
     const id=gate(5),label=width+' 像素 · '
     try{
       await click(first,'160')
       await side.locator('.ixMath').waitFor()
       check(id,label+'点击缺口一次到报价原件第 2 行，库存 200、缺口 160',
         (await side.innerText()).includes('原件第 2 行')&&/360 × 1 − 200 = 160/.test(await side.innerText()))
       await shot(ctx.kind+'-G5-price')
       await page.keyboard.press('Escape')
       await side.locator('.ixMath').waitFor({state:'hidden'})
       await page.keyboard.press('F8')
       await click(queue,'复核记录')
       await click(queue.locator('[data-queue="'+g.review.request+'"]'),'查看原处')
       await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
       check(id,label+'F8 原复核记录返回 43 脚与固件第 5 行',
         await side.locator('.ixLine[data-line="5"]').isVisible()&&await side.locator('[data-attempt="'+g.review.attempt+'"]').isVisible())
       await shot(ctx.kind+'-G5-pin')
       await click(side,'回到原消息')
       await page.waitForFunction(()=>document.activeElement?.hasAttribute('data-turn'))
       check(id,label+'焦点回原消息，草稿、原件和窄屏宽度正常',
         await pin.evaluate(el=>document.activeElement===el)&&await draft.inputValue()===g.draft&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
     }catch(e){await shot(ctx.kind+'-G5-fault');console.error(e.message.slice(0,340));throw e}
   })
 })
}
export async function boundaries(ctx){
 const id=gate(4),label=ctx.kind+' · 离线适配器 · ',h=localHost()
 await serve(ctx,h,async(origin,v)=>{
   await fresh(v,'边界检查')
   const text='只发这一句，不做任何操作。\n'+randomUUID()
   const first=await raw(v,text)
   const original=h.identity
   h.login(randomUUID())
   await refuse(id,label+'另一账号不能沿用上次发送',()=>send(v,first),/STALE_ATTEMPT|AUTH_REQUIRED/)
   h.login(original)
   const valid=await raw(v,text)
   const other=v.state.projects.find(p=>p.id!==v.p.id)
   assert(other)
   await refuse(id,label+'不允许跨工程提交原会话',()=>v.act('work',other.id,other.seq,{op:'sendDialog',v:1,thread:v.group.thread.id,...valid}),/SCOPE_DENIED|STALE/)
   const get=h.db.read
   const change=mock.method(h.db,'read',function(key){const p=get.call(this,key);return {...p,rev:p.rev+'-changed'}})
   try{await refuse(id,label+'换版后旧许可拒绝',()=>send(v,valid),/STALE|SCOPE/)}finally{change.mock.restore()}
   check(id,label+'越界尝试零派发，保存原文',!h.runs.length&&(await read(v)).thread.ui.draft===text)
   const result=await Promise.all([send(v,valid),send(v,valid)])
   const j=result[0]
   const r=await waitFor(()=>h.runs[0])
   check(id,label+'两次请求只有一次实际派发，原句不变',result[1].attempt===j.attempt&&h.runs.length===1&&
     r.input.length===1&&r.input[0].text===text)
   await refuse(id,label+'禁用同号异参',()=>send(v,{...valid,text:'不同正文'}),/STALE_ATTEMPT/)
   r.c.emit('disconnect')
   r.engine.control.end('returned','迟到回答','')
   const full=job(ctx,j)
   check(id,label+'断线转为未知，不重复发，迟到结果不复活',full.state==='unknown'&&!full.answer&&
     !grants(ctx)&&!outbox(ctx)&&h.runs.length===1)
 })
 await serve(ctx,h,async(origin,v)=>{
   const {dialog}=await list(v)
   check(id,label+'保持原任务，不按最新文字重新派发',dialog.active&&dialog.status==='unknown'&&h.runs.length===1)
   const r=h.runs[0]
   r.turn.status='interrupted'
   await work(v,'reconcile',{attempt:r.job.id,item:r.job.requirement,epoch:1})
   check(id,label+'只查原线程回执，不创建外部新轮',job(ctx,r.job.id).state==='interrupted'&&h.runs.length===1)
 })
}
export async function suite(prior,previous,dbname,extra={}){
 const fingerprint=()=>{
   const s=join(process.cwd(),'lab/runs/ux-teaching-v1')
   return hash(JSON.stringify(readdirSync(s,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>{
     const p=join(f.parentPath,f.name)
     return [p.slice(s.length),hash(readFileSync(p))]
   }).sort()))
 }
 const before=fingerprint()
 await pair(prior,previous,dbname,async ctx=>{
   ctx.dbname=dbname
   const {kind}=ctx
   // Exercise failure on the direct upgrade path as well as the historic SQLite fixtures.
   const [major,minor,patch]=prior.split('.')
   if(ctx.pg&&version===[major,minor,Number(patch)+1].join('.'))await rollbackServer(ctx)
   const prepared=await extra.prime?.(ctx)
   const prep=await ctx.older(async(origin,v)=>{
     const earlier=await extra.before?.(v,ctx,prepared)
     const g=await seed(v,ctx)
     await upgrade(origin,v,ctx.zip,gate(3))
     return {earlier,g}
   })
   await ctx.latest(async(origin,v)=>{
     await afterUpgrade(ctx,v,prep.g)
     await extra.upgraded?.(v,ctx,prep.earlier,origin)
   })
   await pathTest(ctx,prep.g)
   await boundaries(ctx)
   await preserve(ctx,localHost())
   await extra.run?.(ctx,prep)
   check(gate(4),kind+' · 末次核对无活动授权或自动待发，未触碰个人存储',!grants(ctx)&&!outbox(ctx)&&
     (!ctx.pg||logs.instance.loopbackOnly&&logs.instance.isolated))
 },{before:recover,after:async()=>{
   await extra.after?.()
   logs.original=fingerprint()
   check(gate(1),'原教学快照文件摘要不变，临时实例均已关闭，无外部网络',logs.original===before&&logs.instance.closed&&!logs.network.length)
 }})
}
