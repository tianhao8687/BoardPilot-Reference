import{executableInfo}from'./eda-client.mjs'
// This adapter only runs on fresh generated training copies. All source strings are fixed.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync, realpathSync, lstatSync,readFileSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {createHash} from 'node:crypto'
export const sha=data=>createHash('sha256').update(data).digest('hex')
export function cliPath(){
 if(process.env.BOARDPILOT_EDA==='off')return undefined
 if(process.env.BOARDPILOT_EDA){
    const exe=resolve(process.env.BOARDPILOT_EDA)
    return existsSync(exe)?exe:undefined
 }
 if(process.platform!=='win32')return undefined
 const paths=[resolve('lab/eda/app/lceda-pro.exe'),...['LOCALAPPDATA','ProgramFiles'].filter(k=>process.env[k]).flatMap(k=>[
   join(process.env[k],'LCEDA-Pro','lceda-pro.exe'),join(process.env[k],'Programs','LCEDA-Pro','lceda-pro.exe')])]
 return paths.find(x=>x&&existsSync(x))
}
export function limitedEnv(){
 return Object.fromEntries(Object.entries(process.env).filter(([n])=>/^(systemroot|windir|path|pathext|temp|tmp|userprofile|appdata|localappdata|programdata|programfiles|homedrive|homepath|comspec|os|lang|home|xdg_runtime_dir|processor_architecture|number_of_processors|username)$/i.test(n)))
}
export const need=(v,s)=>{if(!v)throw new Error(s);return v}
export async function cli(args){
 const exe=need(cliPath(),'未找到客户端。请设置 BOARDPILOT_EDA 为专业版可执行文件绝对路径。')
 const program=await executableInfo(exe,limitedEnv())
 need(program.ok||program.diagnostic&&args.length===1&&args[0]==='doctor',program.message)
 let raw
 try {raw=(await promisify(execFile)(exe,args,{windowsHide:true,env:limitedEnv(),encoding:'utf8',timeout:50000,maxBuffer:24*1024*1024})).stdout}
 catch(e){if(!e.stdout||e.killed)throw Error('CLI 启动或响应失败，结果未知，请先对账。'); raw=e.stdout}
 const r=JSON.parse(raw)
 if(!r.ok) throw Error('CLI '+args[0]+' '+JSON.stringify(r.error||r.value?.summary).slice(0,750))
 return r.value
}
async function identify(){
 const {board,tab,page}=__CLI__.args
 let last=[]
 for(let n=0;n<45;n++){
 const identity=await eda.dmt_Project.getCurrentProjectInfo()
 const boards=await eda.dmt_Board.getAllBoardsInfo()
 last=(boards||[]).map(b=>[b.uuid,b.pcb?.uuid,b.schematic?.page?.map(p=>p.uuid)])
 if(identity?.uuid && boards?.some(b=>b.uuid===board&&b.pcb?.uuid===tab&&b.schematic?.page?.some(p=>p.uuid===page)))return {uuid:identity.uuid,name:identity.friendlyName,boards,attempt:n+1}
 await new Promise(r=>setTimeout(r,160))
 }
 throw Error('项目树未就绪或目标不匹配 '+JSON.stringify(last))
}
async function changeTab(){
 const {uuid,doc}=__CLI__.args
 if((await eda.dmt_Project.getCurrentProjectInfo())?.uuid!==uuid)throw Error('工程已切换')
 const t=await eda.dmt_EditorControl.openDocument(doc)
 if(!t||!await eda.dmt_EditorControl.waitForDocumentReady(t,9000))throw Error('打开文档失败')
 return {tab:t,active:await eda.dmt_SelectControl.getCurrentDocumentInfo()}
}
async function inspectSheet(){
 const {page,uuid}=__CLI__.args
 if((await eda.dmt_Project.getCurrentProjectInfo())?.uuid!==uuid ||(await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid!==page)throw Error('图页不符')
 const data=await eda.sch_ManufactureData.getNetlistFile('nets','JLCEDA')
 if(!data)throw Error('没有原理图网表')
 return JSON.parse(await data.text())
}
async function inspectPcb(){
 const {uuid,tab,ref}=__CLI__.args
 const p=await eda.dmt_Pcb.getCurrentPcbInfo()
 if(p?.uuid!==tab||p.parentProjectUuid!==uuid)throw Error('PCB 不匹配')
 const parts=(await eda.pcb_PrimitiveComponent.getAll()).map(v=>({
 id:v.getState_PrimitiveId(),ref:v.getState_Designator(),uid:v.getState_UniqueId(),x:v.getState_X(),y:v.getState_Y(),angle:v.getState_Rotation(),locked:v.getState_PrimitiveLock(),layer:v.getState_Layer()}))
 const silk=(await eda.pcb_PrimitiveString.getAll()).map(v=>({id:v.getState_PrimitiveId(),text:v.getState_Text(),x:v.getState_X(),y:v.getState_Y(),locked:v.getState_PrimitiveLock()}))
 const holes=(await eda.pcb_PrimitivePad.getAll()).filter(v=>v.getState_Hole()&&!v.getState_PadNumber()).map(v=>({id:v.getState_PrimitiveId(),x:v.getState_X(),y:v.getState_Y(),locked:v.getState_PrimitiveLock(),hole:v.getState_Hole()}))
 const nets=JSON.parse(await eda.pcb_Net.getNetlist('JLCEDA'))
 const rats=await eda.pcb_Document.getRatlines()
 let rules
 try{rules=await eda.pcb_Drc.checkDetailed({})}catch(e){rules={state:'unchecked',error:String(e)}}
 const pins=await eda.pcb_ManufactureData.getPickAndPlaceFile('position','csv','mm')
 const xy=pins?Array.from(new Uint8Array(await pins.arrayBuffer())):null
 const ids=[parts.find(c=>c.ref===ref).id,silk[0].id]
 if(!await eda.pcb_SelectControl.doSelectPrimitives(ids))throw Error('选区失败')
 const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 return {p,parts,silk,holes,nets,rats,rules,xy,selection:{ids,selected}}
}
export async function readManufacturing(){
 const {uuid,tab}=__CLI__.args
 const p=await eda.dmt_Pcb.getCurrentPcbInfo()
 if(!p||p.uuid!==tab||p.parentProjectUuid!==uuid||(await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==tab)throw Error('制造资料目标不匹配')
 const files=[]
 for(const [kind,read] of [
 ['bom',()=>eda.pcb_ManufactureData.getBomFile('review','csv')],
 ['position',()=>eda.pcb_ManufactureData.getPickAndPlaceFile('position','csv','mm')],
 ['gerber',()=>eda.pcb_ManufactureData.getGerberFile('review',false,'mm')]]){
 try{
 if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==tab)throw Error('已换页')
 const blob=await read()
 if(!blob||!blob.size||blob.size>3000000)throw Error('无有效文件或文件超过试板限制')
 files.push({kind,bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))})
 }catch(e){files.push({kind,error:String(e).slice(0,250)})}
 }
 return files
}
async function writeGuarded(){
 const {uuid,tab,id,from,x,kind,expected}=__CLI__.args
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 const p=await eda.dmt_Pcb.getCurrentPcbInfo()
 if(!p||p.uuid!==tab||p.parentProjectUuid!==uuid||active?.uuid!==tab)return {blocked:'WRONG_DOCUMENT',current:active?.uuid}
 const api=kind==='component'?eda.pcb_PrimitiveComponent:eda.pcb_PrimitiveString
 const obj=await api.get(id)
 if(!obj||obj.getState_PrimitiveLock()||Math.abs(obj.getState_X()-from)>0.0001 || obj.getState_Y()!==expected.y || (kind==='component'&&(obj.getState_Rotation()!==expected.angle||obj.getState_Layer()!==1||obj.getState_Designator()!==expected.ref)))return {blocked:'STALE_OR_LOCKED'}
 if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==tab)return {blocked:'CHANGED_TAB'}
 const changed=await api.modify(id,{x})
 const actual=(await api.get(id))?.getState_X()
 if(!changed||!Number.isFinite(actual)||Math.abs(actual-x)>0.01)throw Error('回读未确认')
 return {saved:await eda.pcb_Document.save(),id,from,x,actual}
}
const canon=path=>realpathSync.native(path).toLowerCase()
export async function session(meta,events,work,{visibleReadOnly=false}={}){
 const {entry,tab,page,board,ref}=meta
 need(!lstatSync(entry).isSymbolicLink()&&!lstatSync(dirname(entry)).isSymbolicLink(),'工程链接不可写')
 const opened=await cli(['open','--path',resolve(entry),'--headless',String(!visibleReadOnly)])
 const sid=need(opened.sessionId,'无会话 ID')
 need(opened.headless===!visibleReadOnly&&canon(opened.path)===canon(entry),'目标路径不符')
 const record=(op,info={})=>events.push({time:new Date().toISOString(),sid,op,...info})
 record('open',{entry:entry.slice(dirname(dirname(entry)).length+1)})
 const invoke=async(fn,args={})=>cli(['invoke','--session',sid,'--code','return await ('+fn.toString()+')()','--args',JSON.stringify(args),'--timeout','32000'])
 try{
 const me=(await cli(['session','list'])).filter(x=>x.sessionId===sid&&x.origin==='cli'&&x.headless===!visibleReadOnly&&x.status==='alive'&&canon(x.path)===canon(entry))
 need(me.length===1,'会话身份有误')
 if(visibleReadOnly)record('visible',{headless:me[0].headless,origin:me[0].origin,pathMatched:true})
 const identity=await invoke(identify,{board,tab,page}), uuid=identity.uuid
 const matched=identity.boards.filter(b=>b.uuid===board&&b.pcb?.uuid===tab&&b.schematic?.page?.some(d=>d.uuid===page))
 need(matched.length===1,'板卡或图纸身份不匹配')
 record('bind',{uuid,tab,page,board,attempt:identity.attempt})
 const select=async doc=>{const info=await invoke(changeTab,{doc,uuid});record('focus',{doc,active:info.active});return info}
 const inspect=async()=>{
 await select(tab)
 const result=await invoke(inspectPcb,{uuid,tab,ref})
 record('inspect',{items:result.parts.length,selected:result.selection.selected,rules:result.rules.state,ratlines:result.rats.items?.length})
 return result
 }
 const sheet=async()=>{await select(page);return await invoke(inspectSheet,{uuid,page})}
 const move=async(obj,mm,kind='component')=>{
 need(!visibleReadOnly,'只读选区实验不能移动图元')
 need(Number.isFinite(mm)&&Math.abs(mm)<100,'试板范围外')
 const pcb=join(dirname(entry),'pcb',matched[0].pcb.name+'.epcb2')
 const before=sha(readFileSync(pcb))
 const res=await invoke(writeGuarded,{id:obj.id,from:obj.x,expected:obj,x:+(mm/0.0254).toFixed(5),uuid,tab,kind})
 record('write',{kind,...res})
 if(!res.blocked){
 need(res.saved,'保存返回值不确定')
 for(let i=0;i<80 && before===sha(readFileSync(pcb));i++)await pause(120)
 need(before!==sha(readFileSync(pcb)),'未观察到文件落盘')
 }
 return res
 }
 const manufacturing=async()=>{await select(tab);const out=await invoke(readManufacturing,{uuid,tab})
 record('manufacturing',{files:out.map(f=>({kind:f.kind,size:f.bytes?.length??0,error:f.error}))})
 return out}
 return await work({sid,identity,inspect,sheet,move,select,manufacturing})
 }finally{
 const closed=await cli(['session','close','--session',sid,'--destroy','true'])
 record('close',{status:closed.status})
 need(closed.status==='closed','会话未关闭')
 }
}
