import {useContinuation} from './useContinuation'
import './feel.css'
import {useInspection,InspectionHeader,InspectionDetail} from './Inspection'
import {useAssignments,Providers,PlanDialog,WorkQueue}from'./Assignments'
import React,{useEffect,useState,useRef,useLayoutEffect} from 'react'
import {PanelLeft, PanelRight, FolderOpen, FolderClosed, FolderPlus, Search, SquarePen, ChevronDown, ChevronRight,
 Archive, ArchiveRestore, FolderKanban, Pin, PinOff, MoreHorizontal, LayoutGrid, SlidersHorizontal, PanelRightClose,
 ArrowUpRight,Inbox,X,ArrowLeft,Files,Copy,CircuitBoard,Workflow,FileDiff, Maximize2, Minimize2,Plus,ScanLine,
 BookOpen, Settings2, RefreshCw, Check, ArrowRight, History, ListFilter, ChevronsUpDown, PanelsTopLeft, Unplug, FileInput
} from 'lucide-react'
import {useApp, short,stamp,Notice} from './shared'
import {Studio,useDesk,Icon,PaneMessage,HeaderRow} from './Studio'
import {useThreads} from './useThreads'
import {Drawing} from './Drawing'
import {Conversation,Composer} from './Conversation'
import {Changes,Materials} from './StudioTools'
import {Connections} from './Connections'
const tabs=[['pcb','PCB',CircuitBoard],['sch','原理图',Workflow],['changes','变更',FileDiff],['files','资料',Files]]
const relative=(at)=>{
  const dt=Math.max(0,(Date.now()-Date.parse(at))/60000)
  return dt<1?'刚刚':dt<60?Math.floor(dt)+' 分':dt<1440?Math.floor(dt/60)+' 小时':stamp(at).slice(0,5)
}
function LeftSide(){
  const {p,visibleProjects:projects,agenda,go,open,available}=useApp()
  const {group,closeLeft,choose,newThread,pop,manage,threadDialog,small,copyright}=useDesk()
  const [fold,F]=useState({}),[filter,G]=useState('all'),[menu,M]=useState('')
  const current=group.thread
  const rows=group.all.filter(t=>filter==='archive'?t.archived:!t.archived)
  useEffect(()=>{M('');G('all'); F(v=>({...v,[p.id]:false}))},[current.id,p.id])
  return <aside className="dSidebar" aria-label="项目与对话">
    <div className="dBrand"><img src="/logo.svg" alt="" width="24" height="24"/><b>BoardPilot</b><span className="dGrow"/><Icon label="收起项目栏" icon={PanelLeft} onClick={closeLeft}/></div>
    <div className="dLeftActions">
      <button onClick={newThread}><SquarePen size={17}/>新对话</button>
      <button onClick={()=>pop('search')}><Search size={17}/>搜索项目与对话<small>Ctrl K</small></button>
      <button aria-label="待处理" onClick={()=>pop('queue')}><Inbox size={17}/>待处理
        {agenda.total>0&&<span className="bpDot" title="有工程事项"/>}<small>F8</small></button>
    </div>
    <div className="dSideLabel"><span>{filter==='all'?'项目':'已归档'}</span>
      <span className="dGrow"/><Icon label={filter==='all'?'已归档对话':'返回活跃对话'} active={filter==='archive'} icon={Archive} onClick={()=>G(filter==='all'?'archive':'all')}/>
      <Icon label="新建项目" icon={FolderPlus} onClick={()=>open('project')}/>
    </div>
    <div className="dProjects">
      {projects.map(proj=>{
        const list=rows.filter(t=>t.project===proj.id && (!t.archived ||proj.id===p.id)).sort((a,b)=>b.pinned-a.pinned||(a.kind==='general'||b.kind==='general'?b.updated.localeCompare(a.updated):0))
        const own=p.id===proj.id, collapsed=fold[proj.id]??!own
        if(filter==='archive'&&!list.length)return null
        const twin=projects.some(q=>q.id!==proj.id && q.name===proj.name)
        return <section key={proj.id} data-project={proj.id}>
          <button title={[proj.name,proj.slot||proj.board,proj.rev,proj.variant,short(proj.id)].join(' · ')}
            className={'dProject'+(own?' own':'')} aria-expanded={!collapsed}
            onClick={()=>{if(!own&&!list.length) choose(proj.id);else F({...fold,[proj.id]:!collapsed})}}>
            {collapsed?<FolderClosed size={16}/>:<FolderOpen size={16}/>}
            <span>{proj.name}{twin&&<small>{proj.slot||proj.board} · Rev.{proj.rev} · {proj.variant} · {short(proj.id)}</small>}</span>
            {collapsed?<ChevronRight size={14}/>:<ChevronDown size={14}/>}
          </button>
          {!collapsed&&list.map(t=>{
            const on=t.id===current.id
            const proposal=own&&group.owner===t.id&&p.pending
            return <div key={t.id} data-thread={t.id} className={'dThread'+(on?' dCurrent':'')}>
              <button className="dTitle" onClick={()=>t.archived&&own?manage('archive',{thread:t.id}):choose(proj.id,t.id)} aria-current={on?'page':undefined} title={t.title}>
                {t.pinned?<Pin size={12}/>:<i className={on || t.unread?'readHere':''}/>}
                <span>{t.title}</span>
                <small className={proposal?'dWait':''}>{t.archived?'恢复':t.running?'运行中':t.failed?'未完成':!on&&t.unread?'新结果':proposal?(proposal.state==='approved'?'待应用':'待确认'):relative(t.updated)}</small>
              </button>
              {own&&<button aria-label={'管理 '+t.title} className="dMore" onClick={()=>M(menu===t.id?'':t.id)}><MoreHorizontal size={15}/></button>}
              {menu===t.id&&<div className="dThreadMenu" role="menu">
                <button onClick={()=>{M('');manage('pin',{thread:t.id})}}>{t.pinned?<PinOff size={15}/>:<Pin size={15}/>}{t.pinned?'取消固定':'固定对话'}</button>
                <button onClick={()=>{M('');threadDialog(t)}}><SquarePen size={15}/>重命名</button>
                <button onClick={()=>{M('');manage('archive',{thread:t.id})}}><Archive size={15}/>{t.archived?'恢复':'归档'}</button>
                <button onClick={()=>M('')}>关闭</button>
              </div>}
            </div>
          })}
        </section>
      })}
      {filter==='archive'&&!rows.some(t=>t.project===p.id)&&<p className="dFine">当前工程没有已归档的对话。</p>}
    </div>
    <div className="dSideBottom">
      <button onClick={()=>pop('tools')}><LayoutGrid size={16}/>工程工具</button>
      <button onClick={()=>pop('settings')}><SlidersHorizontal size={16}/>连接与资料</button>
      <button className="dLocal" aria-label="本地工作区" onClick={()=>open('history')}><i className="good"/>本地工作区 <span className="dGrow"/><small>v{process.env.BOARDPILOT_VERSION}</small></button>
    </div>
  </aside>
}

