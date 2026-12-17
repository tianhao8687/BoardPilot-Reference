import {cli} from './eda.mjs'
import {now} from './store.mjs'
import {check} from '../core/sources.mjs'

// This function is sent to the official CLI verbatim. Never interpolate user code.
async function selectedObjects(){
 const {tab,board,expected,returnTo}=__CLI__.args
 const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
 if(!active||active.uuid!==tab)return {blocked:'WRONG_DOCUMENT'}
 const project=await eda.dmt_Project.getCurrentProjectInfo()
 const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
 const all=await eda.dmt_Board.getAllBoardsInfo()
 if(!pcb||pcb.uuid!==tab||pcb.parentProjectUuid!==project?.uuid||!all?.some(b=>b.uuid===board&&b.pcb?.uuid===tab))return {blocked:'WRONG_BOARD'}
 if(expected&&project.uuid!==expected)return {blocked:'WRONG_PROJECT'}
 const ids=returnTo?returnTo.map(v=>v.id):await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 if(!ids?.length||ids.length>25)return {blocked:'EMPTY_OR_TOO_MANY'}
 const components=(await eda.pcb_PrimitiveComponent.getAll()).filter(v=>ids.includes(v.getState_PrimitiveId())).map(v=>({
  id:v.getState_PrimitiveId(),type:'component',title:v.getState_Designator(),x:v.getState_X(),y:v.getState_Y(),angle:v.getState_Rotation(),layer:v.getState_Layer(),locked:v.getState_PrimitiveLock()}))
 const silk=(await eda.pcb_PrimitiveString.getAll()).filter(v=>ids.includes(v.getState_PrimitiveId())).map(v=>({
  id:v.getState_PrimitiveId(),type:'string',title:v.getState_Text(),x:v.getState_X(),y:v.getState_Y()}))
 const objects=components.concat(silk).sort((a,b)=>a.id.localeCompare(b.id))
 if(objects.length!==ids.length)return {blocked:'UNSUPPORTED'}
 if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==tab||(await eda.dmt_Project.getCurrentProjectInfo())?.uuid!==project.uuid)return {blocked:'CHANGED_TAB'}
 if(returnTo){
 if(JSON.stringify(objects)!==JSON.stringify(returnTo))return {blocked:'STALE_SELECTION'}
 if(!await eda.pcb_SelectControl.doSelectPrimitives(ids))return {blocked:'REFUSED'}
 const after=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 if(!ids.every(i=>after.includes(i)))return {blocked:'REFUSED'}
 }
 return {project:project.uuid,tab,board,objects}
}
const reasons={WRONG_DOCUMENT:'已切换图页，请回到原 PCB 后再操作',WRONG_BOARD:'板卡身份不匹配',WRONG_PROJECT:'会话工程已变更',EMPTY_OR_TOO_MANY:'请在嘉立创里选中 1 至 25 个器件或顶层文字',UNSUPPORTED:'当前仅读取器件和顶层文字',CHANGED_TAB:'已切换文档，请重新读取',STALE_SELECTION:'对象已经变动，请重新读取选区',REFUSED:'客户端未确认选区'}
export class SelectionLink{
 constructor(db){this.db=db;this.cache=new Map()}
 show(key){const item=this.cache.get(key);return item?{at:item.at,items:item.items,doc:item.tab,ref:item.ref}:null}
 async execute(key,seq,cmd,d={}){
 const p=this.db.read(key)
 check(p.seq===seq,'基线已经变化，请刷新')
 if(cmd==='unlink'){this.cache.delete(key);return key}
 check(p.g?.readOnly&&p.files.geometry,'先导入同一板卡的 .epcb2')
 const old=this.cache.get(key),ret=cmd==='reselect'
 if(ret)check(old&&d.ref===old.ref&&old.hash===p.files.geometry.hash,'已断开或基线有变化，请重新读取')
 const sid=ret?old.sid:d.sid?.trim()
 check(typeof sid==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid),'请输入本地运行中会话的完整 ID')
 const sessions=await cli(['session','list'])
 check(sessions.some(s=>s.sessionId===sid&&s.status==='alive'),'会话已关闭，请重新绑定')
 const args={tab:p.g.doc,board:p.board,expected:ret?old.project:null,returnTo:ret?old.objects:null}
 const res=await cli(['invoke','--session',sid,'--code','return await ('+selectedObjects.toString()+')()','--args',JSON.stringify(args),'--timeout','15000'])
 check(res&&!res.blocked,reasons[res?.blocked]||'无法确认选区')
 const current=this.db.read(key)
 check(current.seq===seq&&current.files.geometry.hash===p.files.geometry.hash,'基线已经变化，请重新读取')
 const [x,y]=p.g.origin
 const items=res.objects.map(v=>{
 const component=v.type==='component'
 const obj=(component?p.g.parts:p.g.texts||[]).find(a=>a.id===v.id)
 check(obj&&(component?obj.ref:obj.text)===v.title,'选区与已导入版本不匹配，请重新导入')
 check(Math.abs(obj.x+x-v.x*.0254)<.002&&Math.abs(obj.y+y-v.y*.0254)<.002,'原生位置已变化，请比较并导入新版')
 if(component)check((obj.rotation-v.angle)%360===0&&obj.side===(v.layer===1?'top':'bottom')&&obj.locked===v.locked,'姿态或锁定状态已变化')
 return {id:v.id,type:v.type,title:v.title,x:obj.x,y:obj.y}
 })
 if(!ret){
 const at=now()
 this.cache.set(key,{...res,sid,items,at,hash:p.files.geometry.hash,ref:at})
 const nav=this.db.option('nav:'+key,{})
 this.db.set('nav:'+key,{...nav,page:'board',selected:items.find(r=>r.type==='component')?.title||p.g.ref})
 }
 this.db.audit(key,'selection',ret?'已回到嘉立创原选区 · 无工程写入':'本地手动读取 '+items.length+' 个对象 · 仅本次服务有效')
 return key
 }
}
