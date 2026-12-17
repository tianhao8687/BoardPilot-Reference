// Build an explicit contact map only for pins attested by the native PCB and sheet.
export function contactPins(p){
 if(!p.observation?.receipt||p.observation.enet!==p.files.sch?.hash||p.index?.board!==p.board||p.index?.doc!==p.g?.doc||
   p.observation.conflict?.length||p.observation.unknown?.length||p.observation.unmapped?.length)return []
 const index=new Map(),seen=new Set(),bad=new Set()
 const k=t=>JSON.stringify([t.ref,t.pin])
 for(const a of p.pcb){
    const key=k(a)
    if(index.has(key))bad.add(key)
    index.set(key,a)
 }
 const list=[]
 for(const t of p.sch){
    const key=k(t)
    if(seen.has(key))bad.add(key)
    seen.add(key)
    const a=index.get(key)
    if(!a||!t.name||!t.uid||!t.port||!t.device||!t.sourceDocument||!t.sourceLine||
      a.board!==p.board||a.state!=='connected'||t.board!==p.board||t.state!=='connected'||a.issue||t.issue||a.name!==t.name||t.scope==='local')continue
    list.push({key,ref:t.ref,pin:t.pin,uid:t.uid,port:t.port,device:t.device,signal:t.name,point:t.ref+'.'+t.pin,
       receipt:p.observation.receipt,source:t.sourceDocument,sourceLine:t.sourceLine,pcbLine:a.line})
 }
 return list.filter(t=>!bad.has(t.key)).sort((a,b)=>a.signal.localeCompare(b.signal)||a.point.localeCompare(b.point))
}
export function factors(change){
 if(!change)return []
 const effects=[]
 if(change.before.part!==change.after.part)effects.push('实装')
 if(change.before.build!==change.after.build)effects.push('固件')
 if(!effects.length)effects.push('手动记录')
 return effects
}
const context=t=>JSON.stringify([t.kind,t.signal,t.net,t.point,t.channel,t.condition,t.device,t.calibration,t.unit,t.exercise])
const reduce=t=>({id:t.id,epoch:t.epoch,kind:t.kind,point:t.point,signal:t.signal,channel:t.channel,hash:t.hash,
  capturedAt:t.capturedAt,device:t.device,condition:t.condition,calibration:t.calibration,part:t.part,build:t.build,
  exercise:t.exercise,min:t.min,max:t.max,mean:t.mean,n:t.n,unit:t.unit})
const compare=(a,b)=>{
 const d=field=>a[field]==null||b[field]==null?null:Number((b[field]-a[field]).toPrecision(10))
 return {min:d('min'),max:d('max'),mean:d('mean'),unit:b.unit,aligned:false}
}
export function retestSummary(p,checks){
 const all=(p.measurements||[]).map((r,i)=>({...r,obsolete:checks[i]?.obsolete!==false}))
 return p.samples.map(s=>{
    const records=all.filter(t=>t.sample===s.id&&!t.retired)
    const present=records.filter(t=>!t.obsolete&&t.epoch===s.epoch)
    const old=records.filter(t=>t.obsolete)
    const prior=new Map()
    for(const row of old){
       const k=context(row),t=prior.get(k)
       if(!t||t.epoch<row.epoch||t.epoch===row.epoch&&Date.parse(t.capturedAt)<Date.parse(row.capturedAt))prior.set(k,row)
    }
    const matches=[],pending=[]
    for(const [k,t]of prior){
       const choices=present.filter(r=>context(r)===k&&r.hash!==t.hash)
       const next=choices.find(r=>r.capturedAt&&t.capturedAt&&Date.parse(r.capturedAt)>Date.parse(t.capturedAt)&&r.condition&&r.calibration)
       if(!next){
          pending.push({before:reduce(t),reason:choices.length?'先核实采集先后、工况与校准':'缺同一测点、通道、工况、仪器和校准条件的本轮原件'})
          continue
       }
       matches.push({before:reduce(t),after:reduce(next),difference:compare(t,next),status:t.exercise?'练习回放':'待人工判读'})
    }
    const latest=s.changes.at(-1),changed=factors(latest)
    const mixed=changed.length>1
    const controls=latest&&changed[0]!=='手动记录'?[
       ...(changed.includes('实装')?[{vary:'实装',constant:'固件',keep:latest.before.build,before:latest.before.part,after:latest.after.part}]:[]),
       ...(changed.includes('固件')?[{vary:'固件',constant:'实装',keep:latest.before.part,before:latest.before.build,after:latest.after.build}]:[])
    ]:[]
    const basis={sample:s.id,rev:s.rev,variant:s.variant,ref:s.ref,epoch:s.epoch,part:s.part,build:s.build}
    return {...basis,changed,mixed,controls,matches,pending,prior:old.length,current:present.map(reduce),history:s.changes.map(t=>({...t,factors:factors(t)})),
       synthetic:records.filter(t=>t.exercise).length,retired:all.filter(t=>t.sample===s.id&&t.retired).length,physical:'unchecked',cause:null,production:false,
       guidance:mixed?'实装和固件同时改变。分开控制变量，不能认定单一根因。':latest?'保持其余条件一致，复测后人工判读。':'保留原件和初始工况，作为后续对照。'}
 })
}
