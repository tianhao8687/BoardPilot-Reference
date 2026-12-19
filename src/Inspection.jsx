import React,{useLayoutEffect,useEffect,useRef,useState} from 'react'
import {ArrowLeft,ChevronLeft,ChevronRight,FileCode2} from 'lucide-react'
import {useApp} from './shared'
import {useDesk,Icon,fmt} from './Studio'
import './inspection.css'
import {PinAction,PinProgress} from './PinReview'

// Keep a peek out of the saved thread state. Closing it must not change the source selection.
import {LotOriginal} from './Lots'
import {BatchOriginal} from './Batches'
import {AnchorOriginal} from './Anchor'
export function useInspection(group,reader,composer){
  const {p,api,clearSuccess}=useApp()
  const [shown,set]=useState(null)
  const origin=useRef(null),capture=useRef(null),restore=useRef(null),serial=useRef(0)
  const guard=useRef(null)
  const trail=useRef([]),current=useRef(null),pendingFocus=useRef(null)
  const scope=JSON.stringify([p.id,group?.thread.id,p.seq,group?.stamp,group?.source])
  const entry=shown?.scope===scope?shown:null
  function display(value){
    current.current=value
    set(value)
  }
  useLayoutEffect(()=>{
    serial.current++
    guard.current=null
    origin.current=null
    restore.current=null
    pendingFocus.current=null
    trail.current=[]
    display(null)
  },[scope])
  // On a narrow screen the reader is hidden until this commit. A frame
  // callback scheduled from the request can run before React unhides it.
  useLayoutEffect(()=>{
    if(shown||!pendingFocus.current)return
    const restoreFocus=pendingFocus.current
    pendingFocus.current=null
    restoreFocus()
  },[shown,scope])
  function dismiss(focus=true,after,ready=false){
    if(!ready&&guard.current&&focus){
      const start=serial.current
      return guard.current().then(ok=>{if(ok&&start===serial.current)dismiss(focus,after,true)})
    }
    const prior=origin.current
    const token=++serial.current
    origin.current=null
    trail.current=[]
    display(null)
    if(!prior)return
    restore.current=prior.view
    if(focus)pendingFocus.current=()=>{
      if(token!==serial.current||origin.current)return
      if(reader.current)reader.current.scrollTop=prior.scroll
      if(after)return after()
      if(prior.range&&composer.current?.isConnected){
        const box=composer.current
        box.focus({preventScroll:true})
        if(box.value===prior.range.text){
          box.setSelectionRange(prior.range.start,prior.range.end,prior.range.direction)
          box.scrollTop=prior.range.scroll
        }
        return
      }
      if(prior.trigger?.isConnected)prior.trigger.focus({preventScroll:true})
      else reader.current?.focus({preventScroll:true})
    }
  }
  function back(focus=true){
    if(!focus||!trail.current.length)return dismiss(focus)
    if(guard.current){
      const start=serial.current
      return guard.current().then(ok=>{
        if(ok&&start===serial.current){guard.current=null;back(focus)}
      })
    }
    const previous=trail.current.pop()
    // Recheck the old pointer. Never keep returned source lines as a history entry.
    inspect(previous.trigger,previous.items,previous.index,'back',previous.view)
  }
  async function inspect(trigger,items,index=0,mode='open',view=null,editing=false,target=null){
    if(guard.current){
      const start=serial.current
      if(!await guard.current()||start!==serial.current)return
    }
    const token=++serial.current
    const pointer=items[index]
    if(!pointer)return dismiss()
    const last=current.current
    if(!origin.current){
      // The previous confirmation must not cover Back on narrow screens.
      clearSuccess()
      // A pointer peek returns to typing. Activating a link with the
      // keyboard preserves its place in the reading order.
      const box=(editing||trigger===reader.current||pointer.kind==='attached')&&composer.current
      const range=box?{start:box.selectionStart,end:box.selectionEnd,direction:box.selectionDirection,text:box.value,scroll:box.scrollTop}:null
      origin.current={trigger,range,view:capture.current?.(),scroll:reader.current?.scrollTop||0}
    }else if(mode==='open'){
      if(last?.value&&last.trigger!==trigger){
        trail.current.push({trigger:last.trigger,items:last.items,index:last.index,view:capture.current?.()})
        if(trail.current.length>8)trail.current.shift()
      }else if(!last?.value&&!trail.current.length){
        origin.current.trigger=trigger
        origin.current.scroll=reader.current?.scrollTop||0
      }
    }
    const prior=mode==='step'&&last?.value?.focus?.pad?{ref:last.value.focus.id,view:capture.current?.()}:null
    const next={scope,items,index,token,trigger,depth:trail.current.length,view,mode,prior}
    if(['participant','candidate'].includes(pointer.kind)){
      display({...next,value:pointer})
      return
    }
    display(next)
    try{
      if(pointer.kind==='evidence'){
        const d=pointer.target
        const r=await api('work',p.id,p.seq,{v:1,op:'evidenceRecord',thread:group.thread.id,requestId:crypto.randomUUID(),...d})
        if(token!==serial.current)return
        const value=r.value
        if(!value||r.id!==d.digest||r.group!==d.group||r.field!==d.field||value.project!==p.id||
           value.thread!==group.thread.id||value.stamp!==group.stamp||value.citation?.proof!==d.proof)
           throw Error('版本或来源不同，请重新核对。')
        return display({...next,value})
      }
      const attached=pointer.kind==='attached'
      const record=attached||pointer.kind==='review'?await api('work',p.id,p.seq,{
        v:1,op:attached?'dialogRecord':'pinRecord',requestId:crypto.randomUUID(),...pointer.target
      }):null
      if(record&&(['request','item','epoch','attempt','thread'].some(k=>record[k]!==pointer.target[k])||
          record.thread!==group.thread.id||attached&&(record.ref?.proof!==pointer.target.proof||record.index!==pointer.target.index)||record.value?.citation?.proof!==record.ref?.proof))
        throw Error('原任务或复核轮次不符，请核对原记录。')
      const value=record?record.value:await api('inspectReference',p.id,p.seq,{
        ...pointer,thread:group.thread.id,project:p.id,board:p.board,revision:p.rev,variant:p.variant,
        stamp:group.stamp,doc:p.g?.doc??null
      })
      if(token!==serial.current)return
      if(value.project!==p.id||value.thread!==group.thread.id||value.stamp!==group.stamp||value.kind!==(attached?pointer.expectedKind:record?'pins':pointer.kind))
        throw Error('当前工程或对话已变化，请重新核对。')
      if(target&&(target.ref!==value.focus?.ref||target.pin!==value.focus?.pin))
        throw Error('定位结果未能证明是所选的引脚。请查看原理图与固件。')
      display({...next,value,record:attached?null:record})
    }catch(e){
      if(token===serial.current)display({...next,error:e.message.replace(/^[A-Z_]+ · /,'')})
    }
  }
  function record(trigger,target){
    if(target.link){
      const {link,...owner}=target
      return inspect(trigger,[{kind:'attached',target:{...owner,proof:link.proof,index:link.index},expectedKind:link.kind,key:link.label}])
    }
    return inspect(trigger,[{kind:'review',target,key:'复核记录'}])
  }
  function track(result){
    if(!entry||entry.token!==serial.current||result.thread!==group.thread.id)return
    display({...entry,record:result})
  }
  return {entry,inspect,record,guard,track,back,dismiss,isCurrent:token=>token===serial.current,capture,restore,original:()=>origin.current?.view,step:n=>inspect(entry.trigger,entry.items,entry.index+n,'step')}
}

