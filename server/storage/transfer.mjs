import {existsSync,mkdirSync,statSync,unlinkSync,mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {randomUUID} from 'node:crypto'
import {ensure,space,writeRecord,readJSON} from '../updates/release.mjs'
import {inventory,assertPreserved,secureData,assertRestoredFiles} from '../updates/safety.mjs'
import {dbFile,lockQuotes,inspectLibrary,sameLibrary} from '../updates/library.mjs'
import {claimWorkspace} from '../owner.mjs'
import {manifestFiles,copyChecked,backupOwned,restoreExport,pauseForUpdate} from '../../scripts/upgrade.mjs'
import {PgChannel} from './pg-channel.mjs'
import {postgresRows,rowHash,compareRows,stageDatabase,applyRetirement} from './postgres.mjs'
import {saveArchiveRows,sqliteRows} from './exchange.mjs'
import {openPostgres,protect,unlock,location,displayEngine} from './connection.mjs'

const backupDir=(profile,token)=>join(profile,'backups',token)
const checkFiles=(rows,root)=>ensure(rowHash(rows)===rowHash(manifestFiles(root)),'附件或工作文件已改变或缺失，请核对后重试。')
const sealFiles=(root,home)=>{
  const files=manifestFiles(root)
  writeRecord(join(home,'files.json'),{version:1,files,digest:rowHash(files)})
  return files
}
export function checkSource(engine){
  const record=readJSON(join(dirname(engine.files),'files.json'))
  ensure(record.version===1&&record.digest===rowHash(record.files),'文件清单校验失败，已停止。')
  const rows=manifestFiles(engine.files)
  const now=new Map(rows.map(r=>[r.path,r]))
  // Objects are immutable, project working copies can change after handover.
  for(const r of record.files)if(r.path.startsWith('objects/')||r.path.startsWith('attachments/'))
    ensure(now.get(r.path)&&(!r.path.startsWith('objects/')||now.get(r.path).hash===r.hash),'工程原件或附件缺失，已暂停。请先恢复本地附件。')
  return rows
}
function inspectTarget(input){
  let db
  try{
    db=new PgChannel(input)
    db.assertEmpty()
    const {version,stamp}=db.identity()
    return {version,stamp,target:protect(input)}
  }catch(e){
    if(e.lost)throw Error('暂时无法连接目标 PostgreSQL。请检查本机端口和服务。')
    throw e
  }finally{db?.close()}
}
export function previewStorage({store,engine,profile},{action,connection}){
  ensure(action==='postgres'||action==='backup'||engine&&action==='sqlite','请先核对当前存储方式。')
  const target=action==='postgres'?inspectTarget(connection):{}
  const token=randomUUID()
  const files=engine?checkSource(engine):manifestFiles(store.root)
  const rows=engine?postgresRows(store.driver.channel):sqliteRows(store.root)
  const totals=engine?{projects:rows.projects.length,threads:rows.bp_threads.length,messages:rows.bp_turns.length,
    requests:rows.bp_requests.length,attachments:files.length}:inventory(store.root).totals
  const bytes=files.reduce((n,r)=>n+r.size,0)+Buffer.byteLength(JSON.stringify(rows))
  space(profile,bytes*5+33554432)
  const publicInfo={action,token,totals,backup:backupDir(profile,token),from:displayEngine(engine),
    to:action==='backup'?null:displayEngine(action==='postgres'?target:null)}
  return {publicInfo,plan:{...target,action,token,files:rowHash(files),expires:Date.now()+10*60000}}
}

// The archive is a consistent, versioned logical export. A temporary SQLite
// file lets old and new versions share verification, retirement and restore.
async function checkpoint(engine,profile,token,fault){
  const driver=openPostgres(engine)
  const {channel}=driver
  const parent=join(profile,'checkpoints')
  let temp,release
  try{
    release=lockQuotes(engine.files)
    channel.begin()
    const files=checkSource(engine),rows=postgresRows(channel)
    space(profile,(files.reduce((n,r)=>n+r.size,0)+Buffer.byteLength(JSON.stringify(rows)))*4+33554432)
    mkdirSync(parent,{recursive:true,mode:0o700})
    temp=mkdtempSync(join(parent,'offline-'))
    for(const d of ['objects','staged','review','quarantine'])mkdirSync(join(temp,d))
    for(const f of files)copyChecked(engine.files,temp,f)
    if(existsSync(join(engine.files,'upgrade-receipt.json')))copyChecked(engine.files,temp,{path:'upgrade-receipt.json'})
    saveArchiveRows(temp,rows)
    compareRows(rows,sqliteRows(temp))
    checkFiles(files,temp)
    const before=inventory(temp)
    const backup=backupDir(profile,token)
    fault('backup')
    const saved=await backupOwned(temp,backup)
    ensure(saved.source===before.summary,'备份前后摘要不符，未切换。')
    checkFiles(files,join(backup,'v06'))
    writeRecord(join(backup,'文件核验.json'),{version:1,source:'PostgreSQL',rows:rowHash(rows),files,digest:rowHash(files)})
    pauseForUpdate(temp)
    assertPreserved(before,inventory(temp))
    checkFiles(files,engine.files)
    applyRetirement(channel,rows,sqliteRows(temp))
    fault('pg-checkpoint')
    channel.commit()
    return {backup,before,mode:'postgres',files}
  }catch(e){channel.rollback();throw e}
  finally{
    driver.close()
    release?.()
    if(temp&&dirname(realpathSync.native(temp))===realpathSync.native(parent)&&/^offline-[a-z0-9]{6}$/i.test(basename(temp)))
      rmSync(temp,{recursive:true,force:false,maxRetries:3})
  }
}
export async function restorePostgres({profile,backup,before,library,move,fault=(_step)=>{}}){
  const {token,target,stamp,version}=move
  const home=location(profile,token)
  const files=join(home,'files')
  ensure(!existsSync(home),'这个目标已处理，请重新核对。')
  const db=new PgChannel(unlock(target))
  try{
    db.assertEmpty()
    ensure(db.identity().stamp===stamp,'目标数据库身份已改变，未复制。请重新验证。')
    await restoreExport(backup,files)
    const current=inventory(files)
    assertPreserved(before,current)
    const manifest=sealFiles(files,home)
    assertRestoredFiles(before,current,manifestFiles(join(backup,'v06')),manifest)
    const rows=sqliteRows(files)
    const engine={token,library,target,files,version}
    stageDatabase(db,{token,library,stamp},rows,fault)
    // Only remove this operation's just-created staging DB. The original
    // and the complete verified backup remain intact, with independent files.
    const tmp=dbFile(files)
    ensure(!existsSync(tmp+'-wal')||!statSync(tmp+'-wal').size,'暂存写入未完成，已暂停。')
    for(const f of [tmp,tmp+'-wal',tmp+'-shm'])if(existsSync(f))unlinkSync(f)
    writeRecord(join(files,'未启用.json'),{type:'postgres-files',token})
    fault('pg-files')
    checkFiles(manifest,files)
    db.commit()
    compareRows(rows,postgresRows(db))
    return engine
  }catch(e){db.rollback();throw e}
  finally{db.close()}
}
export async function prepareStorage({profile,row,engine,move,fault=(_step)=>{}}){
  const token=move?.token||randomUUID()
  location(profile,token)
  if(move){
    ensure(move.expires>Date.now(),'核对已过期，请重新验证。')
    ensure(move.action==='postgres'||move.action==='backup'||engine&&move.action==='sqlite','存储操作与当前使用的资料不一致。')
    ensure(move.files===rowHash(manifestFiles(engine?.files||row.path)),'核对后附件已改变或缺失，请重新验证。')
    if(move.action==='postgres'){
      const check=new PgChannel(unlock(move.target))
      try{check.assertEmpty();ensure(check.identity().stamp===move.stamp,'目标数据库身份变化，请重新验证。')}
      finally{check.close()}
    }
  }
  let release
  try{
    if(engine)release=claimWorkspace(row.path)
    const plan=engine?await checkpoint(engine,profile,token,fault):await secureData(row,profile,{fault,token})
    if(!engine)release=claimWorkspace(row.path)
    ensure(sameLibrary(row,inspectLibrary(row.path)),'源资料身份改变，未切换。')
    if(!engine)ensure(inventory(row.path).summary===plan.before.summary,'源数据有新修改，未切换。')
    if(move?.action==='sqlite'){
      const root=join(profile,'libraries',token)
      await restoreExport(plan.backup,root)
      const current=inventory(root)
      assertPreserved(plan.before,current)
      assertRestoredFiles(plan.before,current,plan.files,manifestFiles(root))
      return {...plan,mode:'returned',root,engine:null,text:'已把最新工作接到独立 SQLite 副本。PostgreSQL 原数据保留。'}
    }
    if(move?.action==='postgres'){
      const next=await restorePostgres({profile,...plan,library:row.id,move,fault})
      return {...plan,mode:'postgres',engine:next,root:row.path,text:'已复制并核对资料，当前正在使用 PostgreSQL。原数据已保留。'}
    }
    return {...plan,engine,root:row.path,text:move?'已完成数据库和工程文件备份，仍在使用 '+(engine?'PostgreSQL':'SQLite')+'。':null}
  }finally{release?.()}
}
