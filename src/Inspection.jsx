import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,ChevronLeft,ChevronRight,FileCode2} from 'lucide-react'
import {useApp} from './shared'
import {useDesk,Icon} from './Studio'
import './inspection.css'

// Keep a peek out of the saved thread state. Closing it must not change the source selection.
export function useInspection(group,reader){
  const {p,api}=useApp()
  const [shown,set]=useState(null)
  const origin=useRef(null),capture=useRef(null),restore=useRef(null),serial=useRef(0)
  const scope=[p.id,group?.thread.id,p.seq,group?.stamp].join('/')
  const entry=shown?.scope===scope?shown:null
  useLayoutEffect(()=>{
    serial.current++
    origin.current=null
    restore.current=null
    set(null)
  },[scope])
  function back(focus=true){
    const prior=origin.current
    origin.current=null
    serial.current++
    set(null)
    if(!prior)return
    restore.current=prior.view
    if(focus)requestAnimationFrame(()=>{
      if(origin.current||!prior.trigger.isConnected)return
      if(reader.current)reader.current.scrollTop=prior.scroll
      prior.trigger.focus({preventScroll:true})
    })
  }
  async function inspect(trigger,items,index=0){
    const token=++serial.current
    const pointer=items[index]
    if(!origin.current)origin.current={trigger,view:capture.current?.(),scroll:reader.current?.scrollTop||0}
    const next={scope,items,index,token}
    set(next)
    try{
      const value=await api('inspectReference',p.id,p.seq,{
        ...pointer,thread:group.thread.id,project:p.id,board:p.board,revision:p.rev,variant:p.variant,
        stamp:group.stamp,doc:p.g?.doc??null
      })
      if(token!==serial.current)return
      if(value.project!==p.id||value.thread!==group.thread.id||value.stamp!==group.stamp||value.kind!==pointer.kind)
        throw Error('当前工程或对话已变化，请重新核对。')
      set({...next,value})
    }catch(e){
      if(token===serial.current)set({...next,error:e.message.replace(/^[A-Z_]+ · /,'')})
    }
  }
  return {entry,inspect,back,capture,restore,step:n=>inspect(origin.current.trigger,entry.items,entry.index+n)}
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
  const attempt=task?.attempts?.[0]?.id||task?.inherited?.attempt
  const owner=turn?{turn:turn.id}:task?{item:task.id,attempt,epoch:task.epoch,input:task.input}:{}
  const items=choices.map(row=>({kind:'pins',...row,...owner,conflicts,
    geometry:p.files.geometry?.hash,firmware:p.files.fw?.hash}))
  return <button type="button" className={'ixLink'+(conflicts?' ixRisk':'')}
    title="在右侧对照板端和固件原行" onClick={e=>inspection.inspect(e.currentTarget,items,index)}>{text}</button>
}

export function InspectionHeader(){
  const {p}=useApp(),{inspection}=useDesk()
  const {entry:{value,items,index,error},back,step}=inspection
  const home=useRef(null)
  useLayoutEffect(()=>{home.current?.focus({preventScroll:true})},[])
  return <header className="ixHead">
    <div className="dRow">
      <button type="button" ref={home} className="ixBack" aria-label="关闭并返回原句" onClick={()=>back()}><ArrowLeft size={16}/>返回</button>
      <span className="ixBoard" title={p.name}>{p.slot||p.name} · Rev.{p.rev} · {p.variant}</span>
      <span className="dGrow"/>
      {items.length>1&&<div className="ixPager">
        <Icon icon={ChevronLeft} label="上一处" disabled={!index} onClick={()=>step(-1)}/>
        <span aria-live="polite">{index+1} / {items.length}</span>
        <Icon icon={ChevronRight} label="下一处" disabled={index===items.length-1} onClick={()=>step(1)}><span>下一处</span></Icon>
      </div>}
    </div>
    {error?<p role="alert">{error}</p>:!value?<p role="status">正在核对当前版本的原件…</p>:
      <div className="ixFinding" aria-live="polite"><b>{value.net}</b><span>板端 <strong>{value.boardPin}</strong></span>
        <span>固件 <strong>{value.firmwarePin}</strong></span>
        <span className={value.state==='conflict'?'ixRisk':''}>{value.state==='conflict'?'引脚冲突':'两侧一致'}</span>
      </div>}
  </header>
}
export function InspectionDetail(){
  const {inspection}=useDesk()
  const {value:r}=inspection.entry
  if(!r)return null
  return <section className="ixDetail" aria-label="板端与固件原行">
    <div className="ixEnds"><b>PCB 端点</b>{r.ends.map(t=><span key={t.ref+'.'+t.pin}
      className={r.focus?.ref===t.ref&&r.focus.pin===t.pin?'ixTarget':''}>{t.ref}.{t.pin}</span>)}</div>
    <div className="ixCode">
      <div className="dRow"><FileCode2 size={16}/><b>{r.file}</b>第 {r.line} 行<span className="dGrow"/><small>只读 · 未改固件</small></div>
      <pre aria-label="原始源码" tabIndex={0}>{r.code.map(t=><span key={t.line} data-line={t.line}
        className={t.line===r.line?'ixLine':''}><i>{t.line}</i>{t.text}</span>)}</pre>
    </div>
    <p className="dFine">{r.state==='conflict'?'先核对固件构建目标和封装映射。':'仅确认两侧声明一致。'}此处未验证实物通信。</p>
  </section>
}
