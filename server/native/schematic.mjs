import {cli,sha}from'../eda.mjs'
import{assertOwner}from'./bridge.mjs'
import{check}from'../../core/sources.mjs'

// Executed by the installed EDA only on a verified, headless copy. Never accepts code from the client.
async function inspectSheet(){
 const {uuid,page,board,doc}=__CLI__.args
 async function confirm(active){
    const p=await eda.dmt_Project.getCurrentProjectInfo()
    const boards=await eda.dmt_Board.getAllBoardsInfo()
    const b=boards?.filter(v=>v.uuid===board&&v.pcb?.uuid===doc&&v.schematic?.page?.some(t=>t.uuid===page))
    if(!p||p.uuid!==uuid||b?.length!==1)throw Error('WRONG_BOARD')
    if(active){
       const current=await eda.dmt_SelectControl.getCurrentDocumentInfo()
       const sheet=await eda.dmt_Schematic.getCurrentSchematicPageInfo()
       if(current?.uuid!==page||current.parentProjectUuid!==uuid||sheet?.uuid!==page)throw Error('WRONG_PAGE')
    }
 }
 await confirm(false)
 const tab=await eda.dmt_EditorControl.openDocument(page)
 if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab,14000))throw Error('PAGE_UNAVAILABLE')
 await confirm(true)
 const stable=await eda.sch_Document.waitForAllDocsConsistent({timeoutMs:11000})
 if(!stable?.ok)throw Error('NOT_STABLE')
 const attrs=(await eda.sch_PrimitiveAttribute.getAll()).filter(a=>['Value','Designator','Unique ID','NET','Name'].includes(a.getState_Key())).map(v=>({
    id:v.getState_PrimitiveId(),parent:v.getState_ParentPrimitiveId(),key:v.getState_Key(),value:v.getState_Value()??null
 }))
 const wires=(await eda.sch_PrimitiveWire.getAll()).map(v=>({id:v.getState_PrimitiveId(),net:v.getState_Net()??null,line:v.getState_Line()}))
 const components=(await eda.sch_PrimitiveComponent.getAll()).map(v=>({id:v.getState_PrimitiveId(),ref:v.getState_Designator(),uid:v.getState_UniqueId?.()}))
 const file=await eda.sch_ManufactureData.getNetlistFile('review','JLCEDA')
 if(!file?.size||file.size>2200000)throw Error('NO_NETLIST')
 const netlist=await file.text()
 await confirm(true)
 return {page,attrs,wires,components,netlist,consistent:stable.ok}
}
const run=async(n,entry,func,fields,audit=(_kind,_fields)=>{})=>{
 const source='return await ('+func.toString()+')()'
 await assertOwner(n.sid,entry)
 audit('invoke',{method:func.name,sid:n.sid,hash:sha(source)})
 return cli(['invoke','--session',n.sid,'--code',source,'--args',JSON.stringify({...n.identity,...fields}),'--timeout','39000'])
}
export async function readSheet(n,entry,page,audit){
 check(n.identity.pages?.includes(page),'WRONG_PAGE · 图纸不属于本板')
 return run(n,entry,inspectSheet,{page},audit)
}