function ownerOf(turn,task){
  const attempt=task?.attempts?.[0]?.id||task?.inherited?.attempt
  return turn?{turn:turn.id}:task?{item:task.id,attempt,epoch:task.epoch,input:task.input}:{}
}

export function EvidenceLink({kind,target,turn,task,stale=false,offer,row,children,label}){
  const {p}=useApp()
  const {inspection,group}=useDesk()
  const names={price:'缺口与报价原行',part:'PCB 器件',net:'PCB 端点',sample:'样机记录',file:'原件'}
  const part=kind==='part'&&p.g?.parts.find(v=>v.ref===target)
  const file=kind==='file'&&p.files[target]
  const hash=kind==='part'?p.files.geometry?.hash:kind==='net'?(p.files.pcb||p.files.geometry)?.hash:
    kind==='price'?offer?.file||p.files.parts?.hash:kind==='sample'?group.stamp:file?.hash
  const text=children||target
  if(stale||turn&&turn.basis!==group.stamp)return <span className="ixOld">{text} · 旧版，需重新核对</span>
  if(kind==='part'&&(!part||!hash))return <span title="缺少这颗器件的板图定位依据">{target}</span>
  if(!hash)return <span className="ixOld">{text} · {kind==='price'?'没有报价依据':kind==='net'?'没有网络端点记录':'对应资料未提供'}</span>
  const pointer={kind,key:target,hash,...ownerOf(turn,task)}
  if(part)pointer.object=part.id
  if(kind==='price')Object.assign(pointer,{lot:offer.lot,part:row.part,record:row.line})
  return <button type="button" className="ixLink" data-kind={kind} aria-label={label}
    data-designator={part?target:undefined} data-destination={part?'pcb':undefined}
    title={'本工程 · '+names[kind]+' · '+(file?.name||target)}
    onClick={e=>inspection.inspect(e.currentTarget,[pointer],0,'open',null,kind==='price'&&e.detail>0)}>{text}</button>
}
export function Citation({turn,value}){
  const {p}=useApp()
  const {follow,group}=useDesk()
  const r=value
  const kind=r.type==='object'&&r.origin==='pcb'?'part':r.type
  const key=kind==='file'?Object.keys(p.files).find(k=>p.files[k].hash===r.fileHash):r.ref
  if(['file','sample','part','net'].includes(kind))return <EvidenceLink kind={kind} target={key} turn={turn}>{r.label}</EvidenceLink>
  if(turn.basis!==group.stamp||r.projectId!==p.id||r.source&&r.source!==group.source)
    return <span className="ixOld">{r.label} · 引用已失效</span>
  return <button type="button" onClick={e=>follow(r,e.currentTarget)}>{r.label}</button>
}

