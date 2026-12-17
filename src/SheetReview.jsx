import React,{useState}from'react'
import {ArrowRight,ArrowLeftRight}from'lucide-react'
import {short}from'./shared'
export function SheetEditor({catalog,submit,busy}){
 const [tab,setTab]=useState(catalog.pages[0]?.id),[val,V]=useState(''),[target,T]=useState('')
 const [pair,S]=useState([{},{}]),[swap,A]=useState(false)
 const clear=()=>{V('');T('');S([{},{}]);A(false)}
 const page=catalog.pages.find(t=>t.id===tab)
 if(!page)return <div className="dCaution">此板没有同属一块 PCB 的图纸，无法从副本编辑。请检查工程索引。</div>
 const current=page.values.find(t=>t.id===val)
 const value=current?{id:current.id,from:current.from,to:target.trim()}:null
 const chosen=pair.map(({wire,pad})=>{
   const w=page.wires.find(t=>t.id===wire&&!t.protected)
   const d=catalog.pads.find(t=>t.id===pad&&t.net===w?.from)
   return d&&w?{id:w.id,from:w.from,ref:d.ref,pin:d.pin,uid:d.uid}:null
 })
 const enabled=(value||swap)&&(!value||value.to&&value.to!==value.from)&&(!swap||chosen.every(Boolean)&&chosen[0].from!==chosen[1].from)
 return <>
   <label>目标图页<select aria-label="目标原理图页" value={page.id} onChange={e=>{setTab(e.target.value);clear()}}>{catalog.pages.map(t=><option key={t.id} value={t.id}>{t.title} · {short(t.id)} · {t.name}</option>)}</select></label>
   <div className="ncAction">
     <label>器件值<select aria-label="原理图值属性" value={val} onChange={e=>{V(e.target.value);T('')}}><option value="">保持属性不变</option>
        {page.values.map(t=><option key={t.id} value={t.id}>{t.ref} · {t.from}　行 {t.line}</option>)}</select></label>
     {current&&<><label>新值<input value={target} maxLength={90} aria-label="新属性值" onChange={e=>T(e.target.value)} placeholder={current.from}/></label>
        {current.legacyLock&&<small>此旧图纸未标记属性锁定状态，请在专业版确认后批准。只改 Value。</small>}</>}
   </div>
   <label className="ncAgree"><input type="checkbox" checked={swap} onChange={e=>A(e.target.checked)}/>互换两段网络线的网名，指定预期变化的引脚</label>
   {swap&&<>
      <div className="dFine">同名线按行号与端点坐标区分。当前只允许状态明确的单段线。若重开后其他引脚变动，副本将被隔离。</div>
      {pair.map((row,i)=>{
         const w=page.wires.find(v=>v.id===row.wire)
         const change=v=>S(pair.map((r,k)=>i===k?v:r))
         const id=i===0?'A':'B'
         return <div key={i} className="ncAction">
           <label>短线 {id}<select aria-label={'网络线 '+id} value={row.wire||''} onChange={e=>change({wire:e.target.value})}>
              <option value="">选择原理图短线</option>{page.wires.map(v=><option key={v.id} value={v.id} disabled={v.protected}>{v.from} · 行 {v.line} · {v.segment.join(', ')} {v.protected?' · 只读':''}</option>)}
           </select></label>
           {w&&<label>预期端点 {id}<select value={row.pad||''} aria-label={'预期端点 '+id} onChange={e=>change({...row,pad:e.target.value})}>
              <option value="">选择同一网络的 PCB 引脚</option>
              {catalog.pads.filter(t=>t.net===w.from).map(p=><option value={p.id} key={p.id}>{p.ref}.{p.pin} · {p.uid}</option>)}
           </select></label>}
         </div>
      })}
      {enabled&&<div className="dRow"><span>{chosen[0].ref}.{chosen[0].pin}</span><ArrowLeftRight size={14}/><span>{chosen[1].ref}.{chosen[1].pin}</span></div>}
   </>}
   <div className="dFine">仅改原理图。需另行批准 PCB 同步，改网后还要检查布线、间距和固件。</div>
   <button className="dPrimary" disabled={busy||!enabled} onClick={()=>submit({page:page.id,value,pair:swap?chosen:null})}>预览图纸差异 <ArrowRight size={14}/></button>
 </>
}
export function CircuitPlan({plan:v}){
 return <div className="ncAction">
   <strong>{v.mode==='pads'?'PCB 焊盘网络':'原理图'}　{v.title} · {short(v.page)}</strong>
   {v.updates.map(t=><div key={t.id}>{t.kind==='value'?t.ref+' · Value':'短线 · '+t.line+' 行'}　{t.from} → <b>{t.to}</b></div>)}
   {v.edits.map(t=><div key={t.uid+t.pin}>{t.ref}.{t.pin}　{t.from} → <b>{t.to}</b></div>)}
   {v.effects?.map(t=><small key={t.id}>可能移除{t.type==='TEARDROP'?'关联泪滴':'空规则'}　{t.owner} · {t.net} · {short(t.id)}</small>)}
   {v.warnings.map(t=><div key={t} className="dCaution">{t}</div>)}
 </div>
}
export function CircuitDifference({data:e}){
 if(!e)return null
 return <div className="ncAction">
   <b>重开后共 {e.conflict.length} 处网络差异</b>
   {e.properties?.map(t=><div key={t.uid} className="dCaution">{t.ref} · Value　PCB {t.from||'缺失'} → 图纸 {t.to||'缺失'}</div>)}
   <small>PCB → 原理图　按位号、唯一 ID 和引脚核对</small>
   {e.conflict.slice(0,25).map(c=><div key={c.uid+c.pin}>{c.ref}.{c.pin}　{c.from||'未接'} → {c.to||'未接'}</div>)}
   <details className="waInfo"><summary>原理图改动 {e.schChanges.length}　PCB 改动 {e.pcbChanges.length}</summary>
      {[[e.schChanges,'图纸'],[e.pcbChanges,'PCB'],[e.unmatched,'空焊盘待核']].map(([items,tag])=>items.map(t=><div key={tag+t.uid+t.pin}>{tag} · {t.ref}.{t.pin}　{t.from??'缺失'} → {t.to??'缺失'}</div>))}
   </details>
 </div>
}