async function updateSheet(){
 const {uuid,page,doc,board,changes}=__CLI__.args
 async function guard(){
   const p=await eda.dmt_Project.getCurrentProjectInfo()
   const sheet=await eda.dmt_Schematic.getCurrentSchematicPageInfo()
   const tabs=await eda.dmt_Board.getAllBoardsInfo()
   const current=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   if(p?.uuid!==uuid||sheet?.uuid!==page||current?.uuid!==page||current.parentProjectUuid!==uuid||
      tabs.filter(v=>v.uuid===board&&v.pcb?.uuid===doc&&v.schematic?.page?.some(t=>t.uuid===page)).length!==1)throw Error('WRONG_PAGE')
 }
 const read=async change=>{
   if(change.kind==='value'){
      const x=await eda.sch_PrimitiveAttribute.get(change.id)
      if(!x||x.getState_Key()!=='Value'||x.getState_ParentPrimitiveId()!==change.parent)throw Error('WRONG_VALUE')
      return x.getState_Value()
   }
   if(change.kind!=='wire')throw Error('UNKNOWN_FIELD')
   const w=await eda.sch_PrimitiveWire.get(change.id)
   if(!w)throw Error('WRONG_WIRE')
   return w.getState_Net()
 }
 await guard()
 for(const c of changes)if(await read(c)!==c.from)throw Error('STALE_BASE')
 const applied=[]
 for(const c of changes){
   await guard()
   if(await read(c)!==c.from)throw Error('STALE_BASE')
   if(c.kind==='wire')await eda.sch_PrimitiveWire.modify(c.id,{net:c.to})
   else await eda.sch_PrimitiveAttribute.modify(c.id,{value:c.to})
   applied.push({id:c.id,kind:c.kind,from:c.from,to:c.to,observed:await read(c)})
 }
 await guard()
 const saved=await eda.sch_Document.save()
 const barrier=await eda.sch_Document.waitForAllDocsConsistent({timeoutMs:15000})
 await guard()
 for(const c of changes)if(await read(c)!==c.to)throw Error('VERIFY_FAILED · 原理图没有回读目标值')
 return {applied,saved:saved===true,consistent:barrier.ok===true,page}
}
async function updatePCBNetlist(){
 const {uuid,board,doc,edits}=__CLI__.args
 async function verify(){
    const p=await eda.dmt_Project.getCurrentProjectInfo()
    const b=await eda.dmt_Board.getAllBoardsInfo()
    const t=await eda.dmt_SelectControl.getCurrentDocumentInfo()
    const canvas=await eda.dmt_Pcb.getCurrentPcbInfo()
    if(p?.uuid!==uuid||t?.uuid!==doc||t.parentProjectUuid!==uuid||canvas?.uuid!==doc||canvas.parentProjectUuid!==uuid||b.filter(x=>x.uuid===board&&x.pcb?.uuid===doc).length!==1)throw Error('WRONG_BOARD')
 }
 await verify()
 const source=JSON.parse(await eda.pcb_Net.getNetlist('JLCEDA'))
 function select(net,d){
   const part=net.components?.[d.uid]
   const pin=part?.pinInfoMap?.[d.pin]
   if(!part||part.props?.Designator!==d.ref||part.props['Unique ID']!==d.uid||pin?.number!==d.pin)throw Error('BAD_BINDING')
   return pin
 }
 for(const d of edits){
    const pin=select(source,d)
    if(pin.net!==d.from)throw Error('STALE_BASE')
    pin.net=d.to
 }
 await verify()
 const components=await eda.pcb_PrimitiveComponent.getAll()
 const checked=[]
 for(const e of edits){
    const parts=components.filter(t=>t.getState_Designator()===e.ref)
    if(parts.length!==1||parts[0].getState_PrimitiveLock()!==false||parts[0].getState_UniqueId()!==e.uid)throw Error('BAD_BINDING')
    const id=parts[0].getState_PrimitiveId()
    const pads=await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)
    const pins=pads.filter(x=>String(x.getState_PadNumber())===e.pin)
    if(pins.length!==1||pins[0].getState_Net()!==e.from||pins[0].getState_ParentComponentPrimitiveId()!==id)throw Error('BAD_PAD')
    checked.push({id,e})
 }
 for(const {id,e} of checked){
    await verify()
    const pins=(await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)).filter(x=>String(x.getState_PadNumber())===e.pin)
    if(pins.length!==1||pins[0].getState_Net()!==e.from)throw Error('STALE_BASE')
    const pad=pins[0].toAsync()
    pad.setState_Net(e.to)
    await pad.done()
 }
 const changed=true
 await verify()
 const after=JSON.parse(await eda.pcb_Net.getNetlist('JLCEDA'))
 return {changed:changed===true,read:edits.map(d=>({ref:d.ref,pin:d.pin,net:select(after,d).net}))}
}
export async function writeSheet(n,entry,page,changes,audit){
 check(n.identity.pages?.includes(page)&&changes.length>0&&changes.length<=3&&changes.every(c=>['value','wire'].includes(c.kind)&&typeof c.from==='string'&&typeof c.to==='string'&&c.from!==c.to),'SCOPE_DENIED · 仅开放已批准的属性和连接')
 return run(n,entry,updateSheet,{page,changes},audit)
}
export async function writePCBNetlist(n,entry,edits,audit){
 check(edits.length>0&&edits.length<=2&&edits.every(d=>['uid','ref','pin','from','to'].every(k=>typeof d[k]==='string'&&d[k].length>0)),'SCOPE_DENIED · 未匹配到允许的端点')
 return run(n,entry,updatePCBNetlist,{edits},audit)
}
