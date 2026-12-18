import{archivePilots}from'../server/production/pilot.mjs'
import{unzipSync}from'fflate'
// Extra v0.6 records absent from legacy 0.4/0.5 inventories. Only operate on offline copies.
import{join,basename,resolve}from'node:path'
import{mkdirSync,readFileSync,existsSync}from'node:fs'
import{copyTree,readTree}from'../server/native/tree.mjs'
import{sha}from'../server/eda.mjs'
import{signature}from'../server/native/orders.mjs'
import{jsonHash}from'../server/agents/facts.mjs'
import{check}from'../core/sources.mjs'
const hashed=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const json=r=>JSON.parse(r.body)
export function bindings(all,known){
 const refs=[]
 const add=(type,key,h)=>{
    check(hashed(h)&&known.has(h),'OBJECT_MISMATCH · 缺少'+type+'，无法作为完整备份')
    refs.push([type,key,h])
 }
 for(const r of all('projects')){
    const p=JSON.parse(r.json)
    if(p.parentSnapshot)add('上一版快照',p.id,p.parentSnapshot)
    for(const k of ['receipt','enet','index'])if(p.observation?.[k])add('工程读回 '+k,p.id,p.observation[k])
    for(const m of p.measurements||[])add('测量原件',m.id,m.hash)
 }
 for(const row of all('bp_native_plans')){
    const j=json(row)
    for(const f of j.tree.files)add('原生工程快照',j.id,f.hash)
    if(j.witness)add('修改前见证',j.id,j.witness)
    for(const [k,v]of Object.entries(j.receipt?.raw||{}))add('原生核对 '+k,j.id,v)
 }
 for(const row of all('bp_fw_runs')){
    const j=json(row)
    if(j.state==='review'||j.artifact)add('固件评审包',j.id,j.artifact?.hash)
 }
 for(const row of all('options')){
    if(row.key.startsWith('assembly-review:')){
       const r=JSON.parse(row.json)
       for(const v of Object.values(r.capture?.files||{}))add('装配原件',r.capture.id,v)
       for(const v of r.history||[])add('装配评审包',v.id,v.sha256)
    }
    if(row.key.startsWith('pilot-reviews:'))for(const item of JSON.parse(row.json)){
       if(item.sha256||item.issuedHead)add('试产评审包',item.id,item.sha256)
       add('试产装配依据',item.id,item.plan.assemblyHash)
       add('试产固件依据',item.id,item.plan.firmwareHash)
    }
    if(row.key.startsWith('fault-lesson:')){
       const q=JSON.parse(row.json)
       add('经验库证据',q.id,q.content.file)
    }
 }
 return {references:refs.length,types:Object.fromEntries([...new Set(refs.map(t=>t[0]))].map(n=>[n,refs.filter(t=>t[0]===n).length])),hash:sha(JSON.stringify(refs))}
}
export function extraInventory(rows,clean){
 const data=rows('projects').map(t=>JSON.parse(t.json))
 const options=rows('options')
 const assembly=options.filter(t=>t.key.startsWith('assembly-review:')).map(row=>{
    const {capture:c,history}=JSON.parse(row.json)
    return {project:row.key.slice('assembly-review:'.length),capture:c&&{id:c.id,source:c.source,mode:c.mode,count:c.count,files:c.files},
       packages:history.map(h=>({id:h.id,source:h.source,hash:h.sha256,fitted:h.fitted,variant:clean(h.name)}))}
 })
 const lessons=options.filter(t=>t.key.startsWith('fault-lesson:')).map(row=>{
    const v=JSON.parse(row.json)
    return {id:v.id,hash:v.hash,attachment:v.content.file,title:clean(v.content.entry.title),events:v.events.map(x=>({at:x.at,action:x.action,hash:x.hash}))}
 })
 const firmware=rows('bp_fw_runs').map(json).map(j=>({id:j.id,project:j.project,created:j.created,state:j.state,target:clean(j.plan?.input.key),
    reason:clean(j.reason),hardware:j.plan?.hardware?.job,artifact:j.artifact?.hash,bytes:j.artifact?.bytes,production:false}))
 const observations=data.filter(p=>p.observation?.receipt).map(p=>({project:p.id,board:p.board,version:p.observation.version,receipt:p.observation.receipt,source:p.observation.source}))
 const measurements=data.flatMap(p=>(p.measurements||[]).map(m=>({project:p.id,id:m.id,channel:clean(m.channel),point:clean(m.point),
    sample:clean(m.sample),net:clean(m.net),file:m.hash,at:m.capturedAt,exercise:!!m.exercise,retired:!!m.retired,production:false})))
 const workflows=rows('bp_requests').map(json).filter(q=>q.workflow).map(q=>({project:q.project,id:q.id,digest:q.workflow.digest,changed:q.workflow.changed,inheritedApprovals:0}))
 const pilots=options.filter(t=>t.key.startsWith('pilot-reviews:')).flatMap(row=>JSON.parse(row.json).map(t=>({
    id:t.id,project:t.project,batch:clean(t.plan.batch),qty:t.plan.qty,variant:clean(t.plan.name),head:t.head,state:t.status,
    artifact:t.sha256||null,assembly:t.plan.assemblyHash,firmware:t.plan.firmwareHash,
    history:t.history.map(r=>({at:r.at,state:r.state,hash:r.hash,reason:clean(r.reason)})),production:false
 })))
 return {assembly,firmware,measurements,lessons,workflows,observations,pilots}
}
export const extraSections=d=>[
 ['原生读回',d.observations.map(v=>v.project+'　'+v.receipt)],
 ['重新绑定的委托',d.workflows.map(v=>v.id+'　'+v.digest)],
 ['固件与联合评审',d.firmware.map(v=>[v.id,v.target,v.state,v.artifact||v.reason].join('　'))],
 ['试产文件及退回',d.pilots.map(t=>[t.batch,t.variant,t.qty+' 块计划',t.history.map(r=>r.state).join(' → '),t.artifact||'未签发'].join('　'))],
 ['装配原件',d.assembly.map(v=>v.project+'　'+(v.capture?.source||'未取得'))],
 ['装配包',d.assembly.flatMap(v=>v.packages.map(k=>[k.variant,k.id,k.hash].join('　')))],
 ['测量及复测',d.measurements.map(v=>[v.exercise?'练习':'按提交记录，未独立核验',v.retired?'已停用':'留存',v.sample,v.net,v.channel,v.file].join('　'))],
 ['经验与撤回',d.lessons.map(v=>[v.title,v.events.map(e=>e.action).join(' → '),v.attachment].join('　'))]
]
const pathKey=name=>sha(process.platform==='win32'?resolve(name).toLowerCase():resolve(name))
export function retireExtra(db,at,updating=false){
 const has=t=>db.prepare('SELECT name FROM sqlite_master WHERE type=? AND name=?').get('table',t)
 if(!updating&&has('options'))for(const option of db.prepare("SELECT key,json FROM options WHERE key LIKE 'pilot-reviews:%'").all()){
    const rows=archivePilots(JSON.parse(option.json),option.key.slice('pilot-reviews:'.length),at)
    db.prepare('UPDATE options SET json=? WHERE key=?').run(JSON.stringify(rows),option.key)
 }
 if(has('bp_fw_runs'))for(const row of db.prepare("SELECT * FROM bp_fw_runs WHERE state IN ('proposed','approved','building')").all()){
    const j=json(row)
    if(j.grant)j.grant.withdrawn=at
    j.finished=at;j.state=j.state==='building'?'interrupted':'revoked'
    j.reason='恢复归档，旧提案和批准已停止，不再派发'
    db.prepare('UPDATE bp_fw_runs SET state=?,body=? WHERE id=?').run(j.state,JSON.stringify(j),j.id)
 }
 if(has('bp_tool_checks'))for(const row of db.prepare("SELECT * FROM bp_tool_checks WHERE state='running'").all()){
    const r=json(row)
    r.state='unknown';r.pending=null;r.note='归档前未决，不重放权限请求'
    db.prepare('UPDATE bp_tool_checks SET state=?,body=? WHERE id=?').run(r.state,JSON.stringify(r),r.id)
 }
 // Keep identifiers for reconciliation. A recovered record is never a resume handle.
 if(!updating&&has('bp_session_turns'))db.exec("UPDATE bp_session_turns SET ownership='restored' WHERE slot IS NOT NULL")
 if(!updating)for(const row of db.prepare('SELECT id,body FROM bp_attempts').all()){
    const j=json(row)
    j.accept=false;j.workspace=null;j.recoveredAt??=at
    db.prepare('UPDATE bp_attempts SET body=? WHERE id=?').run(JSON.stringify(j),j.id)
 }
 if(has('bp_provider'))db.exec('DELETE FROM bp_provider')
 if(!updating&&has('bp_commands')){
    // Preserve the command ID as a tombstone. A delayed old client sees a clear refusal.
    db.prepare("UPDATE bp_commands SET body=?").run(JSON.stringify({retiredOnRestore:true,at}))
 }
}
// A dialog preview is backed by one immutable board object. No directory,
// writer path, editor receipt or authorization can be recovered from it.
function recoverSilkSnapshot(j,root){
 const t=j.tree,f=t?.files?.[0],s=j.scope?.silk,r=s?.ref,op=j.plan?.ops?.[0]
 const valid=j.state==='revoked'&&j.scope?.previewOnly===true&&r?.type==='silk'&&
   r.projectId===j.project&&r.thread===s.thread&&r.fileHash===t?.hash&&
   !j.entry&&!j.copy&&!j.secret&&!j.receipt&&!j.grant&&!j.recovery&&!j.sourceJob&&
   hashed(t.hash)&&t.files?.length===1&&t.dirs?.length===0&&f?.hash===t.hash&&f.size===t.bytes&&
   typeof t.index==='string'&&t.index===f.name&&/^[^/\\:\x00-\x1f]+\.epcb2$/i.test(t.index)&&
   t.pathKey===jsonHash(['snapshot',t.hash])&&j.plan?.target===t.index&&
   j.plan?.ops?.length===1&&op.kind==='move_text'&&op.id===r.objectId&&op.sourceLine===r.line&&
   j.plan?.silk?.sourceLine===r.line&&signature(j)===j.digest
 check(valid,'丝印预览的原件身份、提案或权限不一致，已保留原资料')
 const bytes=readFileSync(join(root,'objects',t.hash))
 check(bytes.length===f.size&&sha(bytes)===t.hash,'丝印原件快照不一致，无法核对旧预览')
 return {...j,entry:null}
}
export function rebindRecord(j,root,target){
 if(j.version==='snapshot')return recoverSilkSnapshot(j,root)
 check(hashed(j.tree.hash)&&basename(j.tree.index)===j.tree.index&&/\.eprj3$/i.test(j.tree.index),'工程索引不能安全恢复')
 const next={...j}
 delete next.secret
 next.entry=null
 if(j.copy){
    check(/^[a-f0-9-]{36}$/.test(j.copyId)&&j.tree.index===basename(j.copy),'需要重新绑定副本目录')
    const file=join('native-copies',j.copyId,j.tree.index)
    const present=existsSync(join(root,file))
    check(present||!['split','review'].includes(j.state),'缺少原生副本，禁止用旧路径替代')
    next.copy=present?join(target,file):null
 }
 // Keep immutable historical path hashes in the signed plan. Active paths are separate.
 if(['split','review'].includes(j.state)){
    check(next.copy&&j.receipt?.reopened,'核验记录或副本路径缺失')
    const parent=join(root,'native-recovered')
    mkdirSync(parent,{recursive:true})
    const saved=join(parent,j.tree.hash)
    if(!existsSync(saved)){
       const data=new Map()
       for(const f of j.tree.files){
          check(hashed(f.hash),'缺原始资料指纹')
          const b=readFileSync(join(root,'objects',f.hash))
          check(sha(b)===f.hash,'工程快照文件指纹不符')
          data.set(f.name,b)
       }
       copyTree({...j.tree,data,root:join(root,'objects')},saved)
    }
    check(readTree(join(saved,j.tree.index)).hash===j.tree.hash,'原件快照不一致，请先核对')
    next.entry=join(target,'native-recovered',j.tree.hash,j.tree.index)
    next.recovery={sourcePathKey:pathKey(next.entry),copyPathKey:pathKey(next.copy),sourceHash:j.tree.hash,mode:'archived-snapshot'}
 }
 return next
}

