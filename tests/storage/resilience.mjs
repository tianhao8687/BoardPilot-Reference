import {randomUUID} from 'node:crypto'
import {existsSync,readFileSync,renameSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import assert from 'node:assert/strict'
import {copySeed,details,folder,logs,check,running,write,refuse} from '../updates/helpers.mjs'
import {hash,readJSON} from '../../server/updates/release.mjs'
import {inventory,assertPreserved} from '../../server/updates/safety.mjs'
import {inspectLibrary,binding} from '../../server/updates/library.mjs'
import {Store} from '../../server/store.mjs'
import {event} from '../../server/agents/ledger.mjs'
import {Postgres,postgresRows,rowHash,compareRows} from '../../server/storage/postgres.mjs'
import {prepareStorage,previewStorage} from '../../server/storage/transfer.mjs'
import {PgChannel} from '../../server/storage/pg-channel.mjs'
import {sqliteRows} from '../../server/storage/exchange.mjs'
import {restoreExport,manifestFiles} from '../../scripts/upgrade.mjs'
import {inspectPin} from './operations.mjs'
import {current,engineAt,transition} from './workbench.mjs'

function empty(cfg){
  const c=new PgChannel(cfg)
  try{c.assertEmpty();return true}finally{c.close()}
}
export async function failures(cluster){
  const {root,profile,fixture}=copySeed('refused')
  const cfg=cluster.create('interrupted')
  let stopped=false
  await running({profile,fault:stage=>{
    if(stage==='pg-copy'){stopped=true;throw Error('教学演练中断复制')}
  }},async origin=>{
    const start=binding(profile),before=inventory(root)
    const result=await transition(origin,'postgres',cfg)
    const now=binding(profile)
    check('P3','建表和数据写入后中断，整笔回滚，原工作区重新开放',stopped&&start.identity===now.identity&&!now.notice.ok&&
      now.notice.text.includes('中断复制')&&result.state.storage.kind==='sqlite'&&empty(cfg)&&!engineAt(profile))
    assertPreserved(before,inventory(root))
    check('P3','原草稿和固件引用仍能打开',result.group.thread.ui.draft===fixture.ui.draft&&
      (await inspectPin(result,'SCL1',4,fixture.turn)).boardPin==='PB6')
    const {update}=await current(origin)
    const approved=await update('storagePreview',{action:'postgres',connection:cfg})
    await refuse('P2','未获本次授权的目标不能启动迁移',()=>update('storageMove',{token:randomUUID()}),/已改变|过期/)
    assert.equal(approved.action,'postgres')
  })
  const row=inspectLibrary(root)
  const store=new Store(root)
  const review=connection=>previewStorage({store,profile},{action:'postgres',connection}).plan
  let replaced,missing
  try{
    replaced=review(cluster.create('changed_target'))
    missing=review(cfg)
  }finally{store.close()}
  cluster.psql('postgres','ALTER DATABASE changed_target RENAME TO protected_origin')
  const replacement=cluster.create('changed_target')
  await refuse('P2','同名空库的实际身份变化被识别，目标保持空白',()=>prepareStorage({profile,row,move:replaced}),/身份变化/)
  assert(empty(replacement))
  const path=join(root,'objects',fixture.firmware)
  const held=join(profile,'temporarily-removed.bin')
  renameSync(path,held)
  try{
    await refuse('P3','预览后源附件丢失，禁止复制及切换',()=>prepareStorage({row,profile,move:missing}),/附件.*缺失/)
  }finally{renameSync(held,path)}
  const stage=join(profile,'postgres',missing.token,'files','objects',fixture.firmware)
  await refuse('P3','提交之前目标附件丢失，回滚数据库，原件未动',()=>prepareStorage({row,profile,move:missing,
    fault:s=>{if(s==='pg-files')renameSync(stage,held)}}),/缺失/)
  check('P3','缺件后目标为空，当前绑定与原件摘要仍然正确',empty(cfg)&&binding(profile).path===root&&!engineAt(profile)&&
    hash(readFileSync(path))===fixture.firmware)
}
function worker(data,number){
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL('./race.mjs',import.meta.url),{workerData:{...data,number},execArgv:[]})
    let value
    w.once('message',r=>{value=r})
    w.once('error',reject)
    w.once('exit',code=>{if(code||!value)reject(Error('并发检查未完成'));else resolve(value)})
  })
}
async function race(engine,connection,fixture){
  const db=new Store(engine.files,()=>new Postgres(connection,engine))
  const {project,thread}=fixture
  try{
    const job={id:randomUUID(),project,request:fixture.request,requirement:fixture.task,role:'procurement',
      epoch:2,provider:'local',state:'queued',input:'offline',accept:false,at:new Date().toISOString()}
    db.data.attempts.save(job)
    db.data.queue.enqueue(job.id,'queued',new Date().toISOString())
    const original=postgresRows(db.driver.channel)
    const p=db.read(project),seq=p.seq
    await refuse('P4','写入版本、偏好、任务、事件后主动抛错',()=>db.transaction(async()=>{
      const claim=db.data.queue.claimNext()
      assert.equal(claim.job.id,job.id)
      db.set('test.incomplete','临时')
      db.save(p,'local','测试回滚')
      await Promise.resolve()
      event(db,project,fixture.request,job.id,'local.test',{},'once')
      throw Error('中途撤回')
    }),/中途撤回/)
    compareRows(original,postgresRows(db.driver.channel))
    check('P4','事务完整回滚，24 表逐行对比一致，内存版本也未推进',p.seq===seq&&!db.option('test.incomplete'))
    const data={engine:{token:engine.token,library:engine.library,files:engine.files},connection,project,thread,barrier:new SharedArrayBuffer(16)}
    const results=await Promise.all([worker(data,1),worker(data,2)])
    write('concurrency',results)
    const [a,b]=results
    check('P4','两个真实会话同时从同一工程版本及草稿版本出发',a.pid!==b.pid&&a.initial===b.initial&&a.version===b.version)
    check('P4','同一工程修改和同一草稿写入各仅一笔成功',a.saved!==b.saved&&a.draft!==b.draft&&db.read(project).seq===seq+1&&
      db.data.threads.read(project,thread).version===a.version+1)
    check('P4','争抢同一任务仅一个会话认领，第三次认领为空',a.claimed!==b.claimed&&(a.job||b.job)===job.id&&!db.data.queue.claimNext().claimed)
  }finally{db.close()}
}
export async function recovery(cluster){
  const {profile,root,fixture}=copySeed('transfer')
  const original=details(root,fixture)
  const cfg=cluster.create('tutorial'),target=cluster.create('recovery')
  let backup,snapshot,from,prior,engine
  const validate=async(v,id)=>{
    const pin=await inspectPin(v,'SCL1',4,fixture.turn)
    check(id,'原版次、历史消息、草稿和旧引脚链接可打开',v.p.id===original.project&&v.p.rev===original.rev&&v.p.variant===original.variant&&
      v.group.turns.some(t=>t.id===fixture.turn)&&v.group.thread.id===fixture.thread&&v.group.thread.ui.draft===fixture.ui.draft&&
      pin.hash===fixture.firmware&&pin.focus.pin==='42'&&pin.firmwarePin==='PB7')
  }
  await running({profile},async origin=>{
    from=details(root,fixture)
    prior=sqliteRows(root)
    const migrated=await transition(origin,'postgres',cfg)
    engine=engineAt(profile)
    await validate(migrated,'P2')
    const files=manifestFiles(root)
    const other=manifestFiles(engine.files)
    check('P2','文件副本逐个核对路径、大小与指纹，独立存放',rowHash(files)===rowHash(other)&&files.length>0&&files.every(f=>
      statSync(join(root,f.path),{bigint:true}).ino!==statSync(join(engine.files,f.path),{bigint:true}).ino))
    const retired=cluster.psql(cfg.database,"SET search_path TO boardpilot; SELECT count(*) FROM bp_grants WHERE withdrawn IS NULL UNION ALL SELECT count(*) FROM bp_outbox WHERE status<>'closed'")
    check('P2','原有批准和派发权限已全部冻结，旧授权无重放',original.openGrants>0&&retired.replaceAll('\r','')==='0\n0'&&
      cluster.psql(cfg.database,"SELECT state FROM boardpilot.bp_attempts WHERE id='"+original.attempt+"'")==='unknown')
    check('P2','来源仍完整可读，迁移前备份可独立验证',rowHash(sqliteRows(root))===rowHash(prior)&&existsSync(join(migrated.plan.backup,'恢复清单.json')))
    const currentBackup=await transition(origin,'backup')
    backup=currentBackup.plan.backup
    const record=readJSON(join(backup,'文件核验.json'))
    check('P5','完整备份含数据库、原件和工作文件清单，可独立核对',existsSync(join(backup,'v06','boardpilot.sqlite'))&&
      record.digest===rowHash(manifestFiles(join(backup,'v06')))&&record.digest===rowHash(files))
    check('P5','备份后仍为原 PostgreSQL 工作区',engineAt(profile).token===engine.token&&currentBackup.state.storage.kind==='postgres')
    snapshot=inventory(join(backup,'v06'))
    for(const k of Object.keys(from.key))check('P2','核对迁移前后摘要 · '+k,snapshot.key[k]===from.key[k])
    write('verified-content',{before:from.key,after:snapshot.key,totals:snapshot.totals,files:record.files.length,digest:record.digest})
  })
  const portable=join(folder,'recovered')
  const restored=join(portable,'data-v06')
  await restoreExport(backup,restored)
  assertPreserved(snapshot,inventory(restored))
  const after=details(restored,fixture)
  check('P5','单独恢复备份后新副本的附件与旧消息相同，不继承授权',after.attachment===from.attachment&&after.firmware===from.firmware&&
    after.snapshot===from.snapshot&&after.message===from.message&&!after.openGrants&&!after.outbox&&!after.accepted&&after.state==='unknown')
  await running({profile:portable},async origin=>{
    const result=await transition(origin,'postgres',target)
    await validate(result,'P5')
    check('P5','归档完整恢复至不同 PostgreSQL 数据库及不同本机文件目录',engineAt(portable).token!==engine.token&&
      result.state.storage.database===target.database&&engineAt(portable).files!==engine.files)
  })
  await running({profile:portable},async origin=>validate(await current(origin),'P5'))
  await refuse('P2','连接其他工作区时校验数据库内部身份',()=>new Postgres(target,engine),/身份不符/)
  await race(engineAt(portable),target,fixture)
  await running({profile:portable},async origin=>{
    await current(origin)
    const state=cluster.psql(target.database,"SELECT state FROM boardpilot.bp_attempts WHERE id='"+original.attempt+"'")
    check('P4','重启后未决外部动作仍未确认，没有自动重试',state==='unknown'&&
      cluster.psql(target.database,"SELECT count(*) FROM boardpilot.bp_attempts")==='2')
  })
}
