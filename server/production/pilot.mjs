// Combine only board and firmware files issued by this workspace. A pilot
// number tracks a local file review. It never records that hardware was built.
import {zipSync,unzipSync} from 'fflate'
import {sha} from '../eda.mjs'
import {id,now} from '../store.mjs'
import {check,clean} from '../../core/sources.mjs'
import {unique,publicError} from '../agents/ledger.mjs'
import {jsonHash} from '../agents/facts.mjs'
import {checkedFields} from '../native/proposal.mjs'
import {pilotBuild,pilotBuilds} from '../firmware/jobs.mjs'
import {filesFor} from './pack.mjs'
const key=p=>'pilot-reviews:'+p.id
const ledger=(db,p)=>db.option(key(p),[])
const buffer=value=>Buffer.from(JSON.stringify(value,null,2)+'\n')
const allowed=(d,names)=>checkedFields(d,['v','op','requestId',...names])
const label=(s,name,max)=>clean(s,name,max)
const limit=8*1024*1024
const flags={production:false,orderPlaced:false,physicalTest:null,manufactured:null}
const baseInputs=['job','firmware','batch','qty']
function regular(d){
 const batch=label(d.batch,'试产批号',42)
 check(/^[A-Za-z0-9][A-Za-z0-9._-]{0,41}$/.test(batch)&&!batch.endsWith('.'),'BATCH_INVALID · 试产批号限英文字母、数字、点、短横线和下划线')
 check(Number.isSafeInteger(d.qty)&&d.qty>=1&&d.qty<=100000,'BATCH_INVALID · 请填写 1 到 100000 块的计划数量')
 return {job:d.job,firmware:d.firmware,batch:batch.toUpperCase(),qty:d.qty}
}
function lookup(rows,p,batchId){
 const item=check(rows.find(t=>t.id===batchId&&t.project===p.id),'SCOPE_DENIED · 本工程无此试产记录')
 let head=null
 for(const {hash,...event} of item.history){
    check(event.previous===head&&event.digest===item.digest&&event.id===item.id&&hash===jsonHash(event),'VERIFY_FAILED · 批次记录链有变化')
    head=hash
 }
 check(head&&head===item.head&&item.status===item.history.at(-1).state&&item.digest===jsonHash(item.plan)&&item.plan.project===p.id,'VERIFY_FAILED · 试产记录与初次预览不一致')
 return item
}
function append(item,state,d,at=now()){
 const operator=label(d.operator,'经办人或代号',36),reason=label(d.reason,'复核依据',300)
 const event={id:item.id,state,operator,reason,at,digest:item.digest,previous:item.head||null}
 item.status=state
 item.head=jsonHash(event)
 item.history.push({...event,hash:item.head})
}
// On a restored database the real workspace may have returned an approved
// package since backup. Keep the signed bytes and history, suspend re-issue.
export function archivePilots(rows,project,at){
 for(const row of rows){
   lookup(rows,{id:project},row.id)
   if(['pending','accepted'].includes(row.status))
     append(row,'archived',{operator:'工作台恢复',reason:'备份只反映归档时的状态。旧批次停止签发，请在本机重新核对和登记。'},at)
 }
 return rows
}
function contents(blob,manifest,kind){
 const out=unzipSync(blob)
 check(out['manifest.json']&&sha(out['manifest.json'])===manifest,'VERIFY_FAILED · '+kind+' 清单不符')
 const m=JSON.parse(Buffer.from(out['manifest.json']))
 const names=Object.keys(out).filter(n=>n!=='manifest.json')
 check(m.production===false&&Object.keys(m.files).length===names.length,'VERIFY_FAILED · '+kind+' 文件数量不一致')
 for(const n of names){
   const item=m.files[n]
   check(!n.startsWith('/')&&!n.includes('\\')&&!n.includes(':')&&!n.split('/').some(s=>!s||s==='..'||s==='.')&&item&&
   (typeof item==='string'?item===sha(out[n]):item.sha256===sha(out[n])&&item.bytes===out[n].length),'VERIFY_FAILED · '+kind+' 文件内容或名称有变化')
 }
 return {out,m}
}
function material(s,p,record,c,source,reviewer,d){
 const db=s.db,b=regular(d)
 const a=check(record.history.find(t=>t.id===b.job&&t.project===p.id),'SCOPE_DENIED · 装配资料不属于本工程')
 check(c.id===a.receipt&&p.seq===a.seq&&c.source===a.source,'STALE_BASE · 装配包不属于当前工程版本或采集批次')
 const review=reviewer(p,c,source.tree,source.files,a)
 check(review.digest===a.digest&&a.manifest&&a.production===false,'STALE_BASE · 装配计划变化')
 const rebuilt=filesFor(review,source.files['gerber.zip'])
 const data=db.get(a.sha256)
 check(sha(data)===a.sha256&&rebuilt.manifest===a.manifest&&sha(rebuilt.bytes)===a.sha256,'VERIFY_FAILED · 装配原件或导出数据有变化')
 const {j,input,blob}=pilotBuild(db,p,b.firmware,s.native.desktop)
 const assembly=contents(data,a.manifest,'装配'),build=contents(blob,j.artifact.manifest,'固件')
 const am=assembly.m,fm=build.m,fw=fm.firmware
 check(am.schema==='boardpilot.assembly-review.1'&&fm.schema==='boardpilot.arm-review.1'&&fm.stage==='firmware-review'&&fm.job===j.id&&fm.digest===j.digest&&
    fm.approved===j.grant.id&&fw.compiled===true&&fw.target===input.key&&fw.flashed===false&&fw.communication===null&&
    am.digest===a.digest&&am.orderPlaced===false&&am.source===input.archive&&am.source===fm.input.source&&
    am.pcb===input.pcb&&am.pcb===fm.input.pcb&&am.netlist===input.sch&&am.netlist===fm.input.sch&&
    ['board','doc','project','revision','variant','seq'].every(k=>am[k]===input[k]&&am[k]===fm[k]),'VERIFY_FAILED · PCB、网表、板卡、版本或固件不一致')
 const pins=input.proof.pins
 const pinMap=input.proof.device+':'+input.proof.controller+':'+pins.map(t=>t.signal+'='+t.port).join(':')
 const bin=Buffer.from(build.out['firmware/monitor.bin'])
 check(fw.pins===pinMap&&bin.includes(Buffer.from(pinMap+'\x00'))&&sha(build.out['firmware/board.h'])===input.result&&
    sha(build.out['before/board.h'])===input.firmware,'VERIFY_FAILED · 构建文件未绑定当前目标引脚')
 const need=new Set(pins.flatMap(t=>t.ends.map(x=>x.slice(0,x.lastIndexOf('.')))))
 const absent=[...need].filter(ref=>!review.rows.some(r=>r.fitted&&r.ref===ref))
 check(!absent.length,'DNP_INVALID · 固件依赖的信号端点不装或缺失 '+absent.join('、'))
 check(review.rows.some(t=>t.ref===pins[0].ref&&t.mpn===input.proof.device&&t.fitted),'DNP_INVALID · 主控不在装配清单或型号不同')
 const plan={...b,project:p.id,board:p.board,doc:p.g.doc,revision:p.rev,variant:p.variant,seq:p.seq,source:am.source,pcb:am.pcb,netlist:am.netlist,
   capture:c.id,mode:c.mode,eda:c.version,capturedAt:c.at,name:am.name,dnp:am.dnp,manual:am.manual,total:am.total,fitted:am.fitted,
   smt:am.smt,plannedPlacements:am.fitted*b.qty,drc:am.drc,connected:am.connected,
   assemblyHash:a.sha256,assemblyManifest:a.manifest,firmwareHash:j.artifact.hash,firmwareManifest:j.artifact.manifest,
   bin:sha(bin),buildGrant:j.grant.id,target:fw.target,pinMap,pinRefs:[...need].sort(),
   warnings:[...am.warnings,...fm.limitations,'计划数量不含损耗和备料。经办人代号由使用者填写，未经外部身份认证。'],...flags}
 return {plan,digest:jsonHash(plan),assembly,build}
}
function issue(m,item){
 const files={}
 for(const [label,dict] of [['assembly',m.assembly.out],['build',m.build.out]]){
   for(const [name,bytes] of Object.entries(dict))files[label+'/'+name]=bytes
 }
 const a=m.plan
 files['请先阅读.txt']=Buffer.from(['BoardPilot　试产文件评审　'+a.batch,'本包只记录签发时的文件复核。开工前请在工作台核对最新状态，退回后本包失效。',
   a.revision+' / '+a.name+' · '+a.qty+' 块计划 · 实装每板 '+a.fitted+' 件 · 不装 '+(a.dnp.join('、')||'无'),
   'assembly 内含 Gerber.zip、BOM、贴装坐标与不装清单。坐标单位 mm，角度按度计。','build 内含配置前后版、诊断程序、ELF、BIN、编译日志与引脚证据。',
   '引脚 '+a.pinMap,'只有文件批准记录。没有投产授权、下单或实物完成证明。',...a.warnings].join('\r\n'))
 const filesIndex=Object.fromEntries(Object.entries(files).map(([n,b])=>[n,{sha256:sha(b),bytes:b.length}]))
 files['manifest.json']=buffer({schema:'boardpilot.pilot-review.1',id:item.id,asIssued:item.status,head:item.head,history:item.history,
    digest:m.digest,plan:a,files:filesIndex,...flags})
 const blob=Buffer.from(zipSync(files,{level:4,mtime:new Date(2000,0,1)}))
 check(blob.length<=limit,'TOO_LARGE · 联合包超过 8 MiB，请分别保留两个评审包')
 return blob
}
const statusView=(item,p,c)=>({...item,current:item.plan.seq===p.seq&&item.plan.capture===c?.id})
export async function pilot(s,p,d,record,reviewer){
 const {db}=s
 const a=record(db,p),c=a.capture,rows=ledger(db,p)
 const op=d.op
 if(op==='pilot-list'){
   allowed(d,[])
   return {builds:pilotBuilds(db,p),items:rows.map(t=>statusView(lookup(rows,p,t.id),p,c)),...flags}
 }
 const fresh=async inputs=>{
    check(c,'MISSING_INPUT · 先采集同版生产资料')
    const source=await s.read(p,c)
    return material(s,p,a,c,source,reviewer,inputs)
 }
 if(op==='pilot-preview'||op==='pilot-create'){
   const preview=op==='pilot-preview'
   allowed(d,[...baseInputs,...(preview?[]:['confirm','digest','operator','reason'])])
   const m=await fresh(d)
   const unused=()=>check(!ledger(db,p).some(t=>t.plan.batch===m.plan.batch),'BATCH_TAKEN · 批号已使用，请换一个批号并保留旧记录')
   if(preview){unused();return {plan:m.plan,digest:m.digest}}
   check(d.confirm===true&&d.digest===m.digest,'SCOPE_DENIED · 需确认同一批号、数量和工程版本')
   return unique(db,p.id,p.seq,d,()=>{
     unused()
     const list=ledger(db,p)
     const item={id:id(),project:p.id,plan:m.plan,digest:m.digest,history:[],...flags}
     append(item,'pending',d)
     db.set(key(p),[item,...list]);db.audit(p.id,'pilot.pending',m.plan.batch,item.head)
     return {id:item.id,head:item.head}
   })
 }
 const item=lookup(rows,p,d.id)
 if(op==='pilot-accept'||op==='pilot-return'){
   allowed(d,['id','head','confirm','operator','reason'])
   const accept=op==='pilot-accept'
   const m=accept?await fresh(item.plan):null
   return unique(db,p.id,p.seq,d,()=>{
     const list=ledger(db,p),row=lookup(list,p,d.id)
     check(d.confirm===true&&d.head===row.head,'STALE_ATTEMPT · 批次状态已变化或尚未确认')
     check(row.status==='pending'||(!accept&&row.status==='accepted'),'SCOPE_DENIED · 此状态不能再签发或再次退回')
     if(accept)check(row.digest===m.digest,'STALE_BASE · 取件时版本发生变化')
     append(row,accept?'accepted':'returned',d)
     if(accept){
        const blob=issue(m,row)
        row.sha256=db.put(blob);row.bytes=blob.length;row.issuedHead=row.head
     }
     db.set(key(p),list);db.audit(p.id,'pilot.'+row.status,row.plan.batch+' · '+row.head,row.sha256||row.digest)
     return {id:row.id,head:row.head}
   })
 }
 check(['pilot-download','pilot-verify'].includes(op),'SCOPE_DENIED · 不支持的试产操作')
 allowed(d,['id','head',...(op==='pilot-verify'?['base64']:[])])
 const current=async()=>{
    check(item.status==='accepted'&&item.sha256&&item.issuedHead===item.head,'SCOPE_DENIED · 未批准或已退回，禁止领取')
    const m=await fresh(item.plan)
    const row=lookup(ledger(db,p),p,d.id)
    check(item.head===d.head&&row.head===d.head&&row.digest===m.digest,'STALE_ATTEMPT · 已退回或资料变化')
    const blob=db.get(row.sha256)
    check(sha(blob)===row.sha256&&row.bytes===blob.length&&sha(issue(m,row))===row.sha256,'VERIFY_FAILED · 已签发产物不一致')
    return blob
 }
 if(op==='pilot-download'){
    const bytes=await current()
    db.audit(p.id,'pilot.downloaded',item.plan.batch,item.sha256)
    return {name:'BoardPilot-试产评审-'+item.plan.batch+'.zip',sha256:item.sha256,base64:bytes.toString('base64'),...flags}
 }
 check(typeof d.base64==='string'&&d.base64.length<=11184812&&/^[A-Za-z0-9+/]+={0,2}$/.test(d.base64),'请提供 8 MiB 以内的完整 ZIP')
 const submitted=Buffer.from(d.base64,'base64')
 check(submitted.length<=limit&&submitted.toString('base64')===d.base64,'请核对文件类型或大小')
 let reason=''
 try{
    const issued=await current()
    check(issued.equals(submitted),'VERIFY_FAILED · 批次、装配、固件或文件摘要不符')
 }catch(e){reason=publicError(e)}
 const status=reason?'blocked':'matched'
 db.audit(p.id,'pilot.'+status,item.plan.batch+' · '+reason,sha(submitted))
 return {status,reason,sha256:sha(submitted),...flags}
}
