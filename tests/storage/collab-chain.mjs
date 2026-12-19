// Start the old launcher, upgrade signed tags in order or directly, and
// restore an exported backup into a second, independent profile each time.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync} from 'node:fs'
import {join,sep,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {check,refuse,dir,folder,logs,running,official,version,connection} from '../updates/helpers.mjs'
import {fixtureAt,engineAt,current,transition} from './workbench.mjs'
import {readyAt,work,save,fresh,read,records} from './scenarios.mjs'
import {list,select,grants,outbox} from './gates.mjs'
import {seed,verify} from './journey-chain.mjs'
import {retained} from './inheritance.mjs'
import {serve,localHost} from './dialog-host.mjs'
import {ended} from './handoff-host.mjs'
import {askOne,invite,awaitAll} from './collaboration-host.mjs'
import {workspaceSnapshot} from '../../server/storage/sqlite.mjs'
import {binding,dbFile} from '../../server/updates/library.mjs'
import {inventory,assertPreserved,upgradeCheckpoint} from '../../server/updates/safety.mjs'
import {hash,unpack,verifyFolder,readJSON} from '../../server/updates/release.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'

const id='21-06',from='0.8.14',prior='0.8.20',silk=retained(id)
const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32e6,windowsHide:true})
const signed=v=>git('archive','--format=zip','refs/tags/v'+v)
const totals=({root,pg,dbname})=>({
 total:records(root,pg,dbname,'bp_attempts').length,
 requests:records(root,pg,dbname,'bp_requests').length
})
const copy=(v,op,d)=>v.call('copy',{op,v:1,requestId:randomUUID(),...d})
async function addPrivate(ctx,old,s,tag){
 const h=localHost()
 const load=file=>import(pathToFileURL(join(old,'server',file)))
 const archive=old&&{Work:(await load('agents/work.mjs')).Work,launchLocal:(await load('start.mjs')).launchLocal}
 const working=process.cwd(),expected=old?prior:version
 try{
   if(old)process.chdir(old)
   return await serve(ctx,h,async(_,v)=>{
     assert.equal(v.state.runtime.version,expected)
     h.service.groupEnabled=true
     h.service.sideEnabled=true
     h.auto=true
     const thread=await fresh(v,'仅本对话可见')
     await save(v,'单问一次，不代为转交。')
     const g=await invite(v,askOne('codex'))
     await awaitAll(h,g)
     const slot={group:g.group,key:g.jobs[0].key,origin:g.jobs[0].attempt}
     const secret='单独追问 '+randomUUID(),draft='私聊草稿 '+randomUUID()
     const peek=()=>work(v,'sideView',slot)
     const wrote=await work(v,'saveSide',{...slot,text:secret,version:(await peek()).version})
     const spec={...slot,text:secret,version:wrote.version,receivers:['codex'],kind:'private'}
     const {digest,expires,count}=await work(v,'previewSide',spec)
     const cmd={...spec,digest,expires,count,consent:true,requestId:randomUUID()}
     const {jobs}=await work(v,'confirmSide',cmd)
     const run=await ended(h,jobs[0],'returned')
     await work(v,'saveSide',{...slot,text:draft,version:(await peek()).version})
     const q=await peek()
     check(id,tag+' · v'+expected+' 生成隔离私聊与未发草稿，主对话不可见',
       q.records[0].answer===run.answer&&q.records[0].text===secret&&q.draft===draft&&
       !JSON.stringify(await list(v)).includes(secret)&&h.runs.length===2&&!h.external)
     await select(v,s.thread)
     return {thread,slot,secret,draft,cmd,answer:run.answer,owner:h.identity,created:expected,run:run.id}
   },folder,archive)
 }finally{process.chdir(working)}
}
async function privacy(ctx,s,u,label){
 const h=localHost()
 h.identity=u.owner
 await serve(ctx,h,async(_,v)=>{
   h.service.sideEnabled=true
   await select(v,u.thread)
   const peek=()=>work(v,'sideView',u.slot)
   const row=await peek(),record=row.records.find(v=>v.id===u.run)
   const main=JSON.stringify([await list(v),await work(v,'inbox',{filter:'all'}),await read(v)])
   check(id,label+' · 同一演示身份可看独立记录，主线与收件箱无私聊内容',
     record?.text===u.secret&&record.answer===u.answer&&row.draft===u.draft&&!main.includes(u.draft)&&!main.includes(u.secret))
   await refuse(id,label+' · 旧私聊许可另起请求不能重放',()=>work(v,'confirmSide',{...u.cmd,requestId:randomUUID()}),/STALE|SCOPE_DENIED|AUTH_REQUIRED|许可|变化/)
   h.login(randomUUID())
   await refuse(id,label+' · 更换测试身份不能读原账号私聊',peek,/SCOPE_DENIED|许可/)
   check(id,label+' · 没有新模型轮次、待发任务或有效旧授权',!h.runs.length&&!grants(ctx)&&!outbox(ctx))
   await select(v,s.thread)
 })
}
async function compare(v){
 const thread=v.group.thread.id
 const {objects}=await copy(v,'silkCatalog',{thread})
 const ref=objects.find(x=>x.citation.ref==='BUS2').citation
 const moves=[1,.8].map(dx=>({dx,dy:0,unit:'mm'}))
 const pair=await copy(v,'silkCompare',{thread,ref,moves})
 return {anchor:pair.anchor,digest:pair.digest,thread}
}
async function readPair(v,key,label,restored=false){
 const pair=await copy(v,'silkComparison',key)
 check(id,label+' · 同组摘要与两个目标不变，历史预览无执行授权',pair.digest===key.digest&&pair.choices.every(c=>!c.allowed&&
    (!restored||c.state==='revoked'))&&pair.choices[0].preview.toUM.x===30464&&pair.choices[1].preview.toUM.x===30264)
}

