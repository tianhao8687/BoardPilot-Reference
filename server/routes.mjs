// Follow an explicit object through two native netlists. A matching branch
// in a header is a counterfactual comparison, never a record of a flash.
import {check} from '../core/sources.mjs'
import {targets,resolveBus,pinConfig} from '../core/pin-config.mjs'
import {boundFile,exportReceipt,verifiedBytes} from './board-export.mjs'
import {ports,neighbors,anchorDetail,anchorSource,capture} from './anchors.mjs'
import {jsonHash as hash} from './agents/facts.mjs'
import {padLocation} from './native/pad-location.mjs'
import {threadStamp} from './threads.mjs'

const stale='STALE_BASE · 线路、固件或板上对象已改变，请按当前资料重新核对。'
const missing='MISSING_INPUT · 缺少同版线路或唯一的固件定义。'
const denied='SCOPE_DENIED · 请选择本轮已核实的线路和允许查阅的一侧。'
const unique=(list,msg=missing)=>{check(list?.length===1,msg);return list[0]}
const attempt=fn=>{try{return fn()}catch{return null}}
const same=(a,b)=>hash(a)===hash(b)
const safe=v=>typeof v==='string'&&/^[\w.+-]{1,64}$/.test(v)&&!/token|password|bearer|secret|api[_-]?key|sk-|gh[pousr]_|github_pat_/i.test(v)
const signalName=net=>/(?:^|[^A-Z])(?:SDA|SCL)(?=$|[^A-Z])/i.test(net)
export const canTrace=a=>attempt(()=>ports(a).filter(t=>signalName(t.net)).length>=2)
const issue='请核对同一块板上的两根信号线、芯片封装和网表。端点不唯一时无法判断。'
const config='请补齐该线路对应的 board.h 定义和默认引脚映射。'
const limit='仅对照默认引脚。还需核对实际构建、引脚复用和设备烧录记录。'

