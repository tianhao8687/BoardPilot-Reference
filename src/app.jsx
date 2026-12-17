import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { ctx, Button, Tag, Notice, short, Empty } from './shared'
import { Board } from './Board'
import { Plan, Signals, Parts, Bench } from './Engineering'
import { Decisions, Delivery, Projects, TaskPage, Tools, Library } from './Work'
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
import './workbench.css'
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
    headers: { 'Content-Type': 'application/json', 'X-Pilot': nonce },
    body: JSON.stringify({ cmd, id, seq, body, threadId }),
    keepalive: cmd === 'thread' && body?.op === 'save' && JSON.stringify(body).length < 19000,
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
    [menu, S] = useState(false),
    [tools, showTools] = useState(new URLSearchParams(location.search).get('mode')==='tools')
  const desk=useRef({}),agendaVersion=useRef(0)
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
        D(state)
        if(!id && state.entry==='review') showTools(true)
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
      const tag=desk.current.current
      const next = await api(cmd,key,p.seq,body,tag?.project===key?tag.id:undefined)
      // Sample IDs, log rows, signal names and missing datum choices belong to the exact tool route.
      // Only a confirmed board frame has an equivalent focused conversation.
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
      S(false)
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
  async function go(page, params = {}, remember = true) {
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
    if (remember) back.current.push(nav)
    const ok=await run('navigate', { ...extra, compact: true })
    if(ok)showTools(true)
    return ok
  }
  async function swap(key, page, selected) {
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
          if(menu) S(false)
          else if(focus) setFocus(false)
          else if(tools)showTools(false)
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
        go('decisions')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog, p, nav, tools,menu,focus])
  if (!data)
    return (
      <div className="loading">
        <img src="/logo.svg" width="38" alt="" /> {fatal || '正在读取本地项目…'}
        {fatal && <Button onClick={() => location.reload()}>重新连接</Button>}
      </div>
    )
  const active = links.find((r) => r[0] === nav.page) || links[0],
    Content = active[3]
  const pending = data.agenda.total
  const navEntry = ([page, title, I]) => (
    <button
      key={page}
      aria-current={active[0] === page ? 'page' : undefined}
      className={'navLink ' + (active[0] === page ? 'active' : '')}
      onClick={() => go(page)}
    >
      <I size={17} />
      {title}
      {page === 'decisions' && pending > 0 && <b className="count">{pending}</b>}
    </button>
  )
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
        desk, api, tools, showTools,refreshAgenda,
        links,
        go,
        inspectUsage,
        inspect: (cmd, body) => api(cmd, p.id, p.seq, body),
        swap,
        open,
        close,
        toast,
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
      <div className="studioRoot" hidden={tools}>
        <Workbench key={p.id} fatal={fatal}/>
      </div>
      {tools && <div className={'shell ' + (focus ? 'focused ' : '') + (menu ? 'showMenu' : '')}>
        {menu && <button aria-label="收起导航" className="scrim" onClick={() => S(false)} />}
        <aside className="side">
          <div className="brand">
            <img src="/logo.svg" alt="" />
            BoardPilot
            <Button icon={X} tone="ghost mobile" label="关闭导航" onClick={() => S(false)} />
          </div>
          <button className="toolsReturn" onClick={()=>showTools(false)}><ArrowLeft size={16}/>回到对话</button>
          <button className="projectBtn"  onClick={() => open('projects')}>
            <span className="projIcon">
              <Box size={18} />
            </span>
            <span>
              <strong>{p.name}</strong>
              <small>
                {p.slot || p.board} · Rev.{p.rev}
              </small>
            </span>
            <ChevronsUpDown size={15} />
          </button>
          <nav>
            <div className="navBlock">{links.slice(0, 3).map(navEntry)}</div>
            <div className="navBlock">
              <h3>工程工作区</h3>
              {links.slice(3, 9).map(navEntry)}
            </div>
            <div className="navBlock">{links.slice(9).map(navEntry)}</div>
          </nav>
          <button className="localRow" onClick={() => go('tools')}>
            <span className="statusLight" />
            <span>
              本地工作区<small>仅本机服务</small>
            </span>
            <HardDrive size={16} />
          </button>
        </aside>
        <div className="workspace">
          <div className="topbar">
            <Button icon={ArrowLeft} label="回到工程对话" tone="ghost" onClick={()=>showTools(false)}>对话</Button>
            <Button icon={Menu} tone="ghost mobile" label="打开导航" onClick={() => S(true)} />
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
            <div className="spacer" />
            <button className="searchBtn" aria-label="搜索 Ctrl K" onClick={() => open('search')}>
              <Search size={16} />
              <span>搜索</span>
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