function FieldResult({v}){
 return <div className="ncAction">
   <div className="dRow"><b>{v.conflict.length?'图纸与 PCB 端点不一致':'已比对两份网表'}</b><span className="dGrow"/><small>工作版本 · 禁止生产</small></div>
   <small>{v.version}　{short(v.source)}　PCB {v.connected[0]} 个端点　原理图 {v.connected[1]} 个端点</small>
   {v.conflict.length>0&&<><small>PCB → 原理图</small>{v.conflict.slice(0,30).map(t=><div className="dCaution" key={t.uid+t.pin}>{t.ref}.{t.pin}　{t.from||'未接'} → {t.to||'未接'}</div>)}</>}
   {v.properties.slice(0,20).map(t=><div className="dCaution" key={t.uid}>{t.ref} 属性不一致　{t.from||'缺失'} → {t.to||'缺失'}</div>)}
   {!!v.suspect.length&&<small>端点曾变动，需复核真实引脚　{v.suspect.slice(0,15).join('、')}</small>}
   <details className="waInfo"><summary>查看原端点与新端点</summary>
     <p>图纸的比较基准为{v.prior}。</p>
     {[[v.schChanges,'图纸'],[v.pcbChanges,'PCB']].map(([rows,label])=>rows.map((t,i)=><div key={label+i}>{label}　{t.ref}.{t.pin}　{t.from||'未接'} → {t.to||'未接'}</div>))}
   </details>
   <small>DRC {v.rules??'未知'}　飞线 {v.rats??'未知'}　待辨认空焊盘 {v.unknown.length}　封装映射待核 {v.unmapped.length}</small>
   {v.unmapped.map(t=><small key={t.uid}>{t.ref}　{t.issue}</small>)}
 </div>
}
export function RevisionReview({current,drift,apply,busy,id}){
 const [file,input]=useState(''),[permit,P]=useState(false),[witness,W]=useState(null),[pause,Q]=useState(false)
 async function inspect(){
    W(null)
    const r=await apply('observe',{entry:file.trim().replace(/^"|"$/g,''),confirm:true,saved:true})
    if(r)W(r)
 }
 const [consent,C]=useState(false)
 return <>
   {!!current&&!witness&&<FieldResult v={current}/>}
   <details className="waInfo" open={drift||undefined}>
     <summary>人工接管与接入已保存的版本</summary>
     <div className="waForm">
       {!drift&&<><div className="dFine">准备在专业版改板时，先暂停旧图纸的授权。库存仍按原有依据保留。工作台不会远程关闭编辑器。</div>
       <label className="ncAgree"><input type="checkbox" checked={pause} onChange={e=>Q(e.target.checked)}/>让旧图纸相关的批准失效，暂停采纳迟到结果</label>
       <button className="dOutline" disabled={busy||!pause} onClick={()=>apply('takeover',{confirm:true})}>开始人工修改</button></>}
       <label>已保存的 .eprj3 完整路径<input aria-label="已保存的工作版本" value={file} onChange={e=>{W(null);C(false);P(false);input(e.target.value)}}/></label>
       <label className="ncAgree"><input type="checkbox" checked={permit} onChange={e=>P(e.target.checked)}/>我已保存并关闭本工程，断开现场联动，允许暂停相关采纳并复制完整目录，在本机重开核对。</label>
       <button className="dOutline" disabled={busy||!permit||!file.trim()} onClick={inspect}>对比原理图与 PCB</button>
       {witness&&<>
          <FieldResult v={witness.record}/>
          <label className="ncAgree"><input type="checkbox" checked={consent} onChange={e=>C(e.target.checked)}/>已核实这份工程，保留历史，在原项目接入新工作版本。未解决的差异继续阻止交付。</label>
          <button className="dPrimary" disabled={!consent||busy||!permit} onClick={()=>apply('acceptRevision',{ticket:witness.ticket,digest:witness.digest,confirm:true})}>接入新版并保留历史</button>
       </>}
     </div>
   </details>
 </>
}
