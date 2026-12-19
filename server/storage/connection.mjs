// Only the encrypted credential travels through the launcher. Never put
// credentials in the process command line, transition journal or API result.
import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {configOf} from './pg-channel.mjs'
import {Postgres} from './postgres.mjs'
import {readJSON,writeRecord,ensure} from '../updates/release.mjs'

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
function vaultComponent(){
  // Windows main threads expose case-insensitive environment keys. Workers
  // receive ordinary, case-sensitive copies. Reject conflicting roots.
  const unavailable=()=>Object.assign(Error('Windows 凭据保护组件不可用。请核对系统安装目录和 PowerShell，未切换资料库。'),{code:'BP_VAULT_UNAVAILABLE'})
  const roots=Object.keys(process.env).filter(k=>k.toLowerCase()==='systemroot').map(k=>process.env[k])
  if(!roots.length||roots.some(d=>!d||!/^[a-z]:[\\/]/i.test(d)||resolve(d).toLowerCase()!==resolve(roots[0]).toLowerCase()))throw unavailable()
  const file=join(roots[0],'System32','WindowsPowerShell','v1.0','powershell.exe')
  try{if(!lstatSync(file).isFile())throw unavailable()}catch{throw unavailable()}
  return file
}
function vault(bytes,unseal){
  if(process.platform!=='win32')throw Error('当前版本仅在 Windows 上支持 PostgreSQL 凭据保护。可继续离线使用 SQLite。')
  const powershell=vaultComponent()
  try{
    const command="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
      '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());'+
      '$r=[Security.Cryptography.ProtectedData]::'+(unseal?'Unprotect':'Protect')+
      '($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);'+
      '[Console]::Out.Write([Convert]::ToBase64String($r))'
    const encrypted=execFileSync(powershell,
      ['-NoLogo','-NoProfile','-NonInteractive','-Command',command],
      {input:bytes.toString('base64'),windowsHide:true,timeout:12000,stdio:['pipe','pipe','pipe']})
    const data=Buffer.from(encrypted.toString('ascii'),'base64')
    if(!data.length)throw Error()
    return data
  }catch{throw Error('无法使用当前 Windows 账户保护或读取连接凭据。请用原账户重试。')}
}
export function protect(config){
  const {password,...target}=configOf(config)
  // Bind the target to the secret as well. Editing a port in a local record
  // must never redirect an existing credential to a different server.
  return {database:target.database,port:target.port,sealed:vault(Buffer.from(JSON.stringify({...target,password})),false).toString('base64')}
}
export function unlock(ref){
  let config
  try{config=configOf(JSON.parse(vault(Buffer.from(ref.sealed,'base64'),true).toString('utf8')))}
  catch(e){if(e.code==='BP_VAULT_UNAVAILABLE')throw e;throw Error('PostgreSQL 连接记录无效。请用原 Windows 账户重启，未切换到其他库。')}
  ensure(config.database===ref.database&&config.port===ref.port,'PostgreSQL 连接目标已改变。')
  return config
}
export const marker=root=>join(root,'.boardpilot-postgres.json')
export const location=(profile,token)=>{
  ensure(uuid(token),'PostgreSQL 工作区标识不正确。')
  return join(profile,'postgres',token)
}
export function remember(profile,row,engine){
  const home=location(profile,engine.token)
  const {token,library,target,version}=engine
  writeRecord(join(home,'connection.json'),{token,library,target,version})
  writeRecord(marker(row.path),{token,library})
}
export function activeEngine(profile,row,previous){
  const path=marker(row.path)
  const expected=previous&&previous.identity===row.identity?previous.engine:null
  if(!existsSync(path)){
    ensure(!expected,'PostgreSQL 连接记录缺失。请恢复原记录，未打开旧 SQLite。')
    return null
  }
  const {token,library}=readJSON(path)
  const home=location(profile,token)
  ensure(library===row.id&&(!expected||token===expected)&&existsSync(join(home,'connection.json')),
    'PostgreSQL 绑定记录与当前工作区不符。没有切换到其他数据库。')
  const engine=readJSON(join(home,'connection.json'))
  ensure(engine.token===token&&engine.library===library,'PostgreSQL 绑定身份变化。请恢复原记录。')
  return {...engine,files:join(home,'files')}
}
export function openPostgres(engine){
  ensure(existsSync(engine.files)&&lstatSync(engine.files).isDirectory()&&
    existsSync(join(engine.files,'objects'))&&lstatSync(join(engine.files,'objects')).isDirectory()&&
    !existsSync(join(engine.files,'boardpilot.sqlite')),
    'PostgreSQL 工程文件目录缺失或异常，请恢复完整目录。未切换到 SQLite。')
  return new Postgres(unlock(engine.target),{...engine,exclusive:true})
}
export const displayEngine=engine=>engine?
  {kind:'postgres',name:'PostgreSQL',database:engine.target.database,port:engine.target.port,version:engine.version}:
  {kind:'sqlite',name:'SQLite'}