// Reconstruct only a completely absent copy from its own verified joint archive.
// Never merge an edited directory or follow a path stored in the old database.
export function requireLocalCopy(j,root,db){
 if(!['review','split'].includes(j.state))return
 const m=j.receipt?.result
 check(/^[a-f0-9-]{36}$/.test(j.copyId)&&j.copy&&m?.hash===j.receipt?.files?.result&&
    typeof m?.index==='string'&&m.index===basename(j.copy)&&m.index===j.tree.index&&/\.eprj3$/i.test(m.index),
    '缺少已核验的工程目录清单')
 const dir=join(root,'native-copies',j.copyId)
 if(existsSync(join(dir,m.index)))return
 check(!existsSync(dir),'副本目录不完整。禁止覆盖手动改动，请先核对目录')
 const fw=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='bp_fw_runs'").get()
 const list=fw?db.prepare("SELECT body FROM bp_fw_runs WHERE project=? AND state='review'").all(j.project).map(json):[]
 const ref=list.find(t=>t.plan.hardware?.job===j.id&&t.plan.hardware?.hash===m.hash&&
    t.artifact?.review?.hardware?.hash===m.hash&&hashed(t.artifact.hash))
 check(ref,'MISSING_COPY · 本机副本缺失，也没有精确匹配的联合评审包，禁止使用旧路径替代')
 const bytes=readFileSync(join(root,'objects',ref.artifact.hash))
 check(sha(bytes)===ref.artifact.hash&&m.files.length<=600&&m.bytes<=90*1024*1024,'归档或硬件清单无效')
 const expected=new Map(m.files.map(t=>['hardware/'+t.name,t]))
 const seen=new Set()
 let total=0
 const parts=unzipSync(bytes,{filter:t=>{
    if(!t.name.startsWith('hardware/'))return false
    const row=expected.get(t.name)
    check(row&&!seen.has(t.name)&&t.originalSize===row.size&&Number.isSafeInteger(row.size)&&row.size>=0,'联合包硬件文件与原生清单不符')
    total+=row.size
    check(total<=m.bytes,'联合包硬件总量不符')
    seen.add(t.name)
    return true
 }})
 check(seen.size===expected.size&&m.files.length===seen.size&&total===m.bytes,'联合包硬件文件不全')
 const data=new Map()
 for(const [path,row]of expected){
    const b=parts[path]
    check(b?.length===row.size&&sha(b)===row.hash,'联合包硬件文件摘要不符')
    data.set(row.name,b)
 }
 mkdirSync(join(root,'native-copies'),{recursive:true})
 copyTree({...m,data,root:join(root,'objects')},dir)
 j.recoveredFrom={job:ref.id,artifact:ref.artifact.hash,hash:m.hash,files:m.files.length}
}
