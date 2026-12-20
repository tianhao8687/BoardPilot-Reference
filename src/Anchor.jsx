import React,{useEffect,useRef,useState} from 'react'
import {Crosshair,ArrowUpRight} from 'lucide-react'
import {useApp,stamp} from './shared'
import {useDesk} from './Studio'
import {RecheckRoute,PathEvidence} from './Routes'
import {BatchAction} from './Batches'
import {LotAction} from './Lots'
import './anchor.css'

function target(p,group){
 return {project:p.id,board:p.board,doc:p.g.doc,stamp:group.stamp,thread:group.thread.id,source:group.source}
}
export function AnchorPicker({close,report}){
 const {api,p,desktop}=useApp()
 const {group,ui,flush,getCurrent,latestUi,cite}=useDesk()
 const [search,filter]=useState(''),[loading,busy]=useState(false),[issue,warn]=useState('')
 const lock=useRef(false),alive=useRef(true)
 const key=JSON.stringify([target(p,group),desktop?.handle])
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const revision=useRef(key)
 revision.current=key
 const auto=useRef(false)
 useEffect(()=>{
   if(auto.current)return
   auto.current=true
   if(desktop?.canSelect)useItem(null)
 },[])
 const parts=p.g?.parts||[]
 const hint=search.trim().toUpperCase()
 const picked=parts.find(r=>r.ref===ui.target)
 const rows=parts.filter(r=>r.ref&&r.ref.toUpperCase().includes(hint)).sort((a,b)=>
    Number(b.ref.toUpperCase()===hint)-Number(a.ref.toUpperCase()===hint)||a.ref.localeCompare(b.ref,'en',{numeric:true}))
 const current=hint?rows.find(r=>r.ref.toUpperCase()===hint):picked
 const rest=rows.filter(r=>r!==current)
 async function useItem(item){
   if(lock.current)return
   lock.current=true;busy(true);warn('');report(null)
   const original=ui.target,thread=group.thread.id
   const here=()=>alive.current&&getCurrent()===thread&&revision.current===key&&latestUi().target===original
   try{
     await flush()
     if(!here())throw Error('选择已变化，请重新核对。')
     const body=item?{op:'snapshot',ref:item.ref,object:item.id}:{op:'editor',handle:desktop?.handle,confirm:true}
     const {ref,expires}=await api('selectedObject',p.id,p.seq,{...body,...target(p,group)})
     if(!here()||!ref||item&&(ref.objectId!==item.id||ref.ref!==item.ref))throw Error('对象已变化，没有添加引用。')
     if(await cite(ref,thread,here)&&here()){
       if(!item)report({handle:desktop.handle,proof:ref.proof,expires})
       close()
     }
   }catch(e){if(alive.current)warn(e.message.replace(/^[A-Z_]+ · /,''))}
   finally{lock.current=false;if(alive.current)busy(false)}
 }
 return <section className="bpSelect" aria-label="引用板上器件">
   <b>{p.index?.boardName||p.slot||'当前 PCB'} · {p.rev} · {p.variant}</b>
   {loading?<small role="status">正在核对选区和原件，只加到草稿…</small>:
      <small>{desktop?.canSelect?'重新获取选区，或从本机快照选择。':'本机快照，尚未验证专业版实时选区。'}只加到草稿。</small>}
   {issue&&<p role="alert">{issue} 可从下方选择 {p.rev} 快照。</p>}
   {desktop?.canSelect&&<button type="button" disabled={loading} onClick={()=>useItem(null)}>重新获取选中项</button>}
   <input autoFocus type="search" value={search} onChange={e=>filter(e.target.value)} disabled={loading}
     aria-label="查找板上位号" placeholder="输入位号" onKeyDown={e=>{
       if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();if(current)useItem(current)}
     }}/>
   {current&&<button className="bpChosen" disabled={loading} onClick={()=>useItem(current)}><Crosshair size={16}/>
     引用{hint?'':'当前'}快照 · {current.ref}<span>第 {current.line} 行</span></button>}
   {!!rest.length&&<div className="bpSelectList">{rest.slice(0,36).map(t=>
     <button key={t.id} disabled={loading} onClick={()=>useItem(t)}>{t.ref}</button>)}</div>}
   {!rows.length&&<small>本板没有这个位号。</small>}
   {rest.length>36&&<small>另有 {rest.length-36} 项。输入位号可缩小范围。</small>}
   <button type="button" onClick={close} className="dLink">取消引用</button>
 </section>
}
function go(inspection,trigger,r,edge='object',token=null,replace=false){
 const point={kind:'anchor',expected:r.proof,citation:r,edge,token,key:r.label}
 return inspection.inspect(trigger,[point],0,replace?'step':'open',null,true)
}
export function AnchorOutcome({turn}){
 const {inspection}=useDesk()
 return turn.reply.anchors.map(x=>{
   const r=turn.refs.find(r=>r.proof===x.proof)
   if(!r)return null
   return <section className="bpOutcome bpConnections" key={r.proof} aria-label={r.ref+' 关联原件'}>
     <small>{r.origin==='editor'?'选自专业版窗口 · ':''}本机快照 · {x.board} / {x.revision} · {x.variant}</small>
     <div><button type="button" className="ixLink" onClick={e=>go(inspection,e.currentTarget,r)}>{x.ref} · PCB 第 {x.line} 行</button>
       {x.nets?.length?<span>连接 {x.nets.slice(0,8).join('、')}{x.nets.length>8?' 等 '+x.nets.length+' 个网络':''}</span>:
          <span>连接待核实</span>}</div>
     <div>{x.sheet?<button type="button" className="ixLink" onClick={e=>go(inspection,e.currentTarget,r,'sheet')}>原理图 {x.sheet.page} 第 {x.sheet.line} 行</button>:<span>原理图待核实</span>}
       {x.material?<button type="button" className="ixLink" onClick={e=>go(inspection,e.currentTarget,r,'material')}>报价第 {x.material.line} 行</button>:<span>没有可核对的单条报价</span>}</div>
     {turn.reply.purchase&&<small>采购报价和可贴库存分开核对。</small>}
     {!turn.reply.routes?.some(row=>row.proof===r.proof)&&x.nets?.some(n=>/(?:SCL|SDA)/i.test(n))&&
       <RecheckRoute turn={turn} citation={r}>核对线路与固件</RecheckRoute>}
     <LotAction item={r} initial={turn.reply.purchase?.rows?.find(t=>t.ref===x.ref)?.lot}/>
     <BatchAction item={r}/>
   </section>
 })
}
export function AnchorOriginal({value}){
 const {group,inspection,receipt}=useDesk()
 const {api,p,desktop}=useApp()
 const r=value.citation,x=value.source
 const [notice,set]=useState(''),[pending,busy]=useState(false)
 const jump=(e,edge,token)=>go(inspection,e.currentTarget,r,edge,token,true)
 async function locate(){
   if(pending)return
   const token=inspection.entry.token
   busy(true);set('正在核对窗口和对象…')
   try{
     const res=await api('selectedObject',p.id,p.seq,{op:'locate',handle:desktop?.handle,confirm:true,citation:r,...target(p,group)})
     if(inspection.isCurrent(token)){
       const same=res.located&&res.object===r.objectId
       if(!same)receipt(x=>x?.proof===r.proof?null:x)
       set(same?'已在专业版核实选中 '+r.ref+'。':res.reason||'未核实定位，仍在本机快照。')
     }
   }catch{if(inspection.isCurrent(token)){
     receipt(x=>x?.proof===r.proof?null:x)
     set('无法核实专业版窗口，已保留快照。')
   }}
   finally{busy(false)}
 }
 return <section className="ixDetail bpAnchorDetail" aria-label="器件与关联原件">
   <b>{value.file} 第 {value.line} 行</b>
   <small>{x.board} · {x.revision} · {x.variant} · 采集于 {stamp(r.captured)} · {value.hash.slice(0,10)}</small>
   <PathEvidence value={value}/>
   <div className="bpAnchorLinks">
     <button type="button" className="ixLink" onClick={e=>jump(e,'object')}>{r.ref} 原位置</button>
     {x.sheet&&<button type="button" className="ixLink" onClick={e=>jump(e,'sheet')}>原理图 {x.sheet.page}</button>}
     {x.material&&<button type="button" className="ixLink" onClick={e=>jump(e,'material')}>报价 · {x.material.part}</button>}
   </div>
   {value.ends?<><b>同一网络的其他端点</b><div className="bpAnchorLinks">
     {value.ends.map(t=><button type="button" key={t.line} className="ixLink" onClick={e=>jump(e,'end',t.line)}>{t.ref}.{t.pin}</button>)}
     {!value.ends.length&&<span>未查到其他端点</span>}</div></>:null}
   <div className="bpAnchorLinks">{value.links.map(t=>
     <button className="ixLink" type="button" key={t.line} onClick={e=>jump(e,'net',t.line)}>{r.ref}.{t.pin} · {t.net}</button>)}</div>
   {value.partial&&<small>仅展示本位号字段，同料位置需另行核对。</small>}
   {!value.route&&<details open><summary>原行 · 第 {value.line} 行</summary><pre>{value.original}{value.truncated?'…':''}</pre></details>}
   {r.origin==='editor'?<><small>选自专业版窗口 · 以下依据来自 {x.revision} 快照。</small>
     {desktop?.canSelect?<button disabled={pending} className="dLink" onClick={locate}><ArrowUpRight size={14}/>在 EDA 定位 {r.ref}</button>:
       <small>未连接当前窗口，重新引用选中项后可定位。</small>}</>:<small>本机原件快照，未控制专业版窗口。</small>}
   {notice&&<p role="status">{notice}</p>}
 </section>
}
