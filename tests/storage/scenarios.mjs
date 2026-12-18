// Signed, loopback-only upgrades. Keep old and new programs, stores and
// evidence inside the disposable test profile. Never start the daily instance.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {cpSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {dir,folder,version,check,logs,running,official,write,connection} from '../updates/helpers.mjs'
import {bundle,unpack,verifyFolder} from '../../server/updates/release.mjs'
import {isolatedPostgres} from './cluster.mjs'
import {fixtureAt,transition,current} from './workbench.mjs'

Object.assign(process.env,{BOARDPILOT_OFFLINE:'1',BOARDPILOT_EDA:'off',BOARDPILOT_CODEX:'off',BOARDPILOT_NO_BROWSER:'1'})
for(const key of ['DATA','PROFILE','INSTALLS','CATALOG_PORT','PAIR_QUOTES','WB_GATEWAY','ARM_BIN','CODEX_TEST'])delete process.env['BOARDPILOT_'+key]

export const read=v=>v.call('threads')
export const work=(v,op,args={})=>v.call('work',{op,v:1,requestId:randomUUID(),thread:v.group.thread.id,...args})
export async function fresh(v,title){
  v.group=await v.call('thread',{op:'new',title})
  return v.group.thread.id
}
export async function save(v,draft,target='U1',refs=[]){
  const {thread:t}=await read(v)
  const {version}=await v.call('thread',{op:'save',thread:t.id,version:t.version,ui:{...t.ui,draft,refs,target,tab:'pcb'}})
  return {thread:t.id,version}
}
export async function ask(v,text,target='U1',refs=[]){
  const saved=await save(v,text,target,refs)
  const {turn}=await v.call('thread',{op:'check',...saved})
  const t=(await read(v)).turns.at(-1)
  assert(t.id===turn&&t.kind==='check'&&t.selected===target)
  return t
}
export async function readyAt(origin,session){
  const end=Date.now()+75000
  do{
    await wait(150)
    const s=await fetch(origin+'/ready',{signal:AbortSignal.timeout(1300)}).then(r=>r.json()).catch(()=>null)
    if(s?.ready&&s.session===session)return current(origin)
  }while(Date.now()<end)
  throw Error('没有收到本轮升级的就绪回执。')
}
export async function upgrade(origin,v,zip,id){
  const g=await read(v),{thread:t}=g
  const ready=await v.update('local',{zip:zip.toString('base64')})
  assert.equal(ready.prepared,version,ready.failure)
  const {session}=await v.update('switch',{versionTo:version,thread:t.id,version:t.version,draft:t.ui.draft,point:{top:0}})
  const n=await readyAt(origin,session)
  check(id,v.state.storage.kind+' · 签名包升级后自动回到原存储、工程、对话、草稿、引用及选区',
    n.state.updateNotice.ok&&n.state.runtime.version===version&&n.state.storage.kind===v.state.storage.kind&&
    n.p.id===v.p.id&&n.p.rev===v.p.rev&&n.p.files.parts.hash===v.p.files.parts.hash&&
    n.group.thread.id===t.id&&t.ui.draft===n.group.thread.ui.draft&&n.group.thread.ui.target===t.ui.target&&
    JSON.stringify(n.group.thread.ui.refs)===JSON.stringify(t.ui.refs)&&n.group.turns.length===g.turns.length)
  return n
}
export async function pinDraft(v,draft){
  const ref=await v.call('thread',{op:'cite',thread:v.group.thread.id,ref:{type:'file',fileHash:v.p.files.parts.hash}})
  await save(v,draft,'U1',[ref])
}
export function records(root,pg,db,table,filter=''){
  assert(/^bp_[a-z_]+$/.test(table))
  if(!pg)return connection(root,c=>c.prepare('SELECT body FROM '+table+' '+filter).all().map(r=>JSON.parse(r.body)))
  const data=pg.psql(db,'SELECT body FROM boardpilot.'+table+' '+filter)
  return data?data.split(/\r?\n/).map(x=>JSON.parse(x)):[]
}
export async function pair(oldVersion,previous,dbname,fn,opts={}){
  console.log('evidence',folder)
  try{
    logs.build=bundle()
    verifyFolder(dir,version)
    const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32e6,windowsHide:true})
    const sha=git('rev-parse','refs/tags/v'+oldVersion+'^{commit}').toString().trim()
    const old=unpack(git('archive','--format=zip',sha),folder,previous,oldVersion)
    logs.previous={version:old.version,sha}
    cpSync(join(dir,'node_modules'),join(old.dir,'node_modules'),{recursive:true})
    const {zip}=official()
    if(opts.before)await opts.before({old,zip})
    for(const kind of ['sqlite','postgres']){
      const {profile,root}=await fixtureAt(dbname+'-'+kind)
      const pg=kind==='postgres'?await isolatedPostgres({sample:logs.instance={}}):null
      try{
        const older=callback=>running({profile,dir:old.dir},async origin=>{
          assert.notEqual(new URL(origin).port,'7426')
          if(pg&&(await current(origin)).state.storage.kind!=='postgres')await transition(origin,'postgres',pg.create(dbname))
          const v=await current(origin)
          assert(v.state.runtime.version===oldVersion&&v.state.storage.kind===kind)
          return callback(origin,v)
        })
        const latest=callback=>running({profile},async origin=>{
          assert.notEqual(new URL(origin).port,'7426')
          const v=await current(origin)
          assert(v.state.runtime.version===version&&v.state.storage.kind===kind)
          return callback(origin,v)
        })
        const rows=(table,filter)=>records(root,pg,dbname,table,filter)
        await fn({kind,pg,root,profile,old,zip,older,latest,rows})
      }finally{pg?.close()}
    }
    if(opts.after)await opts.after()
    assert(logs.instance.closed&&!logs.errors.length&&!logs.network.length&&!logs.writes.length)
    logs.pass=true
  }catch(e){
    logs.pass=false
    logs.error=String(e.message).split('\n')[0].slice(0,250).replace(/bp_[a-f0-9]{14}|[a-f0-9]{60}/ig,'[redacted]')
    console.error(logs.error,e.stack.split('\n').filter(v=>v.includes('.mjs:')).map(v=>v.slice(v.lastIndexOf('/')+1)).slice(0,6))
    process.exitCode=1
  }finally{
    write('result',logs)
    console.log(logs.pass?'PASS':'FAIL',logs.checks.length,folder)
  }
}
