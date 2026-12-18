import {pinPointer,quotePointer} from '../core/object-key.mjs'
import {activeConfig,resolvePorts} from '../core/pin-config.mjs'
import {PadMarker,renderedPad,centerPad} from './PadMarker'
import {captureView,restoreView,remember} from './viewMemory'
import React,{useEffect,useRef,useState,useLayoutEffect} from 'react'
import {Maximize,Layers,NotebookPen,ArrowUpRight,ScanLine,CornerDownLeft,MoveHorizontal,Undo2,FileWarning,ChevronDown,MousePointer2,RefreshCw} from 'lucide-react'
import { useApp,short } from './shared'
import { useDesk,fmt,Icon,PaneMessage } from './Studio'
function chrome(api,ui){
  api.setChrome({toolbar:ui.notes,left:false,right:ui.layers,status:false,annotations:ui.notes,
    annotationToolbar:ui.notes,annotationPanel:ui.notes,open:false,logo:false})
  api.setAnnotationsVisible(true)
}
export const liveDocument=(p,meta)=>p.g?.doc===meta?.docId && (meta?.kind==='native'?false:true)
export function Drawing({hidden,pinned}){
  const {p,api,go,toast,analysis,desk}=useApp()
  const {ui:persisted,inspection,edit,group,cite,locate,composer,small,setSmallPane,source,setSource,command,showAdjust,focusInput,active,getCurrent,latestUi,versionKey}=useDesk()
  const peek=pinned?null:inspection.entry
  const focus=peek?.value?.focus
  const ui=peek?{...persisted,tab:'pcb',sheet:'',target:focus?.ref||'',notes:false,layers:false}:persisted
  const frame=useRef(),controller=useRef(),frameTicket=useRef(0),sequence=useRef(0),noteQueue=useRef(Promise.resolve()),scene=useRef(Promise.resolve())
  const [ready,R]=useState(0),[epoch,E]=useState(0),[boot,B]=useState(0),[error,F]=useState(''),[busy,L]=useState(true)
  const [spot,S]=useState(null),[snapshot,track]=useState(null),[noteError,NE]=useState(''),[noteStatus,NS]=useState('')
  const [zoom,Z]=useState(0)
  const [mark,showMark]=useState(null)
  const [padState,padStatus]=useState(null)
  const recenter=useRef(false)
  const requested=group.source, visible=active&&!hidden, drawing=source?.key===requested?source:null
  const [warmed,warm]=useState('')
  useEffect(()=>{if(requested&&visible)warm(requested)},[requested,visible])
  const loadFrame=requested&&(visible||warmed===requested)
  const memo=desk.current.boardViews??=new Map()
  const memoryKey=JSON.stringify([p.id,p.board,p.rev,p.variant,group.thread.id,requested,persisted.tab,persisted.sheet,persisted.target])
  const capture=()=>captureView(frame.current,controller.current,p.g?.parts)
  useLayoutEffect(()=>{
    desk.current.finishAnnotations=async()=>{await noteQueue.current;return !noteError&&!controller.current?.conflict}
    inspection.capture.current=capture
    return ()=>{inspection.capture.current=null;delete desk.current.finishAnnotations}
  },[p,inspection.capture,noteError])
  useLayoutEffect(()=>{
    if(!boot||!visible||peek||!spot||busy||error)return
    // Layout effects for the next conversation can run before its drawing opens.
    if(spot.memoryKey!==memoryKey||spot.inspecting)return
    const win=frame.current?.contentWindow
    const save=()=>{
      if(spot.token!==sequence.current)return
      const snap=capture()
      if(snap?.doc===spot.doc.id)remember(memo,memoryKey,snap)
    }
    let ticket
    const later=()=>{cancelAnimationFrame(ticket);ticket=requestAnimationFrame(save);desk.current.rememberView?.()}
    // Capture before the browser hides a frame, when its true dimensions are still available.
    save()
    document.addEventListener('pointerdown',save,true)
    document.addEventListener('keydown',save,true)
    win?.addEventListener('pointerup',later)
    win?.addEventListener('wheel',later,{passive:true})
    win?.addEventListener('keyup',later)
    return ()=>{
      cancelAnimationFrame(ticket)
      document.removeEventListener('pointerdown',save,true)
      document.removeEventListener('keydown',save,true)
      win?.removeEventListener('pointerup',later)
      win?.removeEventListener('wheel',later)
      win?.removeEventListener('keyup',later)
    }
  },[memoryKey,visible,!!peek,boot,busy,spot,error])
  const pcb=ui.tab==='pcb', ref=ui.target || ''
  const [unit,pickUnit]=useState('')
  const units=!pcb&&ref?(p.index||p.viewerBase)?.mapping?.find(t=>t.ref===ref&&!t.issue)?.units||[]:[]
  const visibleUnits=units.filter(t=>'schematic:'+t.sheet===spot?.doc?.id)
  const selectedUnit=visibleUnits.find(t=>t.object===unit)
  useEffect(()=>{pickUnit('')},[p.id,p.seq,ref,ui.tab,ui.sheet,requested])
  const onBoard=drawing?.parts.find(c=>c.ref===ref)
  const workPart=p.g?.parts.find(c=>c.ref===ref)
  const atRisk=drawing?.kind==='native'&&!analysis.nativeReady || (!!drawing && !p.g?.readOnly &&
    drawing.parts.some(v=>{let c=p.g.parts.find(o=>o.ref===v.ref);return c&&Math.abs(c.x-v.x)>.02})) || (!!drawing && !p.g?.readOnly && p.g?.silk && Number.isFinite(drawing.silk) && Math.abs(p.g.silk.x-drawing.silk)>.02)
  const h=useRef()
  h.current={p,group,ui,edit,cite,toast,focusInput,visible,active,api,getCurrent,latestUi}
  useEffect(()=>{
    const ticket=++frameTicket.current
    controller.current=null;B(0);S(null);F('');NE('');NS('');L(true);track(null);setSource(null)
    if (!requested||!ready||!loadFrame)return
    let unsubscribe,unbind
    const current=()=>ticket===frameTicket.current
    async function connect(){
      await noteQueue.current
      const d=await api('drawing',p.id,p.seq,{})
      if(!current())return
      if(d.key!==requested)throw Error('图纸已换版，请刷新任务')
      const v=frame.current?.contentWindow?.easyedaViewer
      if(!v || v.version!=='1.4.0')throw Error('查看器没有就绪，请重新加载')
      const data=Uint8Array.from(atob(d.base64),c=>c.charCodeAt(0))
      delete d.base64
      v.setLang('zh');v.setTheme('light');chrome(v,h.current.ui)
      await v.loadProject([new File([data],'BoardPilot.zip',{type:'application/zip'})],{
        projectId:p.id,revision:p.rev,user:{id:'local-engineer',name:'本机工程师'}})
      if(!current())return
      const docs=v.getContext().documents
      if (!docs.some(x=>x.id==='pcb:'+d.docId))throw Error('板卡文档没有通过身份核对')
      if(d.note?.data)v.importAnnotations(d.note.data)
      const rec={api:v,docs,version:d.note?.version||0,key:d.key,defaults:new Map()}
      controller.current=rec
      track(v.exportAnnotations())
      const key=e=>{
        if(e.isComposing)return
        if(e.key==='Escape'||e.key==='F8'||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){
          e.preventDefault()
          window.dispatchEvent(new KeyboardEvent('keydown',{key:e.key,ctrlKey:e.ctrlKey,metaKey:e.metaKey,bubbles:true}))
        }
      }
      const win=frame.current.contentWindow
      win.addEventListener('keydown',key)
      unbind=()=>win.removeEventListener('keydown',key)
      unsubscribe=v.onChange(ev=>{
        const data=structuredClone(ev.data),cid=h.current.getCurrent()
        const add=ev.reason==='create'?data.annotations.at(-1):null
        track(data);NS('正在保存批注')
        noteQueue.current=noteQueue.current.then(async()=>{
          if(rec.conflict)throw Error('批注有冲突，请先保存本机记录')
          const r=await api('annotations',p.id,p.seq,{key:d.key,data,version:rec.version})
          rec.version=r.version
          if(!current())return
          NS('批注已保存')
          if(add){
            const doc=docs.find(a=>a.id===add.documentId)
            if(!doc)return
            await h.current.cite({source:d.key,type:'annotation',objectId:add.id,docId:doc.id,
              file:doc.title+(doc.group==='pcb'?'.epcb2':'.esch2')},cid)
            if(cid===h.current.getCurrent()) h.current.focusInput(false)
          }
        }).catch(e=>{rec.conflict=true;if(current()){NE(e.message);NS('批注未保存')}})
      })
      setSource({...d,docs});B(ticket)
    }
    connect().catch(e=>{if(current()){F(e.message);L(false)}})
    return ()=>{frameTicket.current++;sequence.current++;unsubscribe?.();unbind?.()}
  },[ready,requested,epoch,!!loadFrame])
  useEffect(()=>{
    if (!boot||!controller.current)return
    chrome(controller.current.api,ui)
  },[ui.notes,ui.layers,boot])
  useEffect(()=>{
    if (!visible||!drawing||!boot||!controller.current||peek&&!peek.value)return
    const {api:v,docs}=controller.current
    const token=++sequence.current
    const current=()=>token===sequence.current
    const maps=((p.index||p.viewerBase)?.mapping||[]).filter(r=>r.ref===ref&&!r.issue)
    const unitPages=[...new Set(units.map(t=>t.sheet))]
    const docId=pcb?'pcb:'+drawing.docId:ui.sheet || (units.length?(unitPages.length===1?'schematic:'+unitPages[0]:''):(maps.length===1?'schematic:'+maps[0].sheet:''))
    const groupDocs=docs.filter(d=>d.group===(pcb?'pcb':'schematic'))
    const doc=docId?groupDocs.find(d=>d.id===docId):groupDocs.length===1?groupDocs[0]:null
    const annotation=peek?null:command?.note
    L(true);F('');S(null)
    const draw=async()=>{
      if(!current())return
      if(!doc)throw Error(groupDocs.length?'此工程有多个图页，请先选择要看的图页。':'没有对应图页，请补齐同版原理图后重新导入。')
      const prev=peek?.prior
      const step=focus?.pad&&prev?.ref===focus.id&&prev.view?.key===drawing.key&&prev.view.doc===doc.id&&
        v.getContext().currentDocument?.id===doc.id?prev.view:null
      if(!step)await v.open(doc.nodeId)
      if(!current())return
      if(v.getContext().currentDocument?.id!==doc.id)throw Error('当前文档已切换，请重新定位')
      const file=doc.title+(pcb?'.epcb2':'.esch2')
      const c=controller.current
      const saved=recenter.current?null:peek?peek.view:inspection.restore.current||memo.get(memoryKey)
      recenter.current=false
      const prior=saved?.key===drawing.key&&saved.doc===doc.id?saved:null
      if(!c.defaults.has(doc.id))c.defaults.set(doc.id,v.listLayers().map(({id,visible})=>({id,visible})))
      if(!prior&&!step){
        const currentLayers=new Map(v.listLayers().map(r=>[r.id,r.visible]))
        for(const layer of c.defaults.get(doc.id)){
          if(currentLayers.has(layer.id)&&currentLayers.get(layer.id)!==layer.visible)v.setLayerVisible(layer.id,layer.visible)
        }
      }
      if(!step)v.clearSelection()
      if(!prior&&!step)v.fit()
      let reason='',match=0
      if(annotation) {
        if(!v.exportAnnotations().annotations.some(a=>a.id===annotation&&a.documentId===doc.id))reason='批注已删除或已换版'
        else await v.focusAnnotation(annotation)
      } else if (ref) {
        const ambiguous=drawing.parts.filter(q=>q.ref===ref).length>1 || (!pcb && maps.length>1 && !ui.sheet)
        if(focus&&(!onBoard||onBoard.id!==focus.id||workPart?.id!==focus.id))reason='图纸与当前器件编号不符，无法定位'
        else if(ambiguous)reason='同名位号不唯一，请先核对文档和图元'
        else{
          match=step?1:await v.selectByDesignators([ref])
          if(!match)reason='这张图上没有 '+ref+'，请核对图页和版本'
          if(pcb && zoom===0&&!peek&&!prior)v.fit()
        }
      }
      if(!current())return
      if(v.getContext().currentDocument?.id!==doc.id)throw Error('定位期间图页发生变化，请重试')
      let selectedRef=ref
      if(prior){
        if(pcb&&prior.ref&&prior.ref!==ref&&!annotation&&drawing.parts.filter(v=>v.ref===prior.ref).length===1){
          const restored=await v.selectByDesignators([prior.ref])
          if(restored){selectedRef=prior.ref;match=restored}
        }
        if(!current())return
        restoreView(frame.current,c,prior)
      }
      const pad=match&&!reason&&pcb&&focus?.pad?renderedPad(frame.current,c,drawing,focus):null
      if(pad){
        if(!step)v.clearSelection()
        centerPad(pad,(step||prior)?.view)
      }else if(step){
        match=await v.selectByDesignators([ref])
        if(!current())return
      }
      const restored=prior&&pcb&&!peek&&frame.current?.contentWindow?.__ev?.shell?.selected
      // Returning to a hand-selected track or pad must not offer to cite the old component.
      const manual=restored&&restored.kind!=='component'&&prior.selection?.id===restored.id?
        ({track:'走线',pad:'焊盘',primitive:'图元'}[restored.kind]||'图元'):null
      if(!peek)inspection.restore.current=null
      S({doc,file,ref:selectedRef,reason,match,annotation,token,memoryKey,inspecting:!!peek,entry:peek?.token,pad,manual})
      L(false)
    }
    scene.current=scene.current.then(draw).catch(e=>{if(current()){F(e.message);L(false)}})
    return ()=>{sequence.current++}
  },[visible,boot,drawing?.key,ui.tab,ui.sheet,ref,group.thread.id,command,zoom,peek?.token,!!peek?.value])
  useEffect(()=>{
    const el=frame.current
    if(!el||!visible)return
    let prevWidth=el.clientWidth,prevHeight=el.clientHeight
    const observer=new ResizeObserver(()=>{
      const w=el.clientWidth,h=el.clientHeight
      if(!w||!h||w===prevWidth&&h===prevHeight)return
      prevWidth=w;prevHeight=h
      const saved=memo.get(memoryKey)
      if(!peek&&controller.current&&saved&&!busy)restoreView(el,controller.current,saved)
    })
    observer.observe(el)
    return ()=>observer.disconnect()
  },[visible,boot,!!peek,memoryKey,busy])
  useLayoutEffect(()=>{
    if(!pinned||!visible||!boot)return
    const shell=frame.current?.contentWindow?.__ev?.shell
    if(typeof shell?.userView==='boolean')shell.userView=true
  },[pinned,visible,boot])
  const entry=inspection.entry
  const pointer=entry?.value?.focus
  useLayoutEffect(()=>{
    if(!visible||!pcb||!pointer?.pad||!spot||busy||error||!controller.current||
        spot.memoryKey!==memoryKey||(!pinned&&spot.entry!==entry.token)){
      showMark(null)
      return
    }
    const pad=pinned?renderedPad(frame.current,controller.current,drawing,pointer):spot.pad
    showMark(pad?{target:pad,token:entry.token}:null)
  },[visible,pcb,pointer,spot,busy,error,memoryKey,pinned,drawing?.key,entry?.token])
  const marker=mark&&mark.token===entry?.token&&pointer?.pad&&visible&&!busy&&pcb?mark.target:null
  const state=marker&&padState?.token===entry?.token?padState.state:null
  const retry=()=>{E(n=>n+1);R(0)}
  function citeFocused() {
    if(!spot||spot.reason||busy||!drawing)return
    const doc=controller.current.api.getContext().currentDocument
    if(doc?.id!==spot.doc.id)return toast('查看器已切换图页，请先按位号重新定位',true)
    const r={source:drawing.key,docId:doc.id,file:spot.file,type:spot.annotation?'annotation':spot.match?'object':'sheet',ref:spot.ref,objectId:spot.annotation||selectedUnit?.object}
    cite(r).then(ok=>{if(ok)focusInput(true)})
  }
  function saveNotes(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}))
    a.download='BoardPilot-批注-'+short(requested)+'.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1200)
  }
  const sheets=drawing?.docs?.filter(a=>a.group==='schematic')||[]
  const shown=spot && !spot.reason && !spot.manual && (spot.match||spot.annotation)
  const refLabel=shown?(spot.annotation?'图上批注':spot.ref):spot?.file
  const selectedPart=shown&&spot.ref!==ref?drawing?.parts.find(v=>v.ref===spot.ref):onBoard
  let addresses=[]
  if(shown&&!peek&&!spot.annotation&&!spot.manual&&spot.ref){
    const branch=activeConfig(p)
    if(branch&&pcb)try{
      addresses=resolvePorts(p,branch).pins.filter(t=>t.ref===spot.ref).map(t=>({label:'第 '+t.pin+' 脚',pointer:pinPointer(p,t)}))
    }catch{/* No unique mapping. Keep the component path. */}
    const rows=p.parts.filter(t=>t.ref===spot.ref)
    if(p.files.parts&&rows.length===1)addresses.push({label:'报价原行',pointer:quotePointer(p,rows[0])})
  }
  const role=({port:'接口',sensor:'传感器',control:'主控',cap:'电容',test:'测试点',key:'按键'})[p.g?.parts.find(v=>v.ref===spot?.ref)?.kind]
  const canAdjust=!p.g?.readOnly && ['K1','H1'].includes(p.kit) && ref===p.g?.ref && spot?.ref===ref && !!spot?.match
  return <section className={'dDrawing'+(hidden?' dOff':'')} aria-label="工程图纸" aria-hidden={hidden}>
    <div className="dFileBar" hidden={!!peek}>
      {!pcb&&sheets.length>1?<select aria-label="选择图页" value={spot?.doc?.id||ui.sheet||''} onChange={e=>{edit({sheet:e.target.value,target:''});Z(0)}}>
        <option disabled value="">选择图页</option>{sheets.map(d=><option key={d.id} value={d.id}>{d.title}.esch2</option>)}
      </select>:<span className="dEllipsis" title={drawing?.pcbHash}>{spot?.file||(pcb?drawing?.pcbName:'原理图')||'工程图纸'} · 只读</span>}
      <span className="dGrow"/>
      <Icon label="适合窗口" icon={Maximize} disabled={!boot} onClick={()=>{controller.current?.api.fit();remember(memo,memoryKey,capture())}}><span>适合</span></Icon>
      <Icon label="图层" icon={Layers} active={ui.layers} disabled={!boot} onClick={()=>edit({layers:!ui.layers})}><span>图层</span></Icon>
      <Icon label="批注" icon={NotebookPen} active={ui.notes} disabled={!boot} onClick={()=>edit({notes:!ui.notes})}><span>批注{snapshot?.annotations?.length?' '+snapshot.annotations.length:''}</span></Icon>
    </div>
    {atRisk&&<div className="dCaution">图中为上次保存的文件。当前工作位置有差异，请看变更。</div>}
    {ui.notes&&<div className="dAdvice">在图内选“添加批注 → 矩形框”，画框后保存。{noteStatus}</div>}
    {noteError&&<div className="dCaution">{noteError} <button onClick={saveNotes}>下载批注</button> <button onClick={retry}>重载原图</button></div>}
    <div className="dFrame">
      {loadFrame&&<iframe title="EasyEDA Viewer 工程查看器" ref={frame} key={requested+':'+epoch} src="/viewer" onLoad={()=>R(x=>x+1)}/>}
      {marker&&<PadMarker key={entry.token} target={marker} focus={pointer} token={entry.token} onState={padStatus}/>}
      {(!requested||error||busy)&&<div className="dOverlay">{!requested?<PaneMessage text={p.g?'此板仅有单独的几何资料，可在工作台画布定位。':'读入工程目录或 ZIP 后，可在这里查看原理图与 PCB。'} action={p.g?'打开工作台画布':'读取嘉立创工程'} click={()=>p.g?go('board'):go('tools')}/>:error?<PaneMessage text={error} action="重新读取" click={retry}/>:<PaneMessage text="正在读取本机工程…" busy/>}</div>}
    </div>
    {visibleUnits.length>0&&shown&&!spot.annotation&&<div className="dAdvice">
      <label>同一器件包含多个单元。图中按位号定位，引用请选择单元。
        <select value={selectedUnit?.object||''} aria-label="原理图单元" onChange={e=>pickUnit(e.target.value)}>
          <option value="">请选择</option>
          {visibleUnits.map(u=><option value={u.object} key={u.object}>{u.unit} · L{u.line} · {u.pins.length} 脚</option>)}
        </select>
      </label>
    </div>}
    {peek&&<div className="dSpot" role="status">
      <div className="dSpotText"><b className={state==='ready'?'bpPadStatus':''}>{busy||!peek.value||spot?.entry!==peek.token?'正在定位…':
        !shown?spot?.reason||'缺少可定位的同版器件':!focus?.reason&&!focus?.pad?'已定位器件 '+spot.ref:
        state==='ready'?'已定位器件 '+spot.ref+' · 第 '+focus.pin+' 脚 · 焊盘 '+focus.pad.id:
        state==='outside'?'目标焊盘在视野外':state==='hidden'?'焊盘图层已隐藏':
        marker&&!state?'正在核对焊盘…':'仅定位到 '+spot.ref+'，焊盘待确认'}</b>
      {focus&&<small>{state==='ready'?'PCB 第 '+focus.pad.linkLine+' 行 → 封装第 '+focus.pad.padLine+' 行':
         focus.reason||(focus.pad?'请核对当前图页、图层和封装':'板端 '+focus.ref+(focus.line?' · PCB 原件第 '+focus.line+' 行':''))}</small>}</div>
      {state==='outside'&&<button type="button" className="dLink" onClick={()=>centerPad(marker)}>回到焊盘</button>}
    </div>}
    {!peek&&!!drawing&&<div className="dSpot">
      <div className="dSpotText"><b>{spot?.manual?'已恢复手选'+spot.manual:spot?.reason||refLabel||'正在定位'}{shown&&role&&!spot.annotation?' · '+role:''}</b>
      <small>{spot?.manual?'可重新定位对话中的器件':spot?.reason?'未引用，请选择其他对象':spot?.annotation?'按文档批注定位':ref&&shown?
        (spot.ref===ref?'对话定位 · ':'保留选区 · ')+(pcb && selectedPart?'X '+fmt(selectedPart.x):spot.file):'只读图纸，可引用整页'}</small></div>
      <div className="dSpotButtons">
        {addresses.map(a=><button key={a.label} type="button" className="dLink" disabled={busy}
          onClick={e=>inspection.inspect(e.currentTarget,[a.pointer])}>{a.label}</button>)}
        {ref&&<Icon label={'重新定位 '+ref} icon={ScanLine} onClick={()=>{recenter.current=true;locate(ref,ui.tab);Z(x=>x+1)}}/>}
        {canAdjust&&!spot?.manual&&<button className="dSubtle" onClick={()=>showAdjust()}><MoveHorizontal size={15}/>调整位置</button>}
        <button className="dSubtle" disabled={!spot||!!spot.reason||!!spot.manual||busy||!!(units.length&&shown&&!spot.annotation&&!selectedUnit)} onClick={citeFocused}><CornerDownLeft size={15}/>引用{shown&&!spot.annotation?' '+spot.ref:spot?.annotation?'批注':'本页'}</button>
      </div>
    </div>}
    <div className="dStatus" hidden={!!peek}><span><i className={boot&&!error?'good':''}/>{boot&&!error?'EasyEDA Viewer':'图纸未就绪'}</span>
    <span title={drawing?.hash}>{drawing?drawing.source+' · '+short(drawing.pcbHash):'等待工程'}</span></div>
  </section>
}
