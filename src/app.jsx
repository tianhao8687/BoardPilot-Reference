import React, { useLayoutEffect, useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { ctx, Button, Tag, Notice, short, Empty } from './shared'
import { Board } from './Board'
import { Plan, Signals, Parts, Bench } from './Engineering'
import { Decisions, Delivery, Projects, TaskPage, Tools, Library } from './Work'
import {FirstOpen} from './FirstOpen'
import { Dialogs } from './Dialogs'
import {
  Plus,
  ChevronDown,
  ArrowLeft,
  Menu,
  Search,
  PanelLeftClose,
  Inbox,
  CircuitBoard,
  FolderKanban,
  Workflow,
  PackageCheck,
  Blocks,
  Layers,
  Activity,
  Usb,
  FileInput,
  BookOpen,
  SquareTerminal,
  Clock4,
  ChevronRight,
  X,
  Check,
  HardDrive,
  Settings2,
  CircleAlert,
  RefreshCw,
  Box,
  Radio,
  PackageOpen,
  FileStack,
  ClipboardCheck,
  History,
  ChevronsUpDown,
} from 'lucide-react'
import './style.css'
import { Workbench } from './Workbench'
import { waitForSwitch } from './Upgrade'
import './workbench.css'
import './navigation.css'
const links = [
  ['projects', '项目与版本', FolderKanban, Projects],
  ['tasks', 'Agent 协作', Workflow, TaskPage],
  ['decisions', '决策中心', Inbox, Decisions],
  ['plan', '需求与方案', Blocks, Plan],
  ['board', 'PCB 布局', CircuitBoard, Board],
  ['signals', '原理图与固件', Usb, Signals],
  ['parts', '物料与采购', Layers, Parts],
  ['bench', '样机与验证', Activity, Bench],
  ['release', '生产交付', PackageCheck, Delivery],
  ['library', '经验库', BookOpen, Library],
  ['tools', '资料与接入', Settings2, Tools],
]
const nonce = document.querySelector('meta[name="session"]').content
async function api(cmd, id, seq, body, threadId) {
  const r = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Pilot': nonce,...(cmd==='updates'&&body?.op==='local'?{'X-BoardPilot-Archive':'1'}:{}) },
    body: JSON.stringify({ cmd, id, seq, body, threadId }),
    keepalive: (cmd === 'rememberPosition'||cmd === 'thread' && body?.op === 'save') && JSON.stringify(body).length < 19000,
  })
  if (!r.ok) throw Error((await r.json()).error || '本地服务异常')
  if (cmd === 'download') return r.blob()
  return r.json()
}
function App() {
  const [data, D] = useState(null),
    [fatal, F] = useState(''),
    [notice, T] = useState(null),
    [dialog, O] = useState(null),
    [busy, B] = useState(''),
    [focus, setFocus] = useState(false),
    [jumpTicket, jumpAgain] = useState(0),
    [tools, showTools] = useState(new URLSearchParams(location.search).get('mode')==='tools')
  const desk=useRef({}),agendaVersion=useRef(0),returnPoint=useRef(null),wasTools=useRef(false)
  const serial = useRef(0),
    timer = useRef(),
    back = useRef([]),
    lock = useRef(false)
  const p = data?.p,
    nav = data?.nav
  function toast(text, err = false) {
    clearTimeout(timer.current)
    T({ text, err })
    timer.current = setTimeout(() => T(null), err ? 8000 : 3500)
  }
  function open(key, options = {}) {
    T(null)
    O({ key, ...options })
  }
  function close() {
    if(desk.current.switching)return
    O(null)
    T(null)
  }
  async function refreshAgenda(){
    if(!p)return
    const ticket=++agendaVersion.current
    try{
      const agenda=await api('agendaSnapshot',p.id,p.seq,{})
      if(ticket===agendaVersion.current)D(v=>v?.p.id===p.id&&v?.p.seq===p.seq?{...v,agenda}:v)
    }catch(e){
      if(ticket===agendaVersion.current&&!e.message.startsWith('STALE_BASE'))toast('待办刷新失败，请重新打开决策中心。',true)
    }
  }
  async function load(id) {
    const ticket = ++serial.current
    try {
      const state = await api(id ? 'state' : 'launch', id)
      if (ticket === serial.current) {
        if(!id){
          if(state.runtime&&state.runtime.version!==process.env.BOARDPILOT_VERSION)throw Error('界面与服务版本不一致，请从启动入口重新打开。')
          if(state.welcome){D(state);F('');return}
          desk.current.continuation=state.continuation
          desk.current.continuedProjects=state.continuedProjects||[]
          if(state.unavailable)toast('部分历史项目暂时无法打开。请接回原磁盘或关闭其他占用程序后重启。',true)
          if(state.updateNotice&&!state.updateNotice.history){
            const key='boardpilot.seen.'+state.updateNotice.at
            if(!sessionStorage.getItem(key)){
              toast(state.updateNotice.text,!state.updateNotice.ok)
              sessionStorage.setItem(key,'1')
            }
          }
          // Resolve historical tool bookmarks by page only. Never replay commands or approvals.
          const query=new URLSearchParams(location.search)
          const named=query.get('page')||location.hash.replace(/^#\/?/,'')
          const page=({inbox:'decisions',agents:'tasks',materials:'tools',bom:'parts'})[named]||named
          if(links.some(([key])=>key===page)){
            if(query.has('project')&&query.get('project')!==state.p.id){
              showTools(false)
              toast('旧链接属于另一工程，请先切换工程。',true)
            }else{
              state.nav={...state.nav,page}
              showTools(true)
            }
          }else if(state.entry==='review'&&!state.continuation)showTools(true)
        }
        D(state)
        F('')
      }
    } catch (e) {
      F(e.message)
    }
  }
  useEffect(() => {
    load()
  }, [])
  async function inspectUsage(part) {
    try {
      const rows = await api('usage', p.id, p.seq, { part })
      open('usage', { rows, part })
    } catch (e) {
      toast(e.message, true)
    }
  }
  const running =
    p?.tasks.some((t) => t.state === 'running') ||
    ['running', 'cancelling'].includes(data?.nativeJob?.state)
  useEffect(() => {
    if (running && !busy) {
      const t = setInterval(() => load(p.id), 800)
      return () => clearInterval(t)
    }
  }, [running, busy, p?.id])
  async function run(cmd, body = {}, msg, key = p.id, stay = false) {
    if (lock.current) return false
    lock.current = true
    B(cmd)
    serial.current++
    try {
      if(cmd==='agendaOpen')rememberConversation()
      const tag=desk.current.current
      const next = await api(cmd,key,p.seq,body,tag?.project===key?tag.id:undefined)
      // Sample IDs, log rows, signal names and missing datum choices belong to the exact tool route.
      // Only a confirmed board frame has an equivalent focused conversation.
      if(cmd==='agendaOpen'){
        showTools(true)
        jumpAgain(v=>v+1)
      }
      if(cmd==='agendaOpen'&&!body.reply&&next.nav?.work){
        desk.current.jump={project:next.p.id,work:next.nav.work}
        showTools(false)
      }
      if(cmd==='agendaOpen' && !body.reply && next.nav?.page==='board' && next.p?.g?.frame && next.p.pending?.action && !next.nav?.localQueue) {
        desk.current.jump={project:next.p.id,page:next.nav.page,ref:next.nav.selected}
        showTools(false)
      }
      if (cmd==='commitArchive' || cmd==='create' || cmd==='addBoard' || cmd==='fork') showTools(false)
      if (['agendaNote', 'entry', 'reviewAction'].includes(cmd) && next.p?.id === p.id) next.nav = nav
      D(next.compact ? (data) => ({ ...data, nav: next.nav }) : next)
      F('')
      if (!stay) O(null)
      if (msg) toast(msg)
      else T(null)
      if (
        cmd === 'switch' ||
        cmd === 'agendaOpen' ||
        cmd === 'commitArchive' ||
        cmd === 'module' ||
        cmd === 'mountDemo' ||
        cmd === 'addBoard' ||
        cmd === 'bind' ||
        cmd === 'fork' ||
        cmd === 'create'
      ) {
        back.current = []
        setFocus(false)
      }
      return next
    } catch (e) {
      toast(e.message, true)
      if (data.desktop || e.message.includes('基线') || e.message.includes('已变化')) await load(p.id)
      return false
    } finally {
      B('')
      lock.current = false
    }
  }
  // The same conversation stays mounted behind full-width engineering work.
  function rememberConversation(){
    const reader=document.querySelector('.studioRoot .dScroll')
    if(!tools&&reader&&p)returnPoint.current={project:p.id,thread:desk.current.current?.id,
      top:reader.scrollTop,trigger:document.activeElement}
  }
  function home(panel){
    back.current=[]
    setFocus(false)
    if(!panel)delete desk.current.batchReturn
    if(panel)desk.current.nextPanel=panel
    if(tools)showTools(false)
    else if(panel)desk.current.showPanel?.(panel)
  }
  useLayoutEffect(()=>{
    const point=returnPoint.current
    if(wasTools.current&&!tools){
      const panel=desk.current.nextPanel
      delete desk.current.nextPanel
      if(panel)desk.current.showPanel?.(panel)
      if(point&&!desk.current.jump&&point.project===p?.id&&point.thread===desk.current.current?.id){
        const reader=document.querySelector('.studioRoot .dScroll')
        if(reader)reader.scrollTop=point.top
        if(!panel&&point.trigger?.isConnected)point.trigger.focus({preventScroll:true})
      }
      returnPoint.current=null
    }
    wasTools.current=tools
  },[tools,p?.id])
  async function go(page, params = {}, remember = true) {
    rememberConversation()
    const extra = { ...nav, localQueue: false, ...params, page }
    if (
      page === 'board' &&
      !params.selected &&
      nav.page !== 'board' &&
      p.g &&
      !p.g.parts.some((x) => x.ref === nav.selected)
    )
      extra.selected = p.g.ref
    if (page !== 'board') setFocus(false)
    if (remember&&tools&&nav.page!==page) back.current.push(nav)
    const ok=await run('navigate', { ...extra, compact: true })
    if(ok)showTools(true)
    return ok
  }
  async function swap(key, page, selected) {
    if(desk.current.switching)return
    if(desk.current.continuedProjects?.some(t=>t.id===key)){
      if(lock.current)return
      desk.current.switching=true
      lock.current=true
      B('switch')
      try{
        const point=await desk.current.checkpoint?.(true)
        if(!point)throw Error('请先处理草稿或批注的保存冲突，再打开项目。')
        const {session}=await api('updates',p.id,p.seq,{op:'continueProject',...point,projectTo:key})
        await waitForSwitch(session)
      }catch(e){toast(e.message,true)}
      finally{desk.current.switching=false;lock.current=false;B('')}
      return
    }
    const next = await run('switch', {}, null, key)
    if (next && page) {
      const state = await api('navigate', key, next.p.seq, {
        ...next.nav,
        page,
        selected: selected || next.p.g?.ref || '',
      })
      D(state)
      showTools(true)
    }
  }
  async function download(type, hash, name) {
    try {
      const blob = await api('download', p.id, p.seq, { type, hash })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = name || 'boardpilot.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (e) {
      toast(e.message, true)
    }
  }
  useEffect(() => {
    const key = (e) => {
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        if (!dialog) {
          if(focus) setFocus(false)
          else if(tools)home()
          else desk.current.escape?.()
        }
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && p && !dialog) {
        e.preventDefault()
        if(tools)open('search')
        else desk.current.search?.()
      }
      if (e.key === 'F8' && p && !dialog) {
        e.preventDefault()
        home('queue')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog, p, nav, tools,focus])
  if (!data)
    return (
      <div className="loading">
        <img src="/logo.svg" width="38" alt="" /> {fatal || '正在读取本地项目…'}
        {fatal && <Button onClick={() => location.reload()}>重新连接</Button>}
      </div>
    )
  if(data.welcome)return <FirstOpen api={api} fatal={fatal} enter={async result=>{
    desk.current.firstThread=result.thread
    showTools(false)
    await load()
  }}/>
  const active = links.find((r) => r[0] === nav.page) || links[0],
    Content = active[3]
  const bar = notice && (
    <div className={'toast ' + (notice.err ? 'error' : '')} role="status">
      {notice.err ? <CircleAlert size={16} /> : <Check size={16} />}
      <span>{notice.text}</span>
      <button onClick={() => T(null)} aria-label="关闭提示">
        <X size={15} />
      </button>
    </div>
  )
  return (
    <ctx.Provider
      value={{
        ...data,
        visibleProjects:[...data.projects,...(desk.current.continuedProjects||[])],
        desk, api, tools, showTools,refreshAgenda,jumpTicket,home,
        links,
        go,
        inspectUsage,
        inspect: (cmd, body) => api(cmd, p.id, p.seq, body),
        swap,
        open,
        close,
        toast,
        clearSuccess:()=>T(current=>current?.err?current:null),
        run,
        load,
        download,
        busy,
        dialog,
        focus,
        setFocus,
        notice,
      }}
    >
      {busy==='switch'&&desk.current.switching&&<div role="status" className="bpOpening">正在保存草稿并打开项目…</div>}
      <div className="studioRoot" inert={busy==='switch'} hidden={tools}>
        <Workbench key={p.id} fatal={fatal}/>
      </div>
      {tools && <div inert={busy==='switch'} className={'shell bpFullTool'+(focus?' focused':'')} data-page={active[0]}>
        <div className="workspace">
          <div className="topbar">
            <Button icon={ArrowLeft} label="回到工程对话" tone="ghost" onClick={()=>home()}>对话</Button>
            {desk.current.batchReturn===p.id&&<Button onClick={()=>home('queue')}>返回待处理</Button>}
            {focus ? (
              <Button icon={ArrowLeft} onClick={() => setFocus(false)}>
                退出专注
              </Button>
            ) : (
              <Button
                icon={ArrowLeft}
                tone="ghost desktop"
                label="返回上一视图"
                disabled={!back.current.length}
                onClick={() => {
                  const n = back.current.pop()
                  if (n) go(n.page, n, false)
                }}
              />
            )}
            <div className="crumb">
              <button onClick={() => open('projects')}>{p.name}</button>
              <ChevronRight size={14} />
              <button onClick={() => open('project', { fork: true })}>
                {p.slot || p.board} <b>Rev.{p.rev}</b> <ChevronDown size={13} />
              </button>
            </div>
            {p.kit && <Tag>{p.kit === 'K1' ? '练习板' : '换板样例'}</Tag>}
            <b className="bpToolTitle">{active[1]}</b>
            <div className="spacer" />
            <button className="searchBtn" aria-label="搜索 Ctrl K" onClick={() => open('search')}>
              <Search size={16} />
              <span>搜索工具和对象</span>
              <kbd>Ctrl K</kbd>
            </button>
            <Button label="导入资料" icon={FileInput} onClick={() => open('import', { kind: 'parts' })}>
              <span className="labelWide">导入资料</span>
            </Button>
            <Button icon={Plus} tone="primary" onClick={() => open('dispatch')}>
              新建任务
            </Button>
          </div>
          {fatal && (
            <Notice tone="warn">
              {fatal} <Button onClick={() => location.reload()}>重新连接</Button>
            </Notice>
          )}
          <main className={nav.page === 'board' ? 'boardPage' : 'page'} key={p.id + nav.page}>
            <Content />
          </main>
          <div className="foot">
            <span>
              {['running', 'cancelling'].includes(data.nativeJob?.state)
                ? '嘉立创副本任务执行中'
                : running
                  ? '本地任务运行中'
                  : '已保存至本机'}
            </span>
            <span>{p.variant}</span>
            <span>
              {data.analysis.review.rule === '未检查' ? 'DRC 未检查' : 'DRC ' + data.analysis.review.rule}
            </span>
            <button onClick={() => open('history')}>
              <History size={13} />
              操作记录 · #{p.seq}
            </button>
          </div>
        </div>
      </div>}
      {dialog ? <Dialogs key={dialog.key} /> : bar}
    </ctx.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