function assertNet(a,sch,pcb,x){
 const {p,m}=a
 const rows=p.sch.filter(t=>t.name===x.net&&t.state==='connected')
 const native=components=>Object.entries(components).flatMap(([uid,v])=>
   Object.entries(v.pinInfoMap||{}).filter(([,pin])=>pin.net===x.net).map(([k,pin])=>{
     check(String(pin.number)===k,stale)
     return [uid,v.props.Designator,k]
   })).sort()
 const ends=rows.map(t=>[t.uid,t.ref,t.pin]).sort()
 check(same(native(sch),ends)&&same(native(pcb),ends),stale)
 for(const r of rows){
   const link=unique(p.index.mapping.filter(t=>t.ref===r.ref||t.uid===r.uid))
   const page=unique(m.mapping.filter(t=>t.ref===r.ref))
   const part=unique(p.g.parts.filter(t=>t.ref===r.ref))
   check(!link.issue&&!page.issue&&r.board===p.board&&r.uid===link.uid&&r.ref===link.ref&&link.pcbId===part.id&&
      r.sourcePage===page.doc&&page.doc===link.sheet&&page.object===link.object&&page.page===r.page&&
      r.sourceDocument===page.file&&link.file===page.file&&r.sourceLine===link.line&&
      r.line===r.uid+'/pinInfoMap/'+r.pin&&sch[r.uid].pinInfoMap[r.pin].name===r.port&&
      !p.observation.unmapped?.some(t=>t.uid===r.uid),stale)
 }
 const device=sch[x.uid]?.props
 check(device?.['Manufacturer Part']==='STM32F103C8T6'&&/^LQFP-48(?:_|$)/.test(device.FootprintName)&&
   sch[x.uid].pinInfoMap[x.pin].name===x.port,stale)
}
function routing(a){
 const {p,part}=a
 const connectors=ports(a).filter(t=>signalName(t.net))
 check(connectors.length===2&&new Set(connectors.map(x=>x.net)).size===2,missing)
 const receipt=exportReceipt(a),file=boundFile(a,'sch')
 check(receipt.sheet?.consistent===true&&file.bytes.equals(Buffer.from(receipt.sheet.netlist))&&
     !p.observation.unknown?.length&&!p.observation.suspect?.length,stale)
 const schematics=JSON.parse(file.bytes).components,printed=receipt.pcb.nets.components
 const bus=unique(targets.map(t=>attempt(()=>resolveBus(p,t.key))).filter(bus=>bus&&
   bus.pins.every(x=>x.ref!==part.ref&&connectors.some(s=>s.net===x.net))))
 const paths=bus.pins.map(x=>{
   const start=unique(connectors.filter(s=>s.net===x.net))
   const dest=unique(neighbors(a,x.net).filter(t=>t.ref===x.ref&&t.pin===x.pin&&t.line===x.pcbLine))
   assertNet(a,schematics,printed,x)
   return {signal:x.signal,net:x.net,from:start.ref+'.'+start.pin,fromLine:start.line,
     to:dest.ref+'.'+dest.pin,line:dest.line,port:x.port,page:x.page,enet:x.netlist,
     uid:x.uid,sheet:x.sheet,sourceLine:x.sourceLine}
 })
 return {controller:bus.controller,branch:bus.key,device:bus.device,pack:bus.package,datasheet:bus.datasheet,
   spec:bus.revision,paths}
}
function definitions(a,bus){
 const {p}=a,fw=boundFile(a,'fw')
 const text=fw.bytes.toString('utf8')
 check(p.fw?.name==='board.h'&&fw.name===p.fw.name&&text===p.fw.text&&
   !p.fw.remap&&!p.fw.ambiguous&&!p.fw.unsupported,missing)
 const branch=unique(pinConfig(text).filter(b=>b.key===bus.branch))
 const lines=text.split(/\r?\n/)
 return bus.paths.map(path=>{
   const def=unique(branch.pins.filter(row=>row.signal===path.signal&&row.controller===bus.controller))
   const {signal,line,pin}=def,raw=lines[line-1]
   return {signal,line,pin,file:fw.name,condition:branch.at,raw,match:path.port===pin,
     proposal:pin===path.port?null:raw.replace(/(^\s*#\s*define\s+BP_(?:SCL|SDA)_PIN\s+)PB\d+/,(_,start)=>start+path.port)}
 })
}
function baseline(p){
 return hash([threadStamp(p),p.fw?.text,p.fw?.remap,p.fw?.ambiguous,p.fw?.unsupported,p.observation,
   p.index?.mapping,p.index?.geometry,p.pcb,p.sch])
}
function result(a){
 const {p,ref}=a,bus=attempt(()=>routing(a))
 const target=targets.find(t=>t.key===p.fw?.target)?.key||null
 const base={ref:ref.ref,proof:ref.proof,revision:p.rev,variant:p.variant,basis:baseline(p),target,
   files:{pcb:ref.fileHash,archive:ref.archiveHash,enet:p.files.sch?.hash||null,
     receipt:p.observation?.receipt||null,firmware:p.files.fw?.hash||null},
   state:'pending',paths:[],definitions:[],reason:issue,compiled:null,flashed:null,limit}
 if(!bus)return base
 const fw=attempt(()=>definitions(a,bus))
 if(!fw)return {...base,...bus,reason:config}
 return {...base,...bus,definitions:fw,state:fw.every(t=>t.match)?'match':'conflict',reason:null}
}
function difference(prev,now){
 const fields=['板图','网表','固件原件','装配版本','构建选择','分支']
 const values=x=>[x.files.pcb,x.files.enet,x.files.firmware,x.variant,x.target,x.branch||null]
 const after=values(now),changed=values(prev).flatMap((x,i)=>x===after[i]?[]:[fields[i]])
 const compare=(x,signal)=>{
   const a=x.paths.find(row=>row.signal===signal),d=x.definitions.find(row=>row.signal===signal)
   return [x.branch,a?.from,a?.fromLine,a?.net,a?.to,a?.line,a?.port,d?.line,d?.pin,d?.match]
 }
 const signals=[...new Set([...prev.paths,...now.paths].map(r=>r.signal))]
 const updates=[],kept=[]
 for(const signal of signals){
    if(prev.state==='pending'||now.state==='pending'||!same(compare(prev,signal),compare(now,signal)))updates.push(signal)
    else kept.push(signal)
 }
 return {previous:prev.state,changed,updates,kept}
}
export function localRoute(a,previous){
 const value=result(a)
 if(previous)value.diff=difference(previous,value)
 return value
}
export function routeStatus(db,p,turns){
 if(!turns.some(t=>t.reply?.routes?.length))return
 const basis=baseline(p),valid=new Map()
 for(const t of turns)for(const r of t.reply?.routes||[]){
    const files=Object.values(r.files).filter(Boolean)
    for(const h of files)if(!valid.has(h))valid.set(h,!!attempt(()=>verifiedBytes(db,h)))
    r.stale=basis!==r.basis||files.some(h=>!valid.get(h))||!!db.option('desktop-drift:'+p.id,null)
 }
}
export function reviewRoute(db,p,t,d,group=null){
 const prior=group||JSON.parse(check(db.data.threads.turn(d.origin,t),denied).body)
 const prev=unique(prior.refs.filter(x=>x.type==='anchor'&&x.proof===d.proof),denied)
 const old=prior.reply?.routes?.find(r=>r.proof===prev.proof)
 check(prior.projectId===p.id&&prior.board===p.board&&prev.thread===t&&prev.docId==='pcb:'+p.g?.doc&&
    d.stamp===threadStamp(p),stale)
 const key=hash([t,d.origin,prev.proof,baseline(p)])
 const ref=capture(db,p,t,{project:p.id,board:p.board,doc:p.g.doc,source:d.source,stamp:d.stamp,
   ref:prev.ref,object:prev.objectId})
 const route=localRoute(anchorSource(db,p,t,ref),old)
 return {ref,route,key}
}
export const routeModes=['routeBoard','routeConfig','routeBoth']
export function routeProjection(a,mode){
 check(routeModes.includes(mode),denied)
 const r=mode==='routeBoard'?{ref:a.ref.ref,...routing(a)}:localRoute(a)
 check(r.paths.length&&(mode==='routeBoard'||r.definitions.length)&&safe(r.ref),missing)
 const fact={component:r.ref,controller:r.controller,basis:'default_pins_only'}
 if(mode!=='routeConfig')fact.paths=r.paths.map(({signal,from,net,to,line,port,fromLine})=>{
   check([from,net,to,port].every(safe),denied)
   return {signal,from,fromLine,net,to,line,port}
 })
 if(mode!=='routeBoard'){
   fact.branch=r.branch
   // Reconstruct just the two parsed assignments, never a trailing comment.
   fact.definitions=r.definitions.map(({signal,line,pin,file})=>({signal,line,pin,file}))
 }
 return fact
}
export function routeOriginal(a,edge,line){
 const r=localRoute(a)
 const fw=edge==='definition'
 check(Number.isSafeInteger(line)&&(fw||edge==='path'),denied)
 const selected=unique((fw?r.definitions:r.paths).filter(t=>t.line===line),denied)
 const path=unique(r.paths.filter(x=>x.signal===selected.signal))
 const source=anchorDetail(a,'end',path.line)
 const target=unique(a.p.pcb.filter(t=>t.line===path.line))
 const mapped=unique(resolveBus(a.p,r.branch).pins.filter(t=>t.signal===path.signal))
 source.focus={...source.focus,pin:target.pin,line:path.line,...padLocation(a.db,a.p,mapped,target)}
 const netlist=JSON.parse(boundFile(a,'sch').bytes)
 const pin=netlist.components[path.uid].pinInfoMap[target.pin]
 const context={controller:r.controller,branch:r.branch,path,signal:path.signal,spec:r.spec,device:r.device,pack:r.pack,
    datasheet:r.datasheet,source:JSON.stringify(pin),from:a.lines[path.fromLine-1],end:source.original,limit}
 return {...source,edge,line,title:r.ref+' · '+r.controller+' / '+selected.signal,route:context,
   ...fw?{file:selected.file,hash:r.files.firmware,original:selected.raw,truncated:false}:{}}
}
export function inspectRoute(db,p,seq,d){
 check(seq===p.seq&&d.project===p.id&&d.board===p.board&&d.doc===p.g?.doc&&d.revision===p.rev&&
   d.variant===p.variant&&d.stamp===threadStamp(p)&&d.expected===d.citation?.proof,stale)
 return routeOriginal(anchorSource(db,p,d.thread,d.citation),d.edge,d.token)
}
