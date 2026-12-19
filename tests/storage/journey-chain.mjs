// Keep the v0.8.8 launcher and all historical milestones through v0.8.14.
// Upgrade each signed tag, followed by the working candidate.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {dir,folder,logs,check,running,connection,official,version as target} from '../updates/helpers.mjs'
import {current,fixtureAt,engineAt,transition} from './workbench.mjs'
import {readyAt,work,ask,save,read,fresh,records} from './scenarios.mjs'
import {list,base,cite,grants,outbox} from './gates.mjs'
import {binding} from '../../server/updates/library.mjs'
import {DraftVault} from '../../server/updates/drafts.mjs'
import {inventory,assertPreserved} from '../../server/updates/safety.mjs'
import {hash,unpack,verifyFolder} from '../../server/updates/release.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'

const E='0.8.14-5',draft='请接着看这处焊盘，暂不改板。',second='同一工程另一份中文草稿。'
const conflict='另一个窗口的断线稿 · 待核对用料。'
const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32e6,windowsHide:true})
const zipOf=v=>git('archive','--format=zip','refs/tags/v'+v)
const ids=Array.from({length:Number(target.split('.')[2])-8},(_,i)=>'0.8.'+(i+9))
assert(ids.includes('0.8.14')&&ids.at(-1)===target)

// Fault setup only. Use a paused local requirement to represent an unknown
// external receipt. No provider, real identity or network call is involved.
function interrupted(ctx,attempt){
 const {pg,dbname,root}=ctx
 assert(root.startsWith(folder)&&/^[a-f0-9-]{36}$/.test(attempt))
 const item=records(root,pg,dbname,'bp_attempts').find(row=>row.id===attempt)
 assert(item.state==='paused'&&item.provider==='local')
 const body={...item,state:'unknown',provider:'codex',accept:false,reason:'离线回放 · 未知终态'}
 const text=JSON.stringify(body).replaceAll("'","''")
 const query="UPDATE bp_attempts SET state='unknown',provider='codex',body='"+text+"' WHERE id='"+attempt+"';"+
   "UPDATE bp_grants SET until='2000-01-01T00:00:00.000Z' WHERE attempt='"+attempt+"';"+
   "UPDATE bp_outbox SET status='closed' WHERE attempt='"+attempt+"';"
 if(pg)pg.psql(dbname,'BEGIN;SET LOCAL search_path TO boardpilot;'+query+'COMMIT;')
 else connection(root,db=>db.exec('BEGIN;'+query+'COMMIT;'),true)
}
export async function seed(v,ctx,gate=E,from='0.8.8'){
 const other=await fresh(v,'并行中文稿')
 await save(v,second)
 const thread=await fresh(v,'跨版本查原件')
 const q=await ask(v,base,'C8')
 const pins=await ask(v,'核对 I2C1 固件引脚')
 const ref=await cite(v,pins.id,43)
 const {version}=await save(v,'本机核对 I2C1 固件引脚。')
 const pending=await work(v,'plan',{version,scope:{controller:'I2C1',nets:['SCL1','SDA1']},provider:'local'})
 const item=(await list(v)).list.find(x=>x.id===pending.request).items[0]
 const {attempt}=await work(v,'start',{item:item.id,epoch:0,pause:true})
 interrupted(ctx,attempt)
 const s=await save(v,draft,'U1',[ref])
 const g=await read(v)
 const engine=engineAt(ctx.profile)
 const vault=new DraftVault({profile:ctx.profile,id:binding(ctx.profile).id,engine})
 assert.equal(vault.key(v.p,thread),g.draftTicket)
 vault.tickets.set(g.draftTicket,{project:v.p.id,thread})
 // A different writer still has a copy from the previous saved version.
 const saved=vault.save(v.p.id,{thread,version:s.version-1,writer:randomUUID(),draftTicket:g.draftTicket,ui:{draft:conflict,refs:[ref]}})
 assert(saved.localDraft)
 const offer=q.reply.purchase.rows[0],row=offer.rows[0]
 const ptr={kind:'price',key:'C8',turn:q.id,lot:offer.lot,part:row.part,record:row.line,hash:offer.file,
    project:v.p.id,revision:v.p.rev,variant:v.p.variant,board:v.p.board,doc:v.p.g.doc,thread,stamp:g.stamp}
 const source=await v.call('inspectReference',ptr)
 check(gate,ctx.kind+' · v'+from+' 两份对话稿、同一位置冲突稿、审批过期和未知任务已准备',
   source.line===2&&source.gap===160&&ref.number==='43'&&ref.line===5&&grants(ctx)===1&&
   (await read(v)).alternates.some(r=>r.draft===conflict))
 return {other,thread,attempt,ref,ptr,source,project:v.p.id,rev:v.p.rev,request:pending.request,
   total:records(ctx.root,ctx.pg,ctx.dbname,'bp_attempts').length,
   requests:records(ctx.root,ctx.pg,ctx.dbname,'bp_requests').length,turns:g.turns.map(r=>r.id)}
}
export async function verify(v,ctx,s,label,alsoAlternate=true,gate=E){
 const {kind,pg,root,dbname}=ctx
 const a=await read(v),b=await v.call('threads',{thread:s.other})
 assert(v.state.storage.kind===kind&&v.p.id===s.project&&v.p.rev===s.rev)
 const quote=await v.call('inspectReference',s.ptr)
 const ref=await cite(v,s.ref.message.turn,43)
 const history=records(root,pg,dbname,'bp_attempts')
 const unknown=history.find(t=>t.id===s.attempt)
 const sameDraft=a.thread.id===s.thread&&a.thread.ui.draft===draft&&b.thread.ui.draft===second&&
    a.thread.ui.refs[0]?.proof===s.ref.proof&&(!alsoAlternate||a.alternates.some(r=>r.draft===conflict&&r.refs[0]?.proof===s.ref.proof))
 check(gate,label+' · 项目、对话、中文稿与原始引用一致',sameDraft&&JSON.stringify(a.turns.map(t=>t.id))===JSON.stringify(s.turns))
 check(gate,label+' · C8 原件第 2 行缺 160，U1 第 43 脚对应固件第 5 行',quote.line===2&&quote.stock===200&&quote.gap===160&&
    quote.text===s.source.text&&quote.hash===s.source.hash&&ref.number==='43'&&ref.line===5&&ref.proof===s.ref.proof)
 check(gate,label+' · 旧许可未复用，原任务未知，派发量未增加',unknown?.provider==='codex'&&unknown.state==='unknown'&&!unknown.accept&&
    unknown.request===s.request&&history.length===s.total&&records(root,pg,dbname,'bp_requests').length===s.requests&&
    !grants(ctx)&&!outbox(ctx))
}

