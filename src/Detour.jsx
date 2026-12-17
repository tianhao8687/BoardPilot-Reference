import React, { useState } from 'react'
import { Route, RotateCcw } from 'lucide-react'
import { useApp, Modal, Button, Download, Field, Notice, Tag, Empty, short, mm } from './shared'
import { detour, admissible } from '../core/detour.mjs'
import ref from '../fixtures/detour/report.json'
const coord = ([x, y]) => x + ', ' + y
function Path({ plan }) {
  const { source: s, points, rule: r } = plan
  const x0 = s.x,
    x1 = s.x2,
    y0 = Math.min(...points.map((p) => p[1]), r.bottom),
    y1 = Math.max(...points.map((p) => p[1]), r.top)
  const scale = Math.min(615 / (x1 - x0), 140 / (y1 - y0)),
    X = (x) => 360 + (x - (x0 + x1) / 2) * scale,
    Y = (y) => 110 - (y - (y0 + y1) / 2) * scale
  const pos = ([x, y]) => [X(x), Y(y)].join(',')
  const width = Math.min(18, Math.max(3, s.width * scale))
  return (
    <>
      <div className="fitView routeFig">
        <svg role="img" aria-label="原直线经过禁布区，候选以四十五度绕行" viewBox="0 0 720 212">
          <defs>
            <pattern id="detDots" patternUnits="userSpaceOnUse" width="12" height="12">
              <circle cx="3" cy="3" r=".95" fill="#bed0e6" />
            </pattern>
            <pattern
              id="detStripes"
              patternUnits="userSpaceOnUse"
              width="10"
              height="10"
              patternTransform="rotate(35)"
            >
              <rect width="10" height="10" fill="#ffecd0" />
              <path d="M0 0V10" stroke="#f6cf92" strokeWidth="4" />
            </pattern>
          </defs>
          <rect width="720" height="212" fill="url(#detDots)" />
          <rect
            x={X(r.left)}
            y={Y(r.top)}
            width={(r.right - r.left) * scale}
            height={(r.top - r.bottom) * scale}
            fill="url(#detStripes)"
            stroke="#b97a26"
            strokeWidth="1.4"
          />
          <path
            d={'M' + X(s.x) + ' ' + Y(s.y) + ' H' + X(s.x2)}
            stroke="#857568"
            strokeDasharray="6 5"
            strokeWidth="2.5"
          />
          <polyline
            points={points.map(pos).join(' ')}
            stroke="#2265c8"
            strokeWidth={width}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map(([x, y], i) => (
            <circle
              key={i}
              cx={X(x)}
              cy={Y(y)}
              r={i === 0 || i === points.length - 1 ? 8 : 3}
              fill="#fff"
              stroke="#1b55a6"
              strokeWidth="2.3"
            />
          ))}
          <text x="17" y="22" fontSize="13" fill="#3f5b7f">
            {s.name}　·　顶层　{mm(s.width)} mm
          </text>
          <text x="700" y="22" textAnchor="end" fontSize="13" fill="#3f5b7f">
            线长　{plan.lengthBefore} → {plan.lengthAfter} mm
          </text>
        </svg>
        <div className="fitKey">
          <span>绕行建议</span>
          <span>原直线</span>
          <span>附加禁布区</span>
        </div>
      </div>
      <details>
        <summary>查看 {points.length} 个控制点和复核范围</summary>
        <p className="mono">mm　{points.map((t) => '(' + coord(t) + ')').join(' → ')}</p>
        <p>区域左下角和右上角为 {plan.region.join('，')} mm。</p>
      </details>
    </>
  )
}
function Control() {
  const { before, after } = ref
  return (
    <>
      <Notice>独立对照工程 · J3 保持在 32 mm。下方记录只对应这两份自绘副本，当前工程不受影响。</Notice>
      <Path plan={ref.plan} />
      <div className="routeStats">
        {[
          ['外加禁布区交叉', before.externalKeepout + ' → ' + after.externalKeepout],
          ['区域外改动', ref.outsideRegionDelta + ' 处'],
          ['原生规则错误', before.violations + ' → ' + after.violations],
          ['未连通飞线', before.unconnected + ' → ' + after.unconnected],
        ].map(([a, b]) => (
          <div key={a}>
            <span>{a}</span>
            <strong>{b}</strong>
          </div>
        ))}
      </div>
      <p>
        嘉立创重新打开副本。{before.lines} 段变为 {after.lines} 段，另外 {ref.unchangedTraces} 段不变。
        {after.endpoints.length} 个网络端点一致。附加禁布区单独核对，未作实板验证。
      </p>
      <div className="actions wrap">
        {[
          ['before', '原始对照板'],
          ['after', '重布副本'],
          ['report', '前后核对表'],
        ].map(([hash, label]) => (
          <Download
            key={hash}
            type="detour"
            hash={hash}
            name={'route-' + hash + (hash === 'report' ? '.json' : '.zip')}
          >
            {label}
          </Download>
        ))}
      </div>
    </>
  )
}
const preset = (t) => {
  const mid = (t.x + t.x2) / 2,
    d = (t.x2 - t.x) / 7,
    f = (n) => Math.round(n * 1000) / 1000
  return {
    left: f(mid - d),
    right: f(mid + d),
    bottom: f(t.y - 0.4),
    top: f(t.y + 0.4),
    gap: 0.25,
    offset: 1,
    direction: 'down',
  }
}
function Plan({ p, lines }) {
  const [id, setId] = useState(lines[0].id)
  const source = lines.find((t) => t.id === id),
    [rule, set] = useState(() => preset(source))
  const edit = (k) => (e) => set({ ...rule, [k]: e.target.value })
  let plan, error
  try {
    plan = detour(p.g, id, rule)
  } catch (e) {
    error = e.message
  }
  return (
    <>
      <div className="actions wrap">
        <Tag>只读 · {short(p.files.geometry.hash)}</Tag>
        <span>源文件 {p.files.geometry.name}</span>
      </div>
      <Field label="选择顶层水平直线">
        <select
          value={id}
          onChange={(e) => {
            const line = lines.find((t) => t.id === e.target.value)
            setId(line.id)
            set(preset(line))
          }}
        >
          {lines.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}　({t.x}, {t.y}) → ({t.x2}, {t.y2})　·　{t.width} mm
            </option>
          ))}
        </select>
      </Field>
      <div className="routeInputs">
        {[
          ['left', '左界 X'],
          ['right', '右界 X'],
          ['bottom', '下界 Y'],
          ['top', '上界 Y'],
          ['gap', '最小间隙'],
          ['offset', '绕行偏移'],
        ].map(([k, label]) => (
          <Field
            key={k}
            label={label + ' / mm'}
            type="number"
            step=".01"
            value={rule[k]}
            onChange={edit(k)}
          />
        ))}
        <Field label="绕行方向">
          <select value={rule.direction} onChange={edit('direction')}>
            <option value="down">向下</option>
            <option value="up">向上</option>
          </select>
        </Field>
        <Button icon={RotateCcw} onClick={() => set(preset(source))}>
          重设
        </Button>
      </div>
      {error ? (
        <Notice tone="warn">{error}。请调整参数或交回原生编辑器。</Notice>
      ) : (
        <>
          <Path plan={plan} />
          <div className="actions wrap">
            <Download
              type="routePlan"
              hash={{ id, rule, source: p.files.geometry.hash }}
              name="route-plan.json"
              tone="primary"
            >
              导出重布建议
            </Download>
            <Tag tone="warn">未跑原生规则</Tag>
          </div>
        </>
      )}
      <p>
        初始禁布区仅示意，请按图纸填写顶面左下角基准的毫米坐标。算法只比较已读顶层直线、线宽与矩形区域。焊盘、过孔、弧线、铺铜和导通请在嘉立创副本复核。不会改写原板。
      </p>
    </>
  )
}
export function DetourDialog() {
  const { p } = useApp()
  const lines = (p.g.traces || [])
    .filter((t) => admissible(p.g, t))
    .sort((a, b) => b.x2 - b.x - (a.x2 - a.x))
  const [live, choose] = useState(!!p.files.geometry)
  return (
    <Modal title="局部重布" wide>
      <div className="heading">
        <div className="tabs">
          <button aria-pressed={live} onClick={() => choose(true)}>
            当前板
          </button>
          <button aria-pressed={!live} onClick={() => choose(false)}>
            已核对样例
          </button>
        </div>
        <Tag>单线段 · 45°</Tag>
      </div>
      {!live ? (
        <Control />
      ) : lines.length ? (
        <Plan p={p} lines={lines} />
      ) : (
        <Empty
          title="没有可处理的水平线段"
          detail="新建空白项目，导入含矩形板框的 .epcb2 文件。支持向右、未锁定且有网络名称的顶层水平直线。已截断或锁定信息不全时需人工处理。"
        >
          <Button icon={Route} onClick={() => choose(false)}>
            查看已核对样例
          </Button>
        </Empty>
      )}
    </Modal>
  )
}
