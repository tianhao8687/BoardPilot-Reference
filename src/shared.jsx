import React, { createContext, useContext, useState, useRef, useEffect } from 'react'
import {
  X,
  ChevronRight,
  Check,
  ArrowUpRight,
  CircleAlert,
  RefreshCw,
  FileDown,
  Plus,
  Pencil,
  Ruler,
  Type,
  Boxes,
  Cable,
  FlaskConical,
  Blocks,
  BrainCircuit,
} from 'lucide-react'
export const ctx = createContext(null)
export const useApp = () => useContext(ctx)
export const mm = (x) => Number(x).toFixed(2)
export const money = (v) => (v == null ? '未知' : '¥ ' + (v / 100).toFixed(2))
export const short = (v) => v?.slice(0, 10) || '—'
export const stamp = (s) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        hour12: false,
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—'
export const toRows = (s) =>
  s
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
export const roleIcon = {
  layout: Ruler,
  silk: Type,
  procurement: Boxes,
  signal: Cable,
  bench: FlaskConical,
  plan: Blocks,
  model: BrainCircuit,
}
export const stateLabel = {
  binding: '待重绑',
  basis: '缺基准',
  ready: '等待执行',
  running: '执行中',
  paused: '已暂停',
  review: '待决策',
  done: '有结果',
  cancelled: '已取消',
  superseded: '已失效',
  failed: '执行失败',
  pending: '待决定',
  deferred: '已延后',
  approved: '已批准',
  applied: '已应用',
  obsolete: '已取代',
  rejected: '已退回',
  quarantined: '已隔离',
}
export function Button({ icon: I, children, label, tone = '', className = '', ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={'btn ' + tone + ' ' + className + (children ? '' : ' iconOnly')}
      {...props}
    >
      {I && <I size={16} aria-hidden="true" />}
      {children}
    </button>
  )
}
export function Field({ label, children, wide = false, ...props }) {
  return (
    <label className={'field ' + (wide ? 'wide' : '')}>
      <span>{label}</span>
      {children || <input {...props} />}
    </label>
  )
}
export function Notice({ children, tone = 'info' }) {
  return (
    <div className={'notice ' + tone}>
      <CircleAlert size={16} />
      <div>{children}</div>
    </div>
  )
}
export function Tag({ tone = '', children }) {
  return <span className={'tag ' + tone}>{children}</span>
}
export function Status({ state }) {
  return (
    <Tag
      tone={
        ['failed', 'rejected'].includes(state)
          ? 'bad'
          : state === 'done' || state === 'applied'
            ? 'ok'
            : ['pending', 'review', 'deferred', 'paused', 'basis', 'binding'].includes(state)
              ? 'warn'
              : state === 'running' || state === 'approved'
                ? 'blue'
                : ''
      }
    >
      {stateLabel[state] || state}
    </Tag>
  )
}
export function Modal({ title, children, wide = false }) {
  const { close, notice } = useApp(),
    ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'large' : ''}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div>
        <div className="modalHeading">
          <h2>{title}</h2>
          <Button icon={X} label="关闭" tone="ghost" onClick={close} />
        </div>
        <div className="modalBody">
          {notice && <Notice tone={notice.err ? 'warn' : 'info'}>{notice.text}</Notice>}
          {children}
        </div>
      </div>
    </dialog>
  )
}
export function Toolbar({ title, detail, children }) {
  return (
    <header className="toolbar">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      <div className="actions">{children}</div>
    </header>
  )
}
export function Sect({ title, action, children, sub }) {
  return (
    <section className="section">
      <div className="heading">
        <h2>{title}</h2>
        {action}
      </div>
      {sub && <p className="muted">{sub}</p>}
      {children}
    </section>
  )
}
export function KeyVal({ k, children }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <strong>{children}</strong>
    </div>
  )
}
export function Table({ heads, children }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {heads.map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
export function Empty({ title, detail, children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <p>{detail}</p>
      {children}
    </div>
  )
}
export function Import({ kind, children }) {
  const { open } = useApp()
  return (
    <Button icon={Plus} onClick={() => open('import', { kind })}>
      {children || '导入资料'}
    </Button>
  )
}
export function Download({ type = 'object', hash, name, children, tone }) {
  const { download } = useApp()
  return (
    <Button icon={FileDown} tone={tone} onClick={() => download(type, hash, name)}>
      {children || '下载'}
    </Button>
  )
}
export function AgentIcon({ role }) {
  const I = roleIcon[role]
  return (
    <span className={'agentIcon ' + role}>
      <I size={16} />
    </span>
  )
}
export function Evidence({ kind }) {
  const { p, download } = useApp(),
    f = p.files[kind]
  if (!f) return null
  return (
    <button
      className="source"
      title={'SHA-256 · ' + f.hash}
      onClick={() => download('object', f.hash, f.name)}
    >
      <FileDown size={14} />
      {f.name} <code>{short(f.hash)}</code>
    </button>
  )
}
export function bytes64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result.split(',')[1])
    r.onerror = reject
    r.readAsDataURL(file)
  })
}
