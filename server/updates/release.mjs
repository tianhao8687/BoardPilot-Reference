import {createHash,verify,createPublicKey,randomUUID} from 'node:crypto'
import {cpSync,readFileSync,existsSync,writeFileSync,mkdirSync,renameSync,statfsSync,lstatSync,realpathSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {unzipSync} from 'fflate'

export const repository='tianhao8687/BoardPilot-Reference'
const key=createPublicKey({type:'spki',format:'der',key:Buffer.from('MCowBQYDK2VwAyEAs+GUfM4UIldwOKu5aRk1MEiOtaYqXG/2WUyyNaik+HU=','base64')})
export const releaseFile='boardpilot-release.json'
export const hash=data=>createHash('sha256').update(data).digest('hex')
export const readJSON=f=>JSON.parse(readFileSync(f,'utf8'))
export const ensure=(ok,msg)=>{if(!ok)throw Error(msg)}
export const isStable=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(v)
export function compare(a,b){
  ensure(isStable(a)&&isStable(b),'无法识别版本')
  const x=a.split('.'),y=b.split('.')
  return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]
}
export const versionAt=dir=>readJSON(join(dir,'package.json')).version
export function writeRecord(path,value){
  mkdirSync(dirname(path),{recursive:true,mode:0o700})
  const next=path+'.'+randomUUID()
  writeFileSync(next,JSON.stringify(value,null,2)+'\n',{flush:true,flag:'wx',mode:0o600})
  renameSync(next,path)
}
export function space(dir,need,free=statfsSync){
  let path=dir
  while(!existsSync(path)&&dirname(path)!==path)path=dirname(path)
  const s=free(path)
  ensure(s.bavail*s.bsize>=need,'磁盘空间不足。请至少预留 '+Math.ceil(need/1048576)+' MB 后重试。')
}
export function bundle(dir=process.cwd()){
  const version=versionAt(dir)
  const js=hash(readFileSync(join(dir,'dist/app.js')))
  const css=hash(readFileSync(join(dir,'dist/app.css')))
  return {version,js,css}
}
export function sameBundle(a,b){
  return !!a&&!!b&&isStable(a.version)&&a.version===b.version&&a.js===b.js&&a.css===b.css&&
    [a.js,a.css].every(s=>/^[a-f0-9]{64}$/.test(s))
}
const validPath=p=>/^(?:(?:src|server|core|scripts|fixtures)\/|package(?:-lock)?\.json$|THIRD_PARTY_NOTICES\.md$)/.test(p)&&
  p.length<230&&!/[\\:\x00-\x1f]/.test(p)&&p.split('/').every(s=>s&&!s.startsWith('.')&&!/[. ]$/.test(s)&&!/^node_modules$/i.test(s))
function trusted(bytes,wanted){
  let spec
  try{spec=JSON.parse(Buffer.from(bytes).toString())}catch{throw Error('缺少有效的 BoardPilot 发布清单')}
  const {release,signature}=spec
  ensure(release?.format===1&&release.source===repository&&isStable(release.version)&&
    typeof signature==='string'&&verify(null,Buffer.from(JSON.stringify(release)),key,Buffer.from(signature,'base64')),
    '更新包来源或签名不符，已停止')
  ensure(!wanted||release.version===wanted,'目标版本与发布清单不一致')
  const names=Object.keys(release.files)
  ensure(names.length>0&&new Set(names.map(n=>n.toLowerCase())).size===names.length&&names.every(n=>validPath(n)&&/^[a-f0-9]{64}$/.test(release.files[n])),'更新文件清单无效')
  for(const p of ['package.json','package-lock.json','scripts/host.mjs','scripts/build.mjs','server/start.mjs','src/app.jsx'])
    ensure(release.files[p],'缺少必要的工作台文件')
  return release
}
export function verifyFolder(dir,version){
  const release=trusted(readFileSync(join(dir,releaseFile)),version)
  const root=realpathSync.native(dir)
  for(const [p,want] of Object.entries(release.files)){
    const f=join(root,p)
    ensure(lstatSync(f).isFile()&&realpathSync.native(f)===f&&hash(readFileSync(f))===want,'更新文件不完整或已变化，请重新准备')
  }
  const lock=readJSON(join(dir,'package-lock.json'))
  ensure(versionAt(dir)===release.version&&lock.version===release.version&&lock.packages[''].version===release.version,'程序和依赖版本不一致')
  return release
}
export const maxArchive=24*1024*1024
export function unpack(bytes,parent,current,wanted){
  ensure(bytes.length>32&&bytes.length<=maxArchive,'请使用 24 MB 以内的官方源代码 ZIP')
  let length=0
  const seen=new Set()
  let entries
  try{
    entries=unzipSync(bytes,{filter:row=>{
      const name=row.name
      ensure(!seen.has(name)&&seen.size<4000&&row.originalSize<32*1024*1024,'目录项异常')
      seen.add(name)
      length+=row.originalSize
      ensure(length<=96*1024*1024,'展开大小超过限额')
      return !name.endsWith('/')
    }})
  }catch{throw Error('更新包损坏、重复文件或超过大小限制，请重新下载')}
  const candidates=Object.keys(entries).filter(n=>/^(?:[^/]+\/)?boardpilot-release\.json$/.test(n))
  ensure(candidates.length===1,'请选择包含签名清单的 BoardPilot 正式版 ZIP')
  const name=candidates[0],prefix=name.slice(0,-releaseFile.length)
  const spec=trusted(entries[name],wanted)
  ensure(compare(spec.version,current)>0,'更新包须比正在运行的版本新。原资料未动。')
  space(parent,length+160*1024*1024)
  mkdirSync(parent,{recursive:true,mode:0o700})
  const dir=join(parent,'v'+spec.version+'-'+randomUUID())
  mkdirSync(dir,{mode:0o700})
  for(const [path,sha] of Object.entries(spec.files)){
    const data=entries[prefix+path]
    ensure(data&&hash(data)===sha,'更新包文件缺失或校验失败，未启用')
    mkdirSync(dirname(join(dir,path)),{recursive:true})
    writeFileSync(join(dir,path),data,{flag:'wx'})
  }
  writeFileSync(join(dir,releaseFile),entries[name],{flag:'wx'})
  verifyFolder(dir,spec.version)
  return {dir,version:spec.version}
}

