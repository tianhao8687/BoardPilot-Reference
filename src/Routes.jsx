import React,{useRef,useState} from 'react'
import {useDesk} from './Studio'
import './routes.css'

export function RecheckRoute({turn,citation,children}){
 const {group,manage}=useDesk()
 const lock=useRef(false)
 const [busy,wait]=useState(false)
 async function review(){
   if(lock.current)return
   lock.current=true;wait(true)
   try{
     await manage('reviewRoute',{viaGroup:!!turn.group,origin:turn.id,stamp:group.stamp,source:group.source,proof:citation.proof})
   }finally{wait(false);lock.current=false}
 }
 return <button className="dLink" type="button" disabled={busy} onClick={review}>{busy?'正在核对…':children}</button>
}
export function RouteReview({value:r,citation,turn,stale}){
 const {inspection}=useDesk()
 if(!citation)return null
 const old=stale||r.stale
 const mismatch=r.definitions.filter(f=>!f.match)
 const proposals=mismatch.filter(x=>x.proposal)
 const label=r.state==='match'?'这组定义与板端相符':r.state==='conflict'?mismatch.length+' 处定义与板端不符':'还不能确定'
 const diff=r.diff
 function open(trigger,edge,token){
   return inspection.inspect(trigger,[{kind:'anchor',expected:citation.proof,citation,edge,token,key:citation.label}],0,'open',null,true)
 }
 const line=(edge,x,name)=>old?<span>{name}</span>:<button type="button" className="ixLink"
    onClick={e=>open(e.currentTarget,edge,x.line)}>{name}</button>
 return <section className="bpRoute bpOutcome" aria-label={r.ref+' 线路核对'} data-state={old?'stale':r.state}>
   <div className="bpRouteHeading"><strong>{old?'历史 · ':''}{r.ref}{r.controller?' / '+r.controller:''}　{label}</strong>
     <small>{citation.revision} · {citation.variant}</small></div>
   {r.target&&r.branch&&r.target!==r.branch?<p>项目选的是 {r.target}。这是另一组线路，不能用那组的错脚解释 {r.ref}。</p>:
     r.branch&&turn?<small>{r.target?'项目选择 '+r.target:'构建目标未确认 · 对照 '+r.branch}</small>:null}
   {r.reason&&<p>{r.reason}</p>}
   {r.paths.map(x=>{
     const f=r.definitions.find(y=>y.signal===x.signal)
     return <div className="bpRouteRow" key={x.signal}>
       {line('path',x,x.from+' → '+x.net+' → '+x.to+' · '+x.port)}
       {f&&<span>{line('definition',f,f.file+' 第 '+f.line+' 行 · '+f.pin)}
         <em data-different={!f.match}>{f.match?'相符':'不符'}</em></span>}
     </div>
   })}
   {diff&&<p className="bpRouteDiff">{diff.changed.length?diff.changed.join('、')+' 已变。':''}
     {diff.kept.length?diff.kept.join('、')+' 对照未变。':''}
     {diff.updates.length?diff.updates.join('、')+(r.state==='pending'?' 待核。':' 已更新。'):''}</p>}
   {!old&&!!proposals.length&&<details className="bpRouteEdit">
      <summary>查看{proposals.length===2?'两':'一'}行修订建议</summary>
      {proposals.map(f=><div key={f.line}>第 {f.line} 行<del>{f.raw}</del><ins>{f.proposal}</ins></div>)}
      <small>仅供核对。请先确认目标和复用设置，未写入或编译。</small></details>}
   <small>{old?'原资料需复核。':r.limit||'仅对照默认引脚。实际构建和烧录版本待核对。'}</small>
   {turn&&(old||r.state==='pending')&&<RecheckRoute turn={turn} citation={citation}>按当前资料核对线路</RecheckRoute>}
 </section>
}

export function PathEvidence({value:v}){
 const z=v.route
 if(!z)return null
 const p=z.path
 return <section className="bpRouteDetail" aria-label="线路与定义原件">
   <strong>{p.from} → {p.net} → {p.to} · {p.port}</strong>
   <small>{z.branch} / {p.signal} · {z.device} {z.pack} · 默认映射</small>
   {v.edge==='definition'&&<pre>{v.original}</pre>}
   <details open><summary>PCB 第 {p.fromLine}、{p.line} 行</summary><pre>{z.from}{'\n'}{z.end}</pre></details>
   <details><summary>网表 · {p.enet}</summary><pre>{z.source}</pre>
     <small>{p.sheet} 第 {p.sourceLine} 行 · {z.spec} 第 {p.page} 页</small></details>
   <small>{z.limit}</small>
 </section>
}
