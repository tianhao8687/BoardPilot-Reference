import{contactPins}from'../core/retest.mjs'
import React, { useState } from 'react'
import { FileUp, RotateCcw, Activity, Focus } from 'lucide-react'
import {
  Modal,
  Field,
  Button,
  Tag,
  Notice,
  Empty,
  Download,
  Table,
  KeyVal,
  useApp,
  short,
  bytes64,
  stamp,
} from './shared'
const colors = ['#075adc', '#d86620']
const f = (x) => String(+Number(x).toPrecision(5))
const title = (m) =>
  m.sample + ' · ' + m.signal + ' / ' + m.point + ' · ' + m.device + ' / ' + m.channel + ' · ' + m.name
function Wave({ m, compare }) {
  const set = compare ? [m, compare] : [m]
  const high = Math.max(...set.map((v) => v.max)),
    low = Math.min(...set.map((v) => v.min))
  const a = Math.min(...set.map((v) => v.time.from)),
    b = Math.max(...set.map((v) => v.time.until))
  const X = (x) => 64 + 635 * ((x - a) / (b - a || 1)),
    Y = (y) => 204 - 169 * ((y - low) / (high - low || 1))
  const [pos, P] = useState(null)
  const axis = [0, 0.25, 0.5, 0.75, 1]
  const nearest = (t) => t.display.reduce((u, v) => (Math.abs(v[0] - pos) < Math.abs(u[0] - pos) ? v : u))
  const move = (e) => {
    const pts = e.currentTarget.createSVGPoint()
    pts.x = e.clientX
    pts.y = e.clientY
    const t = pts.matrixTransform(e.currentTarget.getScreenCTM().inverse())
    P(Math.max(a, Math.min(b, a + ((t.x - 64) / 635) * (b - a))))
  }
  return (
    <div className="wave">
      <div className="waveLegend">
        {set.map((t, i) => (
          <span key={t.id} style={{ color: colors[i] }}>
            {t.sample}　{t.channel}　{t.condition || '条件未知'}
          </span>
        ))}
      </div>
      <svg
        viewBox="0 0 750 244"
        role="img"
        aria-label={m.kind === 'uart' ? '串口记录耗时对比，红点为返回错误' : '电压随采样时间变化'}
        onPointerMove={move}
        onPointerLeave={() => P(null)}
      >
        {axis.map((k) => (
          <g key={k} stroke="#d7e2f1" strokeWidth="1">
            <path d={'M64 ' + (204 - 169 * k) + ' H699 M' + (64 + k * 635) + ' 35V204'} />
            <text stroke="none" fill="#476180" fontSize="12" x={64 + k * 635} y="225" textAnchor="middle">
              {f(a + (b - a) * k)}
            </text>
            <text stroke="none" fill="#476180" fontSize="12" x="53" y={208 - 169 * k} textAnchor="end">
              {f(low + (high - low) * k)}
            </text>
          </g>
        ))}
        <text fontSize="12" x="15" y="18" fill="#476180">
          {m.unit === 'V' ? '电压 / V' : '耗时 / μs'}
        </text>
        <text fontSize="12" x="726" y="18" fill="#476180" textAnchor="end">
          时间 / μs
        </text>
        {set.map((t, i) => (
          <g key={t.id}>
            {t.kind === 'scope' && (
              <polyline
                fill="none"
                points={t.display.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}
                stroke={colors[i]}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeDasharray={i ? '6 3' : undefined}
              />
            )}
            {t.display.length < 55 || t.kind === 'uart'
              ? t.display.map(([x, y, s], j) => (
                  <circle
                    key={j}
                    cx={X(x)}
                    cy={Y(y)}
                    fill={s != null && s !== 1 ? '#dc3545' : colors[i]}
                    r={t.kind === 'uart' ? 5 : 2.5}
                  />
                ))
              : null}
          </g>
        ))}
        {pos !== null && (
          <g>
            <path d={'M' + X(pos) + ' 35 V204'} stroke="#637693" strokeDasharray="3 3" />
            {set.map((t, i) => {
              const pt = nearest(t)
              return (
                <circle
                  key={i}
                  cx={X(pt[0])}
                  cy={Y(pt[1])}
                  r="5"
                  stroke={colors[i]}
                  strokeWidth="2"
                  fill="white"
                />
              )
            })}
          </g>
        )}
      </svg>
      <div className="waveLegend">
        {pos == null
          ? '移动指针查看最近显示点。统计按全部原始样点计算。'
          : set.map((t, i) => {
              const [x, y] = nearest(t)
              return (
                <span key={t.id} style={{ color: colors[i] }}>
                  {t.sample} · {f(x)} μs　{f(y)} {t.unit}
                </span>
              )
            })}
      </div>
    </div>
  )
}
function Load({ uart, done }) {
  const { p, analysis, run, go, toast, open } = useApp()
  const [kind, K] = useState(uart ? 'uart' : 'scope'),
    serial = kind === 'uart'
  const [sid, S] = useState(p.samples[0]?.id || ''),
    sample = p.samples.find((t) => t.id === sid)
  const [file, F] = useState(),
    [device, D] = useState(''),
    [channel, C] = useState('C1'),
    [pair, T] = useState(''),
    [confirmed, Confirm]=useState(false),
    [condition, H] = useState(''),
    [calibration, B] = useState(''),
    [capture, A] = useState(''),
    [exercise, E] = useState(true)
  const points = analysis.trace.flatMap((t) => t.tests.map((pt) => ({ signal: t.name, point: pt })))
  if(!serial)for(const t of contactPins(p))if(!points.some(v=>v.point===t.point&&v.signal===t.signal))points.push({point:t.point,signal:t.signal,contact:t.key,port:t.port})
  const choice = serial
    ? points.find((t) => t.signal === 'SDA' && t.point === 'TP2')
    : points.find((t) => t.point + ' ' + t.signal === pair) || points[0]
  const ready = !serial || (analysis.probe.state === 'bound' && sample?.build === analysis.probe.id)
  const submit = async () => {
    try {
      if (file.size > 8388608) return toast('单个文件上限 8 MB', true)
      const ok = await run(
        'measure',
        {
          kind,
          device,
          channel: serial ? 'UART0' : channel,
          condition,
          calibration,
          capturedAt: capture,
          exercise,
          point:choice.point,signal:choice.signal,
          ...(choice.contact?{contact:choice.contact,confirmContact:confirmed}:{}),
          sample: sid,
          part: sample.part,
          build: sample.build,
          epoch: sample.epoch,
          name: file.name,
          base64: await bytes64(file),
        },
        '已保存原文与采样条件',
        p.id,
        true,
      )
      if (ok) done(ok.p.measurements[0].id)
    } catch (e) {
      toast(e.message, true)
    }
  }
  return (
    <>
      <div className="tabs">
        <button
          aria-pressed={!serial}
          onClick={() => {
            Confirm(false)
            K('scope')
            F(null)
          }}
        >
          波形 CSV
        </button>
        <button
          aria-pressed={serial}
          onClick={() => {
            Confirm(false)
            K('uart')
            F(null)
          }}
        >
          BP1 串口
        </button>
      </div>
      {!sample ? (
        <Empty title="还没有样机" detail="请在样机与验证里登记板号、实装和固件构建号。">
          <Button onClick={() => go('bench')}>登记样机</Button>
        </Empty>
      ) : (
        <>
          <div className="fields">
            <Field label="样机与构建">
              <select value={sid} onChange={(e) => {S(e.target.value);Confirm(false)}}>
                {p.samples.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.part} · {s.build}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="网络与测试点">
              <select
                value={choice ? choice.point + ' ' + choice.signal : ''}
                disabled={serial}
                onChange={(e) => {T(e.target.value);Confirm(false)}}
              >
                {!choice && <option value="">无唯一测试点</option>}
                {points.map((v, i) => (
                  <option key={i} value={v.point + ' ' + v.signal}>
                    {v.signal} / {v.point}{v.contact?' · '+v.port+' · 器件引脚':''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {!ready && (
            <>
              <Notice tone="warn">
                串口需要本板关联 {analysis.probe.id}，且样机实装构建号必须相同。只在核实实物后登记。
              </Notice>
              <div className="actions wrap">
                <Button onClick={() => open('probe')}>核对固件构建</Button>
                <Button onClick={() => go('bench')}>返回样机</Button>
              </div>
            </>
          )}
          <Notice>
            {serial
              ? '需要 BP1,READY 开始行。按设备开机后的微秒计数读取，红点表示返回值异常。'
              : '例如 Time (s),C1 (V),C2 (V)。只接收明确单位的时间和电压，保留负时间与非等间隔记录。'}
          </Notice>
          <div className="fields">
            <Field
              label="设备编号"
              value={device}
              onChange={(e) => D(e.target.value)}
              placeholder="仪器或串口采集设备"
            />
            <Field
              label="通道"
              disabled={serial}
              value={serial ? 'UART0' : channel}
              onChange={(e) => {C(e.target.value);Confirm(false)}}
            />
            <Field
              label="测量条件"
              value={condition}
              onChange={(e) => H(e.target.value)}
              placeholder="供电、工况与探头倍率"
            />
            <Field
              label="校准记录"
              value={calibration}
              onChange={(e) => B(e.target.value)}
              placeholder="证书编号，空白时标为缺失"
            />
            <Field
              label="采集时间，带时区"
              value={capture}
              onChange={(e) => A(e.target.value)}
              placeholder="2026-12-17T09:00:00+08:00"
            />
            <Field label="测量原件">
              <input key={kind} type="file" onChange={(e) => {F(e.target.files[0]);Confirm(false)}} />
            </Field>
          </div>
          {choice?.contact&&<label className="reviewConsent"><input type="checkbox" checked={confirmed} onChange={e=>Confirm(e.target.checked)}/>已确认原件通道与 {sample.id} 的 {choice.signal} / {choice.point} 实际测量位置相符。原生网表只说明连接关系。</label>}
          <label className="reviewConsent">
            <input type="checkbox" checked={exercise} onChange={(e) => E(e.target.checked)} />
            练习或来源待核。仅确认来自实物时取消勾选，内置样例始终标注为合成数据。
          </label>
          <Button
            tone="primary"
            icon={FileUp}
            disabled={!choice || (choice?.contact&&!confirmed) || !device.trim() || (!serial && !channel.trim()) || !file || !ready}
            onClick={submit}
          >
            保存并查看测量
          </Button>
        </>
      )}
      <div className="actions wrap">
        {(serial ? ['uart-exercise.txt'] : ['scope-a.csv', 'scope-b.csv']).map((f) => (
          <Download key={f} type="scopeExample" hash={f} name={f}>
            样例 {f}
          </Download>
        ))}
      </div>
    </>
  )
}
function Review({ m, h, other, setOther }) {
  const { p, analysis, go, run } = useApp()
  const [reason, R] = useState('')
  const entries = p.measurements
  const choices = entries.filter(
    (t) =>
      t.id !== m.id &&
      !t.retired &&
      t.kind === m.kind &&
      t.point === m.point &&
      t.signal === m.signal &&
      t.net === m.net,
  )
  const second = choices.find((t) => t.id === other)
  const check = (row) => analysis.readings[entries.findIndex((t) => t.id === row.id)]
  const changes = second
    ? [
        ['样机', 'sample'],
        ['构建', 'build'],
        ['实装', 'part'],
        ['条件', 'condition'],
        ['通道', 'channel'],
        ['设备', 'device'],
        ['校准', 'calibration'],
      ]
        .filter(([k, v]) => m[v] !== second[v])
        .map(([k]) => k)
    : []
  return (
    <>
      <div className="fields">
        <Field label="当前测量">
          <select value={m.id} onChange={(e) => h(e.target.value)}>
            {entries.map((t) => (
              <option key={t.id} value={t.id}>
                {t.retired ? '已撤销 · ' : ''}
                {title(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="对照测量">
          <select
            value={second?.id || ''}
            onChange={(e) => setOther(e.target.value)}
            disabled={!!m.retired}
          >
            <option value="">不叠加</option>
            {choices.map((t) => (
              <option key={t.id} value={t.id}>
                {title(t)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {m.retired ? (
        <Notice tone="warn">原关联已撤销 · {m.retired.reason}，以下记录只供追溯。</Notice>
      ) : (
        <div className="actions wrap">
          <Tag tone={check(m).obsolete ? 'bad' : 'warn'}>
            {check(m).obsolete ? '需复测' : m.exercise ? '合成输入' : '待核原件'}
          </Tag>
          <span>{check(m).reasons.join(' · ')}</span>
        </div>
      )}
      {!m.retired && <Wave key={m.id + second?.id} m={m} compare={second} />}
      {second && (
        <Notice tone="warn">
          变化项有 {changes.join('、') || '无已知差异'}。按记录自身时间坐标叠加，没有校准对时。
          {check(second).reasons.join(' · ')}。不能据此认定故障原因。
        </Notice>
      )}
      <Table heads={['样机 / 实装', '测点', '原单位', '样点', '最小 / 最大', '均值', '时间步长 μs']}>
        {[m, second].filter(Boolean).map((t) => (
          <tr key={t.id}>
            <td>
              {t.sample} / {t.part}
            </td>
            <td>{t.point}</td>
            <td>{t.sourceUnits.join(' / ')}</td>
            <td>{t.n}</td>
            <td>
              {f(t.min)} / {f(t.max)} {t.unit}
            </td>
            <td>
              {f(t.mean)} {t.unit}
            </td>
            <td>
              {t.time.min == null
                ? '单条'
                : t.time.uniform
                  ? f(t.time.min)
                  : f(t.time.min) + ' – ' + f(t.time.max)}
            </td>
          </tr>
        ))}
      </Table>
      {m.kind === 'uart' && (
        <Notice tone={m.errors ? 'warn' : 'info'}>
          收到 1 字节 {m.read} 次，错误 {m.errors} 次。I²C0 · {m.hz} Hz，未验证字节含义。
        </Notice>
      )}
      <p>
        {m.name} · {short(m.hash)} · {m.build} · {m.calibration || '校准未知'} ·{' '}
        {m.capturedAt || '采集时间未知'}
      </p>
      <div className="actions wrap">
        <Button icon={Focus} onClick={() => go('board', { selected: m.contact?.ref||m.point })}>
          定位 {m.point}
        </Button>
        <Button onClick={() => go('signals', { signal: m.signal })}>核对 {m.signal}</Button>
        <Download hash={m.hash} name={m.name}>
          下载测量原件
        </Download>
        <Download type="measureReport" name="measurements.json">
          导出测量记录
        </Download>
      </div>
      {!m.retired && (
        <details>
          <summary>关联错误，保留原件并撤销</summary>
          <div className="actions wrap">
            <Field label="撤销理由" value={reason} onChange={(e) => R(e.target.value)} />
            <Button
              icon={RotateCcw}
              disabled={!reason.trim()}
              onClick={() => run('retireMeasure', { id: m.id, reason }, '已撤销关联', p.id, true)}
            >
              撤销关联
            </Button>
          </div>
        </details>
      )}
    </>
  )
}
export function MeasurementDialog() {
  const { p, dialog } = useApp(),
    entries = p.measurements || []
  const [adding, A] = useState(!entries.length || !!dialog.uart),
    [sel, S] = useState(entries[0]?.id),
    [other, O] = useState('')
  const m = entries.find((t) => t.id === sel) || entries[0]
  const select = (id) => {
    S(id)
    O('')
    A(false)
  }
  return (
    <Modal title="测量与复测" wide>
      <div className="heading wrap">
        <div className="tabs wrap">
          <button aria-pressed={!adding} disabled={!m} onClick={() => A(false)}>
            记录对照 · {entries.length}
          </button>
          <button aria-pressed={adding} onClick={() => A(true)}>
            导入测量
          </button>
        </div>
        <Tag>只读原件 · 未签核</Tag>
      </div>
      {adding ? (
        <Load done={select} uart={dialog.uart} />
      ) : (
        <Review key={m.id} m={m} h={select} other={other} setOther={O} />
      )}
    </Modal>
  )
}