function missingPreferences(backup,tag){
 const root=join(backup,'v06'),ref=inventory(root)
 const {options}=workspaceSnapshot(dbFile(root))
 const lost=join(folder,'missing-choice-'+tag)
 cpSync(root,lost,{recursive:true,force:false,errorOnExist:true})
 const receipt=readJSON(join(backup,'恢复清单.json'))
 const formats=[
   /^(current$|thread:|nav:|annotations:|preference|settings|model)/,
   /^(current$|thread:|nav:|side:|share:|evidence:|annotations:|preference|settings|model)/
 ]
 const old=formats.map(rule=>{
   const scope=options.filter(v=>rule.test(v.key)).sort((a,b)=>a.key.localeCompare(b.key))
   const before={...ref,summary:receipt.source,key:{...ref.key,settings:hash(JSON.stringify(scope))}}
   delete before.settingsFormat
   const plan={before,backup,mode:'compatible'}
   const actual=upgradeCheckpoint(plan)
   assertPreserved(actual,inventory(lost))
   assert.throws(()=>upgradeCheckpoint({...plan,before:{...before,key:{...before.key,settings:'0'.repeat(64)}}}),/偏好/)
   return actual
 })
 for(const prefix of ['side:','silk-compare:']){
   const f=options.find(t=>t.key.startsWith(prefix))
   assert(f)
   connection(lost,db=>{
     assert.equal(Number(db.prepare('DELETE FROM options WHERE key=?').run(f.key).changes),1)
   },true)
   const tampered=inventory(lost)
   for(const before of old)assert.throws(()=>assertPreserved(before,tampered),/偏好/)
   connection(lost,db=>db.prepare('INSERT INTO options(key,json) VALUES(?,?)').run(f.key,f.json),true)
   assertPreserved(ref,inventory(lost))
 }
 check(id,tag+' · 独立损坏副本中删除私聊草稿或位移对照、伪造旧摘要均拒绝，恢复字段后重新核对通过',true)
}

