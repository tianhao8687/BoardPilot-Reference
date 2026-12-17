import{check,parseLogs}from'../../core/sources.mjs'
import{raw,logState,explicitResult}from'../project.mjs'
import{jsonHash}from'../agents/facts.mjs'
import{body}from'../agents/ledger.mjs'
import{attested}from'../firmware/attestation.mjs'
import{resolvePorts,pinConfig}from'../../core/pin-config.mjs'
import{sha}from'../eda.mjs'

export const context=p=>({id:p.id,name:p.name,board:p.board,doc:p.g?.doc||null,rev:p.rev,variant:p.variant,seq:p.seq,
  pcb:p.files.geometry?.hash||null,sch:p.files.sch?.hash||null,fw:p.files.fw?.hash||null,receipt:p.observation?.receipt||null})
// Net names offer a consistency check on an engineer's nominal rating. They are not physical readings.
export function suggestedMV(net){
 const r=/^\+?(\d{1,3})(?:(?:V)(\d{1,3})?|[.](\d{1,3})V)$/i.exec(net)
 if(!r)return null
 return Number(r[1])*1000+Number((r[2]||r[3]||'').padEnd(3,'0'))
}
function ports(db,p){
 if(p.observation?.receipt)return attested(db,p).sch
 return []
}
export function anchors(db,p){
 const opts=[]
 const pinMap=new Map()
 let warning=''
 try{
   for(const t of ports(db,p)){
       if(t.state!=='connected'||t.issue||t.board!==p.board)continue
       const k=JSON.stringify([t.ref,t.pin,t.name])
       pinMap.set(k,pinMap.has(k)?null:t)
   }
 }catch{warning='图页与原生回执不匹配，不能采纳。'}
 const counts=new Map(),map=new Map()
 for(const t of p.g?.parts||[])map.set(t.ref,map.has(t.ref)?null:t)
 for(const t of p.pcb||[]){
   if(t.board!==p.board||t.state!=='connected'||!t.name||!t.ref||!t.pin||t.issue||!map.get(t.ref))continue
   const key=JSON.stringify([t.ref,t.pin])
   counts.set(key,(counts.get(key)||0)+1)
   const part=map.get(t.ref),sheet=pinMap.get(JSON.stringify([t.ref,t.pin,t.name]))
   const pin=sheet?.uid===part.uid&&sheet?.device&&sheet?.port?sheet:null
   const token=jsonHash([p.id,p.board,p.g.doc,p.files.geometry?.hash,t.ref,t.pin,part.uid,t.name,t.line])
   opts.push({token,key,ref:t.ref,pin:t.pin,net:t.name,line:t.line,uid:part.uid||null,device:pin?.device||null,port:pin?.port||null,
      pack:pin?.package||null,source:pin?.sourceDocument||null,sourceLine:pin?.sourceLine||null,nominal:suggestedMV(t.name)})
 }
 const rows=opts.filter(t=>counts.get(t.key)===1).map(({key,...r})=>r)
 return {warning,rows:rows.sort((a,b)=>(b.nominal!==null)-(a.nominal!==null)||a.net.localeCompare(b.net)||a.ref.localeCompare(b.ref)||a.pin.localeCompare(b.pin))}
}
function failure(j){
 const step=j.log?.find(t=>Number.isInteger(t.code)&&t.code!==0&&t.text?.trim())
 if(j.state!=='failed'||!step||!j.grant?.used||j.grant.withdrawn||!j.plan?.input?.proof?.pins?.length)return null
 const text=step.text.split(/\r?\n/).map(s=>s.trim()).find(s=>/error[: ]|failed/i.test(s))||step.text.trim()
 const input=j.plan.input
 return {kind:'compile',key:'build:'+j.id,title:input.key+' · '+text.slice(0,155),at:j.finished,
    ref:input.proof.pins[0].ref,device:input.proof.device,identifier:j.id,step:step.name,code:step.code,original:step.text.slice(0,900),
    hash:jsonHash(j.log),target:input.key,controller:input.proof.controller,remap:input.proof.remap??null,
    pins:input.proof.pins.map(t=>({pad:t.pin,port:t.port,signal:t.signal,fw:t.source.pin,line:t.source.line,net:t.net})),
    firmware:input.firmware,compiler:j.plan.profile?.version||j.log[0]?.text?.trim(),jobDigest:j.digest,
    scope:'真实构建日志，仅证明构建失败。未对样机或总线作推断。'}
}
function failures(db,p){
 if(!db.one("SELECT name FROM sqlite_master WHERE type='table' AND name='bp_fw_runs'"))return []
 const builds=db.all("SELECT body FROM bp_fw_runs WHERE project=? AND state='failed' ORDER BY rowid DESC LIMIT 150",p.id).map(body)
 return builds.map(j=>[j,failure(j)]).filter(([,t])=>t)
}
function event(p,row){
 const s=p.samples.find(t=>t.id===row.sample)
 if(logState(s,row)!=='条件匹配'||!explicitResult(row)||row.checks?.at(-1)?.state!=='seen')return null
 return {kind:'log',key:'row:'+row.id,title:s.id+' · '+row.channel+' '+row.result+' · '+row.file+' 第 '+row.line+' 行',at:row.at,
   ref:s.ref,device:s.part,sample:s.id,build:s.build,epoch:s.epoch,identifier:row.id,condition:row.condition,channel:row.channel,point:row.point,
   unit:row.unit,time:row.time,result:row.result,hash:row.hash,file:row.file,line:row.line,review:row.checks.at(-1),
   scope:'工程师已阅的异常记录，仅表示原始现象。异常响应也可能符合测试预期。'}
}
export function candidates(db,p){
 return [...failures(db,p).map(([,t])=>t),...p.logs.map(t=>event(p,t)).filter(Boolean)].map(({kind,key,title,ref,device,at,scope})=>({kind,key,title,ref,device,at,scope}))
}
function settings(db,p){
 const v=attested(db,p)
 check(p.fw?.name==='board.h'&&p.fw.target&&sha(Buffer.from(p.fw.text))===p.files.fw?.hash,'固件文件或编译分支不完整')
 db.get(p.files.fw.hash)
 const config=pinConfig(p.fw.text).find(t=>t.key===p.fw.target)
 check(config,'当前固件目标不存在')
 return resolvePorts(v,config)
}
export function original(db,p,key){
 check(typeof key==='string'&&key.length<100,'无效故障来源')
 if(key.startsWith('build:')){
    const [j,t]=check(failures(db,p).find(([,v])=>v.key===key),'MISSING_INPUT · 未找到本工程的实际构建失败')
    const x=j.plan.input
    check(jsonHash([j.id,j.project,j.created,j.plan])===t.jobDigest&&j.grant.digest===j.digest&&j.project===p.id&&x.project===p.id&&x.board===p.board&&x.doc===p.g.doc&&x.pcb===p.files.geometry.hash&&x.sch===p.files.sch.hash&&x.firmware===p.files.fw.hash&&x.revision===p.rev&&x.variant===p.variant&&x.key===p.fw.target,'STALE_BASE · 构建记录与当前工程版本不同')
    const proof=settings(db,p)
    check(jsonHash(proof)===jsonHash(x.proof),'STALE_BASE · 原生引脚映射与原构建不符')
    return {info:t,raw:Buffer.from(JSON.stringify(j.log,null,2)+'\n'),format:'build-log.json'}
 }
 const row=check(p.logs.find(t=>'row:'+t.id===key),'MISSING_INPUT · 未找到本工程的日志')
 const info=check(event(p,row),'STALE_BASE · 需要本轮已阅、板号和条件一致的异常行')
 const bytes=db.get(row.hash)
 const data=check(parseLogs(raw(bytes)).find(t=>t.line===row.line),'MISSING_INPUT · 源文件没有该条记录')
 for(const field of ['result','channel','unit','point','time','sample','part','build','condition']){
    const changed=field==='condition'&&row.manual
    check(changed||data[field]===row[field]||row.manual&&['sample','part','build'].includes(field)&&!data[field],'VERIFY_FAILED · 日志与原始来源不同')
 }
 info.original=JSON.stringify(data)
 return {info,raw:bytes,format:'fault-log.txt'}
}
export function proofIssues(db,p,source,pin){
 const problems=[],s=source.evidence,a=source.rail
 if(!pin.device||!pin.port||!pin.pack)problems.push('缺少同板原理图和 PCB 的器件、封装与引脚回执')
 else if(pin.device!==a.pin.device||pin.pack!==a.pin.pack||pin.port!==a.pin.port||pin.pin!==a.pin.pin)problems.push('所选器件、封装或供电引脚与前提不符')
 if(s.kind==='compile'){
    if(p.fw?.target!==s.target)problems.push('编译目标与来源不同或尚未选择')
    else try{
       const current=settings(db,p)
       if(current.device!==s.device||current.controller!==s.controller||jsonHash(current.remap??null)!==jsonHash(s.remap)||
          jsonHash(current.pins.map(v=>[v.signal,v.pin,v.port,v.source.pin]))!==jsonHash(s.pins.map(v=>[v.signal,v.pad,v.port,v.fw])))problems.push('固件分支或引脚问题与历史样本不同')
    }catch{problems.push('无法核实本版固件的目标、原生端点或引脚分配')}
 }else{
    const matching=p.logs.some(row=>{
       const t=event(p,row)
       return t&&t.ref===pin.ref&&t.device===s.device&&t.build===s.build&&t.condition===s.condition&&t.channel===s.channel&&t.point===s.point&&t.unit===s.unit&&t.result===s.result
    })
    if(!matching)problems.push('缺少同工况、实装、构建、测点和异常结果的本轮已阅记录')
 }
 return problems
}
