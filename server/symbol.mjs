// Resolve legacy EDA documents whose Symbol and Footprint keys live in DEVICE.
// Never merge repeated references by label. Only a complete set of distinct PART
// instances, one package and a unique physical binding may form a single device.
const list=(doc,kind)=>[...doc?.atoms?.values()||[]].filter(v=>v.type===kind&&v.value)
const usable=s=>typeof s==='string'&&s.length>0&&s.length<160&&!/[\x00-\x1f]/.test(s)
export function symbolLookup(bundle){
 const cached=new Map()
 function spec(symbol){
   if(cached.has(symbol))return cached.get(symbol)
   const doc=bundle?.get(symbol)
   if(doc?.docType!=='SYMBOL')return
   const parts=list(doc,'PART').map(t=>t.id)
   cached.set(symbol,null)
   if(parts.length<2||parts.length>64||!parts.every(usable))return
   const attrs=new Map()
   for(const r of list(doc,'ATTR')){
     const a=r.value
     if(!['Pin Number','Pin Name'].includes(a.key))continue
     const key=JSON.stringify([a.parentId,a.key])
     if(attrs.has(key))return
     attrs.set(key,a.value)
   }
   const pins=list(doc,'PIN').map(t=>({unit:t.value.partId,id:t.id,line:t.line,
       pin:attrs.get(JSON.stringify([t.id,'Pin Number'])),name:attrs.get(JSON.stringify([t.id,'Pin Name']))}))
   if(!pins.length||pins.length>4096||!pins.every(t=>parts.includes(t.unit)&&usable(t.pin)&&usable(t.name))||
      new Set(pins.map(t=>t.pin)).size!==pins.length)return
   const result={parts:parts.sort(),pins}
   cached.set(symbol,result)
   return result
 }
 return (device,symbol,pack,unit)=>{
    const doc=bundle?.get(device)
    const records=doc?.docType==='DEVICE'?list(doc,'META'):[]
    const bound=records.length===1?records[0].value.attributes:null
    const sid=symbol||(usable(bound?.Symbol)?bound.Symbol:null)
    const pid=pack||(usable(bound?.Footprint)?bound.Footprint:null)
    const full=spec(sid)
    const detail=full&&full.parts.includes(unit)&&device&&bound?.Symbol===sid&&bound?.Footprint===pid?
       {unit,device,parts:full.parts,pins:full.pins.filter(t=>t.unit===unit)}:null
    return {symbol:sid,pack:pid,...(detail?{detail}:{})}
 }
}
export function combined(parts,component){
 if(parts.length<2||!component.uid||!component.pack)return null
 const scope=parts[0].detail,root=parts[0]
 if(!scope||scope.parts.length!==parts.length||!parts.every(v=>v.detail?.device===scope.device&&v.uid===component.uid&&
     v.ref===component.ref&&v.pack===component.pack&&v.symbol===root.symbol&&v.detail.pins.length&&
     JSON.stringify(v.detail.parts)===JSON.stringify(scope.parts)))return null
 const units=parts.map(r=>({unit:r.detail.unit,page:r.page,sheet:r.sheet,file:r.file,object:r.object,line:r.line,pins:r.detail.pins}))
 if(JSON.stringify(units.map(t=>t.unit).sort())!==JSON.stringify(scope.parts))return null
 const all=units.flatMap(t=>t.pins)
 if(new Set(all.map(t=>t.pin)).size!==all.length)return null
 return {device:scope.device,pack:component.pack,symbol:root.symbol,units}
}
export function unitAddress(mapping,component,row){
 if(!mapping.units)return {page:mapping.page,sourcePage:mapping.sheet,sourceLine:mapping.line,sourceDocument:mapping.file}
 const matches=mapping.units.flatMap(u=>u.pins.filter(v=>v.pin===row.pin).map(pin=>({u,pin})))
 const r=matches[0],live=component.pinInfoMap?.[row.pin]
 if(matches.length!==1||!live||String(live.number??row.pin)!==row.pin||live.name!==r.pin.name||
    (live.props?.['Pin Number']!=null&&String(live.props['Pin Number'])!==row.pin))
    return {state:'unknown',reported:row.name,issue:'多单元引脚缺失、重编号或符号名与库不一致。请核对最新封装映射。'}
 return {unit:r.u.unit,unitObject:r.u.object,pinObject:r.pin.id,pinLine:r.pin.line,symbolPin:r.pin.name,
    page:r.u.page,sourcePage:r.u.sheet,sourceLine:r.u.line,sourceDocument:r.u.file}
}
export function missingUnitPins(mapping,components,board){
 const result=[]
 for(const m of mapping){
   if(!m.units)continue
   const c=components[m.uid]
   for(const u of m.units)for(const pin of u.pins){
      if(Object.hasOwn(c?.pinInfoMap||{},pin.pin))continue
      result.push({uid:m.uid,ref:m.ref,pin:pin.pin,symbolPin:pin.name,unit:u.unit,unitObject:u.object,pinLine:pin.line,
       name:'',board,page:u.page,sourcePage:u.sheet,sourceLine:u.line,sourceDocument:u.file,line:m.uid+'/pinInfoMap/'+pin.pin,
       state:'missing',issue:'库有物理引脚，导出网表缺失。请重新导出或核实引脚是否被重编。'})
   }
 }
 return result
}
