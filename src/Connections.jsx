import React,{useEffect,useState,useRef} from 'react'
import {ArrowUpRight, Link2, Monitor, PanelRightClose, RefreshCw, ScanLine, Unplug, Check} from 'lucide-react'
import { useApp,short,stamp } from './shared'
import { useDesk,HeaderRow,Icon,fmt } from './Studio'

export function Connections(){
 const {available,p,api,inspect,load,desktop,toast,open,go}=useApp()
 const {link,parallel,beside,group,viewTab,ui,cite,focusInput,flush,getCurrent,receipt}=useDesk()
 const [box,B]=useState(null),[act,A]=useState(''),[warn,W]=useState(''),[confirm,C]=useState('')
 const alive=useRef(true),lock=useRef(false)
 const data=box?box.connection:desktop, ref=ui.target||p.g?.ref
 const c=data, ready=available.eda&&!!group.source
 const rows=box?.list||[], trusted=rows.filter(s=>s.ticket)
 async function execute(op,other={}){
   if(lock.current)return
   lock.current=true;A(op);W('')
   try{
     if(op==='sync')await flush()
     const r=await inspect('desktop',{op,handle:c?.handle,...other})
     if(!alive.current)return
     C('');B(r)
     if(r.next){
       link(false);await load(r.next)
       toast('已从专业版保存的文件另建只读工程，原项目保留')
       return
     }
     if(op!=='list')await load(p.id)
     if(op==='detach'){
       if(parallel)beside(false)
       toast('已断开连接。专业版窗口保留。');link(false)
     }
   }catch(e){
     if(alive.current){C('');W(e.message);if(c){B(null);await load(p.id)}}
   }finally{if(alive.current)A('');lock.current=false}
 }
 useEffect(()=>{
    alive.current=true
    if(ready&&!desktop)execute('list')
    return ()=>{alive.current=false}
 },[])
 const disabled=!!act
 async function insert(r){
   if(lock.current)return
   const thread=group.thread.id
   const here=()=>alive.current&&thread===getCurrent()
   lock.current=true;A('cite');W('')
   try{
     let item={type:'object',source:c.key,ref:r.title,docId:'pcb:'+p.g.doc}
     let ticket=null
     if(c.canSelect&&c.items?.length===1){
       receipt(null)
       await flush()
       if(!here())return
       const current=await api('selectedObject',p.id,p.seq,{op:'editor',confirm:true,handle:c.handle,
           project:p.id,board:p.board,doc:p.g.doc,thread,stamp:group.stamp,source:group.source})
       if(current.ref?.objectId!==r.id||current.ref.ref!==r.title)throw Error('选区已变化，请重新读取。')
       item=current.ref
       ticket={handle:c.handle,proof:item.proof,expires:current.expires}
     }
     if(here()&&await cite(item,thread,here)&&here()){
       if(ticket)receipt(ticket)
       link(false);focusInput()
     }
   }catch(e){if(here())W(e.message)}
   finally{lock.current=false;if(alive.current)A('')}
 }
 const prompt=confirm==='open'?'仅复制这版工程图纸并打开专业版。副本放在本机工作区，退出联动时仍会保留。':
   confirm==='sync'?'把磁盘上的工程读成另一个只读项目。原项目、对话和手动修改的文件都会保留。':''
 return <aside className="dConnect" aria-label="专业版联动">
   <HeaderRow title="嘉立创 EDA 专业版" close={()=>link(false)}/>
   {!c?<><div className="dRow"><Monitor size={17}/><b>{!available.eda?'未发现专业版客户端':!group.source?'未载入完整工程':'选择可见窗口'}</b>
     <span className="dGrow"/>{ready&&<Icon disabled={disabled} label="刷新会话" icon={RefreshCw} onClick={()=>execute('list')}/>}</div>
     {!ready?<p>可继续使用本机资料。联动需要已安装的专业版和匹配的完整工程。</p>:
       <><p>{trusted.length>1?'有多个相同工程，请根据副本目录选择。':trusted.length===1?'找到一份文件内容相同的工程，连接时将核对当前图页。':box?'没有匹配的可见窗口。可以从当前图纸打开一份独立副本。':'查找当前版本的可见窗口…'}</p>
         {rows.map((s,i)=><div className="dSession" key={s.ticket||i}>
           <div><b>{s.label}</b><span>{s.error||s.board+' · '+s.doc+' · 摘要相符'}</span></div>
           {s.ticket&&<button className="dOutline" disabled={disabled} onClick={()=>execute('bind',{ticket:s.ticket})}>连接</button>}</div>)}
         <div className="dSession"><div><b>{box?.source||'当前快照'}</b><span>{box?.doc||'核对工程文件'} · {p.rev} · {p.variant}</span></div></div>
         {!confirm&&<div className="dActions"><button className="dOutline" disabled={disabled} onClick={()=>C('open')}><ArrowUpRight size={15}/>打开独立专业版副本</button></div>}</>}
     <div className="dActions">
       <button className="dLink" onClick={()=>viewTab('changes')}>核对工作台变更</button>
       <button className="dLink" onClick={()=>go('tools')}>资料与接入</button>
       {p.g?.readOnly&&!group.source&&<button className="dLink" onClick={()=>{link(false);open('selection')}}>单独 PCB 诊断</button>}</div>
   </>:<>
     <div className="dSession"><div><b>{c.label}</b><span>{c.doc} · 板 {short(c.board)} · {c.owned?'独立副本':'手动选择的窗口'} · 只读联动</span></div></div>
     <div className="dRow">
       <b className={c.verified?'dHealthy':'dAmber'}>{c.problem?'无法确认连接':c.unsaved?'画布与磁盘不同':c.drift?'已发现磁盘新版':'上次核验一致'}</b>
       <small>{stamp(c.at)}</small><span className="dGrow"/><button className="dLink" disabled={disabled} onClick={()=>execute('verify')}><RefreshCw size={14}/>重新核验</button>
     </div>
     {c.drift&&<div className="dCaution">
       {c.diffs?.map((s,i)=><div key={i}>{s}</div>)}
       {!!c.files?.length&&<div>磁盘变更 · {c.files.join('、')}</div>}
       <p>{c.unsaved?'请先在专业版保存，再重新核验。':'已保留人工修改，可将磁盘文件另存为只读版本。'}</p></div>}
     {c.verified&&<>
       <div className="dActions">
         <button disabled={disabled} className="dOutline" onClick={()=>execute('selection')}><ScanLine size={15}/>读取当前选区</button>
         {ref&&<button disabled={disabled} className="dOutline" onClick={()=>execute('focus',{ref})}>在专业版定位 {ref}</button>}
       </div>
       {c.items?.map(r=><div className="dSession" key={r.id}><div><b>{r.title}</b><span>X {fmt(r.x)}　Y {fmt(r.y)}</span></div>
         {r.type==='string'&&<button className="dLink" disabled={disabled} onClick={()=>execute('focus',{type:'string',ref:r.title,object:r.id})}>定位这段文字</button>}
         {r.type==='component'&&<button className="dLink" disabled={disabled} onClick={()=>insert(r)}><Link2 size={14}/>{c.canSelect&&c.items.length===1?'引用 ':'仅引用快照 '}{r.title}</button>}</div>)}
       <p>每次操作前重读窗口、板卡、器件位置与磁盘版本。铜线等未保存的细节请在专业版核实。</p></>}
     <div className="dActions">
       <button className="dOutline" disabled={disabled} onClick={()=>beside(!parallel)}><PanelRightClose size={15}/>{parallel?'恢复图纸':'开始并排'}</button>
       {!confirm&&<button disabled={disabled||!!c.unsaved} className="dOutline" onClick={()=>c.canImport?C('sync'):execute('verify')}>保存后同步</button>}
       <button disabled={disabled} className="dLink" onClick={()=>execute('detach')}><Unplug size={14}/>断开</button>
     </div><p>系统分屏可用 Win + ← 或 →。断开只会结束联动，窗口和文件都会保留。</p>
   </>}
   {prompt&&<div className="dAdvice"><p>{prompt}</p><div className="dActions">
     <button disabled={disabled} className="dPrimary" onClick={()=>execute(confirm,{confirm:true,signature:c?.signature,source:group.source})}>{confirm==='open'?'确认打开副本':'另存只读项目'}</button>
     <button disabled={disabled} onClick={()=>C('')}>取消</button></div></div>}
   {act&&<small role="status">{act==='open'?'正在打开专业版副本，请稍候…':act==='list'?'正在核对文件摘要…':'正在读取现场并核对身份…'}</small>}
   {(warn||c?.problem)&&<div className="dCaution" role="alert">{warn||c?.problem}</div>}
 </aside>
}
