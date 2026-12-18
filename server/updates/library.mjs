import {DatabaseSync} from 'node:sqlite'
import {existsSync,lstatSync,realpathSync,readdirSync,mkdirSync,statSync} from 'node:fs'
import {join,resolve,delimiter,dirname,basename} from 'node:path'
import {homedir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import {ensure,readJSON,writeRecord,hash,isStable} from './release.mjs'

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
export function inspectLibrary(path,{preview=false}={}){
  path=resolve(path)
  ensure(existsSync(dbFile(path)),'原资料库未连接，未新建空库。请重新连接原磁盘后重试。')
  const disk=lstatSync(path,{bigint:true}),file=lstatSync(dbFile(path),{bigint:true})
  ensure(disk.isDirectory()&&file.isFile()&&file.nlink===1n,'请选择实际资料目录，不能使用链接')
  // A closed WAL database normally creates sidecars even when opened read-only.
  // Never ignore committed WAL contents or a hot rollback journal.
  const live=['-wal','-journal'].some(ext=>existsSync(dbFile(path)+ext)&&statSync(dbFile(path)+ext).size)
  const source=preview&&!live?pathToFileURL(dbFile(path)).href+'?immutable=1':dbFile(path)
  const db=new DatabaseSync(source,{readOnly:true})
  try{
    const schema=db.prepare('PRAGMA user_version').get().user_version
    const count=db.prepare('SELECT COUNT(*) n FROM projects').get().n
    if(preview&&[0,6].includes(schema)){
      const bad=db.prepare("SELECT id FROM projects WHERE json_extract(json,'$.id') IS NOT id OR json_type(json,'$.name') IS NOT 'text' LIMIT 1").get()
      ensure(!bad,'工程标识或格式无效')
    }
    const opt=k=>JSON.parse(db.prepare('SELECT json FROM options WHERE key=?').get(k)?.json||'null')
    const id=opt('boardpilot.library')||null
    const last=db.prepare("SELECT json_extract(json,'$.name') name FROM projects WHERE id=?").get(opt('current'))?.name
    const name=String(last||basename(dirname(path))).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,72)
    ensure(!id||typeof id==='string','资料库标识无效')
    const stat=statSync(dbFile(path))
    const modified=live&&existsSync(dbFile(path)+'-wal')?new Date(Math.max(stat.mtimeMs,statSync(dbFile(path)+'-wal').mtimeMs)):stat.mtime
    const identity=hash([pathKey(realpathSync.native(path)),disk.dev,disk.ino,file.dev,file.ino].join('/'))
    let activity=0
    const projects=[]
    if(preview){
      for(const {id,json} of db.prepare('SELECT id,json FROM projects ORDER BY rowid').all()){
        const {name,slot,board,rev,variant}=JSON.parse(json)
        projects.push({id,name,slot,board,rev,variant})
      }
      for(const [table,col] of [['events','time'],['bp_threads','updated']]){
        if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue
        const last=db.prepare('SELECT max('+col+') AS t FROM '+table).get().t
        activity=Math.max(activity,Date.parse(last)||0)
      }
    }
    return {path,id,count,name,identity,schema,projects,activity,used:modified.toLocaleString('zh-CN')}
  }finally{db.close()}
}
export function sameLibrary(a,b){
  return !!a&&!!b&&a.identity===b.identity&&(!a.id||a.id===b.id)
}
const installPattern=/^BoardPilot(?:-Reference)?(?:-v?(\d+\.\d+\.\d+)|-main)?$/i
function installation(path,match){
  try{
    if(!lstatSync(path).isDirectory()||!['package.json','server/owner.mjs','server/store.mjs','server/start.mjs']
      .every(f=>lstatSync(join(path,f)).isFile())||!lstatSync(join(path,'server')).isDirectory())return false
    const pkg=readJSON(join(path,'package.json'))
    return pkg.name==='boardpilot-local-lab'&&isStable(pkg.version)&&(!match?.[1]||pkg.version===match[1])
  }catch{return false}
}
const incomplete='资料目录不完整。请找回包含 boardpilot.sqlite 和 objects 的完整目录，或从独立备份恢复。'
const offline='原资料库未连接。请接回原磁盘并重启。已保留全部记录。'
const occupied='资料库正被占用。请在原工作台保存并正常关闭，再重新启动。'
const damaged='无法识别这份资料。请检查访问权限、原库与附件是否完整，或从已核验的备份恢复。'
function available(path){
  for(const name of ['.boardpilot-owner.sqlite','.boardpilot-quotes.sqlite']){
    const file=join(path,name)
    if(!existsSync(file))continue
    ensure(lstatSync(file).isFile(),damaged)
    let db
    try{
      db=new DatabaseSync(file,{readOnly:true})
      db.exec('PRAGMA busy_timeout=0; SELECT name FROM sqlite_schema LIMIT 1')
    }catch{throw Error(occupied)}finally{db?.close()}
  }
  ensure(!existsSync(join(path,'quote-desk.session.json')),occupied)
}
const recovery=p=>/(?:^|[\\/])(?:backups?|recovery|restore|rescue|备份|恢复副本)(?:[\\/]|$)/i.test(p)||
  ['未启用.json','回滚后只读.json','legacy-manifest.json','恢复清单.json'].some(n=>existsSync(join(p,n)))
