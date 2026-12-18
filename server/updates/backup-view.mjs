// A backup reader never instantiates the application, queue or a writable
// project. Validate the archive again on open, materialize an independent
// copy with retired grants and expose only escaped, read-only evidence.
import {existsSync,lstatSync,readdirSync,realpathSync,readFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {inspect,restoreExport} from '../../scripts/upgrade.mjs'
import {workspaceSnapshot} from '../storage/sqlite.mjs'
import {binding,dbFile,inspectLibrary,pathKey} from './library.mjs'
import {ensure,space,hash,readJSON,writeRecord} from './release.mjs'
import {csvRecord} from '../references.mjs'
import {raw} from '../project.mjs'
import {parseParts} from '../../core/sources.mjs'
import {quoteTime} from '../../core/pricing.mjs'
import {inventory,assertPreserved} from './safety.mjs'
const same=(a,b)=>pathKey(a)===pathKey(b)
const stamp=(profile,id)=>join(profile,'backup-register',hash(id)+'.json')
const manifest=root=>join(root,'恢复清单.json')
const digest=p=>hash(readFileSync(p))
const identity=b=>[b.session,b.identity,b.id,b.engine||''].join('/')
function safeFolder(profile,folder){
  return same(dirname(folder),join(profile,'backups'))&&lstatSync(folder).isDirectory()&&
    same(realpathSync.native(folder),folder)&&lstatSync(manifest(folder)).isFile()
}
export function rememberBackup(profile,state){
  const path=state.backup
  if(!path||!existsSync(manifest(path)))return
  ensure(safeFolder(profile,path),'备份位置未经确认。')
  const key=stamp(profile,state.id)
  const history=existsSync(key)?readJSON(key):[]
  const seen=history.find(x=>same(x.path,path))
  if(!seen)writeRecord(key,[{path,receipt:digest(manifest(path))},...history].slice(0,64))
}
function validate(profile,active,path,receipt){
  ensure(safeFolder(profile,path),'备份位置不符。')
  const actual=digest(manifest(path))
  ensure(!receipt||actual===receipt,'备份清单发生变化。')
  const data=readJSON(manifest(path))
  const location=join(path,'v06')
  const row=inspectLibrary(location,{preview:true})
  ensure((row.id===active.id||!row.id&&receipt===actual)&&row.schema===6&&row.count>0,'备份工作区身份不符。')
  const report=inspect(location)
  ensure(['bp.recovery.1','bp.local-backup.1'].includes(data.type)&&data.rescue===report.content&&
    !report.approved.length&&!report.running.length&&data.autoResend===false&&Number.isFinite(Date.parse(data.at)),
    '备份、附件或授权核对未通过。')
  if(data.upgrade)ensure(digest(join(location,'upgrade-receipt.json'))===data.upgrade,'版本凭据不符。')
  const snapshot=inventory(location)
  ensure(snapshot.warnings.authorizations===0,'备份仍有有效授权。')
  return {path,at:data.at,receipt:actual,owner:identity(active),snapshot}
}
export function latestBackup(profile,active=binding(profile)){
  if(!active)return null
  let history=[]
  try{history=readJSON(stamp(profile,active.id))}catch{}
  const dirs=join(profile,'backups')
  if(!existsSync(dirs)||!lstatSync(dirs).isDirectory())return null
  const files=readdirSync(dirs,{withFileTypes:true}).filter(f=>f.isDirectory()&&/^[a-f0-9-]{36}$/i.test(f.name))
  const candidates=[]
  for(const f of files)try{
    const path=join(dirs,f.name)
    if(!safeFolder(profile,path))continue
    const receipt=history.find(r=>same(r.path,path))?.receipt
    const at=Date.parse(readJSON(manifest(path)).at)
    if(Number.isFinite(at))candidates.push({path,at,receipt})
  }catch{}
  for(const a of candidates.sort((a,b)=>b.at-a.at)){
    try{return validate(profile,active,a.path,a.receipt)}catch{/* An older complete archive can still be useful. */}
  }
  return null
}
export async function readBackup(profile,selected,{free,fault=(_stage)=>{}}={}){
  const active=binding(profile)
  ensure(active&&selected&&selected.owner===identity(active),'目标工作区已变化，请重新核对。')
  const verified=validate(profile,active,selected.path,selected.receipt)
  space(profile,verified.snapshot.bytes*3+33554432,free)
  const parent=join(profile,'recovery')
  if(existsSync(parent))ensure(lstatSync(parent).isDirectory()&&same(realpathSync.native(parent),parent),'只读副本目录不可用。')
  const copy=join(parent,'view-'+randomUUID())
  fault('before-copy')
  await restoreExport(verified.path,copy)
  writeRecord(join(copy,'未启用.json'),{purpose:'read-only',receipt:verified.receipt})
  fault('after-copy')
  const check=inventory(copy)
  assertPreserved(verified.snapshot,check)
  ensure(!check.warnings.authorizations&&identity(binding(profile))===verified.owner,'备份或目标身份变化，已停止。')
  const snapshot=workspaceSnapshot(dbFile(copy))
  ensure(!snapshot.grants.some(r=>!r.withdrawn)&&snapshot.projects.every(p=>p.pending?.state!=='approved'),'审批尚未停用。')
  const text=file=>{
    ensure(/^[a-f0-9]{64}$/.test(file),'附件标识无效。')
    const bytes=readFileSync(join(copy,'objects',file))
    ensure(hash(bytes)===file,'备份附件已改变。')
    return raw(bytes)
  }
  const projects=snapshot.projects.map(p=>{
    const messages=snapshot.messages.map(r=>({...JSON.parse(r.body),thread:r.thread}))
    const threads=snapshot.threads.filter(t=>t.project===p.id).map(t=>({
      title:t.title,draft:JSON.parse(t.ui).draft,refs:JSON.parse(t.ui).refs,
      turns:messages.filter(m=>m.thread===t.id).map(m=>({text:m.text,at:m.at,
        refs:m.refs,price:m.reply?.purchase?.rows?.map(v=>({ref:v.ref,quantity:v.quantity,unit:v.unit,file:v.file,line:v.rows?.[0]?.line})),
        nets:m.reply?.trace?.map(n=>n.name)}))
    }))
    const quotes=[],sources=new Map()
    const denied=new Set((p.parts||[]).filter(r=>quoteTime(r).issue==='无权查询').map(r=>r.ref))
    const quote=(file,line,ref)=>{
      if(!file||!Number.isInteger(line)||quotes.some(q=>q.file===file&&q.line===line))return
      if(!sources.has(file)){
        const original=text(file)
        sources.set(file,{original,parts:parseParts(original)})
      }
      const {original,parts}=sources.get(file)
      const part=parts.find(r=>r.line===line&&r.ref===ref)
      ensure(part,'报价原行和物料无法对应。')
      const issue=denied.has(ref)?'无权查询':quoteTime(part).issue
      quotes.push({file,line,ref,text:issue?issue+'，未展示库存和价格。':csvRecord(original,line).text})
    }
    for(const r of p.parts||[])quote(p.files.parts?.hash,r.line,r.ref)
    for(const t of threads)for(const m of t.turns)for(const r of m.price||[])quote(r.file,r.line,r.ref)
    const firmware=p.files.fw?.hash?text(p.files.fw.hash):''
    if(firmware&&p.fw?.text)ensure(firmware===p.fw.text,'固件原行无法与备份核对。')
    return {id:p.id,rev:p.rev,name:p.name,board:p.board,threads,quotes,
      files:Object.values(p.files).filter(f=>f?.hash).map(({name,hash})=>({name,hash})),
      firmware:p.files.fw?.name,lines:firmware.split(/\r?\n/),pending:p.pending?.state}
  })
  return {copy,projects,at:verified.at,attachments:check.totals.attachments,
    attempts:snapshot.attempts.map(r=>({id:r.id,state:r.state})),grants:snapshot.grants.length}
}

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const rows=(list,fn)=>(list||[]).map(fn).join('')
export const localTime=at=>new Date(at).toLocaleString('zh-CN',{hour12:false})
export function layout(title,body){
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' · BoardPilot</title><style>body{font:15px/1.65 system-ui,sans-serif;color:#193250;background:#f6f8fc;margin:0}main{max-width:880px;margin:auto;padding:5vh 5vw}h1{font-size:26px}h2{font-size:19px}header,b{font-weight:650}header,a{color:#174fc4}article,section{padding:18px 22px;margin:16px 0;background:white;border:1px solid #d9e0eb;border-radius:13px;overflow-wrap:anywhere}pre,code{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}details{border-top:1px solid #e6ebf1;padding:12px 0}summary{cursor:pointer;font-weight:600}small{color:#546980}button{background:#1758cf;font:inherit;cursor:pointer;color:white;border:0;padding:9px 16px;border-radius:8px}li:target,pre:target{background:#ffedcf}a{margin-right:12px}</style><main><header>BoardPilot</header><h1>'+esc(title)+'</h1>'+body+'</main></html>'
}
export const noticeText=esc
export function renderBackup(view){
  const cite=r=>'<small>'+esc(r.label)+'</small> '
  const projects=rows(view.projects,(p,i)=>{
    const qid=q=>'q-'+i+'-'+q.file+'-'+q.line
    const turns=rows(p.threads,t=>'<details open><summary>'+esc(t.title)+'</summary>'+
      (t.draft?'<p>未发送的草稿</p><pre>'+esc(t.draft)+'</pre>':'')+rows(t.refs,cite)+
      rows(t.turns,m=>'<p>'+esc(m.text)+' '+rows(m.refs,cite)+rows(m.price,q=>
        '<a href="#'+esc(qid(q))+'">'+esc(q.ref)+' · 报价第 '+esc(q.line)+' 行</a>')+
        rows(m.nets,n=>'<a href="#fw-'+i+'">'+esc(n)+' · 固件对照</a>')+'</p>')+'</details>')
    const price=rows(p.quotes,q=>'<pre id="'+esc(qid(q))+'">'+esc(q.ref)+' · 报价第 '+q.line+' 行　'+esc(q.text)+'</pre>')
    const source=p.firmware?'<h3 id="fw-'+i+'">'+esc(p.firmware)+' · 固件原行</h3><ol>'+rows(p.lines,(line,k)=>
      '<li id="f-'+i+'-'+(k+1)+'"><code>'+esc(line)+'</code></li>')+'</ol>':''
    return '<article><h2>'+esc(p.name)+' · '+esc(p.board)+' · Rev.'+esc(p.rev)+'</h2>'+
      '<p>'+(p.pending?'原审批已停用，恢复使用前需重新核对。':'没有可执行的审批。')+'</p>'+turns+
      '<details><summary>查看附件指纹</summary>'+rows(p.files,f=>'<p>'+esc(f.name)+' <code>'+esc(f.hash)+'</code></p>')+'</details>'+
      (price?'<h3>原报价 · 仅代表备份时的资料</h3>'+price:'')+source+'</article>'
  })
  return layout('上次备份 · 只读','<p>'+esc(localTime(view.at))+' · 已核对 '+view.attachments+' 份附件与工作文件。原资料和连接未改动。</p>'+
    '<p>历史授权已停用。没有重新派发任务。</p><details><summary>核对运行记录（'+view.attempts.length+'）</summary>'+
    rows(view.attempts,t=>'<p>'+esc(t.id)+'　'+esc(t.state)+'</p>')+'</details>'+projects)
}
