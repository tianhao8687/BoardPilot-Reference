import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft} from 'lucide-react'
import {useDesk} from './Studio'
import {useApp} from './shared'
import './candidate.css'

const name={codex:'Codex',claude:'Claude Code',local:'手填'}
const mm=n=>Number((n/1000).toFixed(9))
const axis=(n,up,down)=>n?(n>0?up:down)+Math.abs(n)+' mm':''
const label=({dx,dy})=>[axis(dx,'右移 ','左移 '),axis(dy,'上移 ','下移 ')].filter(Boolean).join('，')
const xy=({x,y})=>x+'，'+y
const pos=({x,y})=>xy({x:mm(x),y:mm(y)})
const brief=(error)=>error.message.replace(/^[A-Z_]+ · /,'')
const call=(api,p)=>(op,d)=>api('copy',p.id,p.seq,{op,v:1,requestId:crypto.randomUUID(),...d})

export function CandidateLinks({data}){
 const {inspection,assignments,group}=useDesk()
 const {api,p}=useApp()
 const [error,fail]=useState(''),[pending,wait]=useState(false)
 const lock=useRef(false)
 if(!data)return null
 if(data.unavailable)return <p>原提案暂不可核对，请返回原对话查看。</p>
 const {label:text,anchor,thread,seal}=data
 async function open(e,index){
   if(lock.current||group.thread.id!==thread)return
   const trigger=e.currentTarget
   lock.current=true;wait(true);fail('')
   try{
     const {digest}=data.digest?data:await call(api,p)('silkCompare',{thread,anchor,seal})
     if(!trigger.isConnected)return
     const item={kind:'candidate',target:{thread,anchor,digest},index}
     await inspection.inspect(trigger,[item],0,'open',null,true)
     if(!data.digest)void assignments.refresh()
   }catch(err){fail(brief(err))}
   finally{lock.current=false;wait(false)}
 }
 return <div className="bpCompareLinks">
   <strong>{text} · 比较两种丝印位移</strong>
   <div>{data.choices.map((c,i)=><button type="button" className="ixLink" key={i} aria-disabled={pending}
       onClick={e=>open(e,i)}>{c.provider==='local'?(i?'乙':'甲'):name[c.provider]} · {label(c.move)}</button>)}</div>
   <small>{data.simulated?'模拟建议 · ':''}仅预览，间隙待核实</small>
   {error&&<span role="alert">{error}</span>}
 </div>
}

function Positions({v,index}){
 const a=v.fromUM,b=v.choices.map(c=>c.preview.toUM)
 const x=[a,...b].map(p=>p.x),y=[a,...b].map(p=>p.y)
 const cx=(Math.max(...x)+Math.min(...x))/2,cy=(Math.max(...y)+Math.min(...y))/2
 const scale=Math.min(240/(Math.max(...x)-Math.min(...x)),88/(Math.max(...y)-Math.min(...y)))
 const X=p=>150+(p.x-cx)*scale,Y=p=>68-(p.y-cy)*scale
 const tick=Math.pow(10,Math.floor(Math.log10(80/scale)))
 // The overlay draws only measured anchors. It makes no guess at the font
 // outline, the surrounding components or the board's usable clearance.
 return <svg className="bpAnchors" viewBox="0 0 300 158" role="img" aria-label="同比例的原点和两种目标锚点，正 X 向右，正 Y 向上">
   <path d={'M10 '+Y(a)+'H290M'+X(a)+' 8V130'} stroke="#b6c8c5" strokeDasharray="3 4"/>
   {[1-index,index].map(i=><line key={i} x1={X(a)} y1={Y(a)} x2={X(b[i])} y2={Y(b[i])}
      strokeWidth={i===index?2.5:1} stroke={i===index?'#126454':'#7384aa'} strokeDasharray={i===index?'':'4 3'}/>)}
   <circle cx={X(a)} cy={Y(a)} r={5} stroke="#293e49" strokeWidth={2} fill="white"/>
   {b.map((p,i)=><g key={i} fill={i===index?'#126454':'#536592'}>
     <circle cx={X(p)} cy={Y(p)} r={i===index?5:3.5} stroke="white" strokeWidth={1}/>
     <text x={X(p)} y={Y(p)+(i?18:-10)} textAnchor="middle" fontSize={12} fontWeight={700}>{i?'乙':'甲'}</text>
   </g>)}
   <path d={'M14 142v5h'+(tick*scale)+'v-5'} fill="none" stroke="#4a5e68"/>
   <text x={22+tick*scale} y="149" fontSize="10" fill="#40535a">{mm(tick)} mm</text>
   <text x="286" y="149" textAnchor="end" fontSize="10" fill="#40535a">○ 原位　X →　Y ↑</text>
 </svg>
}

