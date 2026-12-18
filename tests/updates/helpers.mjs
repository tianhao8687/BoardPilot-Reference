import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {resolve,dirname,join} from 'node:path'
import {mkdirSync,existsSync,readFileSync,writeFileSync,cpSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {unzipSync,zipSync} from 'fflate'
import {supervise} from '../../server/updates/supervisor.mjs'
import {readJSON,versionAt,releaseFile,hash} from '../../server/updates/release.mjs'
import {dbFile} from '../../server/updates/library.mjs'
import {inventory} from '../../server/updates/safety.mjs'
import assert from 'node:assert/strict'

export const dir=process.cwd(),version=versionAt(dir)
export const history=resolve('lab/runs/upgrade-history')
export const folder=resolve('lab/runs/upgrade-'+version+'-'+Date.now())
mkdirSync(folder,{recursive:true})
export const write=(file,obj)=>writeFileSync(join(folder,file+'.json'),JSON.stringify(obj,null,2)+'\n')
export const logs={version,mode:'isolated offline',checks:[],network:[],writes:[],errors:[],screens:{},time:new Date().toISOString()}
export function check(id,what,ok){
  assert.ok(ok,id+' '+what)
  logs.checks.push([id,what])
  console.log(id,what)
}
export async function refuse(id,what,fn,re){
  await assert.rejects(async()=>await fn(),re)
  check(id,what,true)
}
export function oldSeed(v){
  const sha={'0.7.5':'fb2bfe30fa21d142f79d7f9aac1e427cf5dc51b1','0.6.0':'09abb1748ea77c50610cb1c145be4fe06335313c'}[v]
  const old=join(history,v),seed=join(history,v+'.json')
  if(!existsSync(seed)){
    const files=unzipSync(execFileSync('git',['archive','--format=zip',sha],{cwd:dir,maxBuffer:32e6}))
    for(const [f,bytes] of Object.entries(files))if(!f.endsWith('/')&&!f.includes('..')&&!f.includes('\\')&&!f.startsWith('/')){
      const to=join(old,f);mkdirSync(dirname(to),{recursive:true});writeFileSync(to,bytes)
    }
    execFileSync(process.execPath,['scripts/build.mjs'],{cwd:old,windowsHide:true})
    execFileSync(process.execPath,[join(dir,'tests/updates/seed.mjs'),join(history,v+'-data'),seed],{cwd:old,windowsHide:true})
  }
  const fixture=readJSON(seed)
  assert.equal(v,fixture.old)
  assert.equal(versionAt(old),v)
  return {fixture,old,source:join(history,v+'-data'),sha}
}
export function copySeed(name,v='0.7.5'){
  const {source,fixture,old}=oldSeed(v)
  const profile=join(folder,name),root=join(profile,'data-v06')
  cpSync(source,root,{recursive:true})
  return {profile,root,fixture,old}
}
export function connection(root,fn,write=false){
  const db=new DatabaseSync(dbFile(root),{readOnly:!write})
  try{return fn(db)}finally{db.close()}
}
export function details(root,seed){
  const {key,totals,warnings}=inventory(root)
  return connection(root,db=>{
    const row=(sql,...args)=>db.prepare(sql).get(...args)
    const opt=k=>JSON.parse(row('SELECT json FROM options WHERE key=?',k).json)
    const t=row('SELECT * FROM bp_threads WHERE id=?',seed.thread)
    const ui=JSON.parse(t.ui)
    const archived=row('SELECT archived FROM bp_threads WHERE id=?',seed.archived).archived
    const message=row('SELECT body FROM bp_turns WHERE id=? AND thread=?',seed.turn,seed.thread).body
    const twins=JSON.parse(row('SELECT json FROM projects WHERE id=?',seed.twin).json)
    const p=JSON.parse(row('SELECT json FROM projects WHERE id=?',seed.project).json)
    const attempt=JSON.parse(row('SELECT body FROM bp_attempts WHERE requirement=?',seed.task).body)
    const openGrants=row('SELECT COUNT(*) n FROM bp_grants WHERE withdrawn IS NULL').n
    const outbox=row("SELECT COUNT(*) n FROM bp_outbox WHERE status<>'closed'").n
    return {project:opt('current'),thread:opt('thread:'+seed.project),board:p.board,rev:p.rev,variant:p.variant,
      twin:[twins.rev,twins.parent,twins.name===p.name],turn:seed.turn,message:hash(message),ui,archived,pinned:t.pinned,
      attempt:attempt.id,state:attempt.state,accepted:attempt.accept,openGrants,outbox,approval:twins.pending?.state,
      history:twins.history.some(x=>x.id===seed.pending&&x.state==='obsolete'),
      attachment:hash(readFileSync(join(root,'attachments','核对说明.txt'))),
      snapshot:hash(readFileSync(join(root,'objects',seed.geometry))),firmware:hash(readFileSync(join(root,'objects',seed.firmware))),
      key,totals,warnings}
  })
}

export async function unusedPort(){
  const srv=createServer()
  srv.listen(0,'127.0.0.1')
  await once(srv,'listening')
  const {port}=srv.address()
  await new Promise(done=>srv.close(done))
  assert.notEqual(port,7426)
  return port
}
export async function running(opts,fn){
  const port=opts.port||await unusedPort(),on=Promise.withResolvers()
  const launch=opts.dir?(await import(pathToFileURL(join(opts.dir,'server/updates/supervisor.mjs')))).supervise:supervise
  const active=launch({port,dir,...opts,open:()=>on.resolve()})
  try{
    await Promise.race([active.then(()=>{throw Error('没有独立启动')}),on.promise])
    return await fn('http://127.0.0.1:'+port)
  }finally{
    process.emit('SIGINT')
    try{await active}finally{process.chdir(dir)}
  }
}
export const api=async origin=>{
  const html=await (await fetch(origin)).text()
  const nonce=html.match(/name="?session"? content="([a-f0-9]+)"/)?.[1]
  assert(nonce)
  return async(cmd,id,seq,body={})=>{
    const r=await fetch(origin+'/api',{method:'POST',headers:{'content-type':'application/json','X-Pilot':nonce,origin},body:JSON.stringify({cmd,id,seq,body})})
    const data=await r.json()
    assert.equal(r.status,200,data.error)
    return data
  }
}
export function official(){
  const files={[releaseFile]:readFileSync(join(dir,releaseFile))}
  for(const name of Object.keys(readJSON(join(dir,releaseFile)).release.files))files[name]=readFileSync(join(dir,name))
  const pack=(files)=>Buffer.from(zipSync(Object.fromEntries(Object.keys(files).map(n=>['BoardPilot-source/'+n,files[n]])),{level:1}))
  return {files,pack,zip:pack(files)}
}
