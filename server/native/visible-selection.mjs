// The only native entry is the user's already bound, visible CLI window.
// Do not infer it from focus or filename. Do not supply paths to the browser.
import {check} from '../../core/sources.mjs'
import {cli,sha} from '../eda.mjs'
import {testedVersion} from '../eda-client.mjs'
import {selectionDigest} from './selection-source.mjs'

const changed='STALE_BASE · 专业版窗口、选区或保存状态已改变。请重新获取或使用本机快照。'
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)

// Serialized verbatim to the official invoke endpoint. No expression,
// snippet or document path can be supplied by an API caller.
async function inspectCurrent(eda,__CLI__){
 const {project,board,doc,updated,high,expected,go}=__CLI__.args
 const requireState=ok=>{if(!ok)throw Error('UNBOUND_SELECTION')}
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
 const selected=()=>eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 async function state(){
   const p=await eda.dmt_Project.getCurrentProjectInfo()
   requireState(p?.uuid===project)
   const boards=await eda.dmt_Board.getAllBoardsInfo()
   const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
   requireState(boards?.filter(b=>b.uuid===board||b.pcb?.uuid===doc).length===1&&
     boards.some(b=>b.uuid===board&&b.pcb?.uuid===doc)&&active?.documentType===3&&active.tabId&&
     [active,pcb].every(t=>t?.uuid===doc&&t.parentProjectUuid===project)&&
     await eda.dmt_EditorControl.getDocumentReadyState(doc)==='ready')
   const walk=node=>[...(node?.tabs||[]),...(node?.children||[]).flatMap(walk)]
   const tabs=walk(await eda.dmt_EditorControl.getSplitScreenTree())
   const matches=tabs.filter(t=>t.tabId===active.tabId)
   // On the pinned Windows release the clean tab omits isUnSaved.
   // Require independent disk, ticket and current engineering records too.
   const dirty=t=>['isUnSaved','isUnsaved','isModified','modified','dirty','isDirty','isChanged'].some(k=>
      [t,t.data].some(o=>o&&Object.hasOwn(o,k)&&o[k]!==false))
   const t=matches[0]
   requireState(matches.length===1&&t.documentType===3&&t.data?.pid===project&&t.data.doctype===3&&
     t.data.ticket===high&&t.data.updateTime===updated&&!t.isDisplayNone&&!dirty(t)&&
     !tabs.some(x=>x.data?.pid===project&&dirty(x)))
   const last=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   requireState(last?.uuid===doc&&last.tabId===active.tabId&&last.parentProjectUuid===project)
   return {project,board,doc,tab:active.tabId,high,updated}
 }
 async function read(id){
   const c=await eda.pcb_PrimitiveComponent.get(id)
   requireState(c?.getState_PrimitiveId()===id)
   return {id,ref:c.getState_Designator(),uid:c.getState_UniqueId()||null,x:c.getState_X(),y:c.getState_Y(),
     layer:c.getState_Layer(),rotation:c.getState_Rotation(),locked:c.getState_PrimitiveLock()}
 }
 const start=await state(),prior=await selected()
 requireState(Array.isArray(prior)&&prior.length<=1&&(prior.length===1||expected?.id))
 const part=await read(prior[0]||expected.id)
 requireState(!expected||same(expected,part))
 const source=await eda.sys_FileManager.getDocumentSource()
 requireState(typeof source==='string'&&source.length&&same(start,await state())&&same(prior,await selected()))
 if(go){
   requireState(expected&&same(go.identity,start)&&same(go.prior,prior))
   const {id,x,y}=part
   requireState(await eda.pcb_Document.navigateToRegion(x-300,x+300,y+300,y-300)===true)
   requireState(same(start,await state())&&same(prior,await selected())&&same(part,await read(id)))
   if(!prior.length)requireState(await eda.pcb_SelectControl.doSelectPrimitives([id])===true)
 }
 const after=await selected()
 requireState(same(after,go?[part.id]:prior)&&same(part,await read(part.id))&&same(start,await state())&&same(after,await selected()))
 return {identity:start,prior,after,part,source}
}

export class VisibleSelection {
 constructor(desktop){this.desktop=desktop}
 current(id,handle){return this.desktop.selectionBound(id,handle)}
 async inspect(p,doc,guard,saved=null,focus=false){
   const link=this.desktop.selectionBound(p.id,saved?.handle)
   check(link&&link.key===doc.meta.key&&link.board===p.board&&link.doc===p.g.doc,changed)
   const file=doc.files[doc.pcb]
   check(file&&sha(file)===p.files.geometry.hash,changed)
   const base=selectionDigest(Buffer.from(file).toString('utf8'),link.doc,link.board,true)
   const doctor=await cli(['doctor'])
   check(doctor?.connected&&doctor.versionMatch&&doctor.bridgeVersion===testedVersion&&
     (await cli(['mode','query'])).mode==='HALF_OFFLINE',changed)
   const assertWindow=async()=>{
      await this.desktop.verifySelectionWindow(p.id,doc,link)
      guard()
      check(equal(this.current(p.id,link.handle),link),changed)
   }
   const read=async go=>{
     await assertWindow()
     const {project,board,doc:id,sid}=link
     const args={project,board,doc:id,updated:base.updated,high:base.high,expected:saved?.part||null,go}
     const result=await cli(['invoke','--session',sid,'--code','return await ('+inspectCurrent.toString()+')(eda,__CLI__)',
       '--args',JSON.stringify(args),'--timeout','13000'])
     await assertWindow()
     const {part,identity,source,prior,after}=result
     check(identity?.project===project&&identity.board===board&&identity.doc===id&&identity.tab&&
        identity.high===base.high&&identity.updated===base.updated&&Array.isArray(after)&&
        (focus&&!go&&!after.length||equal(after,[part.id])),changed)
     const live=selectionDigest(source,id,board)
     check(base.signature===live.signature&&base.parts===live.parts,changed)
     const hits=p.g.parts.filter(t=>t.ref===part.ref||t.id===part.id)
     const c=hits[0],near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.002
     check(hits.length===1&&c.id===part.id&&c.ref===part.ref&&(c.uid||null)===part.uid&&
       c.locked===part.locked&&part.layer===(c.side==='top'?1:2)&&Number.isFinite(part.rotation)&&
       Math.abs(Math.sin((c.rotation-part.rotation)*Math.PI/360))<.000001&&
       near(part.x*.0254,c.x+p.g.origin[0])&&near(part.y*.0254,c.y+p.g.origin[1]),changed)
     const session=sha(JSON.stringify([link,identity,base.signature]))
     check(!saved||session===saved.session&&equal(saved.part,part)&&saved.expires>Date.now(),changed)
     return {session,handle:link.handle,identity,prior,part}
   }
   const result=await read(null)
   return focus?read({identity:result.identity,prior:result.prior}):result
 }
}
