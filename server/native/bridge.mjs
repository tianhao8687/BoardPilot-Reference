import{executableInfo,testedVersion}from'../eda-client.mjs'
import{moveTrack}from'../routing/line-api.mjs'
// Official CLI calls. Only fixed functions and validated scalar selectors cross the boundary.
import {cli,cliPath,sha,limitedEnv,readManufacturing}from'../eda.mjs'
import {check}from'../../core/sources.mjs'
import {realpathSync,lstatSync}from'node:fs'
import {resolve}from'node:path'
import {now}from'../store.mjs'
const currentVersion=testedVersion
const known=new Map()
const signatures={PCB_PrimitiveLine:['get','getAll','modify'],PCB_PrimitivePour:['rebuildCopperRegionsByLayer'],PCB_PrimitiveComponent:['get','getAll','modify'],PCB_PrimitiveString:['get','getAll','modify'],PCB_Drc:['checkDetailed'],PCB_Document:['save','getRatlines'],PCB_SelectControl:['clearSelected','doSelectPrimitives','getAllSelectedPrimitives_PrimitiveId']}
export function grade(d,mode,supported){
 if(!d)return 'missing'
 if(d.connected!==true)return 'disconnected'
 if(d.versionMatch!==true||d.bridgeVersion!==currentVersion)return 'incompatible'
 if(mode!=='HALF_OFFLINE'||!supported)return 'readonly'
 return 'ready'
}
export async function nativeProbe(){
 const exe=cliPath()
 if(!exe)return {status:'missing',canWrite:false,canPrepareCopy:false,at:now(),message:'未找到专业版。仍可使用本机图纸。'}
 const binary=await executableInfo(exe,limitedEnv())
 const detail={at:now(),version:binary.version,binary,canWrite:false,canPrepareCopy:false}
 if(!binary.ok&&!binary.diagnostic)return {...detail,status:'incompatible',message:binary.message}
 let d
 try{
   d=await cli(['doctor'])
   const status=grade(d,null,false)
   if(status==='disconnected'||status==='missing')return {...detail,connected:false,status:'disconnected',message:'未连接专业版编辑器。请打开客户端后重试。'}
   if(status==='incompatible')return {...detail,connected:true,version:d.bridgeVersion||binary.version,status,versionMatch:d.versionMatch,message:'编辑器和受支持的 CLI 版本不一致。未发出修改请求。'}
   if(binary.diagnostic)return {...detail,connected:true,status:'readonly',message:binary.message}
 }catch{return {...detail,status:'disconnected',message:'未能读取编辑器连接状态。请检查客户端，未授权修改。'}}
 try{
   const mode=(await cli(['mode','query'])).mode
   const sessions=await cli(['session','list'])
   const v=d.bridgeVersion
   const key=JSON.stringify([exe,v,lstatSync(exe).mtimeMs])
   if(d.connected&&d.versionMatch&&v===currentVersion&&!known.has(key)){
     const checks=[]
     for(const [name,methods]of Object.entries(signatures)){
       const o=await cli(['doc','api',name])
       checks.push({name,call:o.callPath,methods,ok:methods.every(m=>o.methods?.some(t=>t.name===m))})
     }
     if(known.size>=4)known.clear()
     known.set(key,checks)
   }
   const docs=known.get(key)
   const status=grade(d,mode,docs?.every(r=>r.name==='PCB_PrimitiveLine'||r.ok))
   return {binary,canWrite:false,canPrepareCopy:status==='ready',version:v,connected:d.connected,versionMatch:d.versionMatch,at:now(),mode,status,docs,
      sessions:sessions.filter(s=>s.status==='alive'&&!s.headless).length,
      message:({ready:'专业版可用。需核对完整目录后新建副本。',readonly:'当前模式或接口仅支持查看。',incompatible:'当前版本未通过副本验证。',disconnected:'未连接本机专业版。'})[status]}
 }catch{return {...detail,connected:true,status:'readonly',at:now(),message:'已发现编辑器，但未能核实模式、会话或全部接口。保留只读，不允许修改。'}}
}
const pathOf=p=>realpathSync.native(p).toLowerCase()
const same=(a,b)=>pathOf(a)===pathOf(b)&&resolve(a).toLowerCase()===resolve(b).toLowerCase()
export async function aliveAt(entry){
 return (await cli(['session','list'])).filter(s=>s.status==='alive'&&s.path&&(()=>{
   try{return pathOf(s.path)===pathOf(entry)}catch{return resolve(s.path).toLowerCase()===entry.toLowerCase()}
 })())
}
function own(s,sid,entry){
 return s.sessionId===sid&&s.origin==='cli'&&s.headless===true&&same(s.path,entry)
}
export async function assertOwner(sid,entry){
 const all=await aliveAt(entry)
 check(all.length===1&&own(all[0],sid,entry),'SESSION_CONFLICT · 不是本次创建的独立会话')
}
async function openBoard(){
 const {board,doc}=__CLI__.args
 let project,boards
 for(let i=0;i<65;i++){
   project=await eda.dmt_Project.getCurrentProjectInfo()
   boards=await eda.dmt_Board.getAllBoardsInfo()
   if(project?.uuid&&boards?.some(b=>b.uuid===board&&b.pcb?.uuid===doc))break
   await new Promise(r=>setTimeout(r,175))
 }
 const selected=boards?.filter(s=>s.uuid===board&&s.pcb?.uuid===doc)
 if(!project?.uuid||selected?.length!==1)throw Error('WRONG_BOARD')
 const tab=await eda.dmt_EditorControl.openDocument(doc)
 if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab,12000))throw Error('NOT_READY')
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 if(active?.uuid!==doc||active.parentProjectUuid!==project.uuid)throw Error('WRONG_DOCUMENT')
 return {uuid:project.uuid,board,doc,pages:selected[0].schematic?.page?.map(t=>t.uuid)||[]}
}
async function readBoard(){
 const {uuid,doc,board}=__CLI__.args
 async function verify(){
   const s=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
   const p=await eda.dmt_Project.getCurrentProjectInfo()
   const list=await eda.dmt_Board.getAllBoardsInfo()
   if(s?.uuid!==doc||s.parentProjectUuid!==uuid||pcb?.uuid!==doc||pcb.parentProjectUuid!==uuid||p?.uuid!==uuid||list?.filter(t=>t.uuid===board&&t.pcb?.uuid===doc).length!==1)throw Error('WRONG_DOCUMENT')
 }
 await verify()
 const pose=v=>({id:v.getState_PrimitiveId(),x:v.getState_X(),y:v.getState_Y(),angle:v.getState_Rotation?.()??0,layer:v.getState_Layer(),locked:v.getState_PrimitiveLock()})
 const parts=(await eda.pcb_PrimitiveComponent.getAll()).map(v=>({...pose(v),ref:v.getState_Designator(),uid:v.getState_UniqueId()}))
 const texts=(await eda.pcb_PrimitiveString.getAll()).map(v=>({...pose(v),text:v.getState_Text()}))
 const holes=(await eda.pcb_PrimitivePad.getAll()).filter(v=>v.getState_Hole()&&!v.getState_PadNumber()).map(v=>({id:v.getState_PrimitiveId(),x:v.getState_X(),y:v.getState_Y(),hole:v.getState_Hole()}))
 let rats=null,drc=null,nets=null,position=null,bom=null
 try{nets=JSON.parse(await eda.pcb_Net.getNetlist('JLCEDA'))}catch{}
 try{rats=await eda.pcb_Document.getRatlines()}catch{}
 try{drc=await eda.pcb_Drc.checkDetailed({})}catch{}
 async function exportFile(f){
   if(!f?.size||f.size>1500000)return null
   return Array.from(new Uint8Array(await f.arrayBuffer()))
 }
 try{position=await exportFile(await eda.pcb_ManufactureData.getPickAndPlaceFile('review','csv','mm'))}catch{}
 try{bom=await exportFile(await eda.pcb_ManufactureData.getBomFile('review','csv'))}catch{}
 await verify()
 const result={parts,texts,holes,drc,rats,nets,position,bom}
 if(__CLI__.args.withTracks){
    result.tracks=(await eda.pcb_PrimitiveLine.getAll()).filter(t=>[1,2].includes(t.getState_Layer())).map(t=>({
       id:t.getState_PrimitiveId(),net:t.getState_Net()||'',layer:t.getState_Layer(),locked:t.getState_PrimitiveLock(),
       width:t.getState_LineWidth(),startX:t.getState_StartX(),startY:t.getState_StartY(),endX:t.getState_EndX(),endY:t.getState_EndY()
    }))
    await verify()
 }
 return result
}