async function route(pg,launcher,packages,mode){
 const kind=pg?'postgres':'sqlite',tag=kind+'-'+mode,dbname='path_'+mode
 const ctx={...await fixtureAt('upgrade-'+tag),kind,pg,dbname}
 const {profile}=ctx,entry={profile,dir:launcher}
 let s,preview,privateData,original,backup,candidate
 const chain=[]
 const populate=async old=>{
   privateData=await addPrivate(ctx,old,s,tag)
   assert.deepEqual(totals(ctx),{total:s.total+2,requests:s.requests+3})
   s.total+=2;s.requests+=3
 }
 const validate=async(v,label,alternate=true)=>{
   await verify(v,ctx,s,label,alternate,id)
   await silk.upgraded(v,ctx,preview)
 }
 async function hop(origin,v,t){
   const label=tag+' · '+v.state.runtime.version+' → '+t.version
   const currentVersion=v.state.runtime.version,thread=(await read(v)).thread
   assert.equal(thread.id,s.thread)
   const result=await v.update('local',{zip:t.zip.toString('base64')})
   assert.equal(result.prepared,t.version,result.failure)
   assert.equal(result.running.version,currentVersion)
   const {session}=await v.update('switch',{versionTo:t.version,thread:s.thread,version:thread.version,
       draft:thread.ui.draft,point:{top:0}})
   const next=await readyAt(origin,session),b=binding(profile)
   check(id,label+' · 原入口签名升级、自动接续同一资料库和对话，无须用户选库',
     next.state.updateNotice?.ok&&next.state.runtime.version===t.version&&b.version===t.version&&
     !!b.backup&&b.id===original.id&&b.path===original.path&&next.state.storage.kind===kind&&next.group.thread.id===s.thread)
   await validate(next,label)
   chain.push({from:currentVersion,to:t.version,sha:t.sha,archive:hash(t.zip),runtime:next.state.runtime.version,
     library:hash(b.id),port:Number(new URL(origin).port),backup:!!b.backup,attempts:s.total,grants:grants(ctx),outbox:outbox(ctx)})
   return next
 }
 await running(entry,async origin=>{
   assert.notEqual(new URL(origin).port,'7426')
   if(pg)await transition(origin,'postgres',pg.create(dbname))
   let v=await current(origin)
   assert(v.state.runtime.version===from&&v.state.storage.kind===kind)
   original=binding(profile)
   preview=await silk.before(v,ctx)
   s=await seed(v,ctx,id,from)
   for(const pack of packages){
     if(mode==='steps'&&pack.version===prior) {
       v=await hop(origin,v,pack)
       break
     }
     v=await hop(origin,v,pack)
   }
 })
 // v0.8.14 did not have private dialogs. On the staged route create one
 // using actual v0.8.20 code before upgrading. On the direct route create
 // it only after the upgrade, and check visibility through backup recovery.
 if(mode==='steps'){
   const archive=binding(profile).program
   assert(resolve(archive).startsWith(resolve(profile)+sep)&&verifyFolder(archive,prior).version===prior)
   await populate(archive)
   await running(entry,async origin=>{
     const v=await current(origin)
     assert.equal(v.state.runtime.version,prior)
     let next=v
     for(const pack of packages.slice(packages.findIndex(p=>p.version===prior)+1))next=await hop(origin,next,pack)
   })
 }else await populate(null)
 await privacy(ctx,s,privateData,tag+' · 升级后')
 await running(entry,async origin=>{
   const v=await current(origin)
   check(id,tag+' · 重开 v0.8.14 的原始入口实际运行 '+version,v.state.runtime.version===version&&!v.state.welcome)
   await validate(v,tag+' · 重开')
   candidate=await compare(v)
   s.requests++
   await readPair(v,candidate,tag+' · 备份前')
   const r=await transition(origin,'backup')
   backup=r.plan.backup
   assert(existsSync(join(backup,'恢复清单.json')))
   await validate(r,tag+' · 备份后')
   await readPair(r,candidate,tag+' · 备份后')
 })
 if(!pg&&mode==='steps')missingPreferences(backup,tag)
 const second=join(folder,'rescue-'+tag),root=join(second,'data-v06')
 const priorData=inventory(join(backup,'v06'))
 await restoreExport(backup,root)
 const restored=inventory(root)
 assertPreserved(priorData,restored)
 const target={kind,profile:second,pg,root,dbname:'rescue_'+mode}
 await running({profile:second},async origin=>{
   const v=pg?await transition(origin,'postgres',pg.create(target.dbname)):await current(origin)
   check(id,tag+' · 备份已恢复到独立新库，原库和附件均保留',
     v.state.runtime.version===version&&binding(second).path!==binding(profile).path&&
     existsSync(original.path)&&(!pg||engineAt(second).target.database===target.dbname&&engineAt(second).target.port===pg.port))
   await verify(v,target,s,tag+' · 还原',false,id)
   await silk.upgraded(v,target,preview)
   await readPair(v,candidate,tag+' · 还原',true)
 })
 await privacy(target,s,privateData,tag+' · 还原')
 const receipt={tag,chain,original:hash(original.id),restored:hash(binding(second).id),backup:priorData.key,verified:restored.key,
   preview:preview.digest,quote:s.source.hash,pin:s.ref.proof,comparison:candidate.digest,unknown:hash(s.attempt),
   privateCreated:privateData.created,privateReply:hash(privateData.answer),privateDraft:hash(privateData.draft),
   grants:grants(target),outbox:outbox(target)}
 ;(logs.upgrades??=[]).push(receipt)
}
export async function seven(ctx,modes=['steps','direct']){
 const old=unpack(signed(from),join(folder,'launcher-'+ctx.kind),'0.8.13',from)
 cpSync(join(dir,'node_modules'),join(old.dir,'node_modules'),{recursive:true})
 const packages=Array.from({length:Number(version.split('.')[2])-14},(_,i)=>{
    const v='0.8.'+(15+i)
    if(v===version){
      verifyFolder(dir,v)
      return {version,zip:official().zip,sha:'signed-candidate'}
    }
    return {version:v,zip:signed(v),sha:git('rev-parse','refs/tags/v'+v+'^{commit}').toString().trim()}
 })
 assert(packages.length>=7&&packages[5].version===prior)
 for(const m of modes)await route(ctx.pg,old.dir,m==='steps'?packages:[packages.at(-1)],m)
}
