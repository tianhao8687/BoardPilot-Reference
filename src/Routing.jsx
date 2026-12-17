import React,{useRef,useState}from'react'
import {Download,Upload,Route}from'lucide-react'
import sample from'../fixtures/refactor/routing/qwiic-enclosure.json'
import'./routing.css'

function download(data,name){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}))
 const a=document.createElement('a')
 a.href=url;a.download='BoardPilot-'+name+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),3000)
}
const mm=(n,p=4)=>Number.isFinite(n)?n.toFixed(p):'未测'
function Diagram({group:g,after}){
 const [x,y,u,v]=g.region
 const area=after.zones.find(t=>t.solid===g.solid)
 const rect=area.rect
 const scale=Math.min(255/(u-x),104/(v-y))
 const X=a=>140+(a-(x+u)/2)*scale
 const Y=b=>63-(b-(y+v)/2)*scale
 const points=list=>list.map(([a,b])=>X(a)+','+Y(b)).join(' ')
 const width=Math.max(3,Math.min(scale*.085,5))
 return <svg className="brPath" viewBox="0 0 280 126" role="img" aria-label={g.net+' 改线前后与投影禁布区'}>
   <rect x={X(rect[0])-scale*area.clearance} y={Y(rect[3])-scale*area.clearance} width={(rect[2]-rect[0]+area.clearance*2)*scale} height={(rect[3]-rect[1]+area.clearance*2)*scale} fill="#fee4dd" stroke="#e2a894" strokeDasharray="2 3" rx="3"/>
   <rect x={X(rect[0])} y={Y(rect[3])} width={(rect[2]-rect[0])*scale} height={(rect[3]-rect[1])*scale} fill="#e86149"/>
   <g fill="none" strokeLinejoin="round" strokeLinecap="round">
     <polyline points={points(g.before.pointsMM)} stroke="#956111" strokeWidth="2" strokeDasharray="5 4"/>
     <polyline points={points(after.pointsMM)} stroke="#087e6a" strokeWidth={width}/>
   </g>
   {[after.pointsMM[0],after.pointsMM.at(-1)].map(([a,b],i)=><circle key={i} cx={X(a)} cy={Y(b)} r="4.1" fill="#fff" stroke="#183757" strokeWidth="1.9"/>)}
 </svg>
}
export function RoutingPlan({plan,receipt,approved=false,busy=false,recalc}){
 const [fresh,setFresh]=useState()
 const {route:r}=plan
 const {shell:s}=r
 const z=receipt?.route
 const fills=fresh?.fills||z?.fills
 return <div className="brPlan" role="region" aria-label="两折角局部改线">
    <div className="dRow"><Route size={16}/><b>{z?'重开读回':approved?'执行范围':'几何预览'}</b><span className="dGrow"/><small>仅评审 · mm</small></div>
    {plan.inverseOf&&<div className="dCaution">撤回会恢复原来的投影冲突，禁止作为新版本投产。</div>}
    <small>{r.input.name}　{r.input.datum.anchor.ref} 基准</small>
    <div className="brKey"><span>原路径</span><span>{z?'重开':'提案'}</span><span>禁布投影</span>线宽示意</div>
    {r.groups.map(g=>{
       const measured=z?.comparisons.find(t=>t.net===g.net)?.measured
       const a=measured||g.after
       const from=g.before.zones.find(t=>t.solid===g.solid)
       const t=a.zones.find(t=>t.solid===g.solid)
       return <div className="brNet" key={g.net}>
         <div className="dRow"><b>{g.net}</b>{g.layer===1?'顶层':'底层'}<span className="dGrow"/>{g.axis} {g.shiftUM>0?'+':''}{g.shiftUM} µm</div>
         <Diagram group={g} after={a}/>
         <dl>
            <dt>投影净距</dt><dd className={t.gapMM<t.clearance?'brBad':'brOk'}>{mm(from.gapMM)} → {mm(t.gapMM,6)}</dd>
            <dt>区间线长</dt><dd>{mm(g.before.lengthMM)} → {mm(a.lengthMM)}</dd>
            <dt>异网线 / 孔</dt><dd>{mm(a.nearest.wire?.gapMM)} · {a.nearest.wire?.net}</dd>
            <dt>障碍净距下界</dt><dd>{mm(a.nearest.bound?.gapMM)}</dd>
         </dl>
         <small>要求 ≥ {t.clearance}，异网 ≥ {s.minCopper}　{g.solid}</small>
       </div>
    })}
    <small>裸板与壳体 {mm(s.boardGapMM)}　插入量规与壳体 {mm(s.gaugeGapMM)}。未验证器件包络和实物插拔。</small>
    <details className="waInfo"><summary>固定端点、线段与资料依据</summary>
       <p>{r.input.basis}</p><p>只动 {r.actions.length} 段。{r.unchanged} 段其他走线、{r.vias} 个过孔保持不动。</p>
       {r.actions.map(a=><div key={a.id}>{a.name} · {a.id}<br/>目标 ({mm(a.to.startX*.0254)}, {mm(a.to.startY*.0254)}) → ({mm(a.to.endX*.0254)}, {mm(a.to.endY*.0254)})</div>)}
    </details>
    {z&&<div className="dCaution">其他 {z.unrelated} 段走线和 {z.viaCount} 个过孔未变。重铺可能影响编辑框外的铜形状，请核查回流路径。{receipt.disk?.fills?.length||0} 处派生填充变化。</div>}
    {fills&&<div className="brNet">
       <b>重铺面积变化估算 · mm²</b>
       {fills.report.map(t=><div key={t.id}><strong>L{t.layer} · {t.net}</strong>　{t.known?<span>合计 {mm(t.estimatedMM2,4)}　框外 {mm(t.outsideMM2,4)}</span>:<span className="brBad">待复核 · {t.reason}</span>}</div>)}
       <small>按 {fills.stepUM} µm 步长估算变动面积。需复查原图，细小差异可能未采到。</small>
    </div>}
    {recalc&&<button className="dLink" disabled={busy} onClick={async()=>{setFresh(null);setFresh(await recalc())}}>只读复核原件与副本铺铜</button>}
    <button className="dLink" onClick={()=>download({plan,receipt:receipt||null,fillRecheck:fresh||null,production:false},'局部改线核对')}><Download size={14}/>下载{z?'重开核对记录':'几何提案'}</button>
 </div>
}
export function RouteEditor({offline=false,isSample,busy,submit,catalog}){
 const [input,set]=useState(null),[issue,error]=useState(''),[result,show]=useState(null)
 const serial=useRef(0)
 function pick(value){serial.current++;show(null);error('');set(value)}
 async function load(file){
    if(!file)return
    pick(null)
    const n=serial.current
    try{
      if(!file.size||file.size>160000)throw Error('请选择不超过 160 KB 的 JSON 文件')
      const g=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
      if(g?.schema!=='boardpilot.keepout.1'||!Array.isArray(g.channels)||!g.channels.length)throw Error('缺少包络或局部改线内容，请参照样例')
      if(n===serial.current)pick(g)
    }catch(e){if(n===serial.current)error(e instanceof SyntaxError?'JSON 格式不正确，请检查括号与引号':e.message)}
 }
 async function run(){
    const n=++serial.current
    show(null);error('')
    const out=await submit(input)
    if(n===serial.current&&out?.previewOnly&&out.plan)show(out.plan)
 }
 return <section className="brInput" aria-label={offline?'离线核对走线':'原生改线提案'}>
    <small>{offline?'只读取当前导入的 PCB，不连接专业版、不写工程。':'通过专业版另建副本，须批准所有目标线段及重铺。'}仅支持两端固定、水平或竖直中段、两侧 45° 的连续三段。</small>
    <div className="dActions">
      {isSample&&<button className="dOutline" disabled={busy} onClick={()=>pick(sample)}>载入 Qwiic 约束</button>}
      <label className="brUpload"><Upload size={14}/>导入约束<input type="file" aria-label="导入结构与走线 JSON" accept=".json,application/json" disabled={busy} onChange={e=>{load(e.target.files[0]);e.target.value=''}}/></label>
    </div>
    <div className="dActions">
      <button className="dLink" onClick={()=>download(sample,'结构约束样例')}>下载格式样例</button>
      {catalog&&<button className="dLink" disabled={busy} onClick={async()=>{const v=await catalog();if(v?.catalog)download(v.catalog,'本板坐标与走线')}}>导出本板坐标和 ID</button>}
    </div>
    {issue&&<div className="dCaution" role="alert">{issue}</div>}
    {input&&<>
      <div>{String(input.name||'未命名')} · {input.channels.length} 组</div>
      <button className="dPrimary" disabled={busy} onClick={run}>{offline?'核对投影与净距':'预览整组改线'}</button>
    </>}
    {result&&<RoutingPlan plan={result}/>}
 </section>
}
