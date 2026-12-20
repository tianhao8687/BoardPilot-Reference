// All native commands are fixed, read-only probes except explicit document opening
// on our own newly created copy, or user-requested selection of a verified part.
import { cli, sha, cliPath } from './eda.mjs'
import { projectDocuments, drawingKey } from './drawing.mjs'
import { id, now, finger } from './store.mjs'
import { check } from '../core/sources.mjs'
import { parsePCB } from '../core/board.mjs'
import { retire } from './changes.mjs'
import { invalidate } from './tasks.mjs'
import { basename, dirname, join, resolve, sep, isAbsolute } from 'node:path'
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { inspectArchiveProject, commitArchiveProject } from './intake.mjs'

// Executed by the official CLI. No file I/O, save, object edits, or arbitrary snippets.
async function readCanvas() {
 const {board,doc,expected,activate,focus,prior}=__CLI__.args
 let project,boards
 for(let i=0;i<(activate?50:1);i++){
   project=await eda.dmt_Project.getCurrentProjectInfo()
   boards=await eda.dmt_Board.getAllBoardsInfo()
   if(project?.uuid&&boards?.some(b=>b.uuid===board&&b.pcb?.uuid===doc))break
   if(activate)await new Promise(r=>setTimeout(r,150))
 }
 if(!project?.uuid||expected&&project.uuid!==expected||boards?.filter(b=>b.uuid===board&&b.pcb?.uuid===doc).length!==1)return {error:'工程或板卡已切换，已停止联动'}
 if(activate){
   const tab=await eda.dmt_EditorControl.openDocument(doc)
   if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab,9000))return {error:'副本未打开目标 PCB，请在专业版确认'}
 }
 async function samePage(){
   const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
   if(active?.uuid!==doc||active.parentProjectUuid!==project.uuid)return false
   const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
   return pcb?.uuid===doc&&pcb.parentProjectUuid===project.uuid&&(await eda.dmt_Project.getCurrentProjectInfo())?.uuid===project.uuid
 }
 if(!await samePage())return {error:'已切换图页，请先回到对应 PCB 再重新核验',wrong:true}
 const part=v=>({id:v.getState_PrimitiveId(),ref:v.getState_Designator(),x:v.getState_X(),y:v.getState_Y(),angle:v.getState_Rotation(),layer:v.getState_Layer(),locked:v.getState_PrimitiveLock()})
 const parts=(await eda.pcb_PrimitiveComponent.getAll()).map(part)
 const label=v=>({id:v.getState_PrimitiveId(),text:v.getState_Text(),x:v.getState_X(),y:v.getState_Y(),angle:v.getState_Rotation?.(),layer:v.getState_Layer(),locked:v.getState_PrimitiveLock()})
 const texts=(await eda.pcb_PrimitiveString.getAll()).map(label)
 const holes=(await eda.pcb_PrimitivePad.getAll()).filter(v=>v.getState_Hole()&&!v.getState_PadNumber()).map(v=>({id:v.getState_PrimitiveId(),x:v.getState_X(),y:v.getState_Y()}))
 if(!await samePage())return {error:'操作中切换了文档，请重新核验'}
 if(focus){
    const string=typeof focus.text==='string'
    const target=await (string?eda.pcb_PrimitiveString:eda.pcb_PrimitiveComponent).get(focus.id)
    if(!target||JSON.stringify((string?label:part)(target))!==JSON.stringify(focus)||!await samePage())return {error:'目标身份、位置或图页已改变，取消定位'}
    const before=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
    if(!Array.isArray(before)||!Array.isArray(prior)||before.length!==prior.length||!before.every(id=>prior.includes(id))||!await samePage())return {error:'原选区变化，请确认后重新定位'}
    // The editor adds to the current selection. Replace only on an explicit focus.
    if(before.length&&(!await eda.pcb_SelectControl.clearSelected()||!await samePage()||(await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()).length))return {error:'无法确认选区，未继续定位'}
    if(!await samePage()||!await eda.pcb_SelectControl.doSelectPrimitives([focus.id]))return {error:'客户端未确认选中'}
 }
 const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId()
 if(!await samePage())return {error:'操作时切换文档，结果作废，请重新核验'}
 if(focus&&!(selected?.length===1&&selected[0]===focus.id))return {error:'客户端没有返回唯一的目标，请核对选区'}
 return {project:project.uuid,parts,texts,holes,selected}
}
const call=async(s,args)=>cli(['invoke','--session',s.sessionId,'--code','return await ('+readCanvas.toString()+')()','--args',JSON.stringify(args),'--timeout','24000'])
const visible=s=>s?.status==='alive'&&s.headless===false&&/^[\da-f-]{36}$/i.test(s.sessionId)&&typeof s.path==='string'&&/\.eprj3$/i.test(s.path)&&isAbsolute(s.path)&&!/^(?:\\\\|\/\/)/.test(s.path)
const canon=p=>realpathSync.native(p).toLowerCase()
const tail=p=>p.split(/[\\/]/).slice(-3).join(' / ')
const equalPath=(a,b)=>canon(a)===canon(b)&&resolve(a).toLowerCase()===resolve(b).toLowerCase()
const safeName=part=>part&&part!=='.'&&part!=='..'&&!/[. ]$|[:*?"<>|\\\u0000-\u001F]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
function components(doc,name){
 const prefix=doc.index.slice(0,doc.index.lastIndexOf('/')+1)
 check(name.startsWith(prefix),'该工程包含目录外的文档')
 const parts=name.slice(prefix.length).split('/')
 check(parts.length&&parts.every(safeName),'文档路径不受支持')
 return parts
}
function readDisk(doc,entry){
 const dir=dirname(entry)
 check(!lstatSync(dir).isSymbolicLink()&&canon(dir)===resolve(dir).toLowerCase(),'不能从链接目录联动')
 check(basename(entry).toLowerCase()===basename(doc.index).toLowerCase(),'工程文件名不同')
 const files={},changed=[]
 let total=0
 for(const [name,data] of Object.entries(doc.files)){
    let path=dir
    for(const part of components(doc,name)){
      path=join(path,part)
      check(!lstatSync(path).isSymbolicLink(),'不能从链接读取工程')
    }
    const st=lstatSync(path)
    total+=st.size
    check(st.isFile()&&total<32*1024*1024&&canon(path)===resolve(path).toLowerCase(),'工程不在核验范围')
    files[name]=readFileSync(path)
    if(sha(files[name])!==sha(data))changed.push(name)
 }
 const sig=finger(Object.entries(files).map(([n,b])=>[n,sha(b)]))
 return {files,changed,sig}
}
function openCopy(root,doc) {
 const parent=resolve(root,'desktop')
 mkdirSync(parent,{recursive:true})
 check(!lstatSync(parent).isSymbolicLink()&&canon(parent)===resolve(parent).toLowerCase(),'副本目录不可用')
 const base=join(parent,id())
 mkdirSync(base)
 for(const [name,bytes] of Object.entries(doc.files)){
   const path=resolve(base,...components(doc,name))
   check(path.startsWith(base+sep),'工程目录层级异常')
   mkdirSync(dirname(path),{recursive:true})
   writeFileSync(path,bytes,{flag:'wx'})
 }
 const entry=join(base,basename(doc.index))
 check(readDisk(doc,entry).changed.length===0,'独立副本摘要核对失败')
 return entry
}

const close=(a,b)=>Math.abs(a-b)<.002
const rotated=(a,b)=>Math.abs(Math.sin((a-b)*Math.PI/360))>0.000001
const mm=n=>Math.round(n*10000)/10000
function compare(g,canvas){
 const diffs=[], rows=[]
 const [x,y]=g.origin
 const xy=c=>[mm(c.x*.0254-x),mm(c.y*.0254-y)]
 for(const [isPart,items,expected] of [[true,canvas.parts,g.parts],[false,canvas.texts,g.texts||[]]]){
   const objects=new Map(items.map(v=>[v.id,v]))
   if(isPart&&(items.length!==expected.length||objects.size!==items.length))diffs.push('器件数量或身份变化')
   for(const z of expected){
     const obj=objects.get(z.id), title=isPart?z.ref:z.text
     if(!obj||title!==(isPart?obj.ref:obj.text)){diffs.push(title+' 缺失或名称有变化');continue}
     const [a,b]=xy(obj)
     if(!close(z.x,a)||!close(z.y,b))diffs.push(title+'  ('+z.x+', '+z.y+') → ('+a+', '+b+') mm')
     if(isPart&&(rotated(z.rotation,obj.angle)||obj.layer!==(z.side==='top'?1:2)||z.locked!==obj.locked))diffs.push(title+' 的角度、板面或锁定状态已改变')
     if(!isPart&&obj.angle!=null&&rotated(z.angle,obj.angle)||!isPart&&obj.layer!==3)diffs.push(title+' 角度变化')
     if(canvas.selected?.includes(z.id))rows.push({id:z.id,type:isPart?'component':'string',title,x:a,y:b})
   }
 }
 const holes=canvas.holes.map(xy)
 if(g.holes.length!==holes.length||!g.holes.every(([a,b])=>holes.some(([c,d])=>close(a,c)&&close(b,d))))diffs.push('安装孔位置或数量变化')
 return {diffs:diffs.slice(0,25),rows}
}
function evidence(doc,disk,live){
 const {diffs,rows}=compare(doc.g,live)
 let unsaved=diffs.length>0,canImport=false
 const files=disk.changed.map(n=>basename(n))
 if(files.length){
    const fresh=parsePCB(Buffer.from(disk.files[doc.pcb]).toString('utf8'))
    check(fresh.g.doc===doc.meta.docId&&fresh.board===doc.meta.boardId,'磁盘已换板，不能继续同步')
    unsaved=compare(fresh.g,live).diffs.length>0
    canImport=!unsaved
 }
 const drift=files.length>0||unsaved
 return {drift,unsaved,files,diffs,canImport,at:now(),rows,signature:disk.sig}
}
const guardedOps=['apply','takeover','native','decide','recall','preview','undo','replayFlow','replan']
const why='专业版现场与基线不同，已撤销原批准。请保存后同步或确认断开。'
export class DesktopBridge{
 constructor(db){this.db=db;this.sessions=new Map();this.choices=new Map();this.busy=new Set()}
 summary(key){
   const v=this.sessions.get(key)
   if(!v)return null
   const stale=v.key!==drawingKey(this.db,this.db.read(key))
   return {access:'readonly',canWrite:false,key:v.key,handle:v.handle,board:v.board,doc:v.doc,label:v.label,owned:v.owned,
       at:v.at,canSelect:!!this.selectionBound(key,v.handle,true)&&!stale,verified:!stale&&!v.problem&&!v.drift,problem:stale?'工作台已换版，请断开并重新选择':v.problem,
       drift:!!v.drift,unsaved:v.unsaved,diffs:v.diffs,files:v.files,items:v.items,
       canImport:!stale&&!v.problem&&v.canImport,signature:v.signature}
 }
 selectionBound(key,expected,summary=false){
   const c=this.sessions.get(key)
   if(!c||!summary&&this.busy.has(key)||c.drift||c.problem||!c.project||!c.handle||expected&&c.handle!==expected||
      !Number.isSafeInteger(c.render)||!c.docId||process.env.BOARDPILOT_OFFLINE==='1')return null
   return {key:c.key,handle:c.handle,sid:c.sid,render:c.render,project:c.project,doc:c.docId,
     board:c.board,signature:c.signature}
 }
 async verifySelectionWindow(key,doc,link){
   const message='STALE_BASE · 窗口与当前工程不匹配，请重新连接。'
   const s=this.sessions.get(key)
   check(s&&this.selectionBound(key,link.handle)&&s.sid===link.sid&&s.key===doc.meta.key,message)
   const sessions=(await cli(['session','list'])).filter(x=>visible(x)&&(x.sessionId===s.sid||x.renderId===link.render))
   check(sessions.length===1&&sessions[0].renderId===link.render&&sessions[0].sessionId===s.sid&&
      equalPath(sessions[0].path,s.path),message)
   const disk=readDisk(doc,s.path)
   check(!disk.changed.length&&disk.sig===link.signature&&this.sessions.get(key)===s&&this.selectionBound(key,s.handle),message)
 }
 async guard(key,seq,cmd,body){
    if(!guardedOps.includes(cmd)||cmd==='decide'&&body.choice!=='approve')return
    check(!this.db.option('desktop-drift:'+key,null),'专业版现场已变化，断开联动不能恢复批准。请导入保存后的版本。')
    if(!this.sessions.has(key))return
    const result=await this.execute(key,seq,{op:'verify',handle:this.sessions.get(key).handle})
    check(result.connection?.verified,'请重新核对专业版现场，或先断开联动。旧批准不会自动执行。')
 }
 async execute(key,seq,d={}){
   check(!this.busy.has(key),'此工程正在核验专业版，请等本次操作完成')
   this.busy.add(key)
   try{return await this.run(key,seq,d)}finally{this.busy.delete(key)}
 }
 async run(key,seq,d){
   const p=this.db.read(key),op=d.op,old=this.sessions.get(key)
   const ok=()=>check(this.db.read(key).seq===seq,'原工程已变化，本次联动结果作废')
   ok()
   check(['list','bind','open','verify','selection','focus','sync','detach'].includes(op),'不支持的专业版动作')
   if(op==='detach'){
     check(old&&old.handle===d.handle,'连接已经改变，请刷新')
     this.sessions.delete(key)
     this.db.audit(key,'desktop-detach','工作台已断开。没有关闭专业版窗口，也没有保存文件。')
     return {connection:null}
   }
   check(cliPath(),'没有发现本地专业版')
   const doc=check(projectDocuments(this.db,p),'请先读取包含 PCB 的完整嘉立创工程')
   const m=doc.meta
   if(op==='list'){
     const all=(await cli(['session','list'])).filter(visible)
     ok()
     const list=[],cache=new Map()
     for(const s of all.filter(t=>basename(t.path).toLowerCase()===basename(doc.index).toLowerCase()).slice(0,20)){
       let error='',ticket
       try{
         const a=readDisk(doc,s.path)
         if(a.changed.length)error='文件内容不同 · '+a.changed.map(n=>basename(n)).join('、')
         else{
           ticket=id()
           cache.set(ticket,{key:m.key,session:s,expires:Date.now()+120000})
         }
       }catch{error='无法确认文件或路径'}
       list.push({ticket,label:tail(s.path),board:doc.profile.boards[m.boardId]?.title||m.boardId,doc:m.pcbName,error})
     }
     this.choices.set(key,cache)
     return {list,connection:this.summary(key),doc:m.pcbName,source:m.source}
   }
   const connecting=op==='bind'||op==='open'
   if(connecting)check(!old,'请先断开现有联动，专业版窗口会保留')
   if(!connecting)check(old&&old.handle===d.handle&&old.key===m.key,'联动或工程版本已改变，请断开并重新连接')
   let current=old,activate=false
   if(op==='open'||op==='bind'){
     let s
     if(op==='open'){
       check(d.confirm===true&&d.source===m.key,'请先确认打开当前版本的独立副本')
       const entry=openCopy(this.db.root,doc)
       this.db.audit(key,'desktop-copy','打开独立工程 · '+tail(entry)+' · '+m.hash.slice(0,12))
       s=await cli(['open','--path',entry,'--headless','false'])
       check(s?.sessionId&&s.headless===false&&equalPath(entry,s.path),'未确认打开副本，请刷新会话，勿重复打开')
       activate=true
     }else{
       const chosen=this.choices.get(key)?.get(d.ticket)
       check(chosen?.key===m.key&&chosen.expires>=Date.now(),'会话列表已变化或过期，请刷新')
       s=chosen.session
       this.choices.delete(key)
     }
     current={key:m.key,handle:id(),sid:s.sessionId,path:s.path,owned:activate,doc:m.pcbName,docId:m.docId,board:m.boardId,label:tail(s.path)}
   }
   const v=current
   try{
     const all=(await cli(['session','list'])).filter(s=>visible(s)&&s.sessionId===v.sid&&equalPath(v.path,s.path))
     check(all.length===1,'该专业版窗口已关闭或目标有变化，请断开后重新选择')
     if(activate)check(all[0].origin==='cli','无法确认副本窗口归属')
     if(connecting)v.render=all[0].renderId
     check(v.render===all[0].renderId,'专业版窗口进程已改变，请重新连接')
     ok()
     const disk=readDisk(doc,v.path)
     if(connecting)check(!disk.changed.length,'文件在选择后已变化，请重新核对')
     const args={board:m.boardId,doc:m.docId,expected:v.project||null,activate}
     let live=await call(all[0],args)
     ok()
     check(live?.project&&!live.error,live?.error||'无法确认专业版工程')
     check(readDisk(doc,v.path).sig===disk.sig,'文件正在保存，请完成保存后重新核验')
     let ev=evidence(doc,disk,live)
     const drift=ev.drift
     if(!drift&&op==='focus'){
       const text=d.type==='string'
       const matches=text?live.texts.filter(t=>t.id===d.object&&t.text===d.ref&&t.layer===3):live.parts.filter(t=>t.ref===d.ref&&(!d.object||d.object===t.id))
       check(matches.length===1&&(text?doc.g.texts.some(t=>t.id===d.object&&t.text===d.ref):m.parts.some(z=>z.id===matches[0].id&&z.ref===d.ref)),'位号不存在或不唯一，取消定位')
       live=await call(all[0],{...args,expected:live.project,prior:live.selected,focus:matches[0]})
       ok()
       check(live?.project&&!live.error,live?.error||'没有确认选区')
       check(readDisk(doc,v.path).sig===disk.sig,'定位时文件已变化，请重新读取')
       ev=evidence(doc,disk,live)
     }
     const selected=['selection','focus'].includes(op)
     if(selected&&!ev.drift)check(live.selected?.length>0&&live.selected.length<=25&&ev.rows.length===live.selected.length,'请在专业版选择 1 至 25 个可核对的器件或顶层文字')
     const previous=v.signature
     Object.assign(v,ev,{items:selected&&!ev.drift?ev.rows:[],problem:'',project:live.project})
     this.sessions.set(key,v)
     if(ev.drift)this.db.set('desktop-drift:'+key,{at:now(),stamp:disk.sig,unsaved:ev.unsaved,key:m.key,files:ev.files})
     if(ev.drift&&p.pending){
       this.db.update(key,seq,'desktop-drift',a=>{
         retire(a,why)
         invalidate(a,'geometry',why)
         return why+' '+ev.diffs.slice(0,2).join('、')
       })
     }
     if(op==='sync'){
       check(d.confirm===true&&previous===disk.sig&&d.signature===disk.sig&&ev.canImport,'文件又有变化、未保存或尚未确认，请重新核验差异')
       ok()
       const base64=Buffer.from(zipSync(disk.files,{level:4,mtime:new Date(2000,0,1)})).toString('base64')
       const review=inspectArchiveProject(this.db,key,seq,{base64})
       const item=check(review.boards.find(b=>b.doc===m.docId&&!b.blocked),'无法验证所选板卡，请从资料入口导入')
       check(item.complete,'图页不完整，请从资料入口决定是否只导入 PCB')
       const next=commitArchiveProject(this.db,key,seq,{base64,ticket:review.ticket,doc:m.docId,mode:'sheets',
          name:p.name.slice(0,70)+' · 现场',rev:p.rev,variant:p.variant,confirm:true})
       this.sessions.delete(key)
       this.db.audit(key,'desktop-sync','已将磁盘新版另存为只读工程，未覆盖源文件 · '+disk.sig.slice(0,12))
       return {next,connection:null}
     }
     if(connecting||selected)this.db.audit(key,'desktop-'+op,v.label+' · '+m.pcbName+' · '+(ev.drift?'现场有变化':selected?'选区 '+ev.rows.map(i=>i.title).join('、'):'已核验'))
     return {connection:this.summary(key),changed:this.db.read(key).seq!==seq}
   }catch(e){
     if(old){old.problem=e.message.replace(/(?:[a-z]:\\|\/Users\/)[^\n]*/gi,'（本地路径）').slice(0,160);old.items=[];old.at=now()}
     throw e
   }
 }
}