function preview(path,{owned=false}={}){
  ensure(!recovery(path)||owned,'这是备份或恢复副本。请先恢复到独立资料目录，保留备份原件。')
  ensure(existsSync(path),offline)
  ensure(lstatSync(path).isDirectory()&&pathKey(realpathSync.native(path))===pathKey(path),'请直接选择实际目录，不能使用链接。')
  ensure(existsSync(dbFile(path)),incomplete)
  if(!owned)available(path)
  let row
  try{row=inspectLibrary(path,{preview:true})}catch(e){
    throw Error(/busy|locked/i.test(e.message)?occupied:damaged)
  }
  ensure([0,6].includes(row.schema),row.schema>6?'资料格式比本程序新。请使用对应新版打开，未降级写入。':damaged)
  ensure(row.count>0&&existsSync(join(path,'objects'))&&lstatSync(join(path,'objects')).isDirectory(),incomplete)
  return row
}
export function confirmLibrary(expected){
  ensure(expected?.path,'缺少已核对的项目位置，请重新启动。')
  const row=preview(expected.path,{owned:expected.restored===true})
  if(expected.restored)available(expected.path)
  ensure(sameLibrary(expected,row)&&row.id===expected.id&&row.schema===expected.schema&&row.count===expected.count,
    '项目所在的资料已改变，请重新启动后再试。')
  return row
}
const envInstalls=()=>(process.env.BOARDPILOT_INSTALLS||'').split(delimiter).filter(Boolean)
export function candidates({profile,dir,old=binding(profile),installations=envInstalls(),current}){
  const roots=[dir,...(old?.installs||[])]
  const locations=[...roots,profile,...installations].map(p=>join(resolve(p),'data-v06'))
  const issues=[],rows=[]
  for(const parent of new Set(roots.map(p=>dirname(resolve(p))))){
    if(!existsSync(parent))continue
    let entries
    try{entries=readdirSync(parent,{withFileTypes:true})}
    catch{issues.push({path:parent,reason:'无法读取安装位置，请检查目录权限。'});continue}
    for(const entry of entries){
      const m=entry.name.match(installPattern)
      if(!m||!entry.isDirectory())continue
      const p=join(parent,entry.name)
      if(installation(p,m))locations.push(join(p,'data-v06'))
    }
  }
  const seen=new Set(current?[pathKey(current.path)]:[])
  for(const path of locations){
    const key=pathKey(path)
    if(seen.has(key)||recovery(path))continue
    seen.add(key)
    try{
      if(!existsSync(path))continue
      if(!existsSync(dbFile(path))&&!readdirSync(path).length)continue
      rows.push(preview(path))
    }catch(e){issues.push({path,reason:/[\u4e00-\u9fa5]/.test(e.message.split(':')[0])?e.message:damaged})}
  }
  return {rows,issues}
}
export async function discover({profile=profilePath(),dir=process.cwd(),explicit=process.env.BOARDPILOT_DATA,
  installations=envInstalls()}={}){
  const old=binding(profile)
  const preferred=explicit?resolve(explicit):old?.path
  const fresh=path=>({path,fresh:true,id:randomUUID()})
  if(preferred){
    if(!old&&explicit&&(!existsSync(preferred)||!readdirSync(preferred).length))return fresh(preferred)
    const bound=old&&pathKey(old.path)===pathKey(preferred)
    const row=preview(preferred,{owned:bound})
    ensure(!bound||sameLibrary(old,row),'资料库身份与上次记录不同。请接回原磁盘，原数据已保留。')
    return {...row,restored:!!bound&&recovery(preferred)}
  }
  const {rows,issues}=candidates({profile,dir,old,installations})
  if(issues.length)throw Error(issues[0].reason+' 未新建或切换工作区。')
  if(!rows.length)return fresh(join(profile,'data-v06'))
  if(rows.length===1)return rows[0]
  // A last genuine edit is stronger evidence than the date of an extracted ZIP.
  const ordered=rows.slice().sort((a,b)=>b.activity-a.activity)
  const latest=ordered[0]
  ensure(latest.activity&&latest.activity>ordered[1].activity,
    '多份工程记录的最后编辑时间相同，无法安全接续。已保留全部原件，请从上次使用的启动入口重试。')
  return latest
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