export function PinLink({rows,turn,task,stale,net,children}){
  const {p}=useApp()
  const {inspection,group}=useDesk()
  const conflicts=!net
  const choices=rows.filter(t=>t.line&&!t.reason&&(t.state!=='unknown')&&(!conflicts||t.state==='conflict'||t.mismatch))
    .map(t=>({net:t.net||t.name,line:t.line})).sort((a,b)=>a.line-b.line)
  const index=net?choices.findIndex(t=>t.net===net):0
  const text=children||choices.length+' 处引脚冲突'
  if(!choices.length||index<0)return children?<span>{children}</span>:null
  if(stale||turn&&turn.basis!==group.stamp)return <span className="ixOld">{text} · 旧版，需重新核对</span>
  const owner=ownerOf(turn,task)
  const items=choices.map(row=>({kind:'pins',...row,...owner,conflicts,
    geometry:p.files.geometry?.hash,firmware:p.files.fw?.hash}))
  return <button type="button" className={'ixLink'+(conflicts?' ixRisk':'')}
    title="在右侧对照板端和固件原行" onClick={e=>inspection.inspect(e.currentTarget,items,index,'open',null,e.detail>0)}>{text}</button>
}

function CarrySource({value,token}){
  const {cite,composer,inspection,group,flush,getCurrent,showComposer}=useDesk()
  const [saving,set]=useState(false)
  const {p,api,toast}=useApp()
  const chosen=value.citation
  if(!chosen&&!value.pick)return null
  async function carry(){
    if(saving)return
    set(true)
    try{
      const r=chosen||(await api('inspectReference',p.id,p.seq,{...value.pick,pick:true})).citation
      if(!r||getCurrent()!==r.thread||!inspection.isCurrent(token)||!await cite(r,group.thread.id))return
      await flush()
      if(getCurrent()!==r.thread||!inspection.isCurrent(token))return
      showComposer()
      const box=composer.current
      if(!box)return inspection.dismiss()
      const {selectionStart:a,selectionEnd:b,selectionDirection:dir,scrollTop:y}=box
      inspection.dismiss(true,()=>{
        if(!box.isConnected)return
        box.focus({preventScroll:true})
        box.setSelectionRange(a,b,dir)
        box.scrollTop=y
      })
    }catch(e){toast(e.message,true)}finally{set(false)}
  }
  const r=chosen||{label:value.focus?.pin?value.focus.ref+'.'+value.focus.pin+' · '+value.file+' 第 '+value.line+' 行':value.title+' · 报价第 '+value.line+' 行'}
  return <div className="ixChosen" data-proof={r.proof}>
    <strong>{r.label}</strong>
    <button type="button" disabled={saving} className="dOutline" onClick={carry}>{saving?'正在核对…':value.lookup?'用这个提问':'带回草稿'}</button>
    {r.type==='pin'&&<PinAction selection={r}/>}
  </div>
}
export function InspectionHeader(){
  const {p}=useApp(),{inspection,ui,edit,small,viewTab}=useDesk()
  const {entry:{value,items,index,error,depth,mode,token},back,step,dismiss}=inspection
  const pinned=!small&&ui.pinned&&['pcb','sch'].includes(ui.tab)
  const title=items[index].net||items[index].key
  const home=useRef(null)
  useLayoutEffect(()=>{
    if(mode!=='step'){
      home.current?.focus({preventScroll:true})
      const panel=home.current?.closest('.dEngineering')
      if(panel)panel.scrollTop=0
    }
  },[token])
  return <header className="ixHead">
    <div className="dRow">
      <button type="button" ref={home} className="ixBack" aria-label={depth?'返回上一条依据':'关闭并返回原句'} onClick={()=>back()}><ArrowLeft size={16}/>{depth?'上条依据':'返回'}</button>
      {depth>0&&<button className="ixBack" aria-label="关闭并返回原句" onClick={()=>dismiss()}>回原句</button>}
      <span className="ixBoard" title={p.name}>{p.slot||p.name} · Rev.{p.rev} · {p.variant}</span>
      <span className="dGrow"/>
      {items.length>1&&<div className="ixPager">
        <Icon icon={ChevronLeft} label="上一处" disabled={!index} onClick={()=>step(-1)}/>
        <span aria-live="polite">{index+1} / {items.length}</span>
        <Icon icon={ChevronRight} label="下一处" disabled={index===items.length-1} onClick={()=>step(1)}><span>下一处</span></Icon>
      </div>}
    </div>
    {error?<p role="alert">{error} <button className="dLink" onClick={()=>{dismiss(false);viewTab('files')}}>核对工程资料</button></p>:!value?<p role="status">正在核对 {title} 的当前版本…</p>:
      value.kind!=='pins'?<div className="ixFinding" aria-live="polite"><b>{value.title}</b>
        <span>{{batch:'装配对照依据',lot:'备料依据',anchor:'PCB 快照 · '+value.source?.revision,part:'PCB 器件',net:'PCB 端点 · '+value.ends?.length+' 处',sample:'样机记录',file:'原始资料',original:'原件预览',price:'用量与报价',silk:'顶层丝印'}[value.kind]}</span>
      </div>:<div className="ixFinding" aria-live="polite"><b>{value.net}</b><span>{value.physical?'板端':'网络提示'} <strong>{value.boardPin}</strong></span>
        <span>固件 <strong>{value.firmwarePin}</strong></span>
        {value.archive?<strong>原记录 · 当前目标未知</strong>:<span className={value.state==='conflict'?'ixRisk':''}>{value.state==='conflict'?'引脚冲突':'两侧一致'}</span>}
      </div>}
    {!value?.archive&&(value?.pick||value?.citation?.type==='pin')&&<CarrySource key={token} value={value} token={token}/>}
    {!value?.archive&&value?.citation?.type==='pin'&&<PinProgress selection={value.citation}/>}
    {value?.citation?.type==='quote'&&<CarrySource key={token} value={value} token={token}/>}
    {pinned&&<div className="bpPinned">已固定原视野，图中选区保持不变。<button className="dLink" onClick={()=>edit({pinned:false})}>取消固定并定位</button></div>}
  </header>
}
export function InspectionDetail(){
  const {inspection}=useDesk()
  const {value:r}=inspection.entry
  if(!r)return null
  if(r.kind==='batch')return <BatchOriginal value={r}/>
  if(r.kind==='lot')return <LotOriginal value={r}/>
  if(r.kind==='anchor')return <AnchorOriginal key={r.citation.proof} value={r}/>
  if(r.kind==='silk')return <section className="ixDetail"><b>{r.fact.silk} · 顶层丝印</b><p>{r.file} 第 {r.line} 行</p><p>画布原点 (0, 0)，向右为正 X，向上为正 Y</p><p>原位置 ({r.fact.x}, {r.fact.y}) mil</p></section>
  if(r.kind!=='pins')return <ObjectDetail r={r}/>
  return <section className="ixDetail" aria-label="板端与固件原行">
    {!r.pick&&!r.citation&&<p className="ixNotice">{r.focus?.reason||'仅有网络提示，未确认物理引脚'}。无法引用精确焊盘。</p>}
    <div className="ixEnds"><b>PCB 端点</b>{r.ends.map(t=><span key={t.ref+'.'+t.pin}
      className={r.focus?.ref===t.ref&&r.focus.pin===t.pin?'ixTarget':''}>{t.ref}.{t.pin}</span>)}</div>
    <div className="ixCode">
      <div className="dRow"><FileCode2 size={16}/><b>{r.file}</b>第 {r.line} 行<span className="dGrow"/><small>只读 · 未改固件</small></div>
      <pre aria-label="原始源码" tabIndex={0}>{r.code.map(t=><span key={t.line} data-line={t.line}
        className={t.line===r.line?'ixLine':''}><i>{t.line}</i>{t.text}</span>)}</pre>
    </div>
    <p className="dFine">{r.archive?'仅回看当时目标 '+r.priorTarget+' 的原行。当前版本暂不可比。':r.state==='conflict'?'先核对固件构建目标和封装映射。':'仅确认两侧声明一致。'}此处未验证实物通信。</p>
  </section>
}

