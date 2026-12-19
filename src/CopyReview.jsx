import {RouteEditor,RoutingPlan}from'./Routing'
import React,{useEffect,useRef,useState}from'react'
import{ArrowRight,ArrowUpRight,Check,CircleCheck,Copy,FileSearch,FolderOpen,History,LoaderCircle,RefreshCw,ShieldCheck,Plus,Trash2}from'lucide-react'
import{useApp,stamp,short}from'./shared'
import{useDesk,Icon}from'./Studio'
import {SheetEditor,CircuitPlan,CircuitDifference,RevisionReview}from'./SheetReview'
const phases={split:'图纸与 PCB 待同步',proposed:'待确认',approved:'已批准，尚未写入',staging:'建立完整副本',applying:'专业版核对并修改',saving:'等待保存落盘',reopening:'重新打开副本',verifying:'逐项对照',review:'已核验 · 仅评审',quarantine:'已隔离',blocked:'已阻止',stale:'来源已改变',revoked:'已撤销',uncertain:'等待对账'}
const working=['staging','applying','saving','reopening','verifying']
const mm=n=>(n/1000).toFixed(3)
const pos=v=>mm(v.x)+'，'+mm(v.y)
const microns=v=>{
 if(!/^[+-]?\d+(?:\.\d{1,3})?$/.test(String(v).trim()))throw Error('请按毫米填写，最多三位小数')
 return Math.round(Number(v)*1000)
}
const blank=()=>({id:'',x:'',y:'',mode:'relative',basis:{axisX:'right',axisY:'up',side:'top',originX:'',originY:'',dx:'',dy:'',targetX:'',targetY:'',source:'',witnessMil:'',witnessUM:''}})
function serialize(row,items){
 const target=items.find(v=>v.id===row.id)
 if(!target)throw Error('请选择器件或文字的精确图元')
 const op={id:target.id,name:target.name,kind:target.kind,mode:row.mode}
 if(row.mode==='mechanical'){
   op.basis={...row.basis}
   for(const k of ['originX','originY','dx','dy','targetX','targetY','witnessUM']){
      if(k==='targetY'&&!row.basis[k])delete op.basis[k]
      else op.basis[k]=microns(row.basis[k])
   }
   op.basis.witnessMil=Number(row.basis.witnessMil)
 }else{
    for(const k of ['x','y'])if(String(row[k]).trim())op[k]=microns(row[k])
 }
 return op
}
function Action({v,i,items,update,drop}){
 const item=items.find(r=>r.id===v.id)
 const set=(k,s)=>update({...v,[k]:s})
 const basis=(k,s)=>set('basis',{...v.basis,[k]:s})
 function field(k,label,base=false){
   return <label key={k}>{label}<input placeholder={k==='y'||k==='targetY'?'保持原值':'必填'} aria-label={label+' '+(i+1)} value={base?v.basis[k]:v[k]} onChange={e=>base?basis(k,e.target.value):set(k,e.target.value)}/></label>
 }
 return <div className="ncAction">
   <div className="dRow"><strong>动作 {i+1}</strong><span className="dGrow"/>{drop&&<Icon label={'移除动作 '+(i+1)} icon={Trash2} onClick={drop}/>}</div>
   <select aria-label={'目标图元 '+(i+1)} value={v.id} onChange={e=>update({...blank(),id:e.target.value})}>
     <option value="">选择具体器件或文字</option>
     {['move_component','move_text'].map(k=><optgroup key={k} label={k==='move_text'?'普通文字':'器件'}>{items.filter(r=>r.kind===k).map(r=><option key={r.id} value={r.id}>
       {r.name} · {short(r.id)} · X {mm(r.at.x)} {r.problem?' · 受保护':''}
     </option>)}</optgroup>)}
   </select>
   {item&&<>
     <small>{item.problem||'可提交预览'}　原生锚点 ({pos(item.at)}) mm　旋转 {item.from.angle}°</small>
     {!item.problem&&<>
       <select value={v.mode} aria-label={'坐标方式 '+(i+1)} onChange={e=>set('mode',e.target.value)}>
         <option value="relative">相对位移 · 右、上为正</option><option value="absolute">原生绝对锚点</option>
         {item.kind==='move_component'&&<option value="mechanical">从机械中心反推锚点</option>}
       </select>
       {v.mode!=='mechanical'?<div className="ncFields">{field('x',v.mode==='relative'?'横向位移 mm':'目标 X mm')}{field('y',v.mode==='relative'?'纵向位移 mm':'目标 Y mm')}</div>:<>
         <small>仅支持已校准顶面。填入机械零点的原生坐标和器件未旋转时的中心偏移。系统按原生角度旋转偏移。</small>
         <div className="ncFields">
           <label>X 轴正向<select value={v.basis.axisX} onChange={e=>basis('axisX',e.target.value)}><option value="right">向右</option><option value="left">向左</option></select></label>
           <label>Y 轴正向<select value={v.basis.axisY} onChange={e=>basis('axisY',e.target.value)}><option value="up">向上</option><option value="down">向下</option></select></label>
           {Object.entries({originX:'零点 X mm',originY:'零点 Y mm',dx:'中心偏移 X mm',dy:'中心偏移 Y mm',targetX:'目标机械 X mm',targetY:'目标机械 Y mm',witnessMil:'校准长度 mil',witnessUM:'实测长度 mm',source:'尺寸资料及页码'}).map(([k,label])=>field(k,label,true))}
         </div>
       </>}
     </>}
   </>}
 </div>
}
function Differences({receipt:r}){
 if(!r)return null
 return <>
   <div className="dRow"><b>重开检查</b><span className="dGrow"/><small>不可直接生产</small></div>
   <CircuitDifference data={r.electrical}/>
   {r.poses?.map(s=><div className="ncPose" key={s.id}><span>{s.name}</span><b>({pos(s.actual)}) mm</b><small>误差 {s.errUM} µm</small></div>)}
   {[[r.drc,'DRC'],[r.rats,'飞线']].map(([d,name])=><div className="ncPose" key={name}><span>{name}</span><b>{d?.known?d.before+' → '+d.after:'未核实'}</b><small>{d?.known?'新增 '+d.added+'，消失 '+d.removed:'禁止判定合格'}</small></div>)}
   {r.issues?.map((e,i)=><div className="dCaution" key={i}>{e}</div>)}
   {r.unknown?.map((e,i)=><div className="dCaution" key={i}>{e}</div>)}
   {r.drc?.newItems?.length>0&&<details className="waInfo"><summary>新增或发生变化的规则问题</summary>
      {r.drc.newItems.map((item,i)=><div key={i}>{item.type} · {item.rule}　{item.position?'('+pos(item.position)+') mm':'位置未知'}</div>)}</details>}
   {r.disk&&<details className="waInfo"><summary>对照图元、BOM 和贴装行</summary>
     {!!r.disk.fills?.length&&<p>经批准重算的铺铜填充变化 {r.disk.fills.length} 处，须复查铜形状。</p>}
     <p>{r.files.unchanged} 份非目标文件　{r.counts.components} 个器件　{r.counts.holes} 个独立孔</p>
     {r.disk.changed.map(s=><div key={s.key}>{s.key}　{s.fields.join('、')}</div>)}
     {r.xy.changed?.map(v=><div key={v.name}>{v.name}　{v.fields.map(t=>t.key+' '+t.before+' → '+t.after).join('，')}</div>)}
   </details>}
 </>
}