function Finder({kind,selected}){
  const {p,visibleProjects:projects,links,go,available,open,planners,load,nav,agenda}=useApp()
  const {pop,group,choose,locate,viewTab,manage,cite,newThread,showConnect}=useDesk()
  const [q,Q]=useState(kind==='rename'?selected.title:'')
  const ref=useRef(), keyword=q.trim().toLocaleLowerCase()
  const title=({search:'搜索项目与对话',tools:'工程工具',rename:'重命名对话',settings:'连接与资料',add:'引用工程资料'})[kind]
  const match=(...ss)=>ss.filter(Boolean).join(' ').toLowerCase().includes(keyword)
  function close(){pop('')}
  const goTo=(n)=>{close();go(n)}
  const rows=[]
  function add(k,I,name,hint,click,search=''){if(match(name,hint,search)) rows.push(<button key={k} onClick={()=>{close();click()}}><I size={16}/><span>{name}</span><small>{hint}</small></button>)}
  if(kind==='search'){
    for (const proj of projects){
      const label=proj.name+' · '+(proj.slot||proj.board)+' · '+proj.rev
      add(proj.id,FolderOpen,label,short(proj.id),()=>choose(proj.id))
      for(const t of group.all.filter(t=>t.project===proj.id&&!t.archived)) add(t.id,SquarePen,t.title,proj.name,()=>choose(proj.id,t.id),label)
    }
    for(const t of p.tasks.slice(0,25))add(t.id,Workflow,t.goal,'任务 · '+t.worker,()=>open('task',{id:t.id}),t.role)
  }
  if(['search','tools'].includes(kind)){
    if(kind==='search'){
      add('queue',Inbox,'待处理','F8',()=>pop('queue'),'项目委托 进行中 待我确认')
      add('settings',SlidersHorizontal,'连接与资料','设置',()=>pop('settings'),'模型与连接 接入')
    }
    for (const [k,n,I]of links)add(k,I,n,({decisions:'跨项目审批',tasks:'批量任务',tools:'文件与接入'})[k]||'完整视图',()=>goTo(k),k)
    add('new',FolderPlus,'新建项目','空白或练习板',()=>open('project'))
    add('read',FileInput,'读取嘉立创工程','目录或 ZIP',()=>open('intake'))
    add('work',Workflow,'新建任务','手动派发',()=>open('dispatch'))
    add('harness',PanelsTopLeft,'线束与装配','跨板',()=>open('harness'))
    add('history',History,'操作记录','本机日志',()=>open('history'))
    add('refresh',RefreshCw,'重新读取当前工程','刷新',()=>load(p.id))
  }
  if(['add','search'].includes(kind)){
    for(const c of p.g?.parts||[]){
      if(!match(c.ref,c.kind,'PCB 原理图'))continue
      add('ref-'+c.id,ScanLine,c.ref,'定位至 PCB',()=>locate(c.ref,'pcb'),c.kind)
      if(kind==='search' && keyword)add('refsch-'+c.id,Workflow,c.ref,'定位至原理图',()=>locate(c.ref,'sch'),c.kind)
    }
    for(const s of new Set(p.pcb.map(n=>n.name).filter(Boolean)))add('net-'+s,Workflow,s,kind==='add'?'引用网络':'查看信号',()=>kind==='add'?cite({type:'net',ref:s}):go('signals',{signal:s}))
    for(const [k,f]of Object.entries(p.files))add('file-'+k,Files,f.name,kind==='add'?'引用原件':'查看资料',()=>kind==='add'?cite({type:'file',fileHash:f.hash}):viewTab('files'))
    for(const s of p.samples)add('sample-'+s.id,BookOpen,s.id,kind==='add'?'引用样机':'查看样机',()=>kind==='add'?cite({type:'sample',ref:s.id}):go('bench',{sample:s.id}))
  }
  useEffect(()=>{
    const el=ref.current; el.showModal();el.querySelector('input')?.focus()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} className="deskDialog" aria-label={title} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><HeaderRow title={title} close={close}/>
      {kind==='settings'?<div className="dConfig">
        <p>本机核对可以直接用。外部 Agent 只接收本次授权的资料。改板须另行批准。</p>
        <div className="bpResources">
          <button className="dOutline" onClick={()=>{close();viewTab('files')}}>查看工程资料</button>
          <button className="dOutline" onClick={()=>{close();open('import',{kind:'parts'})}}>导入资料</button>
          <button className="dOutline" onClick={()=>goTo('tools')}>资料与接入</button>
        </div>
        {planners.map(m=><div key={m.id}><b>{m.name}</b><span>{m.installed?'发现文件，调用时复核':'未安装'}</span></div>)}
        <Providers/><ProbeDesktop available={available}/>
        <div><b>EasyEDA Viewer</b><span>0.7.17 · 只读查看与批注</span></div>
        <button className="dSubtle" onClick={()=>{close();showConnect()}}>查看专业版会话</button>
        <button className="dSubtle" onClick={()=>goTo('tasks')}>检查本地工具</button>

      </div>:<>
        <form className="dQuery" onSubmit={e=>{e.preventDefault();if(kind==='rename'&&q.trim()){manage('rename',{thread:selected.id,title:q.trim()});close()}else if(kind!=='rename')ref.current.querySelector('.dMatches button')?.click()}}>
          {kind!=='rename'&&<Search size={18}/>}<input value={q} maxLength={kind==='rename'?64:100} onChange={e=>Q(e.target.value)}
            aria-label={kind==='rename'?'对话名称':'搜索内容'} placeholder={kind==='tools'?'查找工程工具…':kind==='rename'?'对话名称':'输入项目、位号、网络或文件名…'}/>
          {kind==='rename'&&<button className="dPrimary" disabled={!q.trim()}>保存名称</button>}
        </form>
        {kind!=='rename'&&<div className="dMatches">{rows.slice(0,100)}{!rows.length&&<div className="dFine">没有匹配项，试试缩短关键词。</div>}</div>}
      </>}
    </div>
  </dialog>
}

function ProbeDesktop({available}){
  const {api,p}=useApp()
  const [last,setLast]=useState(null),[testing,setTesting]=useState(false)
  const status={incompatible:'版本或签名不符',missing:'未发现客户端',disconnected:'未连接编辑器',readonly:'只读',ready:'可准备独立副本'}
  async function probe(){
    setTesting(true)
    try{setLast(await api('copy',p.id,p.seq,{v:1,op:'probe'}))}
    catch{setLast({status:'disconnected',message:'暂时无法连接客户端'})}
    finally{setTesting(false)}
  }
  return <>
    <div><b>嘉立创专业版</b><span>{last?status[last.status]:(available.eda?'发现程序文件 · 待核验':'未检测到客户端')}</span></div>
    {last&&<p role="status">
      {last.version&&<>版本 {last.version}　</>}{last.docs?.length>0&&<>接口通过 {last.docs.filter(x=>x.ok).length}/{last.docs.length}<br/></>}
      {last.message}{last.windowAccess==='readonly'&&<> 当前窗口只读。</>}{last.canPrepareCopy&&<> 修改须逐次批准，原件保持只读。</>}
    </p>}
    <button className="dSubtle" disabled={testing} onClick={probe}>{testing?'正在检查版本和接口…':'检测专业版接口'}</button>
  </>
}
export function Workbench({fatal}) {
  const app=useApp(),{p,desk,tools,dialog,toast,go,open,swap,run,load,agenda}=app
  const store=useThreads(!tools)
  const assignments=useAssignments(store, !tools)
  const {group,ui,edit,flush,cite,manage,change}=store
  const dimensions=()=>({small:window.innerWidth<=830,compact:window.innerWidth<=1100})
  const [size,setSize]=useState(dimensions), {small,compact}=size
  const [smallPane,setSmallPane]=useState('conversation'),[left,setLeft]=useState(true),[drawer,D]=useState(false)
  const [overlay,pop]=useState(''),[selected,T]=useState(null),[enlarged,big]=useState(false),[connect,link]=useState(false)
  const [adjust,adjustTo]=useState(null),[command,select]=useState({}),[source,setSource]=useState(null)
  const [sideWidth,width]=useState(228), [dragged,drag]=useState('')
  const composer=useRef(), columns=useRef(),reader=useRef(), current=useRef()
  const showLeft=compact?drawer:left
  const [parallel,setParallel]=useState(false)
  const inspection=useInspection(group,reader)
  useContinuation(app,store,inspection,reader,composer)
  useEffect(()=>{
    if(group&&desk.current.firstThread===group.thread.id){
      delete desk.current.firstThread
      focusInput()
    }
  },[group?.thread.id])
  const peek=inspection.entry
  const keepDrawing=!!peek&&ui?.pinned&&!small&&['pcb','sch'].includes(ui.tab)
  const showRight=!!peek||!parallel&&(!small?ui?.right||enlarged:smallPane==='drawing')
  function beside(value){
    setParallel(value);link(false);big(false);D(false)
    if(small)setSmallPane(value?'conversation':'drawing')
    if(!value)edit({right:true})
  }
  const showReading=small?!peek&&smallPane!=='drawing':!enlarged
  function closeLeft(){if(compact)D(false);else setLeft(false)}
  function hidePopup(){if(peek)inspection.back(false);pop('');D(false);link(false);big(false)}
  function focusInput(force=true){
    if(force&&small)setSmallPane('conversation')
    if(force)big(false)
    if(force||!small)requestAnimationFrame(()=>composer.current?.focus({preventScroll:true}))
  }
  function showConnect(){hidePopup();link(true)}
  function threadDialog(t){T(t);pop('rename')}
  async function choose(project,tid) {
    hidePopup()
    setSmallPane('conversation');adjustTo(null)
    if(project!==p.id){
      await flush()
      if(tid)desk.current.next={project,tid}
      await swap(project)
    }else if(tid) await change(tid)
  }
  async function newThread() {
    hidePopup();setSmallPane('conversation');adjustTo(null)
    if(await manage('new'))focusInput()
  }
  const expose=()=>{if(peek)inspection.back(false);D(false);link(false);setParallel(false);if(small)setSmallPane('drawing')}
  function viewTab(tab){
    expose()
    edit({tab,right:true,tool:'',target:ui.target})
    select({})
    if(tab!=='changes')adjustTo(null)
  }
  function locate(ref,tab='pcb',details={}){
    expose()
    edit({tab,right:true,sheet:details.sheet||'',target:ref||'',tool:''})
    select({note:details.note})
    adjustTo(null)
  }
  function showAdjust(value) {
    viewTab('changes');adjustTo({x:value,seq:p.seq,t:Date.now()})
  }
  function follow(r){
    if(!r || !group)return
    if(r.source&&r.source!==group.source)return toast('此引用属于旧图纸，请在资料中重新核对。',true)
    if(r.type==='file')viewTab('files')
    else if(r.type==='net')go('signals',{signal:r.ref})
    else if(r.type==='sample')go('bench',{sample:r.ref})
    else locate(r.ref,r.origin==='sch'?'sch':'pcb',{sheet:r.origin==='sch'?r.docId:'',note:r.type==='annotation'?r.objectId:null})
  }
  const toggle=()=>{
    if(peek)return inspection.back()
    if(parallel){beside(false);return}
    if(small){setSmallPane(showRight?'conversation':'drawing');if(showRight)link(false);return}
    if(enlarged)big(false)
    else {link(false);edit({right:!showRight})}
  }
  const escape=()=>{
    if(overlay)pop('')
    else if(drawer)D(false)
    else if(connect)link(false)
    else if(peek)inspection.back()
    else if(ui?.notes)edit({notes:false})
    else if(ui?.layers)edit({layers:false})
    else if(enlarged)big(false)
    else if(adjust)adjustTo(null)
    else if(small && showRight)setSmallPane('conversation')
  }
  useLayoutEffect(()=>{
    desk.current.anchor=assignments.target
    desk.current.showPanel=k=>{delete desk.current.nextPanel;pop(k)}
    desk.current.openQueue=()=>pop('queue')
    desk.current.showCopy=expose
    desk.current.search=()=>pop('search');desk.current.escape=escape;desk.current.changes=ui?()=>viewTab('changes'):null
  })
  useEffect(()=>{
    const resize=()=>setSize(dimensions())
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])
  useEffect(()=>{if(!compact)D(false);if(small)big(false)},[small,compact])
  useEffect(()=>{if(tools){pop('');D(false);link(false);big(false)}},[tools])
  useEffect(()=>{
    if(!group)return
    if(!tools&&desk.current.nextPanel)desk.current.showPanel?.(desk.current.nextPanel)
    const next=desk.current.next
    if(next?.project===p.id && next.tid!==group.thread.id){
      delete desk.current.next;change(next.tid)
    }
    if(current.current!==group.thread.id){current.current=group.thread.id;select({});adjustTo(null)}
  },[group?.thread.id])
  function setDivider(which,val){
    if(which==='side')width(Math.min(324,Math.max(184,Math.round(val))))
    else {
      const size=columns.current?.clientWidth||1000
      edit({split:Math.min(1-350/size,Math.max(364/size,val))},160)
    }
  }
  function bar(which) {
    const side=which==='side', val=side?sideWidth:ui.split
    return <div className={'dDivider '+(side?'dSideSizer':'dWorkSizer')} role="separator" aria-orientation="vertical"
      aria-label={side?'调整项目栏宽度':'调整对话和图纸宽度'} aria-valuemin={side?184:22} aria-valuemax={side?324:80} aria-valuenow={side?val:Math.round(val*100)}
      tabIndex={0} onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);drag(which)}}
      onPointerMove={e=>{if(dragged!==which)return;const b=columns.current.getBoundingClientRect();setDivider(which,side?e.clientX:(e.clientX-b.left)/b.width)}}
      onLostPointerCapture={()=>{drag('');flush()}} onDoubleClick={()=>setDivider(which,side?228:.51)}
      onKeyDown={e=>{
        if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return
        e.preventDefault()
        const step=side?14:.035
        setDivider(which,e.key==='Enter'?(side?228:.51):e.key==='Home'?0:e.key==='End'?500:val+(e.key==='ArrowLeft'?-step:step))
      }}/>
  }
  if (!group||!ui)return <div className="loading">{store.error||fatal||'正在恢复本机对话…'}{(store.error||fatal)&&<button className="dLink" onClick={()=>location.reload()}>重连</button>}</div>
  const values={...store,inspection,assignments,small,smallPane,active:!tools,showReading,showRight,viewTab,command,locate,follow,
    newThread,choose,threadDialog,closeLeft,pop,composer,reader,focusInput,setSmallPane,adjust,adjustTo,showAdjust,source,setSource,
    showConnect,connect,link,parallel,beside,hidePopup,showTools:app.showTools,enlarged}
  const thread=group.thread
  const n=(p.pending?1:0)+(p.parked?.length||0)
  return <Studio.Provider value={values}>
    <div className={'studio'+(dragged?' dDragging':'')+(enlarged?' dLarge':'')} style={{'--side-width':sideWidth+'px','--read-size':(ui.split*100)+'%'}}>
      {compact&&drawer&&<button className="dShade" aria-label="关闭项目栏" onClick={closeLeft}/>}
      {showLeft&&<LeftSide/>}
      {showLeft&&!compact&&bar('side')}
      <div className="dMain">
        <header className="dTop">
          {(!showLeft||compact)&&<Icon label="打开项目栏" icon={PanelLeft} onClick={()=>compact?D(true):setLeft(true)}/>}
          {small&&showRight&&!peek&&<Icon label="返回对话" icon={ArrowLeft} onClick={toggle}/>}
          <div className="dCrumb">
            <button onClick={()=>go('projects')} title={p.name+' · '+p.variant}>{p.name}</button><span>/</span>
            <button className="dCurrentName" onClick={()=>threadDialog(thread)} title={thread.title}>{thread.title}</button>
          </div>
          <span className="dGrow"/>
          {(compact||!showLeft)&&<Icon icon={Inbox} label="待处理" onClick={()=>pop('queue')}/>}
          {compact&&<Icon icon={Search} label="搜索项目与对话" onClick={()=>pop('search')}/>}
          {compact&&<Icon icon={LayoutGrid} label="工程工具" onClick={()=>pop('tools')}/>}
          <button className={'dOutline dNative'+(app.desktop?app.desktop.verified?' dPaired':' dCheckLink':'')} title={app.desktop?'上次核验 · '+app.desktop.label:'在专业版中打开'} aria-label={app.desktop?'管理专业版联动':'在专业版中打开'} onClick={showConnect}><ArrowUpRight size={16}/><span>{app.desktop?app.desktop.drift?'现场已变化':app.desktop.verified?'专业版联动':'需重新核验':'在专业版中打开'}</span></button>
          {!small&&<Icon label="操作记录" icon={Files} onClick={()=>open('history')}/>}
          {(!small||!showRight)&&<Icon label={showRight?'收起工程区':'打开工程区'} active={showRight} icon={PanelRight} onClick={toggle}/>}
        </header>
        {parallel&&<div className="dPairBar"><span>并排阅读 · 用系统分屏排列两个窗口</span><button onClick={showConnect}>选区与同步</button><button onClick={()=>beside(false)}>恢复图纸</button></div>}
        {app.desktop?.drift&&<div className="dCaution">{app.desktop.unsaved?'专业版现场与磁盘有差异。':'专业版磁盘文件已改变。'} {app.desktop.diffs?.[0]} <button onClick={showConnect}>核对变更</button></div>}
        {['未保存','已保存在本机'].includes(store.stage)?<div className="dCaution" role="status">
          {store.error} <button className="dLink" onClick={store.reconnect}>重新核对连接</button> <button className="dLink" onClick={()=>store.recover(true)}>另存草稿</button>
        </div>:(fatal||store.error)&&<div className="dCaution">{fatal||store.error} {store.stage==='保存冲突'?<button onClick={store.recover}>下载草稿并读取新版</button>:<button onClick={()=>location.reload()}>重新连接</button>}</div>}
        {(group.alternates?.length>0||group.draftWarning)&&<OtherDrafts group={group}/>}
        <div className={'dColumns'+(showRight?' hasRight':'')+(showReading?' hasReading':'')} ref={columns}>
          <div className="dReading" hidden={!showReading}>
            <Conversation key={thread.id}/>
            <Composer key={'draft'+thread.id}/>
          </div>
          {showReading&&showRight&&bar('main')}
          <section className={'dEngineering'+(peek?' ixOpen':'')+(keepDrawing?' ixFixed':'')} hidden={!showRight} aria-label="工程区">
            <div className="dTabs" hidden={!!peek}>
              {tabs.map(([id,label,I])=><button key={id} aria-pressed={ui.tab===id} onClick={()=>viewTab(id)}><I size={15}/>{label}{id==='changes'&&n>0&&<small>{n}</small>}</button>)}
              <span className="dGrow"/>
              {!small&&<Icon icon={ui.pinned?PinOff:Pin} active={ui.pinned} label={ui.pinned?'取消固定图纸':'固定图纸'} onClick={()=>edit({pinned:!ui.pinned})}/>}
              {small?<Icon icon={ArrowLeft} label="回到任务" onClick={toggle}/>:<Icon icon={enlarged?Minimize2:Maximize2} label={enlarged?'恢复对话':'专注看板'} onClick={()=>big(!enlarged)}/>}
            </div>
            {peek&&<InspectionHeader/>}
            <Drawing pinned={keepDrawing} hidden={peek?!keepDrawing&&(!!peek.error||!peek.value?.focus&&peek.items[peek.index]?.kind!=='pins'):!showRight||!['pcb','sch'].includes(ui.tab)}/>
            {peek&&<InspectionDetail/>}
            {!peek&&ui.tab==='changes'&&<Changes key={thread.id}/>}
            {!peek&&ui.tab==='files'&&<Materials/>}
          </section>
        </div>
        {connect&&<Connections/>}
      </div>
      {overlay==='assignment'?<PlanDialog/>:overlay==='queue'?<WorkQueue/>:overlay&&<Finder kind={overlay} selected={selected}/>}
    </div>
  </Studio.Provider>
}

function OtherDrafts({group}){
  function download(row){
    const data=new Blob([row.draft],{type:'text/plain;charset=utf-8'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(data)
    link.download='BoardPilot-另一份草稿.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1200)
  }
  return <details className="bpDraftCopies">
    <summary>{group.alternates?.length===1?'另有一份草稿':group.alternates?.length?'另有 '+group.alternates.length+' 份草稿':'本机稿需要核对'} · 查看原文</summary>
    {group.draftWarning&&<p>{group.draftWarning}</p>}
    {group.alternates?.map((r,i)=><section key={i}>
      <b>{r.source}</b> <small>{r.at&&new Date(r.at).toLocaleString()}</small>
      <pre>{r.draft||'（未填写文字）'}</pre>
      {r.refs?.map((ref,n)=><span key={n}>{ref.label} </span>)}
      <button className="dLink" onClick={()=>download(r)}>另存这份草稿</button>
    </section>)}
  </details>
}