function CopyAction({v,index,send,freeze}){
 const c=v.choices[index], [entry,type]=useState(''),[step,next]=useState(0),[issue,tell]=useState('')
 const [result,show]=useState(null)
 const locked=useRef(false)
 async function proceed(e){
   e.preventDefault()
   if(locked.current)return
   locked.current=true;freeze(true);tell('')
   try{
     if(step===1){
       const src=await send('inspect',{entry,confirm:true,saved:true})
       const pick={job:c.job,digest:c.digest,anchor:v.anchor,comparisonDigest:v.digest}
       const r=await send('preview',{token:src.token,silkPreview:pick})
       show({job:r.proposal,digest:r.digest,hash:src.source.hash})
       next(2)
     }else if(step===2){
       const d={job:result.job,digest:result.digest,confirm:true}
       next(3)
       const {approval}=await send('approve',d)
       await send('execute',{...d,approval})
       tell('已提交一次。请核对副本记录。')
     }else if(step===3){
       const {job}=await send('detail',{job:result.job})
       tell(job.state==='review'&&job.receipt?.reopened?'副本已重开并核对。间隙仍需复核。':
         job.reason||'正在核对原作业，尚未确认结果。')
     }
   }catch(err){tell(step===2?'提交结果待核对，未重发。'+brief(err):brief(err))}
   finally{locked.current=false;freeze(false)}
 }
 if(!step)return <button className="dPrimary" onClick={()=>next(1)}>在副本中应用所选方案</button>
 return <form onSubmit={proceed}>
   {step===1&&<><label>已保存并关闭的工程入口<input required value={entry} onChange={e=>type(e.target.value)}/></label>
     <small>点击核对，仅允许在本机读取完整目录并检查能否另建副本。</small></>}
   {step===2&&<p>只在新副本中把 {v.label} {label(c.move)}。原件摘要 {result.hash}。确认后执行一次。</p>}
   <button className="dPrimary" disabled={locked.current}>{step===1?'核对原件':step===2?'批准这一项并执行一次':'核对原作业'}</button>
   {step<3&&<button type="button" className="dLink" onClick={()=>next(0)}>取消</button>}
   {issue&&<p role="status">{issue}</p>}
 </form>
}

export function Candidate({pointer}){
 const {api,p}=useApp(),{inspection,assignments,group}=useDesk()
 const {target}=pointer
 const [v,set]=useState(null),[error,fail]=useState(''),[index,pick]=useState(pointer.index),[busy,freeze]=useState(false)
 const back=useRef()
 const r=assignments.list.find(t=>t.id===target.anchor)
 const match=r?.comparison?.digest===target.digest||r?.items.some(t=>t.attempts.some(j=>j.comparison?.digest===target.digest))
 const current=group.thread.id===target.thread&&match
 const send=call(api,p)
 useLayoutEffect(()=>{back.current?.focus({preventScroll:true})},[])
 useEffect(()=>{
   let here=true
   set(null);fail('')
   if(current)send('silkComparison',target).then(d=>{
     if(d.anchor!==target.anchor||d.digest!==target.digest||d.thread!==target.thread)throw Error('对照来源已改变。')
     if(here)set(d)
   }).catch(e=>{if(here)fail(brief(e))})
   return ()=>{here=false}
 },[current,target.digest,assignments.owner?.epoch])
 const c=v?.choices[index],preview=c?.preview
 return <section className="bpCandidates" aria-label="两种丝印位移">
  <header className="ixHead"><div className="dRow">
   <button className="ixBack" ref={back} onClick={()=>inspection.back()}><ArrowLeft size={16}/>返回原消息</button>
   <b>{v?.label} · 顶层丝印</b>
  </div></header>
  <div className="bpCandidateBody">
    {error?<p role="alert">{error}</p>:!current||!v?<p role="status">{current?'正在读回原位置…':'请在原账号的同一对话中核对。'}</p>:<>
     <small>{v.simulated?'模拟建议 · ':''}{v.revision} · 第 {v.line} 行 · 仅预览</small>
     {v.problem&&<p role="status">{v.problem}</p>}
     <div className="bpChoiceButtons">{v.choices.map((a,i)=><button type="button" key={a.job} disabled={busy}
       aria-pressed={index===i} onClick={()=>pick(i)}>
       <small>{i?'乙':'甲'} · {name[a.provider]}</small><strong>{label(a.move)}</strong>
       <span>{pos(a.preview.toUM)} mm</span>
     </button>)}</div>
     <Positions v={v} index={index}/>
     <dl>
       <dt>原位 X，Y</dt><dd>{pos(v.fromUM)} mm</dd>
       <dt>目标 X，Y</dt><dd>{pos(preview.toUM)} mm</dd>
       <dt>请求位移</dt><dd>{xy(preview.requestedUM)} µm</dd>
       <dt>实际位移</dt><dd>{xy(preview.actualUM)} µm</dd>
       <dt>取整误差</dt><dd>{xy(preview.errorUM)} µm</dd>
     </dl>
     {c.reason&&<p><strong>{name[c.provider]} 的理由 · 未核实</strong><br/>{c.reason}</p>}
     <p>只移动 {v.label} 的文字锚点。其余 {v.protectedAtoms} 个图元、网络和原件都应保持不变。</p>
     <div className="bpGap"><strong>间隙未核实</strong>
       <p>{v.border?'两个锚点都在矩形板框内。':''}缺少{v.missing.join('、')}，无法判断哪种位移符合间隙要求。</p>
     </div>
     <details><summary>查看原件与核对依据</summary>
       <p>{v.name} · 第 {v.line} 行</p>
       <p>文档 {v.doc} · 图元 {v.object} · {v.layer}</p>
       <p>原值 {xy(v.fromMil)} mil。{v.axes}。每 mil 等于 25.4 µm。重开容差 {v.toleranceUM} µm。</p>
       {v.border&&<p>板框 X {mm(v.border.x1)} 至 {mm(v.border.x2)} mm，Y {mm(v.border.y1)} 至 {mm(v.border.y2)} mm。</p>}
       {[...c.warnings,...c.ancillary].map((s,i)=><p key={i}>{s}</p>)}
       <p>原件摘要 {v.hash}</p><p>方案摘要 {c.digest}</p>
     </details>
     {c.state!=='proposed'?<p>此提案已停用，保留原始坐标供核对。</p>:c.allowed?
       <CopyAction key={c.job} v={v} index={index} send={send} freeze={freeze}/>:
       <small>当前仅开放预览。查看方案不会创建副本或改写原件。</small>}
    </>}
  </div>
 </section>
}
