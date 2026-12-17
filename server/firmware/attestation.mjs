import{sha}from'../eda.mjs'
import{check}from'../../core/sources.mjs'
// Reconstruct a missing port field in pre-upgrade workspaces from an existing
// native receipt only. Never derive a package pin from the net name alone.
export function attested(db,p){
 const a=p.observation
 check(a?.receipt&&p.files.sch?.hash===a.enet,'MISSING_INPUT · 先读取专业版工程中的 PCB 和原理图网表，再确认工作版本')
 let receipt
 try{receipt=JSON.parse(db.get(a.receipt))}
 catch{throw Error('MISSING_INPUT · 原生网表回执 '+a.receipt.slice(0,10)+' 缺失或损坏。请从完整备份恢复，或重新读取同一版 PCB 和原理图网表。')}
 const {pcb,sheet,files}=receipt||{}
 check(sheet?.netlist&&pcb?.nets?.components&&files?.hash,'MISSING_INPUT · 网表回执缺少 PCB 或原理图端点。请重新读取完整工程。')
 check(sha(Buffer.from(sheet.netlist))===a.enet&&files.hash===a.source&&p.index.archive===a.source,'STALE_BASE · 原生证据与工程文件不一致')
 const parts=JSON.parse(sheet.netlist).components
 const sch=p.sch.map(r=>{
    const u=parts[r.uid],board=pcb.nets.components[r.uid]
    const pin=u?.pinInfoMap?.[r.pin],pad=board?.pinInfoMap?.[r.pin]
    const {port,device,package:pkg,...rest}=r
    if(r.state!=='connected'||u?.props?.Designator!==r.ref||board?.props?.Designator!==r.ref||
       u.props['Manufacturer Part']!==board.props['Manufacturer Part']||u.props.FootprintName!==board.props.FootprintName||
       pin?.number!==r.pin||pin.net!==r.name||pad?.net!==r.name)return rest
    return {...rest,port:pin.name,device:u.props['Manufacturer Part'],package:u.props.FootprintName}
 })
 return {...p,sch}
}