const code=fn=>'return await ('+fn.toString()+')()'
export async function useCopy({entry,board,doc},audit,fn){
 check((await aliveAt(entry)).length===0,'SESSION_CONFLICT · 此副本已打开，请先自行关闭')
 const opened=await cli(['open','--path',resolve(entry),'--headless','true'])
 const sid=opened?.sessionId
 check(sid&&/^[a-f0-9-]{36}$/i.test(sid)&&opened.headless===true&&same(opened.path,entry),'SESSION_CONFLICT · 无法核对独立副本')
 await assertOwner(sid,entry)
 const invoke=async(func,args)=>{
   await assertOwner(sid,entry)
   const source=code(func)
   audit('invoke',{sid,hash:sha(source),method:func.name})
   return cli(['invoke','--session',sid,'--code',source,'--args',JSON.stringify(args),'--timeout','39000'])
 }
 let close=true
 try{
   audit('open',{sid,board,doc,headless:true})
   const identity=await invoke(openBoard,{board,doc})
   check(identity?.uuid&&identity.board===board&&identity.doc===doc,'SESSION_CONFLICT · 板卡、工程不匹配')
   audit('bound',{sid,...identity})
   const inspect=(withTracks=false)=>invoke(readBoard,{...identity,withTracks:withTracks===true})
   const route=action=>{
      const {id,layer,name:net,at,to,width}=action
      check([1,2].includes(layer)&&typeof net==='string'&&typeof id==='string'&&Number.isFinite(width)&&action.locked===false,'SCOPE_DENIED · 线路授权异常')
      check(['startX','startY','endX','endY'].every(k=>[at[k],to[k]].every(n=>Number.isFinite(n)&&Math.abs(n)<=60000)),'INVALID_POSITION · 线路超出范围')
      return invoke(moveTrack,{...identity,id,layer,net,at,to,width})
   }
   const manufacturing=()=>invoke(readManufacturing,{uuid:identity.uuid,tab:identity.doc})
   const apply=async action=>{
     check(['move_component','move_text'].includes(action.kind)&&typeof action.id==='string'&&action.id.length<=128,'UNSUPPORTED_OPERATION · 仅支持指定器件和普通文字')
     const {x,y}=action.to
     check([x,y].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2000000),'INVALID_POSITION · 超出允许坐标')
     return invoke(moveOne,{...identity,kind:action.kind,id:action.id,from:action.from,to:{x,y}})
   }
   const save=()=>invoke(saveCopy,identity)
   const repour=async layers=>{
     check(Array.isArray(layers)&&layers.length>0&&layers.every(t=>t===1||t===2||Number.isInteger(t)&&t>=15&&t<=46),'只支持已批准的铜箔层')
     return invoke(rebuildCopper,{...identity,layers})
   }
   const focusPCB=async()=>{
       const hit=await invoke(openBoard,{board,doc})
       check(hit?.uuid===identity.uuid&&hit.board===board&&hit.doc===doc,'WRONG_BOARD · 返回 PCB 时工程发生变化')
   }
   return await fn({sid,identity,inspect,apply,route,save,repour,focusPCB,manufacturing})
 }catch(e){
   if(/REQUEST_TIMEOUT|超时|结果未知|TIMEOUT/i.test(e.message))close=false
   throw e
 }finally{
   // A timeout does not stop an editor function. Never destroy an unknown or borrowed session.
   if(close){
     await assertOwner(sid,entry)
     const r=await cli(['session','close','--session',sid,'--destroy','true'])
     check(r?.status==='closed','本次自有会话关闭情况待核对')
     audit('close',{sid,status:r.status})
   }else audit('uncertain',{sid})
 }
}