async function request(url,cap){
  const r=await fetch(url,{headers:{'User-Agent':'BoardPilot-Update'},redirect:'error',signal:AbortSignal.timeout(45000)})
  ensure(r.ok&&Number(r.headers.get('content-length'))<=cap,'更新源不可用或文件过大')
  const parts=[]
  let length=0
  for await(const b of r.body){length+=b.length;ensure(length<=cap,'更新文件超过限额');parts.push(b)}
  return Buffer.concat(parts)
}
export async function findRelease(get=request){
  const tags=JSON.parse((await get('https://api.github.com/repos/'+repository+'/tags?per_page=100',524288)).toString())
  const all=tags.filter(t=>t.name?.startsWith('v')&&isStable(t.name.slice(1))&&/^[a-f0-9]{40}$/.test(t.commit?.sha))
  const last=all.sort((a,b)=>compare(b.name.slice(1),a.name.slice(1)))[0]
  ensure(last,'暂时没有可核实的稳定版本')
  return {version:last.name.slice(1),sha:last.commit.sha}
}
export async function download(target,get=request){
  ensure(isStable(target?.version)&&/^[a-f0-9]{40}$/.test(target.sha),'请先检查官方版本')
  return get('https://codeload.github.com/'+repository+'/zip/'+target.sha,maxArchive)
}
export async function buildProgram(dir){
  await promisify(execFile)(process.execPath,['scripts/build.mjs'],{cwd:dir,windowsHide:true,timeout:90000})
  const info=bundle(dir)
  ensure(sameBundle(info,readJSON(join(dir,'dist/boardpilot.json'))),'前端版本或样式摘要不同，未启用')
  return info
}
// Offline machines may have a working installation but no npm download cache.
// Reuse only the installed, lock-matched dependencies. Never copy the installation root.
function reuseInstalled(dir){
  if(!existsSync('node_modules/.package-lock.json'))return false
  const clean=lock=>Object.entries(lock.packages).filter(([name])=>name).map(([name,pkg])=>[name,pkg.version,pkg.integrity])
  const manifest=readJSON(join(dir,'package-lock.json'))
  if(JSON.stringify(clean(manifest))!==JSON.stringify(clean(readJSON('package-lock.json'))))return false
  const installed=readJSON('node_modules/.package-lock.json').packages
  const entries=clean(manifest).filter(([name])=>installed[name])
  if(!entries.length||!entries.every(([name,v,integrity])=>/^node_modules\/(?:@[\w.-]+\/)?[\w.-]+$/.test(name)&&
    !name.includes('..')&&integrity&&installed[name]?.integrity===integrity&&installed[name]?.version===v&&
    existsSync(join(name,'package.json'))&&readJSON(join(name,'package.json')).version===v))return false
  for(const [name] of entries){
    const path=resolve(name)
    ensure(realpathSync.native(path)===path,'本地依赖位置已更改，请重新安装')
    cpSync(path,join(dir,name),{recursive:true,errorOnExist:true,force:false,filter:file=>{
      ensure(!lstatSync(file).isSymbolicLink(),'不能从链接复用本地依赖')
      return true
    }})
  }
  writeRecord(join(dir,'node_modules/.package-lock.json'),{...manifest,packages:Object.fromEntries(entries.map(([s])=>[s,installed[s]]))})
  return true
}
export async function prepare(dir,offline){
  const options={cwd:dir,windowsHide:true,timeout:180000}
  // Only execute signed build code. Dependency lifecycle scripts are always disabled.
  const args=['ci','--ignore-scripts','--no-fund','--no-audit','--include=dev',offline?'--offline':'--prefer-offline']
  const win=process.platform==='win32'
  const npm=win?join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'):null
  try{
    if(offline&&reuseInstalled(dir)){ /* no package manager or network needed */ }
    else if(win&&existsSync(npm))await promisify(execFile)(process.execPath,[npm,...args],options)
    else if(win)await promisify(execFile)('cmd.exe',['/d','/s','/c','npm.cmd '+args.join(' ')],options)
    else await promisify(execFile)('npm',args,options)
  }catch{throw Error(offline?'离线依赖缓存不足。请保留当前版本，联网后再准备。':'依赖准备失败，请检查网络和剩余空间')}
  const info=await buildProgram(dir)
  await promisify(execFile)(process.execPath,['scripts/host.mjs','--preflight'],{
    ...options,env:{...process.env,BOARDPILOT_OFFLINE:'1',BOARDPILOT_EDA:'off',BOARDPILOT_CODEX:'off',BOARDPILOT_PAIR_QUOTES:'0',
      BOARDPILOT_WB_GATEWAY:'',BOARDPILOT_CATALOG_PORT:'',BOARDPILOT_DATA:resolve(dir,'check-'+randomUUID())}
  })
  return info
}
