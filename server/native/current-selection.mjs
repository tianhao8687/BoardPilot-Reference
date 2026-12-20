// Read from the paired editor only after a user gesture. The in-process
// adapter below exercises the same selection races without a native host.
import {VisibleSelection} from './visible-selection.mjs'
import {check} from '../../core/sources.mjs'
import {projectDocuments} from '../drawing.mjs'
import {anchorSource,capture,inThread} from '../anchors.mjs'
import {threadStamp} from '../threads.mjs'
import {jsonHash} from '../agents/facts.mjs'

const blocked='SCOPE_DENIED · 未确认专业版窗口和未保存状态。请选择本机 PCB 快照。'
const stale='STALE_BASE · 窗口、选区或版本已变化，未绑定。'
const focusFailed='未核实专业版定位。仍在本机原件快照。'
const complete=keys=>keys.every(v=>typeof v==='string'&&v.length>0)
async function identity(eda,host,target){
 const receipt=await host.identity()
 check(receipt?.visible===true&&receipt.read===true&&receipt.dirty===false&&receipt.source===target.source&&
   receipt.board===target.board&&receipt.doc===target.doc&&receipt.hash===target.hash,blocked)
 const project=await eda.dmt_Project.getCurrentProjectInfo()
 const boards=await eda.dmt_Board.getAllBoardsInfo()
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 const doc=await eda.dmt_Pcb.getCurrentPcbInfo()
 check(receipt?.visible===true&&receipt.dirty===false&&receipt.read===true&&
   complete([receipt.window,receipt.generation,project?.uuid,target.board,target.doc])&&
   receipt.project===project.uuid&&receipt.source===target.source&&receipt.hash===target.hash&&
   receipt.board===target.board&&receipt.doc===target.doc&&
   Array.isArray(boards)&&boards.filter(x=>x.uuid===target.board||x.pcb?.uuid===target.doc).length===1&&
   boards.some(x=>x.uuid===target.board&&x.pcb?.uuid===target.doc)&&
   [active,doc].every(x=>x?.uuid===target.doc&&x.parentProjectUuid===project.uuid),stale)
 return receipt
}
async function readPoint(eda,host,a,old,expected=null){
 const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 const points=expected&&Array.isArray(selected)&&!selected.length?[expected]:selected
 check(Array.isArray(points)&&points.length===1&&typeof points[0]==='string',blocked)
 const part=await eda.pcb_PrimitiveComponent.get(points[0])
 check(part&&part.getState_PrimitiveId()===points[0],stale)
 const x=part.getState_X(),y=part.getState_Y(),ref=part.getState_Designator()
 const pointsAfter=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 const current=await identity(eda,host,a)
 check(jsonHash(pointsAfter)===jsonHash(selected)&&jsonHash(old)===jsonHash(current),stale)
 const g=a.parts.filter(p=>p.id===points[0]||p.ref===ref)
 check(g.length===1&&g[0].id===points[0]&&g[0].ref===ref&&part.getState_Layer()===(g[0].side==='top'?1:2)&&
   part.getState_PrimitiveLock()===g[0].locked&&(part.getState_Rotation()-g[0].rotation)%360===0&&
   Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x*.0254-g[0].x-a.origin[0])<.002&&
   Math.abs(y*.0254-g[0].y-a.origin[1])<.002,stale)
 return {object:points[0],ref,x,y}
}
// Only the application service with an explicitly paired visible window can
// issue an in-memory live receipt. A saved citation remains a frozen snapshot.
const services=new WeakMap()
export function editorReceipt(db,p,ref){
 const api=services.get(db),ticket=api?.permits.get(ref?.proof)
 return !!(ticket&&ref.origin==='editor'&&ticket.project===p.id&&ticket.expires>Date.now()&&
    ticket.seq===p.seq&&ticket.thread===ref.thread&&ticket.part.id===ref.objectId&&
    api.host.current(p.id,ticket.handle)?.handle===ticket.handle)
}
export async function recheckEditor(db,p,ref){
 check(editorReceipt(db,p,ref),stale)
 const api=services.get(db)
 const a=anchorSource(db,p,ref.thread,ref)
 const saved=api.permits.get(ref.proof)
 const guard=()=>{
    const now=db.read(p.id)
    inThread(db,now,ref.thread)
    check(editorReceipt(db,now,ref)&&api.permits.get(ref.proof)===saved&&threadStamp(now)===ref.pointer.stamp,stale)
 }
 try{
   await api.host.inspect(p,a.doc,guard,saved)
   guard()
   return true
 }catch{
   api.permits.delete(ref.proof)
   throw Error(stale)
 }
}
export class CurrentSelection{
 constructor(db,host=null){
   this.db=db
   this.host=host
   this.generations=new Map()
   this.permits=new Map()
   if(host instanceof VisibleSelection)services.set(db,this)
 }
 async handle(id,seq,d){
   const db=this.db,p=db.read(id)
   inThread(db,p,d.thread)
   check(seq===p.seq&&d.project===id&&d.board===p.board&&d.doc===p.g?.doc&&d.stamp===threadStamp(p),stale)
   const key=p.id
   const generation=(this.generations.get(key)||0)+1
   this.generations.set(key,generation)
   if(this.host instanceof VisibleSelection&&['snapshot','editor'].includes(d.op)){
     for(const [proof,t]of this.permits)if(t.project===key)this.permits.delete(proof)
   }
   if(d.op==='snapshot'){
     check(Object.keys(d).every(k=>['op','project','thread','board','doc','source','stamp','object','ref'].includes(k)),blocked)
     return {mode:'snapshot',ref:capture(db,p,d.thread,d)}
   }
   if(d.op==='disconnect'){
     this.permits.clear()
     if(!(this.host instanceof VisibleSelection))this.host=null
     return {connected:false}
   }
   const focus=d.op==='locate'
   check(focus||d.op==='editor',blocked)
   const bridge=this.host
   if(!bridge&&focus)return {mode:'snapshot',located:false,reason:focusFailed}
   check(bridge&&d.confirm===true,blocked)
   const doc=check(projectDocuments(db,p),blocked)
   check(doc.meta.key===d.source,stale)
   const target={source:d.source,hash:p.files.geometry.hash,doc:d.doc,board:p.board,parts:p.g.parts,origin:p.g.origin}
   const guard=()=>{
     const current=db.read(id)
     inThread(db,current,d.thread)
     check(this.generations.get(key)===generation&&bridge===this.host&&current.seq===seq&&
       threadStamp(current)===d.stamp&&projectDocuments(db,current)?.meta.key===d.source,stale)
   }
   if(bridge instanceof VisibleSelection){
     const saved=focus?this.permits.get(d.citation?.proof):null
     try{
       check(Object.keys(d).every(k=>['op','project','thread','board','doc','source','stamp','handle','confirm',...(focus?['citation']:[])].includes(k)),blocked)
       check(d.handle&&bridge.current(id,d.handle)?.handle===d.handle,blocked)
       if(focus){
          check(saved&&saved.handle===d.handle&&editorReceipt(db,p,d.citation),stale)
          anchorSource(db,p,d.thread,d.citation)
       }
       const current=()=>{
         guard()
         check(bridge.current(id,d.handle)?.handle===d.handle&&(!focus||editorReceipt(db,p,d.citation)),stale)
       }
       const live=await bridge.inspect(p,doc,current,saved,focus)
       current()
       if(focus)return {mode:'editor',located:true,object:live.part.id}
       const ref=capture(db,p,d.thread,{...d,object:live.part.id,ref:live.part.ref},'editor')
       if(this.permits.size>=64)this.permits.delete(this.permits.keys().next().value)
       const expires=Date.now()+240000
       this.permits.set(ref.proof,{...live,project:p.id,thread:d.thread,seq,expires})
       return {mode:'editor',ref,expires}
     }catch(e){
       if(focus){
         this.permits.delete(d.citation?.proof)
         return {mode:'snapshot',located:false,reason:focusFailed}
       }
       throw Error(e.message===blocked?blocked:stale)
     }
   }
   const eda=bridge.eda
   try{
     const before=await identity(eda,bridge,target)
     guard()
     if(focus){
       const saved=this.permits.get(d.citation?.proof)
       check(saved&&saved.session===jsonHash(before)&&saved.expires>Date.now()&&before.view===true,stale)
       const {part}=anchorSource(db,p,d.thread,d.citation)
       const {x,y}=saved.point
       check(saved.point.object===part.id&&saved.point.ref===part.ref,stale)
       // Never clear an unrelated selection, even if the page still matches.
       const prior=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
       check(Array.isArray(prior)&&(!prior.length||prior.length===1&&prior[0]===part.id),stale)
       const actual=await readPoint(eda,bridge,target,before,part.id)
       check(jsonHash(actual)===jsonHash(saved.point)&&
         jsonHash(await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId())===jsonHash(prior),stale)
       guard()
       check(await eda.pcb_Document.navigateToRegion(x-300,x+300,y+300,y-300)===true,stale)
       check(jsonHash(await identity(eda,bridge,target))===saved.session&&
         jsonHash(await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId())===jsonHash(prior),stale)
       guard()
       check(await eda.pcb_SelectControl.doSelectPrimitives([part.id])===true,stale)
       const point=await readPoint(eda,bridge,target,before)
       guard()
       check(jsonHash(point)===jsonHash(saved.point),stale)
       return {mode:'editor',located:true}
     }
     const point=await readPoint(eda,bridge,target,before)
     guard()
     const ref=capture(db,p,d.thread,{...d,object:point.object,ref:point.ref},'editor')
     if(this.permits.size>=64)this.permits.delete(this.permits.keys().next().value)
     this.permits.set(ref.proof,{session:jsonHash(before),point,expires:Date.now()+120000})
     return {mode:'editor',ref}
   }catch(e){
     if(focus)return {mode:'snapshot',located:false,reason:focusFailed}
     throw Error(e.message===blocked?blocked:stale)
   }
 }
}