function Trial({r}){
  const {p,api,toast}=useApp()
  const {inspection,group,manage,assignments,ownReply,refresh}=useDesk()
  const {origin,proof,unit,quantity}=r.trial
  const [draft,write]=useState(String(quantity)),[result,show]=useState(null),[busy,lock]=useState(false)
  const active=!!inspection.entry&&r.thread===group.thread.id
  useEffect(()=>{
    if(!active||!draft.trim())return
    let live=true
    const timer=setTimeout(()=>api('thread',p.id,p.seq,{thread:r.thread,op:'previewEstimate',origin,proof,quantity:draft})
      .then(data=>{if(live)show({...data,draft})})
      .catch(e=>{if(live)show({draft,error:e.message})}),180)
    return ()=>{live=false;clearTimeout(timer)}
  },[active,r,draft,p.id,p.seq])
  if(!active)return null
  const ready=draft===result?.draft?result:null
  const offer=ready?.offer,row=offer?.rows[0],base=ready?.base
  const label=offer?.quantity+' '+(unit==='块板'?'块':unit)
  async function use(plan){
    if(busy||!offer)return
    lock(true)
    try{
      const args={origin,proof,quantity:draft,token:ready.token,confirm:true}
      const data=plan?await assignments.act('planTrial',args):await manage('adoptEstimate',args)
      if(!data?.addedTurn)return
      if(plan){
        ownReply.current={thread:r.thread,id:data.addedTurn}
        await refresh()
      }
      inspection.dismiss(true)
      toast(data.replay?'已找到同一笔计划，没有重复生成。':plan?'已采用 '+label+'，本机计划尚未执行。':'已采用 '+label+'，工程生产批量未改。')
    }finally{lock(false)}
  }
  return <section className="ixTrial" aria-label="换批量试算">
    <label>换批量试算 <input value={draft} inputMode="numeric" aria-label="试算批量" maxLength={24} disabled={busy}
      onChange={e=>write(e.target.value)}/>{unit}</label>
    <div role="status">
      {ready?.error?<p className="dCaution">{ready.error}</p>:row?<>
        <b>试算 {label} · {offer.ref} {row.gap?'还缺 '+row.gap+' 颗':'账面缺口 0 颗'}</b>
        <p>{offer.lot} 块板 × {offer.use} 颗{row.order!==row.demand?'，含损耗和起订量 '+row.order+' 颗':''} − 库存 {row.stock} 颗</p>
        <p className="ixBasisHint">仅试填。{base?'继续追问仍从 '+base.ref+' 的 '+base.quantity+' '+base.unit+' 起算。':'采用后可从这笔继续追问。'}工程批量不变。</p>
      </>:draft?'正在核算…':'请输入数量'}</div>
    {offer&&<div className="dActions">
      <button type="button" className="dPrimary" disabled={busy} onClick={()=>use(false)}>采用 {label}</button>
      <button type="button" className="dLink" disabled={busy||!!assignments.busy} onClick={()=>use(true)}>按 {label}生成本机计划</button></div>}
  </section>
}
function QuoteBasis({r,trial}){
  const training=/练习|教学|示例|样例/.test(r.source)
  return <>
    {trial&&r.lot!=null&&<div className="ixCurrent"><strong>{r.adopted?'已采用':r.lots?.trialLot&&r.lots.currentLot!==r.lot?'试算':'当前'} {r.lot} 块</strong><span>{training?'教学库存':'报价快照'}</span>
      <div className="ixMath"><b>{r.order===r.demand?r.lot+' × '+r.qty:r.order} − {r.stock} = {r.order-r.stock}</b>
        <strong>{r.gap?'缺 '+r.gap+' 颗':'账面缺口 0 颗'}</strong></div>
    </div>}
    {r.lots?.currentLot&&r.lots.currentLot!==r.lot&&<p>工程批量 {r.lots.currentLot} 块，未修改。</p>}
    {r.lookup&&r.issue&&<p className="ixNotice" role="status">{r.issue}</p>}
    {trial&&!r.lot&&<p className="ixNotice">未设定装配板数。填入总板数可直接试算，不改工程。</p>}
    {trial&&<Trial key={r.trial.origin.id+r.trial.proof} r={r}/>}
    {!trial&&<div className="ixNotice">{training?'教学库存 · 非真实报价':'本地报价快照'}{r.pooled?' · 同料同池，库存只计算一次':''}</div>}
    {r.split&&<p>{r.split.map(v=>v.ref+' 实装 '+v.demand+' 颗').join('，')}</p>}
    {!trial&&<p><b>{r.part}</b>　{r.pack}　{r.nominal}</p>}
    {r.lookup&&r.demand==null?null:!r.demand?<p>当前装配不装此料。</p>:<>
      {r.estimate&&r.estimate.unit!=='块板'&&<p>{r.estimate.quantity} {r.estimate.unit} × {r.estimate.factor} 板 = {r.lot} 块板</p>}
      {!trial&&<p>{r.lot} 块板 × 每板 {r.qty} 颗，实装 {r.demand} 颗。</p>}
      {r.order!==r.demand&&<p>损耗加 {r.extra} 颗，最少 {r.moq} 颗，按 {r.multiple} 的倍数采购。采购量 {r.order} 颗。</p>}
      {r.stock==null||r.issue?<p role="status" className="ixNotice">{r.issue||'库存未知'}，无法确认可供数量。</p>:!trial&&
        <div className="ixMath">
          <b>{r.order===r.demand?r.lot+' × '+r.qty:r.order} − {r.stock} = {r.order-r.stock}</b>
          <strong>{r.gap?'缺 '+r.gap+' 颗':'账面缺口 0 颗'}</strong>
        </div>}
    </>}
    {r.estimate?.prior&&r.gap!=null&&<div className="ixDelta">
      <b>与上次 {r.estimate.prior.quantity} {r.estimate.prior.unit} 相比</b>
      <p>本次缺 {r.gap} 颗，上次缺 {r.estimate.prior.gap} 颗。</p>
      <p>{r.gap} − {r.estimate.prior.gap} = {r.estimate.delta}，{r.estimate.delta===0?'缺口不变':(r.estimate.delta>0?'多缺 ':'少缺 ')+Math.abs(r.estimate.delta)+' 颗'}。</p>
    </div>}
  </>
}
function QuoteDetails({r,trial}){
  return <>
    {trial&&<p><b>{r.part}</b>　{r.pack}　{r.nominal} · 每板 {r.qty} 颗</p>}
    <p>来源　{r.source||'未声明'}。账面库存不能证明可贴数量。</p>
    {r.estimate&&<p>{r.estimate.quoteId&&'报价单 '+r.estimate.quoteId+' · '}{r.estimate.quotedAt?'报价时间 '+r.estimate.quotedAt:'原件未注明报价时间'}{(r.estimate.expiresAt||r.estimate.date)&&' · 有效至 '+(r.estimate.expiresAt||r.estimate.date)}</p>}
  </>
}
export function ObjectDetail({r}){
  const {go}=useApp()
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    if(!r.validUntil||now>=r.validUntil)return
    const timeout=setTimeout(()=>tick(Date.now()),Math.min(60000,Math.max(20,r.validUntil-Date.now()+25)))
    return ()=>clearTimeout(timeout)
  },[r.validUntil,now])
  if(r.validUntil&&Date.now()>=r.validUntil)return <p className="ixDetail" role="alert">报价时间条件已变化，请重新核算。</p>
  const trial=r.kind==='price'&&!!r.trial&&!r.issue&&r.stock!=null&&(r.demand>0||r.lookup&&!r.lot)
  return <section className={'ixDetail ixObject'+(r.focus?'':' ixFull')} aria-label="工程依据" data-object={r.kind}>
    {r.kind==='original'&&<p className="ixNotice">本地报价原件 · 只读，未联网查价。<button className="dLink" onClick={()=>go('parts')}>核对物料与采购</button></p>}
    {r.kind==='price'&&<QuoteBasis r={r} trial={trial}/>}
    {r.kind==='part'&&<p>中心 X {fmt(r.x)}　Y {fmt(r.y)}　{r.side==='top'?'顶层':r.side==='bottom'?'底层':r.side}　{r.locked?'已锁定':''}</p>}
    {r.kind==='net'&&<>
      <div className="ixList">{r.ends.map((v,i)=><div key={i}><b>{v.ref}.{v.pin}</b> {v.line?'PCB 第 '+v.line+' 行':'未记录行号'}</div>)}</div>
      <button className="dLink" onClick={()=>go('signals',{signal:r.title})}>进入网络核对</button>
    </>}
    {r.kind==='sample'&&<>
      <p>实装 {r.ref} · {r.part}　构建 {r.build||'未记录'}</p>
      {!r.records.length&&<p>此板号暂无记录。</p>}
      {r.records.map((v,i)=><div className="ixRecord" key={i}>
        <b>{v.current?'当前装配':'历史或待核实'} · {v.build}</b>
        <p>{v.time}　{v.point}　{v.condition}　{v.result}</p>
        <small>{v.file} · 记录 {v.line}</small>
      </div>)}
      <button className="dLink" onClick={()=>go('bench',{sample:r.title})}>查看完整样机记录</button>
    </>}
    {r.file&&<div className="ixCode">
      <div className="dRow"><FileCode2 size={16}/><b>{r.file}</b>{r.line?'原件第 '+r.line+' 行':''}</div>
      {r.preview&&<pre tabIndex={0} aria-label="报价原件">{r.preview.map(v=><span key={v.line} className={r.selected?'ixLine':undefined} data-line={v.line}><i>{v.line}</i>{v.text}</span>)}</pre>}
      {r.text!=null&&<pre tabIndex={0} aria-label="原件内容"><span className="ixLine" data-line={r.line}><i>{r.line}</i>{r.text}</span></pre>}
      {r.records?.map(v=><div key={v.line}>原件第 {v.line} 行
        <pre tabIndex={0} aria-label="合并依据"><span className="ixLine" data-line={v.line}><i>{v.line}</i>{v.text}</span></pre>
        {v.truncated&&<small>长记录已截断，请核对完整原件。</small>}</div>)}
      {r.truncated&&<small>长记录已截断，请核对完整原件。</small>}
    </div>}
    {r.kind==='price'&&<QuoteDetails r={r} trial={trial}/>}
    {r.notice&&<p>{r.notice}</p>}
    <p className="dFine" title={r.hash}>仅查看本工程 · 内容摘要 {r.hash.slice(0,12)}</p>
  </section>
}