async function chain(cluster,kind,old,packages){
 const pg=kind==='postgres'?cluster:null
 const dbname='chain_'+kind
 const ctx={...await fixtureAt('series-'+kind),pg,kind,dbname}
 const {profile}=ctx
 const opts={dir:old.dir,profile}
 const history=[],snapshots=[]
 let seedData,backup
 await running(opts,async origin=>{
   assert.notEqual(new URL(origin).port,'7426')
   let currentVersion='0.8.8'
   if(pg)await transition(origin,'postgres',cluster.create(dbname))
   let v=await current(origin)
   assert(v.state.runtime.version===currentVersion&&v.state.storage.kind===kind)
   const original=binding(profile)
   seedData=await seed(v,ctx)
   for(const {version,zip,sha} of packages){
     const label=kind+' · v'+currentVersion+' → v'+version
     const g=await read(v),t=g.thread
     const ready=await v.update('local',{zip:zip.toString('base64')})
     assert.equal(ready.prepared,version,ready.failure)
     assert.equal(ready.running.version,currentVersion)
     const {session}=await v.update('switch',{versionTo:version,thread:t.id,version:t.version,draft:t.ui.draft,point:{top:0}})
     v=await readyAt(origin,session)
     const latest=binding(profile)
     check(E,label+' · 同一启动入口和资料身份，升级后核对运行资源',
       v.state.updateNotice?.ok&&latest.version===version&&latest.id===original.id&&
       v.state.runtime.version===version&&latest.path===original.path&&v.state.storage.kind===kind&&v.group.thread.id===seedData.thread)
     await verify(v,ctx,seedData,label)
     history.push({from:currentVersion,version,sha,zip:hash(zip),runtime:v.state.runtime.version,
       profile:hash(latest.id),backup:!!latest.backup,port:Number(new URL(origin).port),session:hash(session)})
     currentVersion=version
   }
 })
 // Relaunch the *original* entry point: never start the last directory by hand.
 await running(opts,async origin=>{
   const v=await current(origin)
   check(E,kind+' · 原 v0.8.8 入口再次启动落到 v'+target,v.state.runtime.version===target&&!v.state.welcome)
   await verify(v,ctx,seedData,kind+' · 重开')
   const b=await transition(origin,'backup')
   backup=b.plan.backup
   assert(existsSync(join(backup,'恢复清单.json')))
   await verify(b,ctx,seedData,kind+' · 备份后')
   const after=await transition(origin,pg?'sqlite':'postgres',pg?undefined:cluster.create('moved_to_pg'))
   const moved={...ctx,kind:pg?'sqlite':'postgres',pg:pg?null:cluster,root:binding(profile).path,dbname:'moved_to_pg'}
   await verify(after,moved,seedData,kind+' · 迁移至 '+moved.kind,false)
   check(E,kind+' · 迁移保留原库和附件',pg?!!cluster.psql(dbname,'SELECT count(*) FROM boardpilot.bp_attempts'):
     existsSync(join(ctx.root,'boardpilot.sqlite')))
 })
 const clean=join(folder,'restored-'+kind),root=join(clean,'data-v06')
 const before=inventory(join(backup,'v06'))
 await restoreExport(backup,root)
 assertPreserved(before,inventory(root))
 snapshots.push(before.key)
 await running({profile:clean},async origin=>{
    let n=await current(origin)
    const recovered='restored_'+kind
    if(pg)n=await transition(origin,'postgres',cluster.create(recovered))
    check(E,kind+' · 备份恢复到独立存储，原库未覆盖',
      n.state.runtime.version===target&&binding(clean).path!==binding(profile).path&&
      (!pg||engineAt(clean).target.database===recovered&&engineAt(clean).target.port===pg.port))
    await verify(n,{kind,profile:clean,root,pg,dbname:recovered},seedData,kind+' · 从备份恢复',false)
 })
 logs.chain??={}
 logs.chain[kind]={history,snapshots,scope:'Two persisted thread drafts and a local conflict copy under the original profile. Model status is an offline fault injection.'}
}
export async function upgradeChain(cluster){
 const historic=unpack(zipOf('0.8.8'),join(folder,'series-install'),'0.8.7','0.8.8')
 cpSync(join(dir,'node_modules'),join(historic.dir,'node_modules'),{recursive:true})
 const packages=ids.map(version=>{
   if(version===target){
     verifyFolder(dir,version)
     return {version,zip:official().zip,sha:'signed-candidate'}
   }
   return {version,zip:zipOf(version),sha:git('rev-parse','refs/tags/v'+version+'^{commit}').toString().trim()}
 })
 for(const kind of ['sqlite','postgres'])await chain(cluster,kind,historic,packages)
}
