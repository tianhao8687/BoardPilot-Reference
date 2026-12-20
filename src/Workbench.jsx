import {useContinuation} from './useContinuation'
import './feel.css'
import {Candidate} from './Candidate'
import {Participant} from './Participant'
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
import {lookupActions,SearchOptions} from './ProjectSearch'
import {SilkPreview} from './SilkPreview'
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

const actions={
  projects:'版本 查看版本 版本历史 另存版本 变体 分支',tasks:'任务 复核 转交 人工接管 Agent 管理',
  decisions:'审批 批量审批 授权 决策',plan:'预算 约束 方案 需求',
  board:'PCB布局 开孔 移动 调整位置',signals:'网络 引脚 固件 构建 原理图与固件',
  parts:'采购 比价 库存 换板数 装配 替代料 BOM',bench:'复测 重测 复验 实测 验证 测试 调试 板号 测试记录',
  release:'导出 导出文件 导出生产包 生产 试产 交付 打包 生产文件 冻结',
  library:'经验 故障 经验记录',tools:'资料与接入 模型 接入工具',
}
function Finder({kind,selected}){
  const {p,visibleProjects:projects,links,go,available,open,planners,load,nav,agenda}=useApp()
  const {pop,group,choose,locate,viewTab,manage,cite,newThread,showConnect,inspection,reader,threadDialog,composer,focusInput,showSilk}=useDesk()
  const [q,Q]=useState(kind==='rename'?selected.title:'')
  const ref=useRef(),keyword=q.normalize('NFKC').trim().toLocaleLowerCase()
  const [cursor,highlight]=useState(0),composing=useRef(false),origin=useRef(null)
  const returnToInput=()=>{
    const from=origin.current
    close()
    requestAnimationFrame(()=>{
      if(!from?.node?.isConnected||document.querySelector('dialog[open]'))return
      const box=from.node
      box.focus({preventScroll:true})
      if(from.text===box.value&&from.start!=null)box.setSelectionRange(from.start,from.end,from.direction)
    })
  }
  const title=({teaching:'试用示例',bomExport:'导出 BOM',needsPin:'核对引脚',needsEstimate:'准备试算',missingQuote:'补充报价表',missingBoard:'补充图纸',thread:'管理当前对话',search:'搜索项目与对话',tools:'工程工具',rename:'重命名对话',settings:'连接与资料',add:'引用工程资料'})[kind]
  const match=(...ss)=>ss.filter(Boolean).join(' ').toLowerCase().includes(keyword)
  function close(){pop('')}
  const goTo=(n)=>{close();go(n)}
  const rows=[],preferred=[]
  function add(k,I,name,hint,click,search=''){
    if(!match(name,hint,search))return
    const exact=keyword&&[name,...search.split(' ')].some(s=>s.toLowerCase()===keyword)
    const list=exact?preferred:rows
    list.push(<button key={k} data-action={k} onClick={()=>{close();click()}}><I size={16}/><span>{name}</span><small>{hint}</small></button>)
  }
  function showTab(tab){
    if(!p.g&&['pcb','sch'].includes(tab))return pop('missingBoard')
    viewTab(tab)
  }
  function openQuote(){
    const hash=p.files.parts?.hash
    if(!hash)return pop('missingQuote')
    inspection.inspect(reader.current,[{kind:'original',key:'parts',hash}])
  }
  if(['search','tools'].includes(kind)&&keyword){
    for(const {key,label,hint,action} of lookupActions(p,group,keyword)){
      add(key,action.target?CircuitBoard:Files,label,hint,()=>{
        if(action.pointer)return inspection.inspect(reader.current,[action.pointer],0,'open',null,true,action.target)
        pop(action.panel)
      },keyword)
    }
    add('draft',SquarePen,'当前草稿',group.thread.title,()=>focusInput(),'草稿 输入框 返回草稿 继续输入')
    add('teaching',BookOpen,'试用示例','教学板 · 本机',()=>pop('teaching'),'示例 教学 教学示例 教学板')
    add('silk',ScanLine,'移动丝印','仅预览',()=>p.files.geometry?showSilk():pop('missingBoard'),'丝印 移动文字 预览位移')
    add('quote',Files,'报价表',p.files.parts?.name||'未导入 · 补报价',openQuote,'报价 价格表 库存表 原始报价 报价单 查看报价 价格清单')
    add('history',History,'操作记录','本机日志',()=>open('history',{section:'events'}),'历史 历史记录 日志 操作历史 操作日志 查看历史')
    add('backup',Copy,'备份当前资料','查看备份与存储',()=>open('history',{section:'backup'}),'备份 备份资料 数据备份 恢复 找回 还原 存储 数据库 PostgreSQL SQLite')
    add('update',RefreshCw,'检查更新','运行与可用版本',()=>open('history',{section:'update'}),'更新 升级 更新版本 升级版本 软件更新 版本更新 检查升级')
    add('pcb',CircuitBoard,'查看 PCB','图层与批注',()=>showTab('pcb'),'PCB 图纸 看板 查看图纸 框选 固定图纸 批注 图层')
    add('schematic',Workflow,'查看原理图','本版图页',()=>showTab('sch'),'原理图 图页 电路图')
    add('changes',FileDiff,'查看变更','预览与核对',()=>showTab('changes'),'变更 差异 修改记录 撤销')
    add('assets',Files,'工程资料','当前项目的文件',()=>viewTab('files'),'资料 文件 原件 项目资料')
    add('thread',SquarePen,'管理当前对话','重命名、固定、归档',()=>pop('thread'),'固定 置顶 归档 重命名 对话管理 恢复对话')
    add('import',FileInput,'导入资料','按类型选择',()=>open('import',{kind:'parts'}),'导入 补资料 补报价')
  }
  if(kind==='search'){
    for (const proj of projects){
      const label=proj.name+' · '+(proj.slot||proj.board)+' · '+proj.rev
      add(proj.id,FolderOpen,label,short(proj.id),()=>choose(proj.id))
      for(const t of group.all.filter(t=>t.project===proj.id&&!t.archived)) add(t.id,SquarePen,t.title,proj.name,()=>choose(proj.id,t.id),label)
    }
    for(const t of p.tasks.slice(0,25))add(t.id,Workflow,t.goal,'任务 · '+t.worker,()=>open('task',{id:t.id}),t.role)
  }
  if(['search','tools'].includes(kind)){
    if(kind==='search'||keyword){
      if(keyword)add('records',History,'复核记录','回到原消息与焊盘',()=>pop('records'),'引脚复核 焊盘复核 任务记录 复查记录')
      add('queue',Inbox,'待处理','F8',()=>pop('queue'),'委托 停止 进行中 待我确认 未确认 待办 F8')
      add('settings',SlidersHorizontal,'连接与资料','设置',()=>pop('settings'),'模型与连接 接入 连接 模型 配置')
    }
    for (const [k,n,I]of links)add(k,I,n,({decisions:'跨项目审批',tasks:'批量任务',tools:'文件与接入'})[k]||'完整视图',()=>goTo(k),k+' '+actions[k])
    add('new',FolderPlus,'新建项目','空白或练习板',()=>open('project'),'新建方案 空白项目 练习板')
    add('read',FileInput,'读取嘉立创工程','目录或 ZIP',()=>open('intake'),'打开工程 读目录 导入工程 ZIP')
    add('work',Workflow,'新建任务','手动派发',()=>open('dispatch'),'派发 分配任务')
    add('harness',PanelsTopLeft,'线束与装配','跨板',()=>open('harness'))
    if(!keyword)add('history',History,'操作记录','本机日志',()=>open('history'))
    add('refresh',RefreshCw,'重新读取当前工程','刷新',()=>load(p.id),'刷新 重新读取')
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
  rows.unshift(...preferred)
  const visible=rows.slice(0,100)
  const index=Math.min(cursor,visible.length-1)
  function navigate(e){
    if(composing.current||e.nativeEvent.isComposing||e.keyCode===229){
      if(['Enter','Escape'].includes(e.key)){e.preventDefault();e.stopPropagation()}
      return
    }
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();returnToInput()
    }else if(kind!=='rename'&&visible.length&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault()
      highlight((index+(e.key==='ArrowDown'?1:-1)+visible.length)%visible.length)
    }
  }
  useLayoutEffect(()=>{
    const el=ref.current
    const node=document.activeElement||composer.current
    origin.current={node,text:node?.value,start:node?.selectionStart,end:node?.selectionEnd,direction:node?.selectionDirection}
    el.showModal();el.querySelector('input')?.focus()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{
    ref.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView({block:'nearest'})
  },[index,keyword])
  return <dialog ref={ref} className="deskDialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!composing.current)returnToInput()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><HeaderRow title={title} close={close}/>
      {['teaching','bomExport','needsPin','needsEstimate'].includes(kind)?<SearchOptions kind={kind} close={close}/>:kind==='missingQuote'||kind==='missingBoard'?<div className="dConfig">
        <p>{kind==='missingQuote'?'本版没有报价表，库存和缺口还不能确认。可补一份带位号、单板用量和库存的报价资料。':'本版缺少可定位的图纸。先读入带有板图和原理图的工程。'}</p>
        <button className="dOutline" onClick={()=>{close();kind==='missingQuote'?open('import',{kind:'parts'}):open('intake')}}>
          {kind==='missingQuote'?'补报价表':'读取嘉立创工程'}</button>
      </div>:kind==='thread'?<div className="dConfig">
        <b>{group.thread.title}</b>
        <button className="dOutline" onClick={()=>threadDialog(group.thread)}>重命名</button>
        <button className="dOutline" onClick={()=>{close();manage('pin',{thread:group.thread.id})}}>{group.thread.pinned?'取消固定':'固定对话'}</button>
        <button className="dOutline" onClick={()=>{close();manage('archive',{thread:group.thread.id})}}>归档当前对话</button>
        {group.all.filter(t=>t.project===p.id&&t.archived).map(t=><button key={t.id} onClick={()=>{close();manage('archive',{thread:t.id})}}>恢复 {t.title} · {short(t.id)}</button>)}
      </div>:kind==='settings'?<div className="dConfig">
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
        <form className="dQuery" onSubmit={e=>{e.preventDefault();if(composing.current)return;if(kind==='rename'&&q.trim()){manage('rename',{thread:selected.id,title:q.trim()});close()}else if(kind!=='rename')ref.current.querySelector('[data-highlighted="true"]')?.click()}}>
          {kind!=='rename'&&<Search size={18}/>}<input value={q} maxLength={kind==='rename'?64:100} onChange={e=>{Q(e.target.value);highlight(0)}}
            onKeyDown={navigate} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
            aria-controls={kind!=='rename'?'bp-matches':undefined} aria-activedescendant={index>=0?'bp-result-'+index:undefined}
            aria-label={kind==='rename'?'对话名称':'搜索内容'} placeholder={kind==='tools'?'查找工程工具…':kind==='rename'?'对话名称':'搜索项目、操作、位号或文件…'}/>
          {kind==='rename'&&<button className="dPrimary" disabled={!q.trim()}>保存名称</button>}
        </form>
        {kind!=='rename'&&<div className="dMatches" id="bp-matches">{visible.map((item,i)=>React.cloneElement(item,{
          id:'bp-result-'+i,'data-highlighted':index===i,'aria-current':index===i?'true':undefined,
          onMouseMove:()=>{if(index!==i)highlight(i)},onFocus:()=>highlight(i)
        }))}{!rows.length&&<div className="dFine">没有匹配项，试试缩短关键词。</div>}</div>}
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
  const receiver=useRef(null)
  const [overlay,pop]=useState(''),[selected,T]=useState(null),[enlarged,big]=useState(false),[connect,link]=useState(false)
  const [adjust,adjustTo]=useState(null),[command,select]=useState({}),[source,setSource]=useState(null)
  const [sideWidth,width]=useState(228), [dragged,drag]=useState('')
  const composer=useRef(), columns=useRef(),reader=useRef(), current=useRef()
  const showLeft=compact?drawer:left
  const [parallel,setParallel]=useState(false)
  const [picked,receipt]=useState(null)
  useEffect(()=>{
    if(!picked)return
    const timer=setTimeout(()=>receipt(null),Math.max(0,picked.expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[picked])
  const inspection=useInspection(group,reader,composer)
  useContinuation(app,store,inspection,reader,composer)
  useEffect(()=>{
    if(group&&desk.current.firstThread===group.thread.id){
      delete desk.current.firstThread
      focusInput()
    }
  },[group?.thread.id])
  const peek=inspection.entry
  const participant=peek?.value?.kind==='participant'
  const candidate=peek?.value?.kind==='candidate'
  const keepDrawing=!!peek&&!participant&&!candidate&&ui?.pinned&&!small&&['pcb','sch'].includes(ui.tab)
  const showRight=!!peek||!parallel&&(!small?ui?.right||enlarged:smallPane==='drawing')
  function beside(value){
    setParallel(value);link(false);big(false);D(false)
    if(small)setSmallPane(value?'conversation':'drawing')
    if(!value)edit({right:true})
  }
  const showReading=small?!peek&&smallPane!=='drawing':!enlarged
  function closeLeft(){if(compact)D(false);else setLeft(false)}
  function hidePopup(){if(peek)inspection.back(false);pop('');D(false);link(false);big(false)}
  function showComposer(){
    if(small)setSmallPane('conversation')
    big(false)
  }
  function focusInput(force=true){
    if(force)showComposer()
    if(force||!small)requestAnimationFrame(()=>composer.current?.focus({preventScroll:true}))
  }
  function showConnect(){hidePopup();link(true)}
  function showSilk(selection=null){T(selection);pop('silk')}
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
  function follow(r,trigger){
    if(!r || !group)return
    if(r.source&&r.source!==group.source)return toast('此引用属于旧图纸，请在资料中重新核对。',true)
    if(r.type==='anchor')return inspection.inspect(trigger,[{kind:'anchor',expected:r.proof,citation:r,key:r.ref}],0,'open',null,true)
    if(r.type==='silk')return showSilk({proof:r.proof})
    if(['pin','quote'].includes(r.type)){
      if(r.thread!==group.thread.id||r.projectId!==p.id||r.pointer?.stamp!==group.stamp||!r.proof)
        return toast('引用与当前对话或版本不符，请回到原消息重新核对。',true)
      return inspection.inspect(trigger,[{...r.pointer,expected:r.proof}])
    }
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
    desk.current.pinRecord=inspection.record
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
  const values={...store,picked,receipt,inspection,assignments,receiver,small,smallPane,active:!tools,showReading,showRight,viewTab,command,locate,follow,
    newThread,choose,threadDialog,closeLeft,pop,composer,reader,focusInput,showComposer,setSmallPane,adjust,adjustTo,showAdjust,source,setSource,
    showSilk,showConnect,connect,link,parallel,beside,hidePopup,showTools:app.showTools,enlarged}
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
            {candidate?<Candidate key={peek.token} pointer={peek.value}/>:participant?<Participant key={peek.token} pointer={peek.value}/>:peek&&<InspectionHeader/>}
            <Drawing pinned={keepDrawing} hidden={peek?!keepDrawing&&(!!peek.error||!peek.value?.focus&&peek.items[peek.index]?.kind!=='pins'):!showRight||!['pcb','sch'].includes(ui.tab)}/>
            {peek&&!participant&&!candidate&&<InspectionDetail/>}
            {!peek&&ui.tab==='changes'&&<Changes key={thread.id}/>}
            {!peek&&ui.tab==='files'&&<Materials/>}
          </section>
        </div>
        {connect&&<Connections/>}
      </div>
      {overlay==='silk'?<SilkPreview key={p.id+thread.id+p.seq} selection={selected}/>:overlay==='assignment'?<PlanDialog/>:['queue','records'].includes(overlay)?<WorkQueue records={overlay==='records'}/>:overlay&&<Finder key={overlay} kind={overlay} selected={selected}/>}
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
