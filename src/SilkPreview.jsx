import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,X} from 'lucide-react'
import {useApp,stamp} from './shared'
import {useDesk,Icon} from './Studio'
import './silk.css'

const mm=n=>String(Number((n/1000).toFixed(7)))
const coord=xy=>mm(xy.x)+'，'+mm(xy.y)
export function Displacement({preview:v}){
  return <div className="bpMove">
    <div><small>原位置 · mm</small><b>{coord(v.fromUM)}</b></div>
    <ArrowRight size={16} aria-hidden/>
    <div><small>建议位置 · mm</small><b>{coord(v.toUM)}</b></div>
    <small>位移 X、Y（mm）　{coord(v.requestedUM)}　·　取整误差（µm）　{v.errorUM.x}，{v.errorUM.y}</small>
  </div>
}
export function SilkPreview({selection}){
  const {api,p}=useApp()
  const {pop,group,cite,focusInput,assignments}=useDesk()
  const thread=group.thread.id
  const modal=useRef(null)
  const [catalog,objects]=useState([]),[row,pick]=useState(''),[job,view]=useState(null)
  const [history,record]=useState([]),[busy,wait]=useState(true),[error,warn]=useState('')
  const [x,Xm]=useState(''),[y,Ym]=useState('0')
  const [pair,two]=useState(false),[otherX,Bx]=useState(''),[otherY,By]=useState('0')
  const close=()=>pop('')
  const call=(op,d={})=>api('copy',p.id,p.seq,{op,v:1,requestId:crypto.randomUUID(),...d})
  const current=catalog.find(v=>v.citation.proof===row)
  const inspect=async key=>{
    const {job:j}=await call('detail',{job:key})
    if(j.scope?.silk?.thread!==thread||!j.plan?.silk)throw Error('请回到原对话核对提案。')
    return j
  }
  const load=async key=>{
    const [j,h]=await Promise.all([key?inspect(key):null,call('history')])
    view(j)
    record(h.jobs.filter(v=>v.scope.silk?.thread===thread))
  }
  async function run(fn){
    wait(true);warn('')
    try{await fn()}catch(e){warn(e.message.replace(/^[A-Z_]+ · /,''))}
    finally{wait(false)}
  }
  useEffect(()=>{
    const el=modal.current
    el.showModal()
    run(async()=>{
      await load(selection?.job)
      const {objects:items}=await call('silkCatalog',{thread})
      objects(items)
      if(selection?.proof&&!items.some(o=>o.citation.proof===selection.proof))throw Error('这条引用属于旧版本。请从当前板卡重新选择。')
      pick(selection?.proof||'')
    })
    return()=>el.close()
  },[])
  const move=e=>{
    e.preventDefault()
    if(!current||busy||!x.trim()||!y.trim())return
    run(async()=>{
      if(pair){
        const moves=[{dx:Number(x),dy:Number(y),unit:'mm'},{dx:Number(otherX),dy:Number(otherY),unit:'mm'}]
        const r=await call('silkCompare',{thread,ref:current.citation,moves})
        close()
        assignments.target(thread,r.anchor)
        return
      }
      const r=await call('silkPreview',{thread,ref:current.citation,move:{dx:Number(x),dy:Number(y),unit:'mm'}})
      await load(r.proposal)
    })
  }
  const op=job?.plan.ops[0]
  const preview=job?.plan.silk
  return <dialog ref={modal} className="deskDialog bpSilk" aria-label="移动丝印" onCancel={e=>{e.preventDefault();close()}}>
    <div className="dRow"><strong>移动丝印</strong><span className="dGrow"/><Icon label="关闭丝印预览" icon={X} onClick={close}/></div>
    {error&&<p role="alert">{error}</p>}
    {busy&&<small role="status">正在核对原件…</small>}
    {job?<section aria-label="丝印位移对照">
      <strong>{op.name} · 顶层丝印</strong>
      <Displacement preview={preview}/>
      <p role="status">{job.state==='revoked'?'提案已取消，保留原记录。':job.scope.previewOnly?'仅预览，未生成副本。嘉立创宿主尚未核验。':job.state==='review'?'副本已重开并通过比对，仍需工程复核。':job.reason||'请在副本记录中核对本次状态。'}</p>
      <small>只移动这一处。保护其余 {preview.protectedAtoms} 个图元、网络和原件。丝印边界与间隙尚需核对。</small>
      {op.ancillary.map(s=><small key={s}>{s}</small>)}
      <details><summary>原件、坐标与允许误差</summary>
        <p>{job.plan.target} 第 {op.sourceLine} 行 · 图元 {op.id}</p>
        <p>画布原点 (0, 0) · {preview.axes}。原值 ({op.from.x}, {op.from.y}) mil。每 mil 等于 25.4 µm。重开容差 {job.plan.toleranceUM} µm。</p>
        <p>来源 {job.tree.hash}</p><p>提案 {job.digest}</p>
        {job.plan.warnings.map(s=><p key={s}>{s}</p>)}
      </details>
      <div className="dRow">
        <button className="dOutline" onClick={()=>{pick(job.scope.silk.ref.proof);view(null)}}>返回选择</button>
        {job.state==='proposed'&&job.scope.previewOnly&&<button disabled={busy} className="dLink" onClick={()=>run(async()=>{
          await call('revoke',{job:job.id,digest:job.digest,confirm:true});await load(job.id)
        })}>取消这份提案</button>}
      </div>
    </section>:catalog.length?<form onSubmit={move}>
      <label>选一处顶层文字<select value={row} onChange={e=>pick(e.target.value)}>
        <option value="">选择文字</option>
        {catalog.map(({citation:c,x,y})=><option key={c.proof} value={c.proof}>{c.ref} · ({x}, {y}) mil · 第 {c.line} 行</option>)}
      </select></label>
      <small>仅列出可确认、未锁定且独立的水平文字。正数向右、向上，负数向左、向下。</small>
      <div className="dRow">
        <label>左右 X（mm）<input type="number" min="-100" max="100" step="any" required value={x} onChange={e=>Xm(e.target.value)}/></label>
        <label>上下 Y（mm）<input type="number" min="-100" max="100" step="any" required value={y} onChange={e=>Ym(e.target.value)}/></label>
      </div>
      <button type="button" className="dLink" aria-expanded={pair} onClick={()=>two(!pair)}>{pair?'只预览一种':'再比较一种位移'}</button>
      {pair&&<div className="dRow">
        <label>第二种 X（mm）<input type="number" min="-100" max="100" step="any" required value={otherX} onChange={e=>Bx(e.target.value)}/></label>
        <label>第二种 Y（mm）<input type="number" min="-100" max="100" step="any" required value={otherY} onChange={e=>By(e.target.value)}/></label>
      </div>}
      <div className="dRow">
        <button type="submit" className="dPrimary" disabled={!current||busy||!(Number(x)||Number(y))||pair&&!(Number(otherX)||Number(otherY))}>{pair?'在对话中比较':'预览位移'}</button>
        <button type="button" className="dOutline" disabled={!current||busy} onClick={()=>run(async()=>{
          if(await cite(current.citation,thread)){close();focusInput()}
        })}>引用这处文字提问</button>
      </div>
    </form>:!busy&&!error&&<p>当前板卡没有可独立移动的顶层水平文字。未生成副本。</p>}
    {!!history.length&&!job&&<details><summary>本对话的提案记录</summary>
      {history.map(j=><button key={j.id} disabled={busy} className="dLink" onClick={()=>run(()=>load(j.id))}>{j.plan.ops[0].name} · {stamp(j.created)} · {j.state==='revoked'?'已取消':j.scope.previewOnly?'仅预览':'查看记录'}</button>)}
    </details>}
  </dialog>
}
