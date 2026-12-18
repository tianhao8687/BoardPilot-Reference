import {DatabaseSync} from 'node:sqlite'
import {existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {inspect,migrate,backupOwned,restoreExport,pauseForUpdate} from '../../scripts/upgrade.mjs'
import {claimWorkspace} from '../owner.mjs'
import {inspectLibrary,lockQuotes,sameLibrary,dbFile} from './library.mjs'
import {hash,ensure,space} from './release.mjs'
import {quoteTime} from '../../core/pricing.mjs'

const fingerprint=v=>hash(JSON.stringify(v))
const optional=f=>existsSync(f)?statSync(f).size:0
export function inventory(root){
  const report=inspect(root)
  const db=new DatabaseSync(dbFile(root),{readOnly:true})
  try{
    const all=table=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
      ?db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all():[]
    const projects=all('projects').map(r=>JSON.parse(r.json))
    const threads=all('bp_threads')
    const messages=all('bp_turns')
    const options=all('options').filter(o=>/^(current$|thread:|nav:|annotations:|preference|settings|model)/.test(o.key)).sort((a,b)=>a.key.localeCompare(b.key))
    const requests=all('bp_requests')
    const attempts=all('bp_attempts')
    const projectIds=new Set(projects.map(p=>p.id))
    const owners=new Map(threads.map(t=>[t.id,t.project]))
    ensure(threads.every(t=>projectIds.has(t.project))&&messages.every(t=>owners.has(t.thread))&&requests.every(r=>owners.get(r.thread)===r.project),'对话或委托与工程关系不符')
    const drafts=threads.map(r=>[r.id,JSON.parse(r.ui)])
    const attachments=report.manifest.filter(r=>!r.path.startsWith('objects/')).map(r=>[r.path,r.hash])
    const bindings=projects.map(p=>[p.id,p.family,p.parent,p.slot,p.board,p.rev,p.variant,p.g,p.fw,p.files,p.parts,p.pcb,p.sch,p.observation,p.archive,p.copies,p.samples,p.logs,p.releases])
    const reportKey={
      projects:fingerprint(bindings),threads:fingerprint(threads.map(t=>[t.id,t.project,t.title,t.pinned,t.archived,t.kind])),
      messages:fingerprint(messages),drafts:fingerprint(drafts),settings:fingerprint(options),
      requests:fingerprint(requests),attempts:fingerprint(attempts.map(t=>[t.id,t.requirement,t.epoch,t.input,t.provider])),
      attachments:fingerprint([report.cover.attachmentDigest,report.engineering.hash,attachments])
    }
    const warnings={
      expired:projects.reduce((n,p)=>n+(p.parts||[]).filter(x=>quoteTime(x).expired).length,0),
      unconfirmed:attempts.filter(j=>['running','unknown','sending','stopping'].includes(j.state)).length,
      drift:all('options').filter(t=>t.key.startsWith('desktop-drift:')&&JSON.parse(t.json)).length,
      snapshots:projects.filter(p=>p.observation||p.native||Object.values(p.files||{}).some(f=>f?.hash)).length,
      authorizations:report.approved.length+all('bp_grants').filter(t=>!t.withdrawn).length
    }
    return {key:reportKey,warnings,totals:{projects:projects.length,threads:threads.length,messages:messages.length,
      drafts:drafts.filter(([,u])=>u.draft).length,attachments:report.cover.attachments+attachments.length,requests:requests.length},
      objects:report.manifest.filter(t=>t.path.startsWith('objects/')).map(t=>t.hash),summary:report.content,
      bytes:report.manifest.reduce((sum,o)=>sum+o.size,0)+optional(dbFile(root))+optional(dbFile(root)+'-wal')}
  }finally{db.close()}
}
export function assertPreserved(prior,current){
  const names={projects:'工程与版次',threads:'对话',messages:'消息',drafts:'草稿、引用和分栏',settings:'偏好与当前位置',requests:'委托',attempts:'任务',attachments:'附件与工作副本'}
  for(const k in names)ensure(prior.key[k]===current.key[k],names[k]+'的标识或内容不一致，未开放编辑')
  const hashes=new Set(current.objects)
  ensure(prior.objects.every(h=>hashes.has(h)),'原件或历史对象丢失')
}
export function safeToStop(store){
  const exists=(table,where)=>store.one("SELECT 1 FROM sqlite_master WHERE name=?",table)&&store.one('SELECT 1 FROM '+table+' WHERE '+where+' LIMIT 1')
  ensure(!exists('bp_native_leases','job IS NOT NULL')&&!exists('jobs',"state IN ('staged','checked')"),'存在待核对的写入或副本租约，请先在原工作台核对')
  ensure(!exists('bp_attempts',"state IN ('sending','running','stopping')")&&
    !exists('bp_fw_runs',"state='building'")&&!exists('bp_tool_checks',"state='running'")&&
    !store.list().some(v=>store.read(v.id).tasks.some(t=>t.state==='running')),'还有任务在执行。请等待完成或手动停止并核对。')
  ensure(!existsSync(join(store.root,'quote-desk.session.json')),'请先正常退出报价台，再点重试。')
}
// Work on a new directory only for schema changes. Never replace the user's source.
export async function secureData(row,profile,{fault=(_step)=>{},free}={}){
  ensure([0,6].includes(row.schema),row.schema>6?'资料格式比程序新，拒绝降级写入':'没有可验证的资料转换路径')
  const root=row.path
  const unlock=claimWorkspace(root,{legacy:true})
  let unlockQuotes
  try{
    unlockQuotes=lockQuotes(root)
    ensure(sameLibrary(row,inspectLibrary(root)),'原资料库身份已变化，请重新确认')
    const before=inventory(root)
    const token=randomUUID()
    const target=join(profile,'libraries',token)
    const backup=join(profile,'backups',token)
    const rescue=join(profile,'recovery',token)
    space(profile,Math.ceil(before.bytes*3.5)+32*1024*1024,free)
    space(root,8*1024*1024,free)
    fault('backup')
    if(row.schema===0){
      await migrate(root,target,backup,{interrupt:()=>fault('migration')})
      assertPreserved(before,inventory(target))
      ensure(before.summary===inventory(root).summary,'转换期间源数据已改变')
      return {root:target,backup,before,mode:'converted',rescue:root}
    }
    const info=await backupOwned(root,backup)
    ensure(info.source===before.summary,'资料在备份期间已变化，未切换')
    await restoreExport(backup,rescue)
    assertPreserved(before,inventory(rescue))
    ensure(inventory(root).summary===before.summary,'工作副本有新修改，已暂停更新')
    fault('verified')
    return {root,backup,rescue,before,mode:'compatible'}
  }finally{unlockQuotes?.();unlock()}
}
export function inspectBeforeOpening(root,plan){
  if(!plan)return
  const current=inventory(root)
  assertPreserved(plan.before,current)
  if(plan.mode==='compatible')ensure(current.summary===plan.before.summary,'停写后资料再次变化，取消切换')
  pauseForUpdate(root)
  assertPreserved(plan.before,inventory(root))
}
export function recoveryPath(row,plan){
  if(!plan||plan.mode==='converted')return row.path
  try{
    ensure(sameLibrary(row,inspectLibrary(row.path)),'资料库身份已改变')
    assertPreserved(plan.before,inventory(row.path))
    return row.path
  }catch{
    // Preserve any changes made since the backup in their own directory.
    assertPreserved(plan.before,inventory(plan.rescue))
    return plan.rescue
  }
}
