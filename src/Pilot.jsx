import React,{useEffect,useRef,useState} from 'react'
import {Download,ClipboardCheck,RotateCw} from 'lucide-react'
import {stamp,short} from './shared'
import {saveZip} from './transfer.mjs'
const states={pending:'待核对',accepted:'文件已批准',returned:'已退回',archived:'已归档停发'}
function Specs({plan:t}){
 return <div className="pilotSpecs">
  <b>{t.batch} · {t.revision} / {t.name} · 计划 {t.qty} 块</b>
  <span>每板实装 {t.fitted} 件 · 不装 {t.dnp.join('、')||'无'} · 人工核对 {t.manual.join('、')||'无'}</span>
  <span>{t.pinMap}</span>
  <span>PCB {short(t.pcb)} · BIN {short(t.bin)} · {t.connected} 个端点</span>
  <span>规则问题 {t.drc.violations} · 飞线 {t.drc.rats} · {t.mode==='live'?'直接读取':'历史导出'}</span>
  <details><summary>核对原件摘要与限制</summary>
    <p>版图 {t.pcb}</p><p>原理图网表 {t.netlist}</p><p>装配 {t.assemblyHash}</p><p>固件 {t.firmwareHash}</p>
    {t.warnings.map(w=><p key={w}>{w}</p>)}
  </details>
 </div>
}
function ReviewName({label,sign,set,disabled}){
 return <fieldset disabled={disabled} className="pilotSign">
   <legend>{label}</legend>
   <input value={sign.operator} placeholder="经办人或代号" aria-label={label+'经办人'} maxLength={36} onChange={e=>set({...sign,operator:e.target.value,confirm:false})}/>
   <textarea rows={2} value={sign.reason} placeholder="填写本次核对依据或退回理由" aria-label={label+'依据'} maxLength={300} onChange={e=>set({...sign,reason:e.target.value,confirm:false})}/>
   <label><input type="checkbox" checked={sign.confirm} onChange={e=>set({...sign,confirm:e.target.checked})}/>只记录文件复核，不发起生产或下单。</label>
 </fieldset>
}
const blank={operator:'',reason:'',confirm:false}
const signed=s=>s.confirm&&s.operator.trim()&&s.reason.trim()
export function Pilot({act,selected,disabled,readFile,online,onBuild,initial,updateAgenda}){
 const [data,D]=useState(),[pending,B]=useState(''),[fault,F]=useState(''),[message,M]=useState('')
 const [firmware,W]=useState(''),[batch,L]=useState(''),[qty,Q]=useState(''),[preview,P]=useState()
 const [prepare,A]=useState(blank),[review,R]=useState(blank),[id,I]=useState(''),[result,V]=useState()
 const lock=useRef(false),active=useRef(true),anchor=useRef(null)
 const load=async first=>{
   const d=await act('pilot-list')
   if(!active.current)return
   D(d);I(d.items.find(t=>t.id===first)?.id||d.items[0]?.id||'');R(blank);V(null)
   if(d.builds.length===1)W(d.builds[0].id)
 }
 const run=async(label,fn)=>{
   if(lock.current)return
   lock.current=true;B(label);F('');M('')
   try{await fn()}catch(e){if(active.current)F(e.message)}
   finally{lock.current=false;if(active.current)B('')}
 }
 useEffect(()=>{active.current=true;run('读取',()=>load(initial));return()=>{active.current=false}},[])
 const busy=disabled||!!pending,item=data?.items.find(t=>t.id===id)
 useEffect(()=>{
   if(initial&&item?.id===initial)anchor.current?.scrollIntoView({block:'start'})
 },[initial,item?.id])
 const clear=()=>{A(blank);P(null);F('');M('')}
 const available=selected.current&&online
 const input={job:selected.id,firmware,batch,qty:Number(qty)}
 const create=()=>run('登记',async()=>{
   const r=await act('pilot-create',{...input,...prepare,digest:preview.digest})
   clear();L('');Q('');await load(r.id);await updateAgenda();M('已登记，请复核版本和批次。')
 })
 const follow=op=>run('记录复核',async()=>{
    const r=await act(op,{id,head:item.head,...review})
    await load(r.id);await updateAgenda()
    M(op==='pilot-return'?'已退回。此前下载的包已失效。':'文件已批准。仍需另行完成实物验证。')
 })
 const verify=file=>file&&run('比对',async()=>{
    V(null)
    const v=await act('pilot-verify',{id,head:item.head,base64:await readFile(file)})
    V(v)
 })
 function history(){
    const blob=new Blob([JSON.stringify(item,null,2)+'\n'],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob);link.download='BoardPilot-'+item.plan.batch+'-历史.json'
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }
 return <section ref={anchor} aria-label="试产文件评审" className="pilotBatch">
  <header><ClipboardCheck size={17}/><b>试产文件评审</b><small>同版装配与固件</small>
    <button disabled={busy} aria-label="刷新批次" onClick={()=>run('刷新',async()=>{clear();W('');await load(id)})}><RotateCw size={14}/></button></header>
  {fault&&<div role="alert" className="armWarn">{fault}</div>}
  {(pending||message)&&<div role="status">{pending?pending+'…':message}</div>}
  {data&&<div className="armInner">
   <div className="armControl">
     <b>登记计划 · {selected.name} · {selected.fitted} 件</b>
     {!available?<p>请先重新采集同版装配资料，历史批次仍可查询或退回。</p>:!data.builds.length?
       <><p>还没有同一版板卡的独立固件。先选编译目标并批准构建，再回来核对。</p>
       <button disabled={busy} onClick={onBuild}>去变更核对固件</button></>:
       <>
         <select aria-label="同版独立固件" value={firmware} disabled={busy} onChange={e=>{clear();W(e.target.value)}}>
           <option value="">选择编译结果</option>
           {data.builds.map(t=><option key={t.id} value={t.id}>{t.target} · {short(t.hash)} · {stamp(t.finished)}</option>)}
         </select>
         <div className="armGrid">
           <input aria-label="试产批号" value={batch} maxLength={42} disabled={busy} placeholder="批号，如 EVT-01" onChange={e=>{clear();L(e.target.value)}}/>
           <input aria-label="计划板数" value={qty} inputMode="numeric" disabled={busy} placeholder="计划板数" onChange={e=>{clear();Q(e.target.value)}}/>
         </div>
         <button disabled={busy||!firmware||!batch.trim()||!/^[1-9]\d{0,5}$/.test(qty)} onClick={()=>run('核对同版输入',async()=>{clear();P(await act('pilot-preview',input))})}>核对批次与固件</button>
         {preview&&<>
           <Specs plan={preview.plan}/>
           <ReviewName label="登记" sign={prepare} set={A} disabled={busy}/>
           <button disabled={busy||!signed(prepare)} onClick={create}>登记待审批次</button>
         </>}
       </>}
   </div>
   <div className="armResult">
    <b>批次记录</b>
    {!item?<p>批号只用一次。批准后可领取联合 ZIP，退回后停止发放并保留记录。</p>:<>
       <select aria-label="试产历史" value={id} disabled={busy} onChange={e=>{I(e.target.value);R(blank);V(null);M('');F('')}}>
         {data.items.map(t=><option key={t.id} value={t.id}>{t.plan.batch} · {states[t.status]} · {t.plan.name}</option>)}
       </select>
       <Specs plan={item.plan}/>
       <div className="pilotEvents">{item.history.map(t=><div key={t.hash}><b>{states[t.state]}</b> · {t.operator} · {stamp(t.at)}<p>{t.reason}</p></div>)}</div>
       {!item.current||!online?<small>已更版或采集连接失效。暂停签发。</small>:null}
       {item.status==='accepted'&&item.current&&online&&<button disabled={busy} className="armMain" onClick={()=>run('核验后下载',async()=>saveZip(await act('pilot-download',{id,head:item.head})))}><Download size={15}/>下载试产评审包</button>}
       <div className="armRow">
         <button disabled={busy} onClick={history}>导出核对历史</button>
         {item.sha256&&<label className="mfgPick">验收来件 ZIP<input type="file" disabled={busy} accept=".zip" aria-label="验收试产 ZIP" onChange={e=>{verify(e.target.files[0]);e.target.value=''}}/></label>}
       </div>
       {result&&<div role="status" className={result.status==='matched'?'armPass':'armWarn'}>{result.status==='matched'?'与已批文件逐字节一致':'来件已阻止 · '+result.reason}</div>}
       {['accepted','pending'].includes(item.status)&&<>
         <ReviewName label="复核" sign={review} set={R} disabled={busy}/>
         <div className="armRow">
           {item.status==='pending'&&<button className="armMain" disabled={busy||!signed(review)||!item.current||!online} onClick={()=>follow('pilot-accept')}>批准本批文件</button>}
           <button disabled={busy||!signed(review)} onClick={()=>follow('pilot-return')}>退回本批文件</button>
         </div>
       </>}
    </>}
   </div>
  </div>}
 </section>
}
