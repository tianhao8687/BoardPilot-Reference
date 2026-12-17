import {ArmBuild}from'./ArmBuild'
import{CopyReview}from'./CopyReview'
import React,{useState,useEffect,useMemo} from 'react'
import {ArrowRight,Undo2,LockKeyhole,MoveHorizontal,NotebookPen,Link2,FileDown,Download,Check,FileInput,Upload,ArrowUpRight,ScanLine,FileCheck2,TriangleAlert, X,ShieldCheck, Plus,ClipboardList, Eye, ArrowLeft} from 'lucide-react'
import {useApp,short,stamp,mm} from './shared'
import {Ref,useDesk,fmt,Icon,HeaderRow} from './Studio'
import {inspectMove} from '../core/board.mjs'

export function Delta({rows,head=['对象','当前 X','建议 X'],label='位置差异'}){
  return <table aria-label={label} className="dDelta"><thead><tr>{head.map((c,i)=><th key={i}>{c}</th>)}</tr></thead>
    <tbody>{rows.map((r,k)=><tr key={k}>{r.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table>
}
export function RecordDownload({btn=false}){
  const {p,analysis,download}=useApp()
  return p.native&&<button className={btn?'dSubtle':'dLink'} onClick={()=>download('object',p.native.hash,'BoardPilot-review.zip')}><FileDown size={15}/>{analysis.nativeReady?'下载已重开副本':'下载上次副本'}</button>
}
export function NativeRun(){
  const {p,analysis,available,nativeJob:j,busy,run,go,open}=useApp()
  const [confirm,set]=useState(false)
  const active=['running','cancelling'].includes(j?.state)
  if(!p.g || p.g.readOnly||!p.kit)return <p className="dFine">外部工程保持只读。请在专业版编辑后将新版另存，再导入比较。</p>
  return <div className="dBlock">
    <div className="dRow"><b>嘉立创专业版副本</b><span className="dGrow"/><small>{analysis.nativeReady?'已重开核验':p.native?'上次结果已过期':'待核验'}</small></div>
    {j&&<p role="status" className="dFine">{j.message}</p>}
    {active?<button className="dOutline" disabled={j.state==='cancelling'} onClick={()=>run('stopNative',{id:j.id})}>取消本次发布</button>:
     j?.state==='isolated'?<button className="dOutline" onClick={()=>go('release')}>核对中断记录</button>:
     !available.eda?<button className="dLink" onClick={()=>go('tools')}>未发现客户端，查看接入方法</button>:
     !analysis.nativeReady&&(!confirm?<button className="dOutline" disabled={busy||p.pending?.state==='approved'} onClick={()=>set(true)}>生成并重开练习副本</button>:<>
       <p className="dFine">按已应用的位置生成隔离副本。未批准的提案不会写入。将调用本机专业版，保存后重新打开并核对坐标、孔位和连接。</p>
       <div className="dActions"><button className="dPrimary" onClick={async()=>{if(await run('native',{},'已开始核验独立副本'))set(false)}} disabled={!!busy}>确认生成副本</button><button onClick={()=>set(false)}>取消</button></div>
     </>)}
     {p.native&&<div className="dActions"><RecordDownload/><button className="dLink" onClick={()=>go('release')}>查看生产交付</button></div>}
  </div>
}
function Adjust(){
  const {p,busy,run,open,analysis}=useApp()
  const {adjust,adjustTo,showAdjust,viewTab,small,setSmallPane}=useDesk()
  const g=p.g, port=g.parts.find(v=>v.ref===g.ref), current=port.x
  const [value,V]=useState(String(adjust?.x??(p.pending?.action.kind==='layout'?p.pending.action.requested:g.recommended??current)))
  const [unit,U]=useState('x'), [fixed,K]=useState(false),[follow,A]=useState(true),[why,W]=useState('')
  const x=value.trim()!==''?(unit==='left'?current-Number(value):unit==='right'?current+Number(value):Number(value)):NaN
  const drawing=g.drawings.find(t=>t.x===x)
  const stale=p.seq!==adjust.seq
  let result,reason
  try {
    if(!Number.isFinite(x)||Number(value)<0)throw Error('请输入非负毫米数值')
    result=inspectMove(fixed&&drawing?{...g,hard:null}:g,x)
    if(result.overlaps.length)reason='与 '+result.overlaps.join('、')+' 冲突'
    else if(result.same&&!fixed)reason='位置没有变化'
  }catch(e){reason=e.message}
  if(stale)reason='工程已变化，请按最新位置重算。'
  async function submit(){
    if(reason||!result)return
    const source=drawing?drawing.name+' 开孔图':'人工数值'
    const ok=fixed?await run('takeover',{x,drawing:drawing?.name,acceptDrawing:!!drawing,fixed:true,reason:why||source+' · 人工固定'},'已接管，旧提案已失效'):
      await run('preview',{x,kind:'layout',source,follow},'提案已更新，请在对话中核对')
    if(ok){adjustTo(null);if(small)setSmallPane('conversation')}
  }
  return <section className="dBlock dAdjust">
    <HeaderRow title={g.ref+' 调整位置'} close={()=>adjustTo(null)}/>
    <p>按板正面左边向右量。当前器件原点 X 为 <b>{fmt(current)}</b>。仅支持已标定的横向移动。</p>
    <div className="dActions">{g.drawings.map(t=><button key={t.name} className={drawing?.name===t.name?'dOutline chosen':'dOutline'} onClick={()=>{U('x');V(String(t.x))}}>{t.name} · {t.x} mm</button>)}</div>
    <div className="dRow dPosition">
      <select aria-label="输入方式" value={unit} onChange={e=>{U(e.target.value);V('')}}>
        <option value="x">接口中心 X</option><option value="left">向左移动</option><option value="right">向右移动</option>
      </select>
      <input aria-label="目标毫米数" type="number" step="0.01" min="0" value={value} onChange={e=>V(e.target.value)}/> mm
    </div>
    <label><input type="checkbox" checked={fixed} onChange={e=>K(e.target.checked)}/>人工接管并固定位置，撤销旧批准</label>
    {!fixed&&<label><input type="checkbox" checked={follow} onChange={e=>A(e.target.checked)}/>提出跟随丝印，另行确认</label>}
    {fixed&&<input value={why} maxLength={220} onChange={e=>W(e.target.value)} placeholder="接管理由（选填）" aria-label="接管理由"/>}
    {result&&<Delta head={['对象','原点 X','预计 X']} rows={[[g.ref,fmt(result.from),fmt(result.to)],...((fixed||follow)?[[g.silk.text+' 丝印',fmt(g.silk.x),fmt(result.to+g.silk.delta)]]:[])]}/>}
    {result?.warning&&!reason&&<p className="dFine">{result.warning}</p>}
    {reason&&<div className="dCaution">{reason}{stale&&<button onClick={()=>showAdjust()}>重新读取</button>}</div>}
    <p className="dFine">保留 {g.holes.length} 个安装孔和其他器件。需复核铜线、连接与设计规则。{fixed?'确认后只固定工作台位置，丝印仍待审。':'预览不会写入 EDA 文件。'}</p>
    <div className="dActions"><button className="dPrimary" disabled={!!busy||!!reason} onClick={submit}>{fixed?'确认接管并固定':'提交变更预览'}</button>
      <button onClick={()=>adjustTo(null)}>取消</button></div>
  </section>
}
export function Changes(){
  const {p,analysis,go,open,run,busy,events}=useApp()
  const {source,showAdjust,adjust,viewTab}=useDesk()
  const g=p.g,part=g?.parts.find(c=>c.ref===g.ref), a=p.pending?.action
  const allowed=!!(g && p.kit && !g.readOnly)
  const orig=source?.parts.find(c=>c.ref===g?.ref)
  return <section className="dPanel" aria-label="变更记录">
    <h2>变更与核验</h2>
    <p className="dFine">{p.name} / {p.slot||p.board} · Rev.{p.rev} · {p.variant}</p>
    {adjust&&allowed&&<Adjust key={adjust.t}/>}
    {!adjust&&allowed&&<>
      {part&&<Delta head={['对象','文件 X','工作台 X']} rows={[[<Ref v={g.ref}/>,fmt(orig?.x),fmt(part.x)],[g.silk.text+' 丝印',fmt(source?.silk),fmt(g.silk.x)]]}/>}
      <div className="dActions">{g.fixed?<button className="dOutline" onClick={()=>run('unlock',{},'已解除固定，改动前请重新核对图纸')}>解除固定</button>:
        <button className="dOutline" onClick={()=>showAdjust()}><MoveHorizontal size={15}/>调整位置</button>}
        {!!p.undo?.length&&<button className="dOutline" onClick={()=>run('undo',{},'已撤回上次工作位置')}><Undo2 size={15}/>撤回</button>}
        <button className="dLink" onClick={()=>go('board',{selected:g.ref})}>打开工作台画布</button>
      </div>
    </>}
    {!!a&&<div className="dBlock"><b>{p.pending.state==='approved'?'待应用':'待确认'} · {a.ref}</b>
      <p>{fmt(a.from)} → {fmt(a.to)}，{p.pending.source}。</p>
      <button className="dLink" onClick={()=>go('board',{selected:g.ref})}>在画布核对差异 <ArrowRight size={15}/></button></div>}
    {p.index&&p.g?.readOnly?<CopyReview/>:<NativeRun/>}
    <ArmBuild compact/>
    <div className="dBlock"><b>生产前仍须核对</b>
      <p>DRC · {analysis.review.rule}。{p.g?.fixed?'接口已人工固定。':''}检查走线、机械干涉、供电和样机实测。</p>
      <div className="dActions"><button className="dLink" onClick={()=>go('release')}>检查交付依据</button><button className="dLink" onClick={()=>open('history')}>完整操作记录</button></div>
    </div>
    <div className="dTimeline">{events.slice(0,8).map(t=><div key={t.seq}><small>{stamp(t.time)}</small><span>{t.note}</span></div>)}</div>
  </section>
}
export function Materials(){
  const {p,open,go,labels,download}=useApp()
  const {cite,viewTab,ui}=useDesk()
  return <section className="dPanel" aria-label="项目资料">
    <h2>工程资料</h2><p className="dFine">仅保存你选择的本机资料。换版后请重新核对引用。</p>
    <div className="dActions">
      <button className="dOutline" onClick={()=>open('intake')}><FileInput size={15}/>读取嘉立创工程</button>
      <button className="dOutline" onClick={()=>open('import',{kind:'parts'})}><Upload size={15}/>导入资料</button>
    </div>
    {ui.tool&&<button className="dLink" onClick={()=>go(ui.tool)}>打开待办对应工具 <ArrowRight size={14}/></button>}
    {Object.entries(p.files).map(([k,f])=><div key={k} className="dAsset"><div><b>{f.name}</b><small title={f.hash}>{labels[k]||'原始输入'} · {short(f.hash)}</small></div>
      <Icon label={'引用 '+f.name} icon={Link2} onClick={()=>cite({type:'file',fileHash:f.hash})}/>
      <Icon label={'下载 '+f.name} icon={Download} onClick={()=>download('object',f.hash,f.name)}/>
    </div>)}
    {p.samples.length>0&&<div className="dBlock"><b>样机记录</b>{p.samples.map(s=><div className="dAsset" key={s.id}>
      <button className="dLink" onClick={()=>go('bench',{sample:s.id})}>{s.id} · {s.build}</button>
      <Icon label={'引用样机 '+s.id} icon={Link2} onClick={()=>cite({type:'sample',ref:s.id})}/></div>)}</div>}
    <div className="dActions"><button className="dLink" onClick={()=>go('tools')}>资料与接入 <ArrowRight size={14}/></button>
    <button className="dLink" onClick={()=>go('projects')}>项目与版本</button></div>
  </section>
}
