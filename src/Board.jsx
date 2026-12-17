import React, { useState, useRef } from 'react'
import {
  MousePointer2,
  Hand,
  ZoomIn,
  ZoomOut,
  Maximize,
  Grid2X2,
  UnfoldHorizontal,
  ArrowRight,
  ChevronRight,
  ArrowUpRight,
  LockKeyhole,
  Check,
  Undo2,
  Pencil,
  MoveHorizontal,
  Layers3,
  Clock,
  Plus,
  FileText,
  ScanLine,
  Focus,
  RotateCcw,
  Settings2,
  Network,
  Route,
  FileSearch,
  History,
  ChevronsUpDown,
  PanelRight,
  Box,
  SquareDashed,
  X,
} from 'lucide-react'
import {
  useApp,
  Button,
  Empty,
  Status,
  Tag,
  mm,
  short,
  KeyVal,
  Field,
  Notice,
  Evidence,
  AgentIcon,
  stamp,
} from './shared'
const hole = '#e7eff5'
function Package({ part: c, hot, pick }) {
  const { x, w, h, kind, ref, rotation, pads } = c
  const rotated = rotation % 180 !== 0,
    H = rotated ? w : h,
    W = rotated ? h : w
  const chip = ['control', 'sensor'].includes(kind)
  const labelY =
    kind === 'header' ? 2.8 : kind === 'test' ? -1.7 : kind === 'port' ? -H / 2 - 1.1 : -H / 2 - 1.15
  const small = kind === 'cap' || kind === 'res'
  return (
    <g
      className="component"
      data-ref={ref}
      role="button"
      aria-label={'选择 ' + ref}
      aria-pressed={!!hot}
      tabIndex="0"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          pick(ref)
        }
      }}
      onClick={(e) => {
        e.stopPropagation()
        pick(ref)
      }}
    >
      <title>
        选择 {ref} · X {mm(x)} mm　Y {mm(c.y)} mm
      </title>
      <rect className="hit" x={-W / 2 - 0.65} y={-H / 2 - 0.65} width={W + 1.3} height={H + 1.3} rx=".28" />
      <g transform={'rotate(' + -rotation + ')'}>
        {!['test', 'port'].includes(kind) && (
          <rect
            x={-w / 2 - 0.3}
            y={-h / 2 - 0.3}
            width={w + 0.6}
            height={h + 0.6}
            rx=".18"
            fill="none"
            stroke="#b1dcd4"
            strokeWidth=".075"
          />
        )}
        {pads.map((p, i) => (
          <rect
            key={i}
            x={p.x - p.w / 2}
            y={-p.y - p.h / 2}
            width={p.w}
            height={p.h}
            rx={p.round ? p.w / 2 : 0.07}
            fill="url(#gold)"
            stroke="#94602f"
            strokeWidth=".04"
          />
        ))}
        {chip && (
          <g>
            <rect
              x={-w / 2 + 0.4}
              y={-h / 2 + 0.4}
              width={w - 0.8}
              height={h - 0.8}
              rx=".3"
              fill="url(#chip)"
              stroke="#0d222b"
              strokeWidth=".16"
            />
            <rect
              x={-w / 2 + 0.65}
              y={-h / 2 + 0.65}
              width={w - 1.3}
              height={h - 1.3}
              fill="none"
              stroke="#5b6970"
              strokeWidth=".06"
            />
            <circle cx={-w / 2 + 1.15} cy={-h / 2 + 1.15} r=".22" fill="#9aa7af" />
            <text
              aria-hidden="true"
              className="chipMark"
              y=".2"
              fontSize={kind === 'control' ? 0.85 : 0.64}
            >
              {kind === 'control' ? 'MCU' : 'SENS'}
            </text>
          </g>
        )}
        {kind === 'port' && (
          <g>
            <rect
              x={-w / 2 + 0.35}
              y={-h / 2 + 1}
              width={w - 0.7}
              height={h - 1.1}
              fill="url(#steel)"
              stroke="#dbe9ed"
              strokeWidth=".1"
              rx=".32"
            />
            {[-1, 1].map((s) => (
              <g key={s}>
                <rect x={s * 2.45 - 0.46} y={-0.9} width=".92" height="1.35" rx=".18" fill="#475f67" />
                <path d={'M' + s * 1.7 + ' -1.6v3'} stroke="#6e828b" strokeWidth=".1" />
              </g>
            ))}
            <rect
              x={-w / 2 + 0.36}
              y={h / 2 - 0.8}
              width={w - 0.72}
              height=".95"
              rx=".24"
              fill="#536872"
              stroke="#e5eff4"
              strokeWidth=".16"
            />
          </g>
        )}
        {kind === 'header' &&
          pads.map((p, i) => <circle key={i} cx={p.x} cy={-p.y} r=".42" fill="#152f34" />)}
        {small && (
          <rect
            x={-w * 0.28}
            y={-h * 0.48}
            width={w * 0.56}
            height={h * 0.96}
            rx=".08"
            fill={kind === 'res' ? '#252f37' : '#ba8f55'}
            stroke="#5a523e"
            strokeWidth=".07"
          />
        )}
        {kind === 'key' && (
          <g>
            <rect x="-1.9" y="-1.9" width="3.8" height="3.8" rx=".3" fill="url(#steel)" />
            <circle r="1.43" fill="#222f37" stroke="#b1bbbd" strokeWidth=".16" />
            <circle r=".96" fill="#414d52" />
          </g>
        )}
        {kind === 'led' && <rect x="-.62" y="-.54" width="1.24" height="1.08" rx=".15" fill="#f1f0d4" />}
        {kind === 'unknown' && <circle r=".6" fill="#e2ad58" />}
      </g>
      <text y={labelY} fill="#eefdf6" className="ref" fontSize={small ? 0.88 : 1.04}>
        {ref}
      </text>
      {hot && (
        <rect
          x={-W / 2 - 0.65}
          y={-H / 2 - 0.65}
          width={W + 1.3}
          height={H + 1.3}
          fill="#ffd37b18"
          stroke="#ffbf4d"
          strokeWidth=".19"
          rx=".25"
        />
      )}
    </g>
  )
}
function BoardImage({ zoom, pan, showNet, drag }) {
  const { p, nav, go, analysis, open, selection } = useApp(),
    g = p.g,
    w = g.width,
    h = g.height
  const candidate = p.pending?.action
  const ref = g.parts.find((c) => c.ref === (candidate?.kind === 'key' ? candidate.ref : g.ref))
  const dx = candidate?.kind === 'layout' && ref ? candidate.to - ref.x : 0
  const pick = (selected) => go('board', { selected })
  const places = new Map(g.parts.map((c) => [c.ref, c]))
  const route = (s, i) => {
    const pins = s.ends.map((e) => places.get(e.ref)).filter(Boolean)
    const test = pins.find((c) => c.kind === 'test'),
      rest = pins.filter((c) => c !== test)
    if (!test || rest.length !== 2) return null
    const key = nav.signal === s.name
    return (
      <g
        key={s.name}
        className="route"
        onClick={(e) => {
          e.stopPropagation()
          go('signals', { signal: s.name })
        }}
      >
        <path
          d={
            'M ' +
            rest[0].x +
            ' ' +
            (h - rest[0].y) +
            ' L ' +
            test.x +
            ' ' +
            (h - test.y) +
            ' ' +
            rest[1].x +
            ' ' +
            (h - rest[1].y)
          }
          stroke={key ? '#82e5ff' : '#8cf8dc'}
          strokeWidth={key ? 0.13 : 0.1}
          fill="none"
          strokeDasharray=".46 .28"
          opacity=".82"
        />
        <title>{s.name} · 未布线</title>
      </g>
    )
  }
  const width = w + 12,
    height = h + 11
  const ratioX = w / 56
  const scale = zoom / 100
  return (
    <svg
      className="pcb"
      viewBox={[-6, -4.2, width, height].join(' ')}
      role="group"
      aria-label="PCB 正面布局和位置差异"
      {...drag}
    >
      <defs>
        <linearGradient id="mask" x1="0" x2=".95" y1="0" y2="1">
          <stop stopColor="#176b60" />
          <stop offset=".66" stopColor="#12564e" />
          <stop offset="1" stopColor="#0b4b44" />
        </linearGradient>
        <linearGradient id="steel" x2=".9" y2=".36">
          <stop stopColor="#96abb3" />
          <stop offset=".47" stopColor="#e6eef0" />
          <stop offset=".9" stopColor="#a1b2b7" />
          <stop offset="1" stopColor="#7b9097" />
        </linearGradient>
        <linearGradient id="chip" x2="1" y2="1">
          <stop stopColor="#34404a" />
          <stop offset=".9" stopColor="#172126" />
        </linearGradient>
        <linearGradient id="gold" x2=".55" y2="1">
          <stop stopColor="#ffecad" />
          <stop offset="1" stopColor="#e3a443" />
        </linearGradient>
        <pattern id="fab" patternUnits="userSpaceOnUse" width="1" height="1">
          <circle r=".038" cx=".5" cy=".5" fill="#83b9a7" opacity=".54" />
        </pattern>
        <filter id="cast" x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy=".36" stdDeviation=".55" floodColor="#14372a" floodOpacity=".2" />
        </filter>
      </defs>
      <g
        transform={
          'translate(' +
          pan.x +
          ' ' +
          pan.y +
          ') translate(' +
          w / 2 +
          ' ' +
          h / 2 +
          ') scale(' +
          scale +
          ') translate(' +
          -w / 2 +
          ' ' +
          -h / 2 +
          ')'
        }
      >
        {!g.unbounded && (
          <g className="dims" fill="none" stroke="#8294a6" strokeWidth=".065">
            <path
              d={
                'M0 -.6V-2.8 M' +
                w +
                ' -.6V-2.8 M0 -2.25H' +
                (w / 2 - 4.2) +
                ' M' +
                (w / 2 + 4.2) +
                ' -2.25H' +
                w +
                ' M-.6 0H-3.3 M-.6 ' +
                h +
                'H-3.3 M-2.6 0V' +
                (h / 2 - 4) +
                ' M-2.6 ' +
                (h / 2 + 4) +
                'V' +
                h
              }
            />
            <path
              d={
                'M-.38 -1.87l.76 -.76M' +
                (w - 0.38) +
                ' -1.87l.76 -.76 M-2.98 .38l.76 -.76 M-2.98 ' +
                (h + 0.38) +
                'l.76 -.76'
              }
            />
            <text x={w / 2} y="-2.2">
              {mm(w)} mm
            </text>
            <text transform={'translate(-2.6 ' + h / 2 + ') rotate(-90)'}>{mm(h)} mm</text>
          </g>
        )}
        <rect
          width={w}
          height={h}
          rx={g.readOnly ? 0 : 0.4}
          fill="url(#mask)"
          stroke="#0d3b38"
          strokeWidth=".14"
          filter="url(#cast)"
        />
        <rect
          x=".14"
          y=".14"
          width={w - 0.28}
          height={h - 0.28}
          rx=".28"
          fill="url(#fab)"
          stroke="#438775"
          strokeWidth=".08"
        />
        {g.readOnly &&
          showNet &&
          g.traces?.map((t) => (
            <line
              key={t.id}
              x1={t.x}
              y1={h - t.y}
              x2={t.x2}
              y2={h - t.y2}
              stroke={t.name === nav.signal ? '#ffca68' : t.side === 'top' ? '#77e1c0' : '#69a8ff'}
              strokeLinecap="round"
              strokeWidth={Math.max(0.08, Math.min(2, t.width))}
              opacity={t.side === 'top' ? 0.9 : 0.65}
              onClick={() => t.name && go('signals', { signal: t.name })}
            >
              <title>
                {t.name} · {t.side === 'top' ? '顶层' : '底层'} · {t.width} mm
              </title>
            </line>
          ))}
        {g.readOnly &&
          g.texts?.map((t) => (
            <text
              key={t.id}
              transform={'translate(' + t.x + ' ' + (h - t.y) + ') rotate(' + -t.angle + ')'}
              className="silkLabel"
              fill={selection?.items.some((s) => s.id === t.id) ? '#ffbf4d' : '#e1f3e7'}
              fontSize="1.08"
            >
              {t.text}
            </text>
          ))}
        {g.holes.map(([x, y], i) => (
          <g key={i} transform={'translate(' + x + ' ' + (h - y) + ')'}>
            <circle r="1.68" fill="none" stroke="#c9e0cf" strokeWidth=".12" />
            <circle r="1.39" fill={hole} stroke="#082e2a" strokeWidth=".15" />
            <path d="M-.75 0H.75M0 -.75V.75" stroke="#8699a4" strokeWidth=".064" />
          </g>
        ))}
        {p.kit && (
          <g className="silkLabel" textAnchor="start" fill="#c1ded5">
            <text x="7.3" y="4.8" fontSize="1.26" fontWeight="600">
              {p.kit === 'K1' ? 'LOGGER' : 'HUMIDITY'} / {p.rev.slice(0, 5)}
            </text>
            <path d="M7.3 5.8h9" stroke="#bcdcd0" strokeWidth=".1" />
          </g>
        )}
        {showNet && !g.readOnly && analysis.trace.map(route)}
        {g.parts.map((c) => (
          <g key={c.id} transform={'translate(' + c.x + ' ' + (h - c.y) + ')'}>
            <Package
              part={c}
              hot={
                nav.selected === c.ref ||
                selection?.items.some((t) => t.id === c.id) ||
                candidate?.overlaps.includes(c.ref)
              }
              pick={pick}
            />
          </g>
        ))}
        {g.silk && (
          <text className="silkLabel" fill="#e1f3e7" fontSize="1.12" x={g.silk.x} y={h - g.silk.y}>
            {g.silk.text}
          </text>
        )}
        {candidate && (
          <g className="overlay" pointerEvents="none">
            {candidate.kind !== 'silk' ? (
              <>
                <rect
                  x={candidate.to - (ref.rotation % 180 ? ref.h : ref.w) / 2 - 0.28}
                  y={h - ref.y - (ref.rotation % 180 ? ref.w : ref.h) / 2 - 0.28}
                  width={(ref.rotation % 180 ? ref.h : ref.w) + 0.56}
                  height={(ref.rotation % 180 ? ref.w : ref.h) + 0.56}
                  fill="#82d3ff33"
                  stroke="#a9e2ff"
                  strokeWidth=".17"
                  strokeDasharray=".5 .32"
                />
                <path
                  d={
                    'M' +
                    candidate.to +
                    ' ' +
                    (h - ref.y - 5) +
                    ' V' +
                    (h + 2) +
                    ' M' +
                    ref.x +
                    ' ' +
                    (h - ref.y) +
                    ' V' +
                    (h + 2)
                  }
                  stroke="#b9e5ff"
                  strokeWidth=".1"
                  strokeDasharray=".45 .23"
                />
              </>
            ) : (
              <text fill="#7ce2ff" fontSize="1.12" x={candidate.to} y={h - g.silk.y}>
                {g.silk.text}
              </text>
            )}
            <path
              d={'M' + candidate.from + ' ' + (h + 0.3) + ' v2.15 H' + candidate.to + ' V' + (h + 0.3)}
              fill="none"
              stroke="#2159df"
              strokeWidth=".13"
            />
            <path
              d={
                'M' +
                candidate.to +
                ' ' +
                (h + 2.45) +
                ' l' +
                (candidate.delta < 0 ? 0.7 : -0.7) +
                ' -.39v.78z'
              }
              fill="#2159df"
            />
            <rect
              x={(candidate.to + candidate.from) / 2 - 4.3}
              y={h + 3.35}
              width="8.6"
              height="2.37"
              rx=".48"
              fill="#2159df"
            />
            <text
              x={(candidate.to + candidate.from) / 2}
              y={h + 4.61}
              fill="white"
              fontSize="1.29"
              fontWeight="600"
              dominantBaseline="central"
              textAnchor="middle"
            >
              {candidate.delta > 0 ? '+' : ''}
              {mm(candidate.delta)} mm
            </text>
          </g>
        )}
      </g>
    </svg>
  )
}
export function Canvas() {
  const { p, nav, go, open, run, focus, setFocus, analysis } = useApp()
  const [zoom, Z] = useState(100),
    [showNet, N] = useState(true),
    [pan, P] = useState({ x: 0, y: 0 }),
    [mode, M] = useState(false)
  const moving = useRef(null)
  const drag = mode
    ? {
        style: { cursor: 'grab', touchAction: 'none' },
        onPointerDown: (e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          moving.current = { x: e.clientX, y: e.clientY, pan }
        },
        onPointerMove: (e) => {
          const m = moving.current
          if (!m) return
          const f = e.currentTarget.getScreenCTM().a
          P({ x: m.pan.x + (e.clientX - m.x) / f, y: m.pan.y + (e.clientY - m.y) / f })
        },
        onPointerUp: () => (moving.current = null),
        onPointerCancel: () => (moving.current = null),
      }
    : {}
  if (!p.g)
    return (
      <Empty title="尚未绑定 PCB" detail="导入嘉立创 .epcb2 文件查看器件和网络，或新建一块练习板。">
        <Button tone="primary" onClick={() => open('import', { kind: 'geometry' })}>
          导入 PCB
        </Button>
        <Button onClick={() => open('project')}>新建练习板</Button>
      </Empty>
    )
  const g = p.g
  return (
    <div className="canvasWrap">
      <div className="canvasTools">
        <div className="actions tight">
          <Button
            icon={MousePointer2}
            tone={!mode ? 'selected' : 'ghost'}
            label="选择元件"
            onClick={() => M(false)}
          />
          <Button icon={Hand} tone={mode ? 'selected' : 'ghost'} label="平移画布" onClick={() => M(true)} />
          <i />
          <Button
            icon={Network}
            label={g.readOnly ? '显示或隐藏已读取的双面直线段' : '显示或隐藏飞线'}
            disabled={g.readOnly && !g.traces?.length}
            tone={showNet ? 'selected' : 'ghost'}
            onClick={() => N(!showNet)}
          />
          <Button
            icon={Undo2}
            label="撤回上次工作副本修改"
            disabled={!p.undo?.length}
            tone="ghost"
            onClick={() => run('undo')}
          />
        </div>
        <div className="actions tight">
          <Button icon={ZoomOut} tone="ghost" label="缩小" onClick={() => Z(Math.max(50, zoom - 15))} />
          <button
            className="zoom"
            onClick={() => {
              P({ x: 0, y: 0 })
              Z(100)
            }}
            title="复位"
          >
            {zoom}%
          </button>
          <Button icon={ZoomIn} tone="ghost" label="放大" onClick={() => Z(Math.min(250, zoom + 15))} />
          <i />
          <Button
            icon={Maximize}
            tone="ghost"
            label={focus ? '返回工作台' : '专注画布'}
            onClick={() => setFocus(!focus)}
          />
        </div>
      </div>
      <div className="artboard">
        <BoardImage {...{ zoom, pan, showNet, drag }} />
      </div>
      <div className="legend">
        <span>
          <b className="amber" />
          当前选中
        </span>
        {p.pending && (
          <span>
            <b className="ghostBox" />
            建议位置
          </span>
        )}
        {showNet && !g.readOnly && (
          <span>
            <b className="dash" />
            未布线
          </span>
        )}
        <span className="rightMono">
          {g.readOnly ? (g.traces?.length || 0) + ' 条走线示意 · 只读' : '顶层 · mm'}
        </span>
      </div>
    </div>
  )
}
export function TaskRows({ compact = false }) {
  const { p, roles, open, go } = useApp()
  const tasks = compact
    ? p.tasks.slice(0, 4).sort((a, b) => Number(b.state === 'review') - Number(a.state === 'review'))
    : p.tasks
  return (
    <div className="taskRows">
      {tasks.map((t) => (
        <button key={t.id} className="taskRow" onClick={() => open('task', { id: t.id })}>
          <AgentIcon role={t.role} />
          <b>{roles[t.role]}</b>
          <span className="taskResult">{t.reason || t.result?.summary || t.goal}</span>
          {!compact && (
            <span className="worker">
              {t.worker} · {t.run}/{t.budget}
            </span>
          )}
          <Status state={t.state} />
          <ChevronRight size={15} />
        </button>
      ))}
      {!tasks.length && <Empty title="还没有任务" detail="按需派发布局、采购、固件或样机任务。" />}
    </div>
  )
}
function Inspector() {
  const { p, nav, go, open, run, analysis, roles, selection, replan } = useApp()
  const g = p.g,
    r = p.pending,
    act = r?.action
  const part = g?.parts.find((c) => c.ref === nav.selected) || g?.parts[0]
  const ask =
    r &&
    !['deferred', 'quarantined'].includes(r.state) &&
    (nav.selected === g?.ref || nav.selected === act?.ref)
  const related = analysis.trace.filter((s) => s.ends.some((e) => e.ref === part?.ref))
  if (!part) return null
  return (
    <aside className="inspector">
      <div className="inspectHead">
        <h2>{ask ? '变更审查' : '器件详情'}</h2>
        {ask ? <Status state={r.state} /> : <Tag>顶层视图</Tag>}
      </div>
      <div className="inspectScroll">
        {ask ? (
          <>
            <div className="decisionIntro">
              <h2>
                {act.kind === 'key'
                  ? '调整 ' + act.ref + ' 按键'
                  : act.kind === 'silk'
                    ? '调整 ' + act.ref + ' 丝印'
                    : act.ref +
                      ' 接口对齐 ' +
                      (g.drawings.find((d) => d.x === act.requested)?.name || '') +
                      ' 开孔'}
              </h2>
              <p>
                {act.kind === 'silk'
                  ? '接口位置已更新，文字与接口的相对偏移为 ' + g.silk.delta + ' mm。'
                  : '只改 X 坐标。保留方向、安装孔和其余器件。'}
              </p>
            </div>
            <div className="pair">
              <div>
                <span>当前 X</span>
                <b>
                  {mm(act.from)} <small>mm</small>
                </b>
              </div>
              <ArrowRight size={18} />
              <div>
                <span>建议 X</span>
                <b>
                  {mm(act.to)} <small>mm</small>
                </b>
              </div>
            </div>
            <div className="subBlock">
              <h3>影响范围</h3>
              {r.taskIds
                .map((id) => p.tasks.find((t) => t.id === id))
                .filter(Boolean)
                .map((t) => (
                  <button key={t.id} className="influence" onClick={() => open('task', { id: t.id })}>
                    <AgentIcon role={t.role} />
                    <span>{roles[t.role]}任务</span>
                    <small>{t.role === 'silk' ? '需重新对齐' : '等待确认'}</small>
                    <ChevronRight size={14} />
                  </button>
                ))}
              {!r.taskIds.length && <KeyVal k="单独审批">{act.ref} · X</KeyVal>}
              {p.tasks.some((t) => t.role === 'procurement' && t.state === 'done') && (
                <p className="okLine">
                  <Check size={15} />
                  采购结果可继续使用
                </p>
              )}
              {replan && (
                <Button className="replanButton" onClick={() => open('replan')}>
                  {replan.receipt ? '查看接管后分工' : '接管后重新分工'}
                </Button>
              )}
            </div>
            <div className="subBlock">
              <h3>依据与限制</h3>
              <p className="why">
                <FileText size={15} />
                {r.source}
              </p>
              {act.overlaps.length > 0 ? (
                <Notice tone="warn">区域冲突 · {act.overlaps.join('、')}。请调整坐标。</Notice>
              ) : (
                <p className="warnLine">
                  {act.kind === 'layout' && p.envelope ? analysis.proposedFit.reason : '插拔空间未验证'}
                  。布线与规则需复查。
                </p>
              )}
              {act.warning && <Notice tone="warn">{act.warning}</Notice>}
            </div>
          </>
        ) : (
          <>
            <div className="decisionIntro">
              <h2>
                {part.ref} {g.fixed && part.ref === g.ref ? '· 位置已固定' : ''}
              </h2>
              <p>
                {g.doc} · {part.side === 'top' ? '顶层' : '底层'}
              </p>
            </div>
            <KeyVal k="X / Y">
              {mm(part.x)} / {mm(part.y)} mm
            </KeyVal>
            <KeyVal k="方向">{part.rotation}°</KeyVal>
            <KeyVal k="源对象">
              <code>{short(part.id)}</code>
            </KeyVal>
            {related.map((s) => (
              <button className="influence" key={s.name} onClick={() => go('signals', { signal: s.name })}>
                {s.name} · {s.tests.join(' / ')} <ArrowUpRight size={15} />
              </button>
            ))}
            {p.parts.some((r) => r.ref === part.ref) && (
              <Button onClick={() => go('parts')}>查看物料与报价</Button>
            )}
            {g.readOnly ? (
              <Notice>
                器件按原点标记。仅读取顶、底层直线段，不推断连通性。
                {g.tracesTruncated ? '已截到 6000 段。' : ''}封装、弧线和铺铜以原生编辑器为准。
              </Notice>
            ) : (
              <Button icon={Focus} onClick={() => go('board', { selected: g.ref })}>
                定位 {g.ref} 接口
              </Button>
            )}
            {g.readOnly && (
              <Button icon={Focus} onClick={() => open('selection')}>
                {selection ? '查看嘉立创选区 · ' + selection.items.length : '读取嘉立创选区'}
              </Button>
            )}
            {g.fixed && <Button onClick={() => run('unlock')}>解除 X 固定</Button>}
          </>
        )}
        {r?.state === 'deferred' && (
          <Button icon={Clock} onClick={() => run('resumeReview')}>
            恢复延后提案
          </Button>
        )}
        {g && !g.readOnly && !g.frame && (
          <Notice tone="warn">开孔图纸之间存在冲突。请先选择基准，其他工作可以继续。</Notice>
        )}
        {g && !g.readOnly && (
          <button className="textButton" onClick={() => open('position', { mode: 'constraint' })}>
            <Settings2 size={14} />
            开孔基准与约束
          </button>
        )}
      </div>
      <div className="decisionActions">
        {ask && (
          <>
            <Button
              tone="primary"
              icon={Check}
              disabled={!!act.overlaps.length || !!(act.kind === 'layout' && analysis.proposedFit?.blocked)}
              onClick={() =>
                r.state === 'approved'
                  ? run('apply', { token: r.approval }, '已应用到本地工作副本')
                  : open('decision', { choice: 'approve' })
              }
            >
              {r.state === 'approved' ? '应用到工作副本' : '批准此项'}
            </Button>
            <Button
              icon={Pencil}
              onClick={() =>
                open('position', { mode: act.kind === 'layout' ? 'manual' : 'preview', kind: act.kind })
              }
            >
              我来调整
            </Button>
            <div className="rejectRow">
              <Button tone="ghost" onClick={() => open('decision', { choice: 'reject' })}>
                退回提案
              </Button>
              <Button
                tone="ghost"
                icon={Clock}
                onClick={() => run('decide', { choice: 'defer' }, '已延后，可从决策中心找回')}
              >
                稍后处理
              </Button>
            </div>
          </>
        )}
        {!ask && (
          <>
            <Button tone="primary" icon={Plus} onClick={() => open('dispatch')}>
              从 {part.ref} 发起任务
            </Button>
            {!g.readOnly && (
              <Button onClick={() => open('position', { mode: 'preview' })}>预览 {g.ref} 新位置</Button>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
export function Board() {
  const { p, go, open, focus, nav } = useApp()
  return (
    <div className="boardLayout">
      <div className="boardMain">
        <div className="boardTitle">
          <div>
            <h1>PCB 布局</h1>
            <span>{p.g ? p.g.parts.length + ' 个器件' : '未导入'}</span>
          </div>
          <div className="actions">
            <Button icon={Route} disabled={!p.g} onClick={() => open('detour')}>
              走线
            </Button>
            <Button icon={Box} disabled={!p.g} onClick={() => open('fit')}>
              装配
            </Button>
            <Button tone="ghost" icon={Layers3} onClick={() => go('signals')}>
              原理图
            </Button>
            <Button
              icon={ScanLine}
              onClick={() =>
                open('position', {
                  mode: 'preview',
                  kind: p.g?.parts.find((t) => t.ref === nav.selected)?.kind === 'key' ? 'key' : 'layout',
                })
              }
              disabled={!p.g || p.g.readOnly}
            >
              位置预览
            </Button>
          </div>
        </div>
        <Canvas />
        {!focus && (
          <section className="taskDock">
            <div className="heading">
              <h2>
                协作任务 <small>{p.tasks.length}</small>
              </h2>
              <button className="textButton" onClick={() => go('tasks')}>
                管理任务 <ArrowUpRight size={14} />
              </button>
            </div>
            <TaskRows compact />
          </section>
        )}
      </div>
      {!focus && <Inspector />}
    </div>
  )
}