// Called only after worktree lease, exact grant and digest checks. Always set an absolute pose.
async function moveOne(){
 const {uuid,doc,board,kind,id,from,to}=__CLI__.args
 async function verify(){
   const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
   const project=await eda.dmt_Project.getCurrentProjectInfo()
   const list=await eda.dmt_Board.getAllBoardsInfo()
   if(active?.uuid!==doc||active.parentProjectUuid!==uuid||pcb?.uuid!==doc||pcb.parentProjectUuid!==uuid||project?.uuid!==uuid||list?.filter(t=>t.uuid===board&&t.pcb?.uuid===doc).length!==1)throw Error('WRONG_DOCUMENT')
 }
 await verify()
 const comp=kind==='move_component'
 if(!comp&&kind!=='move_text')throw Error('UNSUPPORTED_OPERATION')
 const api=comp?eda.pcb_PrimitiveComponent:eda.pcb_PrimitiveString
 async function read(){
   const v=await api.get(id)
   if(!v||v.getState_PrimitiveId()!==id||v.getState_PrimitiveLock()!==false||v.getState_Layer()!==(comp?1:3))throw Error('UNVERIFIED_LAYER_OR_LOCK')
   if((comp?v.getState_Designator():v.getState_Text())!==from.name||comp&&(v.getState_UniqueId()||null)!==(from.uid||null))throw Error('WRONG_OBJECT')
   const angle=v.getState_Rotation?.()??0
   if(Math.abs((angle-from.angle)%360)>0.00001&&Math.abs(Math.abs((angle-from.angle)%360)-360)>0.00001)throw Error('ROTATED')
   return {x:v.getState_X(),y:v.getState_Y()}
 }
 const before=await read()
 if(![before.x,before.y,from.x,from.y].every(Number.isFinite)||Math.abs(before.x-from.x)>0.0002||Math.abs(before.y-from.y)>0.0002)throw Error('STALE_POSE')
 if(![to.x,to.y].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2000000))throw Error('BAD_POSE')
 const set={}
 for(const k of ['x','y'])if(Math.round(before[k]*25.4)!==to[k])set[k]=+(to[k]/25.4).toFixed(6)
 if(!Object.keys(set).length)throw Error('EMPTY_MOVE')
 await verify()
 if(!await api.modify(id,set))throw Error('MODIFY_REJECTED')
 await verify()
 const after=await read()
 if(Math.abs(after.x*25.4-to.x)>1||Math.abs(after.y*25.4-to.y)>1)throw Error('POSE_MISMATCH')
 return {id,kind,before,set,after}
}
async function saveCopy(){
 const {uuid,doc,board}=__CLI__.args
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
 const project=await eda.dmt_Project.getCurrentProjectInfo()
 const list=await eda.dmt_Board.getAllBoardsInfo()
 if(active?.uuid!==doc||active.parentProjectUuid!==uuid||pcb?.uuid!==doc||pcb.parentProjectUuid!==uuid||project?.uuid!==uuid||list?.filter(t=>t.uuid===board&&t.pcb?.uuid===doc).length!==1)throw Error('WRONG_DOCUMENT')
 const saved=await eda.pcb_Document.save()
 return {saved:saved===true,doc}
}

async function rebuildCopper(){
 const {uuid,doc,board,layers}=__CLI__.args
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
 const project=await eda.dmt_Project.getCurrentProjectInfo()
 const list=await eda.dmt_Board.getAllBoardsInfo()
 if(active?.uuid!==doc||active.parentProjectUuid!==uuid||pcb?.uuid!==doc||pcb.parentProjectUuid!==uuid||project?.uuid!==uuid||list?.filter(t=>t.uuid===board&&t.pcb?.uuid===doc).length!==1)throw Error('WRONG_DOCUMENT')
 const fills=await eda.pcb_PrimitivePour.rebuildCopperRegionsByLayer(layers)
 if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==doc)throw Error('WRONG_DOCUMENT')
 return {ok:Array.isArray(fills)&&fills.length>0,count:fills?.length,layers}
}
