import React, { useState } from 'react'
import { Box, FileDown, RotateCcw } from 'lucide-react'
import {
  Modal,
  Button,
  Notice,
  Field,
  KeyVal,
  Tag,
  Table,
  Empty,
  Import,
  Download,
  Evidence,
  useApp,
  mm,
} from './shared'
const names = { clear: '全程分离', near: '需核余量', hit: '有干涉', unknown: '未检查' }
const roles = { shell: '外壳', obstacle: '障碍物', plug: '插头' }
function ModelView({ model, result, distance, angle }) {
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad)
  const project = ([x, y, z]) => [
    x * c - y * s,
    -(x * s + y * c) * 0.59 - z * 0.807,
    -(x * s + y * c) * 0.807 + z * 0.59,
  ]
  const translation = result.x + model.bias
  const current = model.plug.points.map(([x, y, z]) => [x + translation, y - model.stroke + distance, z])
  const options = [...model.solids, { ...model.plug, points: current }]
  const space = options
    .flatMap((o) => o.points)
    .concat(
      current.flatMap(([x, y, z]) => [
        [x, y - distance, z],
        [x, y - distance + model.stroke, z],
      ]),
    )
  const coords = space.map(project)
  const bounds = (k) => [Math.min(...coords.map((v) => v[k])), Math.max(...coords.map((v) => v[k]))]
  const [x0, x1] = bounds(0),
    [y0, y1] = bounds(1)
  const scale = Math.min(650 / (x1 - x0), 251 / (y1 - y0))
  const pos = (point) => {
    const [x, y, d] = project(point)
    return [352 + (x - (x0 + x1) / 2) * scale, 143 + (y - (y0 + y1) / 2) * scale, d]
  }
  const polygons = []
  const colors = {
    plug: ['#0e5ab7', '#428ce0', '#74adf2'],
    shell: ['#8d9cac', '#a6b8c8', '#d5e0ea'],
    obstacle: ['#b5721c', '#e49a26', '#ffca6d'],
    collision: ['#bc3145', '#ee5460', '#ff9397'],
  }
  options.forEach((body, i) => {
    const interval = result.rows[i]?.contact
    const touching = interval && distance >= interval.from && distance <= interval.until
    const color = colors[touching ? 'collision' : body.role]
    const vertices = body.points.map(pos)
    for (const face of body.faces) {
      const tri = face.map((k) => vertices[k])
      const a = face.map((k) => body.points[k]),
        u = a[1].map((n, j) => n - a[0][j]),
        v = a[2].map((n, j) => n - a[0][j])
      const N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const h = N.map((n) => Math.abs(n)),
        tone = h[2] > h[0] + h[1] ? 2 : h[1] >= h[0] ? 1 : 0
      polygons.push({
        points: tri.map(([x, y]) => x + ',' + y).join(' '),
        t: tri.reduce((sum, p) => sum + p[2], 0) / 3,
        fill: color[tone],
        opacity: body.role === 'shell' ? 0.84 : 0.97,
      })
    }
  })
  const guide = (x, y) => pos([x, y, 0]).slice(0, 2).join(',')
  return (
    <svg
      className="fitSvg"
      viewBox="0 0 704 285"
      role="img"
      aria-label="装配三维投影，蓝色插头沿正 Y 方向插入。灰色外壳，琥珀色障碍，碰撞物体变红。"
    >
      <defs>
        <pattern id="fit-dots" patternUnits="userSpaceOnUse" width="14" height="14">
          <circle cx="3" cy="3" r=".9" fill="#c3d3e6" />
        </pattern>
      </defs>
      <rect width="704" height="285" fill="url(#fit-dots)" />
      <polyline
        points={guide(translation, -model.stroke) + ' ' + guide(translation, 3)}
        stroke="#3b72af"
        strokeDasharray="5 4"
        strokeWidth="1.3"
      />
      {polygons
        .sort((a, b) => a.t - b.t)
        .map((r, i) => (
          <polygon
            key={i}
            points={r.points}
            fill={r.fill}
            stroke={r.fill}
            opacity={r.opacity}
            strokeWidth=".45"
          />
        ))}
      <text x="17" y="23" fontSize="12" fill="#476180">
        +Y　直线插入
      </text>
      <text x="683" y="23" fontSize="12" textAnchor="end" fill="#395672">
        {result.ref}　X {mm(result.x)} mm
      </text>
    </svg>
  )
}
function Probe({ m, r }) {
  const ordered = [...r.rows].sort((a, b) => (a.guard?.from ?? Infinity) - (b.guard?.from ?? Infinity))
  const first = ordered[0]?.guard
  const [value, D] = useState(first ? (first.from + first.until) / 2 : r.stroke),
    [angle, V] = useState(-29)
  const collisions = r.rows.filter((v) => v.state !== 'clear')
  return (
    <>
      <div className="fitView">
        <ModelView model={m} result={r} angle={angle} distance={value} />
        <div className="fitKey">
          <span>插头</span>
          <span>外壳</span>
          <span>障碍</span>
          <span>当前接触</span>
        </div>
      </div>
      <div className="fields">
        <Field label={'推进行程　' + mm(value) + ' / ' + r.stroke + ' mm'}>
          <input
            type="range"
            min="0"
            max={r.stroke}
            value={value}
            step="0.01"
            onChange={(e) => D(+e.target.value)}
          />
        </Field>
        <Field label={'水平视角　' + angle + '°'}>
          <input
            type="range"
            min="-85"
            max="85"
            step="1"
            value={angle}
            onChange={(e) => V(+e.target.value)}
          />
        </Field>
      </div>
      <div className="actions wrap">
        <Tag tone={r.blocked ? 'warn' : 'blue'}>{names[r.state]}</Tag>
        <span>
          {r.reason}
          {first ? ' · ' + ordered[0].body + '　' + mm(first.from) + ' 至 ' + mm(first.until) + ' mm' : ''}
        </span>
        {collisions.length > 0 && (
          <Button onClick={() => D(first ? (first.from + first.until) / 2 : r.first)}>定位首处风险</Button>
        )}
      </div>
      <Table heads={['部件', '角色', '行程判断', '涉及区间 / mm', '终点']}>
        {ordered.map((v) => (
          <tr key={v.body}>
            <td>{v.body}</td>
            <td>{roles[v.role]}</td>
            <td>
              <Tag tone={v.state === 'hit' ? 'bad' : v.state === 'near' ? 'warn' : 'ok'}>
                {names[v.state]}
              </Tag>
            </td>
            <td>{v.guard ? mm(v.guard.from) + ' – ' + mm(v.guard.until) : '—'}</td>
            <td>{v.guard?.seated ? (v.contact?.seated ? '接触' : '需复核') : '分离'}</td>
          </tr>
        ))}
      </Table>
      <p>
        按整个行程核对封闭凸体，接触也拦截。余量 {r.margin}{' '}
        mm，余量筛查偏保守。单一方向刚性移动，未考虑变形、线缆与实物公差。可旋转投影和拖动行程，表格结果不随视角变化。
      </p>
    </>
  )
}
export function FitDialog() {
  const { p, analysis, run } = useApp(),
    m = p.envelope
  const [preview, choose] = useState(!!analysis.proposedFit),
    [reason, setReason] = useState('')
  const r = (preview && analysis.proposedFit) || analysis.fit
  return (
    <Modal title="装配干涉检查" wide>
      <div className="heading">
        <div className="actions wrap">
          <Import kind="envelope">导入三维包</Import>
          {m && (
            <Download type="fit" name="assembly-review.json">
              导出检查记录
            </Download>
          )}
        </div>
        <Evidence kind="envelope" />
      </div>
      {!m ? (
        <>
          <Empty
            title="未检查插拔空间"
            detail="导入包含基准文件和三维实体的 ZIP。需要一个插头、分块的外壳和障碍物。"
          />
          <Notice>
            当前项目 {p.board} · Rev.{p.rev}，板框 {p.g.width} × {p.g.height}{' '}
            mm。使用顶面左下板角作为原点，插头朝 +Y 直线插入。支持二进制 STL 凸块。
          </Notice>
          {p.kit === 'K1' && p.rev === 'B' && (
            <>
              <p>可下载本机合成练习包，核对后原样导入。它们只适用于练习板 C2 场景。</p>
              <div className="actions wrap">
                {[
                  ['hit', '中途干涉'],
                  ['near', '余量不足'],
                  ['pass', '间隙对照'],
                ].map(([key, label]) => (
                  <Download key={key} type="fitExample" hash={key} name={'fit-' + key + '.zip'}>
                    {label}
                  </Download>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <div className="heading">
            <div className="tabs">
              <button aria-pressed={!preview || !analysis.proposedFit} onClick={() => choose(false)}>
                当前 {analysis.fit.x ?? '—'} mm
              </button>
              {analysis.proposedFit && (
                <button aria-pressed={preview} onClick={() => choose(true)}>
                  候选 {analysis.proposedFit.x ?? '—'} mm
                </button>
              )}
            </div>
            <Tag>{m.name}</Tag>
          </div>
          {r.rows ? <Probe key={r.source + r.x} m={m} r={r} /> : <Notice tone="warn">{r.reason}</Notice>}
          <details>
            <summary>资料有误，交给结构工程师</summary>
            <p>
              只有确认资料不适用时才撤下，原因会进入历史。撤下后回到未检查，旧批准立即失效，不能作为放行依据。
            </p>
            <div className="actions wrap">
              <Field label="撤下原因" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button
                icon={RotateCcw}
                disabled={!reason.trim()}
                onClick={() =>
                  run('retireFit', { hash: p.files.envelope.hash, reason }, '已记录撤下原因，装配未检查')
                }
              >
                撤下此模型
              </Button>
            </div>
          </details>
        </>
      )}
    </Modal>
  )
}
