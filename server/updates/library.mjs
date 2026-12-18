import {DatabaseSync} from 'node:sqlite'
import {existsSync,lstatSync,realpathSync,readdirSync,mkdirSync,statSync} from 'node:fs'
import {join,resolve,delimiter,dirname,basename} from 'node:path'
import {homedir} from 'node:os'
import {createInterface} from 'node:readline/promises'
import {randomUUID} from 'node:crypto'
import {ensure,readJSON,writeRecord,hash} from './release.mjs'

export const profilePath=()=>resolve(process.env.BOARDPILOT_PROFILE||join(process.env.LOCALAPPDATA||homedir(),'BoardPilot','workbench'))
export const dbFile=root=>join(root,'boardpilot.sqlite')
export const pathKey=p=>process.platform==='win32'?resolve(p).toLowerCase():resolve(p)
const bindingFile=profile=>join(profile,'workspace.json')
export function binding(profile){
  const f=bindingFile(profile)
  if(!existsSync(f))return null
  const b=readJSON(f)
  ensure(b?.path&&b?.identity&&b?.id,'工作区记录损坏，请保留原库并检查工作区记录')
  return b
}
export function saveBinding(profile,b){
  const old=binding(profile)
  const installs=[...new Set([...(old?.installs||[]),process.cwd()])].slice(-12)
  writeRecord(bindingFile(profile),{...b,installs,confirmedAt:new Date().toISOString()})
}
export function inspectLibrary(path){
  path=resolve(path)
  ensure(existsSync(dbFile(path)),'原资料库未连接，未新建空库。请重新连接原磁盘后重试。')
  const disk=lstatSync(path,{bigint:true}),file=lstatSync(dbFile(path),{bigint:true})
  ensure(disk.isDirectory()&&file.isFile()&&file.nlink===1n,'请选择实际资料目录，不能使用链接')
  const db=new DatabaseSync(dbFile(path),{readOnly:true})
  try{
    const schema=db.prepare('PRAGMA user_version').get().user_version
    const count=db.prepare('SELECT COUNT(*) n FROM projects').get().n
    const opt=k=>JSON.parse(db.prepare('SELECT json FROM options WHERE key=?').get(k)?.json||'null')
    const id=opt('boardpilot.library')||null
    const last=db.prepare("SELECT json_extract(json,'$.name') name FROM projects WHERE id=?").get(opt('current'))?.name
    const name=String(last||basename(dirname(path))).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,72)
    const stat=statSync(dbFile(path))
    const identity=hash([pathKey(realpathSync.native(path)),disk.dev,disk.ino,file.dev,file.ino].join('/'))
    return {path,id,count,name,identity,schema,used:stat.mtime.toLocaleString('zh-CN')}
  }finally{db.close()}
}
export function sameLibrary(a,b){
  return !!a&&!!b&&a.identity===b.identity&&(!a.id||a.id===b.id)
}
export async function promptLibrary(rows,reason){
  console.error(reason+'。请按项目名称与资料目录确认，不会合并或覆盖。')
  rows.forEach((r,i)=>console.log((i+1)+'. '+r.name+' · '+r.count+' 个项目 · 修改于 '+r.used+'\n    '+r.path))
  if(!process.stdin.isTTY||!rows.length)return -1
  const input=createInterface({input:process.stdin,output:process.stdout})
  try{return Number(await input.question('输入编号以绑定，直接回车退出。  '))-1}
  finally{input.close()}
}
export async function discover({profile=profilePath(),dir=process.cwd(),explicit=process.env.BOARDPILOT_DATA,
  installations=(process.env.BOARDPILOT_INSTALLS||'').split(delimiter).filter(Boolean),choose=promptLibrary}={}){
  const old=binding(profile)
  const preferred=explicit?resolve(explicit):old?.path
  // Limit automatic discovery to the current install, the profile, and recognized sibling installations.
  const siblings=['BoardPilot','BoardPilot-Reference'].map(n=>join(dirname(dir),n)).filter(p=>{
    try{return !preferred&&lstatSync(p).isDirectory()&&existsSync(join(p,'server/owner.mjs'))&&
      readJSON(join(p,'package.json')).name==='boardpilot-local-lab'}catch{return false}
  })
  const list=[...(preferred?[preferred]:[]),...[dir,profile,...installations,...siblings,...(old?.installs||[])].map(p=>join(resolve(p),'data-v06'))]
  const unique=[...new Map(list.map(s=>[pathKey(s),s])).values()]
  const candidates=[]
  let conflict=''
  for(const path of unique){
    if(!existsSync(dbFile(path))){
      if(preferred&&pathKey(preferred)===pathKey(path)&&old)conflict='原资料库未连接'
      else if(existsSync(path)&&readdirSync(path).length)conflict='旧资料目录不完整'
      if(explicit)break
      continue
    }
    const row=inspectLibrary(path)
    if(preferred&&pathKey(preferred)===pathKey(path)){
      if(!old||pathKey(old.path)!==pathKey(path)||sameLibrary(old,row))return row
      conflict='资料库身份与上次记录不同'
    }
    candidates.push(row)
    if(explicit)break
  }
  if(conflict||candidates.length>1){
    const reason=conflict||'发现多份旧资料库'
    const i=await choose(candidates,reason)
    ensure(Number.isInteger(i)&&i>=0&&i<candidates.length,reason+'。请确认原库后重试，未新建或切换。')
    const row=inspectLibrary(candidates[i].path)
    ensure(sameLibrary(candidates[i],row),'候选资料库已改变')
    return row
  }
  if(candidates.length)return candidates[0]
  ensure(!old,'已绑定的资料库失联，未创建新库')
  const path=explicit?resolve(explicit):join(profile,'data-v06')
  if(existsSync(dbFile(path)))return inspectLibrary(path)
  ensure(!existsSync(path)||!readdirSync(path).length,'无法确认空目录，请核对原资料库')
  return {path,fresh:true,id:randomUUID()}
}
export function attachIdentity(store,expected){
  const prior=store.option('boardpilot.library',null)
  ensure(!prior||prior===expected,'资料库身份已变化，未开放编辑')
  if(!prior)store.set('boardpilot.library',expected)
}
export function lockDirectory(profile,name){
  mkdirSync(profile,{recursive:true,mode:0o700})
  const db=new DatabaseSync(join(profile,name))
  try{db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')}
  catch{db.close();throw Error('资料库正由更新程序或报价台使用。请保存并正常关闭后重试。')}
  return ()=>db.close()
}
export function lockQuotes(root){
  const unlock=lockDirectory(root,'.boardpilot-quotes.sqlite')
  if(existsSync(join(root,'quote-desk.session.json'))){
    unlock()
    throw Error('报价台仍占用资料库。请先正常退出报价台，原资料未动。')
  }
  return unlock
}
