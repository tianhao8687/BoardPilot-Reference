// The editor serializes the current PCB without the component library,
// deleted records, visual filters or the original history numbers.
// Compare engineering records, not the bytes of two different formats.
// This verifies only the selected PCB. Linked evidence remains a snapshot.
import {check} from '../../core/sources.mjs'
import {sha} from '../eda.mjs'

const stale='STALE_BASE · 画布、磁盘或图页不能相互核实。请保存后重新引用，或使用本机快照。'
const normalized=v=>{
 if(Array.isArray(v))return v.map(normalized)
 if(!v||typeof v!=='object')return v
 return Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==null).map(k=>[k,normalized(v[k])]))
}
function material(type,v){
 // Ignore renderer visibility masks and generated copper tessellation,
 // never the actual copper boundary, nets, rules, component links or vias.
 if(['PRIMITIVE','POURED'].includes(type))return null
 if(type==='RULE_SELECTOR'){
   const v1=normalized(v)
   // The serializer expands inherited net defaults into empty selectors.
   if(v1.ruleOrder===4&&JSON.stringify(v1.copperValue)==='{}'&&JSON.stringify(v1.innerPlaneValue)==='{}'&&
      Object.keys(v1).length===4&&['{}','{"NET_LENGTH_TOLERANCE":["default",null]}'].includes(JSON.stringify(v1.ruleKeyValue)))return null
 }
 if(type==='LAYER')delete v.inactiveColor
 if(type==='LAYER_PHYS'){
   if(v.permittivity===0)delete v.permittivity
   if(v.lossTangent===0)delete v.lossTangent
 }
 if(type==='FILL'&&Array.isArray(v.refs)&&v.refs.length===1&&v.refs[0]===null)delete v.refs
 if(type==='COMPONENT'&&Number.isFinite(v.angle))v.angle=((v.angle%360)+360)%360
 return normalized(v)
}
export function selectionDigest(text,doc,board,disk=false){
 check(typeof text==='string'&&text.length>0&&text.length<24*1024*1024,stale)
 const records=new Map()
 let active=false,found=false,meta=false,updated,high=0,parts=0
 const ids=new Set()
 for(const line of text.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/)){
   const cut=line.indexOf('||')
   check(cut>0,stale)
   const {type,id,ticket}=JSON.parse(line.slice(0,cut))
   const raw=line.slice(cut+2).replace(/\|$/,'')
   if(type==='DOCHEAD'){
     const head=JSON.parse(raw)
     active=head.docType==='PCB'
     if(!active)continue
     check(!found&&head.uuid===doc,stale)
     found=true
     updated=head.updateTime
   }
   if(!active)continue
   if(Number.isSafeInteger(ticket))high=Math.max(high,ticket)
   if(type==='DOCHEAD')continue
   if(type==='META'){
     check(!meta&&JSON.parse(raw).board===board,stale)
     meta=true
     continue
   }
   if(!raw)continue
   check(typeof type==='string'&&id!=null,stale)
   const key=JSON.stringify([type,id])
   check(!ids.has(key),stale)
   ids.add(key)
   const v=material(type,JSON.parse(raw))
   if(type==='COMPONENT')parts++
   if(v)records.set(key,v)
 }
 check(found&&parts>0&&(!disk||meta&&Number.isSafeInteger(updated)&&high>0),stale)
 const signature=sha(JSON.stringify([...records.keys()].sort().map(k=>[k,records.get(k)])))
 return {signature,updated,high,parts}
}
