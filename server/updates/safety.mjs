import {jsonHash} from '../agents/facts.mjs'
import {workspaceSnapshot} from '../storage/sqlite.mjs'
import {existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {inspect,migrate,backupOwned,restoreExport,pauseForUpdate} from '../../scripts/upgrade.mjs'
import {claimWorkspace} from '../owner.mjs'
import {inspectLibrary,lockQuotes,sameLibrary,dbFile} from './library.mjs'
import {hash,ensure,space,readJSON} from './release.mjs'
import {quoteTime} from '../../core/pricing.mjs'

const fingerprint=v=>hash(JSON.stringify(v))
const optional=f=>existsSync(f)?statSync(f).size:0
// A verified original may be materialized from objects on restore. Predict
// the *complete* output from the source before comparing the destination.
// No directory is exempt and no original attachment may change or vanish.
const fileDigest=rows=>fingerprint(rows.map(r=>[r.path,r.size,r.hash]).sort(([a],[b])=>a<b?-1:a>b?1:0))
function recoveryProof(report,nativePlans){
  const byPath=new Map(report.manifest.map(r=>[r.path,r]))
  const source=fileDigest(report.manifest)
  let rebound=false
  for(const row of nativePlans){
    if(!['review','split'].includes(row.state))continue
    const j=JSON.parse(row.body),t=j.tree
    ensure(j.state===row.state&&j.receipt?.reopened&&t?.hash===jsonHash([t.index,t.dirs,t.files])&&
      /^[a-f0-9]{64}$/.test(t.hash),'原件快照标识或重开记录有变化。')
    const restored=j.recovery?.mode==='archived-snapshot'&&j.recovery.sourceHash===t.hash
    if(restored)rebound=true
    for(const f of t.files){
      const path='native-recovered/'+t.hash+'/'+f.name
      const blob=byPath.get('objects/'+f.hash)
      ensure(blob?.hash===f.hash&&blob.size===f.size&&f.name.split('/').every(n=>n&&n!=='.'&&n!=='..'&&!/[\\:]/.test(n)),
        '原件快照无法按原始内容重建。')
      const old=byPath.get(path)
      if(old||restored)ensure(old?.size===f.size&&old.hash===f.hash,'还原的原件文件已变化或丢失。')
      else byPath.set(path,{path,size:f.size,hash:f.hash})
    }
  }
  return {source,expected:fileDigest([...byPath.values()]),extra:byPath.size-report.manifest.length,rebound,
    binding:fingerprint([report.cover.attachmentDigest,report.engineering.hash])}
}
const restored=(a,b)=>a?.extra>0&&b?.rebound&&a.expected===b.source&&b.extra===0&&a.binding===b.binding
export function assertRestoredFiles(before,current,source,target){
  const prior=before.fileProof,next=current.fileProof
  const a=fileDigest(source),b=fileDigest(target)
  ensure((!prior||a===prior.source)&&b===next.source&&(a===b||restored(prior,next)),
     '附件或工作文件已改变或缺失，请核对后重试。')
}
export function inventory(root){
  const report=inspect(root)
  const {projects,threads,messages,options:settings,requests,attempts,grants,sessions,links,nativePlans}=workspaceSnapshot(dbFile(root))
  const options=settings.filter(o=>/^(current$|thread:|nav:|side:|share:|evidence:|copy-choice:|silk-compare:|annotations:|preference|settings|model)/.test(o.key)).sort((a,b)=>a.key.localeCompare(b.key))
  const projectIds=new Set(projects.map(p=>p.id))
  const owners=new Map(threads.map(t=>[t.id,t.project]))
  ensure(threads.every(t=>projectIds.has(t.project))&&messages.every(t=>owners.has(t.thread))&&requests.every(r=>owners.get(r.thread)===r.project),'对话或委托与工程关系不符')
  const slots=new Map(sessions.map(s=>[s.slot,s]))
  const ids=new Set(attempts.map(j=>j.id))
  const requestsById=new Map(requests.map(r=>[r.id,r]))
  ensure(sessions.every(s=>owners.get(s.thread)===s.project)&&links.every(t=>{
    const s=slots.get(t.slot),r=requestsById.get(t.request)
    return ids.has(t.attempt)&&r&&(t.ownership==='ambiguous'?!t.slot:s?.project===r.project&&s.thread===r.thread)
  }),'会话、轮次和原对话的归属不一致，已停止。')
  const sessionKeys=[...sessions.map(s=>fingerprint(s)),...links.map(({ownership,...t})=>fingerprint(t))]
  for(const req of requests){
    const r=JSON.parse(req.body)
    if(r.shared)sessionKeys.push(fingerprint([r.id,r.thread,r.shared]))
  }
  for(const row of attempts){
    const j=JSON.parse(row.body)
    if(j.side){
      const req=requestsById.get(j.request),turn=links.find(x=>x.attempt===j.id)
      ensure(req&&req.project===j.project&&req.thread===j.thread&&turn?.request===j.request,'追问与消息的归属不一致。')
      sessionKeys.push(fingerprint([j.id,j.side,j.contextHash,j.context,j.answer]))
    }
    if(j.branch){
      const root=requestsById.get(j.branch.group)
      const turn=links.find(x=>x.attempt===j.id)
      ensure(root&&turn&&root.thread===j.thread&&root.project===j.project&&turn.request===j.request&&j.branch.round===j.epoch,'协作与原消息的归属不一致。')
      sessionKeys.push(fingerprint([j.id,j.branch,j.contextHash,j.context,j.answer,j.partProof]))
    }
    if(j.handoff||j.historyMark){
      const turn=links.find(x=>x.attempt===j.id)
      const receipt=j.handoff?.receipt
      ensure(turn&&(!receipt||turn.slot===receipt.slot&&receipt.epoch===j.handoff.epoch+1),'交接回执与会话不符。')
      sessionKeys.push(fingerprint([j.id,j.handoff,j.historyMark,j.markRevision,j.contextHash,j.context,j.answer]))
    }
  }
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
    drift:settings.filter(t=>t.key.startsWith('desktop-drift:')&&JSON.parse(t.json)).length,
    snapshots:projects.filter(p=>p.observation||p.native||Object.values(p.files||{}).some(f=>f?.hash)).length,
    authorizations:report.approved.length+grants.filter(t=>!t.withdrawn).length
  }
  return {key:reportKey,settingsFormat:3,sessionKeys,fileProof:recoveryProof(report,nativePlans),warnings,totals:{projects:projects.length,threads:threads.length,messages:messages.length,
    drafts:drafts.filter(([,u])=>u.draft).length,attachments:report.cover.attachments+attachments.length,requests:requests.length},
    objects:report.manifest.filter(t=>t.path.startsWith('objects/')).map(t=>t.hash),summary:report.content,
    bytes:report.manifest.reduce((sum,o)=>sum+o.size,0)+optional(dbFile(root))+optional(dbFile(root)+'-wal')}
}
export function assertPreserved(prior,current){
  const names={projects:'工程与版次',threads:'对话',messages:'消息',drafts:'草稿、引用和分栏',settings:'偏好与当前位置',requests:'委托',attempts:'任务',attachments:'附件与工作副本'}
  for(const k in names)ensure(prior.key[k]===current.key[k]||k==='attachments'&&restored(prior.fileProof,current.fileProof),names[k]+'的标识或内容不一致，未开放编辑')
  const retained=new Set(current.sessionKeys)
  ensure((prior.sessionKeys||[]).every(key=>retained.has(key)),'会话归属或记录丢失，未开放编辑。')
  const hashes=new Set(current.objects)
  ensure(prior.objects.every(h=>hashes.has(h)),'原件或历史对象丢失')
}
export function safeToStop(store){
  const pending=store.data.schema.pendingWrites()
  ensure(!pending.leased,'存在待核对的写入或副本租约，请先在原工作台核对')
  ensure(!pending.running&&
    !store.list().some(v=>store.read(v.id).tasks.some(t=>t.state==='running')),'还有任务在执行。请等待完成或手动停止并核对。')
  ensure(!existsSync(join(store.root,'quote-desk.session.json')),'请先正常退出报价台，再点重试。')
}
// Work on a new directory only for schema changes. Never replace the user's source.
export async function secureData(row,profile,{fault=(_step)=>{},free,token=randomUUID()}={}){
  ensure([0,6].includes(row.schema),row.schema>6?'资料格式比程序新，拒绝降级写入':'没有可验证的资料转换路径')
  const root=row.path
  const unlock=claimWorkspace(root,{legacy:true})
  let unlockQuotes
  try{
    unlockQuotes=lockQuotes(root)
    ensure(sameLibrary(row,inspectLibrary(root)),'原资料库身份已变化，请重新确认')
    const before=inventory(root)
    ensure(/^[a-f0-9-]{36}$/.test(token),'备份标识无效')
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
// The launcher can outlive many signed app versions. A v0.8.14–19 launcher
// hashes only the first set of preferences, and v0.8.20 adds the second.
// Prove both the old projection and the entire new projection against the
// same verified backup. Never accept a missing field on the strength of the
// new workspace alone. Keep the checks active through the final child probe.
export function upgradeCheckpoint(plan){
  const prior=plan.before
  if(prior.settingsFormat!==undefined||!['compatible','returned'].includes(plan.mode))return prior
  const backup=join(plan.backup,'v06'),data=readJSON(join(plan.backup,'恢复清单.json'))
  const saved=inventory(backup)
  ensure(data.type==='bp.local-backup.1'&&data.schema===6&&data.autoResend===false&&
    data.source===prior.summary&&data.rescue===saved.summary&&!saved.warnings.authorizations,
    '旧入口的备份与升级前资料不一致，未开放编辑。')
  const {options}=workspaceSnapshot(dbFile(backup))
  const exact=re=>fingerprint(options.filter(t=>re.test(t.key)).sort((a,b)=>a.key.localeCompare(b.key)))
  const earlier=exact(/^(current$|thread:|nav:|annotations:|preference|settings|model)/)
  const previous=exact(/^(current$|thread:|nav:|side:|share:|evidence:|annotations:|preference|settings|model)/)
  ensure([earlier,previous].includes(prior.key.settings),'旧入口的偏好与备份不一致，未开放编辑。')
  assertPreserved({...prior,key:{...prior.key,settings:saved.key.settings}},saved)
  return {...saved,summary:prior.summary}
}
export function inspectBeforeOpening(root,plan){
  if(!plan)return
  plan.before=upgradeCheckpoint(plan)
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