function Plan({v,events,busy,apply,pick}){
 const [agree,A]=useState(false),[selected,S]=useState('')
 const g=v.allowed,active=working.includes(v.state)
 const base={job:v.id,digest:v.digest,confirm:true}
 return <div className="ncPlan">
   <div className="dRow"><strong>{v.plan.inverseOf?'反向提案':'成组变更'}　{short(v.digest)}</strong><span className="dGrow"/><small role="status">{active&&<LoaderCircle size={14} className="dSpin"/>}{phases[v.state]}</small></div>
   {v.plan.silk&&v.state==='review'&&<button className="dOutline" disabled={busy} onClick={()=>{if(window.confirm('回到原件并保留当前副本？旧模型会话不会继续。'))apply('silkSource',base)}}>返回原工作版本并保留副本</button>}
   {v.plan.route&&<RoutingPlan plan={v.plan} receipt={v.receipt} approved={active} busy={busy} recalc={v.state==='review'?()=>apply('routeFill',{job:v.id,confirm:true}):null}/>}
   {v.recovery&&<div className="dCaution">此记录已从备份恢复。{v.recoveredFrom&&<>已从联合包 {short(v.recoveredFrom.artifact)} 核对 {v.recoveredFrom.files} 份文件。</>}来源按原始快照核对，仅操作当前工作区副本。若原工程有变化，请重新导入。</div>}
   {v.plan.page&&<CircuitPlan plan={v.plan}/>}
   {v.plan.ops.map(o=><div key={o.id} className="ncPose"><span>{o.name}</span><b>({pos(o.at)}) → ({pos(o.to)})</b><small>mm · {short(o.id)}</small></div>)}
   <small>副本 {short(v.copyId)}　源 {short(v.tree.hash)}　图页 {short(v.plan.doc)}{v.plan.page?null:'　容差 '+v.plan.toleranceUM+' µm'}</small>
   {v.plan.ops.flatMap(t=>t.ancillary.map((s,i)=><small key={t.id+i}>{t.name}　{s}</small>))}
   {v.plan.copper&&<div className="dCaution">{v.plan.copper.scope}　{[...v.plan.copper.regions.map(t=>'L'+t.layer+' · '+t.net),...(v.plan.copper.planes||[]).map(t=>'内电层 L'+t.key+' · '+t.nets.join('/'))].join('，')}</div>}
   <details className="waInfo"><summary>检查计划与禁止变化项</summary><p>{v.plan.protected.join('、')}</p><p>{v.plan.checks.join('、')}</p><p>{v.plan.warnings.join(' ')}</p></details>
   {v.scope.order&&<small>独立执行委托 {short(v.scope.order)}　原始预览 {short(v.scope.preview)}　固件建议保留在原对话</small>}
   {v.textPreviewOnly&&v.state==='proposed'?<div className="dCaution">当前环境只支持丝印预览。未开放副本执行。</div>:v.scope.previewOnly?<><div className="dCaution">本次仅预览，无写入许可。实际执行须另建提案。</div>
     {v.scope.linked&&v.state==='proposed'&&v.plan.ops.length===2&&new Set(v.plan.ops.map(t=>t.kind)).size===2&&<button className="dOutline" disabled={busy} onClick={()=>apply('reissue',base)}>另建委托 · 只改这组位置与丝印</button>}</>:v.state==='proposed'&&<>
      <label className="ncAgree"><input type="checkbox" checked={agree} onChange={e=>A(e.target.checked)}/>{v.plan.route?'已逐段核对端点、净距和保护对象。允许对新副本局部改线及重算所列板层的铺铜，可能影响编辑框外的回流路径。':v.plan.page?'我已确认对象可编辑，核对了属性、端点和附属变化。仅允许在新副本执行所列变更。':'我已核对全部位置和附属变化，只允许对独立副本应用这组动作。'}</label>
      <button className="dOutline" disabled={!agree||busy} onClick={()=>apply('approve',{...base,acceptAncillary:true})}><ShieldCheck size={15}/>批准这组变更</button></>}
   {v.state==='approved'&&<>
     <small>仅可写入新副本一次　有效至 {stamp(g.expires)}　批准号 {short(g.id)}</small>
     <div className="dActions"><button className="dPrimary" disabled={busy||Date.parse(g.expires)<Date.now()} onClick={()=>apply('execute',{...base,approval:g.id})}>生成副本并重开核验</button>
       <button className="dLink" disabled={busy} onClick={()=>apply('revoke',base)}>撤销批准</button></div></>}
   {active&&<button className="dLink" disabled={busy||v.stop} onClick={()=>apply('revoke',base)}>{v.stop?'不再接纳，等当前调用结束':'停止后续动作并隔离'}</button>}
   {v.state==='uncertain'&&<button className="dOutline" disabled={busy} onClick={()=>apply('reconcile',base)}>只读对账，不重复写入</button>}
   {v.reason&&<div className={v.state==='review'?'waGreen':'dCaution'}>{v.reason}</div>}
   <Differences receipt={v.receipt}/>
   {v.copy&&<>
     <div className="ncPath">{v.copy}<Icon icon={Copy} label="复制副本路径" onClick={()=>navigator.clipboard.writeText(v.copy).catch(()=>{})}/></div>
     <small>请在专业版中打开上述工程。继续编辑前先保存并关闭，下一次核对会保留本次手改。</small>
     {v.plan.page&&<div className="dActions">
       {v.state==='split'&&v.plan.mode==='schematic'&&v.plan.edits.length===2&&<button className="dOutline" disabled={busy} onClick={()=>pick(v.id,null,true)}>另建 PCB 同步提案</button>}
       <button className="dLink" disabled={busy} onClick={()=>pick(v.id,(v.plan.mode==='pads'?v.plan.targets:v.plan.updates).map(t=>t.id))}>预览整组撤回</button>
       {v.plan.updates.length===3&&<><button className="dLink" disabled={busy} onClick={()=>pick(v.id,v.plan.updates.filter(t=>t.kind==='wire').map(t=>t.id))}>仅撤回网络</button>
       <button className="dLink" disabled={busy} onClick={()=>pick(v.id,v.plan.updates.filter(t=>t.kind==='value').map(t=>t.id))}>仅撤回属性</button></>}
     </div>}
     <div className="dActions">{['review','split'].includes(v.state)&&<button className="dOutline" disabled={busy} onClick={()=>pick(v.id)}>{v.state==='split'?'继续修订图纸':'继续基于此副本'}</button>}
     {v.plan.route&&!v.plan.inverseOf&&v.state==='review'&&<button className="dLink" disabled={busy} onClick={()=>pick(v.id,v.plan.route.actions.map(t=>t.id))}>预览撤回全部走线</button>}
     {!v.plan.page&&!v.plan.route&&<>
     <select aria-label="只撤销特定动作" value={selected} onChange={e=>S(e.target.value)}><option value="">只撤销一项…</option>{v.plan.ops.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
     <button className="dLink" disabled={busy||!selected} onClick={()=>pick(v.id,selected)}>预览反向提案</button></>}</div>
   </>}
   {events?.length>0&&<details className="waInfo"><summary>执行单与原生会话 · {events.length} 条</summary>
      {events.map(e=><div key={e.seq}>{e.at.slice(11,19)} UTC　{e.kind}　{e.body.method||e.body.sid||e.body.id||e.body.status}</div>)}
   </details>}
 </div>
}

export function CopyReview(){
 const {p,api,load,refreshAgenda}=useApp()
 const {assignments,ui}=useDesk()
 const [routingMode,setRoutingMode]=useState(false)
 const [sheet,setSheet]=useState(false)
 const [entry,E]=useState(''),[allow,A]=useState(false),[view,V]=useState(null),[rows,R]=useState([blank()]),[only,P]=useState(false),[repour,U]=useState(false),[planes,K]=useState(false),[linked,L]=useState('')
 const [history,H]=useState([]),[job,J]=useState(null),[events,T]=useState([]),[busy,B]=useState(''),[fault,F]=useState(''),[drift,D]=useState(false)
 const preferred=/^order\/[\da-f-]{36}$/.test(ui.target||'')?ui.target.slice(6):''
 const intent=/^intent\/[\da-f-]{36}$/.test(ui.target||'')?ui.target.slice(7):''
 const requested=assignments.list.find(t=>t.id===intent)
 const continuing=req=>req?.summary&&!['revoked','blocked','quarantine','stale'].includes(req.summary.state)
 const lockedIntent=!!requested&&(!!requested.successor||!!continuing(requested))
 const bind=(id,source)=>{
    const req=assignments.list.find(t=>t.id===id)
    const actions=req?.plan?.move?.actions
    L(id);R([blank()]);U(false);K(false);P(!!req?.plan?.preview);F('')
    if(!id)return
    if(!req||req.successor||continuing(req)||!actions?.length||actions.some(o=>!source.objects.some(t=>t.id===o.id&&t.kind===o.kind&&t.name===o.name&&t.at.x===o.from&&t.at.y===o.yBefore))){
       F('委托已更新，或图元和锚点与原预览不一致。请回到原始工程重新核对。');return
    }
    R(actions.map(o=>({...blank(),id:o.id,x:mm(o.x),y:mm(o.y)})))
 }
 const priorReview=useRef(null)
 const alive=useRef(false),serial=useRef(0),timer=useRef(),lock=useRef(false)
 const call=(op,d={})=>api('copy',p.id,p.seq,{op,v:1,requestId:crypto.randomUUID(),...d})
 const processing=!!busy
 async function refresh(id){
    const ticket=++serial.current
    try{
      const data=await call('history')
      if(!alive.current||ticket!==serial.current)return
      H(data.jobs);D(!!data.drift)
      const pending=data.jobs.filter(j=>['uncertain','approved','split'].includes(j.state)||j.state==='proposed'&&j.scope.order).map(t=>[t.id,t.state].join('/')).join('|')
      if(priorReview.current!==null&&priorReview.current!==pending)refreshAgenda()
      priorReview.current=pending
      const current=id||data.jobs[0]?.id
      if(!current)return
      const details=await call('detail',{job:current})
      if(!alive.current||ticket!==serial.current)return
      J(details.job);T(details.events)
      clearTimeout(timer.current)
      if(details.job.scope.order&&!working.includes(details.job.state))assignments.refresh()
      if(working.includes(details.job.state))timer.current=setTimeout(()=>refresh(current),950)
    }catch(e){if(alive.current)F(e.message)}
 }
 useEffect(()=>{
   alive.current=true;refresh(preferred)
   return()=>{alive.current=false;serial.current++;clearTimeout(timer.current)}
 },[p.id,p.seq,preferred])
 useEffect(()=>{V(null);L('');A(false);R([blank()]);F('')},[intent])
 async function apply(op,d={}){
   if(lock.current)return
   lock.current=true;B(op);F('')
   try{
      const r=await call(op,d)
      if(!alive.current)return
      if(op==='routeSketch'||op==='routeCatalog'||op==='routeFill')return r
      if(op==='takeover'||op==='acceptRevision'){
         V(null);A(false);await load(p.id)
      }else if(op==='observe'){
         D(true);V(null)
      }else if(op==='inspect'){
         V(r);setRoutingMode(false);U(false);K(false);setSheet(!!r.electricalOnly);L('');P(false)
         const target=r.objects.find(t=>t.name===ui.target&&!t.protected)
         if(intent&&!r.electricalOnly&&!d.previous)bind(intent,r)
         else R([{...blank(),id:target?.id||''}])
      }else{
         if(op==='preview'){V(null);A(false)}
         await refresh(r.proposal||d.job)
         if(r.request||job?.scope.order)await assignments.refresh()
      }
      return r
   }catch(e){
      if(alive.current){F(e.message);await refresh(d.job)}
   }finally{lock.current=false;B('')}
 }
 async function pick(previous,reverse,sync){
    const data=await apply('inspect',{previous,confirm:true,saved:true})
    if(!data||(!reverse&&!sync))return
    await apply('preview',sync?{token:data.token,synchronize:previous}:{token:data.token,inverse:{job:previous,ids:Array.isArray(reverse)?reverse:[reverse]}})
 }
 function preview(){
   try{apply('preview',{token:view.token,ops:rows.map(v=>serialize(v,view.objects)),repour:repour&&rows.some(v=>view.objects.some(t=>t.id===v.id&&t.kind==='move_component'))?(planes?'planes':true):false,previewOnly:only,linked:linked||null})}catch(e){F(e.message)}
 }
 return <div className="ncRoot">
    <div className="dRow"><b>嘉立创工程副本</b><span className="dGrow"/><Icon icon={RefreshCw} label="刷新副本状态" onClick={()=>refresh(job?.id)}/></div>
    <div className="dFine">原件只读。仅向新目录写入，经专业版保存、重开和比对后供工程评审。</div>
    {drift&&<div className="dCaution">现场有未核实的变化。请先保存并导入新版本，原批准已失效。</div>}
    {fault&&<div role="alert" className="dCaution">{fault}</div>}
    {!view&&p.index?.mode==='sheets'&&<RevisionReview key={p.id+p.seq} drift={drift} current={p.observation} busy={processing} apply={apply}/>}
    {!view&&!drift&&p.index?.doc&&p.files.geometry&&<details className="waInfo brOffline"><summary>局部改线 · 离线预览</summary>
      <RouteEditor key={p.id+p.seq} offline isSample={p.exampleSource?.label==='TH-Node-Qwiic'} busy={processing} catalog={()=>apply('routeCatalog')} submit={routing=>apply('routeSketch',{routing})}/>
    </details>}
    {!view&&!drift&&!lockedIntent&&<details open={!!intent||!history.length||undefined} className="waInfo"><summary>从完整工程建立提案</summary>
       <div className="waForm">
        {intent&&<div className="dFine">来自委托 {short(intent)}　{requested?.plan?.source||'正在读取原文'}<br/>核对完整目录后自动带入确切位号、图元和位移。不会自动批准。</div>}
        <label>与此版本匹配的 .eprj3 文件路径<input value={entry} onChange={e=>{E(e.target.value);A(false)}} aria-label="完整工程路径" placeholder="完整绝对路径，含 .eprj3 文件名"/></label>
        <label className="ncAgree"><input type="checkbox" checked={allow} onChange={e=>A(e.target.checked)}/>我已保存并关闭源工程，允许本机读取和复制整个工程目录，不发送给 Agent。</label>
        <button className="dOutline" disabled={!allow||!entry.trim()||processing} onClick={()=>apply('inspect',{entry:entry.trim().replace(/^"|"$/g,''),confirm:true,saved:true})}><FolderOpen size={15}/>核对完整目录</button>
       </div>
    </details>}
    {view&&<div className="waForm">
      <div className="dRow"><b>{view.source.index}</b><span className="dGrow"/><small>专业版 {view.probe.version}</small></div>
      <details className="waInfo"><summary>查看包 {view.viewer} 份　完整工程 {view.source.files.length} 份</summary>
         {view.source.files.map(f=><div key={f.name}>{f.name} · {short(f.hash)} {view.preserved.includes(f.name)?'保留':''}</div>)}</details>
      {view.manual&&<div className="dCaution">检测到人工改动。已使用当前完整目录作新基线，保留未选对象。</div>}
      <label>修改范围<select aria-label="修改范围" disabled={view.electricalOnly} value={routingMode?'route':sheet?'sheet':'pcb'} onChange={e=>{setSheet(e.target.value==='sheet');setRoutingMode(e.target.value==='route');L('')}}>
         <option value="pcb">PCB 位置与文字</option>{view.schematic?.pages.length>0&&<option value="sheet">原理图属性与网络</option>}<option value="route">两折角局部改线</option></select></label>
      {routingMode?<RouteEditor key={view.token} isSample={p.exampleSource?.label==='TH-Node-Qwiic'&&!view.manual} busy={processing} submit={routing=>apply('preview',{token:view.token,routing,previewOnly:only})}/>:sheet?<SheetEditor key={view.token} catalog={view.schematic} busy={processing} submit={schematic=>apply('preview',{token:view.token,schematic,previewOnly:only})}/>:<>
      {rows.map((v,i)=><Action key={i} i={i} items={view.objects} v={v} update={next=>R(rows.map((r,k)=>k===i?next:r))} drop={rows.length>1?()=>R(rows.filter((_,k)=>i!==k)):null}/>)}
      <button className="dLink" disabled={rows.length>=12} onClick={()=>R([...rows,blank()])}><Plus size={15}/>再加一个动作</button>
      {assignments.list.length>0&&<label>关联委托<select aria-label="关联委托" value={linked} onChange={e=>bind(e.target.value,view)}><option value="">新建独立变更</option>{assignments.list.filter(r=>r.plan?.move?.kind==='native-relative'&&!r.nativeOrder&&!r.successor&&!continuing(r)).map(r=><option key={r.id} value={r.id}>{r.plan.source.slice(0,65)}</option>)}</select></label>}
      {rows.some(v=>view.objects.some(t=>t.id===v.id&&t.kind==='move_component'))&&<label className="ncAgree"><input type="checkbox" checked={repour} onChange={e=>U(e.target.checked)}/>另行授权重算外层铺铜填充。保持边界、网络与间距规则不变，重开后复核铜形状和 DRC。</label>}
      {repour&&rows.some(v=>view.objects.some(t=>t.id===v.id&&t.kind==='move_component'))&&<label className="ncAgree"><input type="checkbox" checked={planes} onChange={e=>K(e.target.checked)}/>本次也重算未锁定的内电层填充。批准前请核对层号和网络名。</label>}
      </>}
      <label className="ncAgree"><input type="checkbox" checked={only} disabled={!!assignments.list.find(r=>r.id===linked)?.plan.preview} onChange={e=>P(e.target.checked)}/>仅预览，禁止批准这一版</label>
      <div className="dActions"><button className="dOutline" onClick={()=>V(null)}>取消</button>
       {!sheet&&!routingMode&&<button className="dPrimary" disabled={processing||rows.some(r=>!r.id||view.objects.find(o=>o.id===r.id)?.problem)} onClick={preview}>预览整组差异 <ArrowRight size={14}/></button>}</div>
    </div>}
    {busy&&<div className="dFine" role="status"><LoaderCircle className="dSpin" size={15}/> {busy==='inspect'?'正在核对本机接口和完整目录…':busy==='observe'?'正在副本中重开原理图和 PCB，核对端点…':'正在核对提案…'}</div>}
    {history.length>1&&<select aria-label="历史副本" value={job?.id||''} onChange={e=>refresh(e.target.value)}>{history.map(j=><option key={j.id} value={j.id}>{stamp(j.created)}　{phases[j.state]} · {short(j.id)}</option>)}</select>}
    {job&&<Plan key={job.id} v={job} events={events} busy={processing} apply={apply} pick={pick}/>}
 </div>
}
