import { readFileSync } from 'node:fs'
import { check, clean, number, int, trace, csv } from '../core/sources.mjs'
import { finger, now, id } from './store.mjs'
import { sha } from './eda.mjs'
import { probeView } from './probe.mjs'
const files = ['scope-a.csv', 'scope-b.csv', 'uart-exercise.txt']
export function exampleMeasurement(key) {
  check(files.includes(key), '没有这个内置记录')
  return [key, readFileSync('fixtures/' + key)]
}
const finite = (v, label) => {
  check(
    typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim()),
    label + ' 缺值或非十进制数',
  )
  return number(v, label, -1e12, 1e12)
}
const real = (n) => Number(n.toPrecision(10))
const verifyTimes = (t) => {
  check(t.length >= 2 && t.length <= 30000, '每条记录需要 2 到 30000 个样点')
  const steps = t.slice(1).map((x, i) => x - t[i])
  check(
    steps.every((v) => v > 0 && Number.isFinite(v)),
    '时间必须逐点递增，设备重启请另存一段',
  )
  const min = real(Math.min(...steps)),
    max = real(Math.max(...steps))
  return { from: t[0], until: t.at(-1), min, max, uniform: max - min <= Math.abs(max) * 1e-6, unit: 'us' }
}
// Select extrema of each bucket in acquisition order. Do not average away short spikes.
function outline(values) {
  if (values.length <= 480) return values
  const selected = new Set([0, values.length - 1])
  const size = Math.ceil(values.length / 230)
  for (let i = 0; i < values.length; i += size) {
    let lo = i,
      hi = i
    for (let k = i; k < Math.min(i + size, values.length); k++) {
      if (values[k][1] < values[lo][1]) lo = k
      if (values[k][1] > values[hi][1]) hi = k
    }
    selected.add(lo)
    selected.add(hi)
  }
  return [...selected].sort((a, b) => a - b).map((i) => values[i])
}
function stats(values) {
  const times = values.map((a) => a[0]),
    y = values.map((a) => a[1]),
    mean = real(y.reduce((s, v) => s + v, 0) / values.length)
  return {
    n: values.length,
    time: verifyTimes(times),
    min: Math.min(...y),
    max: Math.max(...y),
    mean,
    display: outline(values),
  }
}
export function parseScope(text, channel) {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/)
  const start = lines.findIndex((l) => l.trim() && !/^\s*#/.test(l))
  check(start >= 0, '没有数据行')
  const rows = csv(lines.slice(start).join('\n')),
    cols = Object.keys(rows[0])
  const t = /^Time\s*[\[(](s|ms|us|µs|μs|ns)[\])]$/i.exec(cols[0])
  check(t, '首列需要 Time (s)、Time (ms)、Time (us) 或 Time (ns)')
  const key = cols.filter((c) => c.replace(/\s*[\[(](?:mV|V)[\])]$/i, '').trim() === channel)
  const u = key.length === 1 && /[\[(](mV|V)[\])]$/i.exec(key[0])
  check(u, '该通道不存在、名称重复或没有电压单位')
  const factor = { s: 1e6, ms: 1000, us: 1, µs: 1, μs: 1, ns: 0.001 }[t[1].toLowerCase()]
  const values = rows.map((r, i) => [
    real(finite(r[cols[0]], '第 ' + (start + i + 2) + ' 行时间') * factor),
    real(finite(r[key[0]], '第 ' + (start + i + 2) + ' 行电压') * (u[1].toLowerCase() === 'v' ? 1 : 0.001)),
  ])
  return {
    kind: 'scope',
    unit: 'V',
    sourceUnits: [t[1], u[1]],
    columns: [cols[0], key[0]],
    ...stats(values),
  }
}
export function parseBP1(text) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split(','))
  const header = rows.shift()
  check(
    header.length === 7 && header.slice(0, 5).join(',') === 'BP1,READY,I2C0,8,9' && header[6] === '0x44',
    '缺 BP1 开始行或引脚、设备地址不符',
  )
  const hz = int(header[5], 'I²C 时钟', 1, 1000000)
  check(rows.length > 0 && rows.length <= 30000, '没有通信记录或超过 30000 行')
  let read = 0
  const values = rows.map((t) => {
    check(
      t.length === 10 && t[0] === 'BP1' && t.slice(2, 7).join(',') === header.slice(2).join(','),
      '串口行字段、总线、针脚、时钟或地址变化，请拆分文件',
    )
    const start = int(t[1], '设备起始时间', 0, Number.MAX_SAFE_INTEGER)
    const ret = int(t[7], 'SDK 返回值', -1000, 1)
    int(t[9], '返回字节', 0, 255)
    if (ret === 1) read++
    return [start, int(t[8], '耗时', 0, 1e8), ret]
  })
  const base =
    values.length === 1
      ? {
          n: 1,
          min: values[0][1],
          max: values[0][1],
          mean: values[0][1],
          display: values,
          time: {
            unit: 'us',
            from: values[0][0],
            until: values[0][0],
            uniform: false,
            min: null,
            max: null,
          },
        }
      : stats(values)
  return {
    kind: 'uart',
    hz,
    read,
    errors: values.length - read,
    unit: 'us',
    sourceUnits: ['us', 'us'],
    ...base,
  }
}
const identity = (p, t) =>
  finger([p.id, p.rev, p.variant, p.g?.doc, p.files.pcb?.hash, p.files.sch?.hash, t.name, t.tests, t.pin])
export function measurementState(p, r) {
  const sample = p.samples.find((t) => t.id === r.sample),
    signal = trace(p).find((t) => t.name === r.signal && t.tests.includes(r.point))
  const stale =
    !sample ||
    !signal ||
    r.net !== identity(p, signal) ||
    sample.build !== r.build ||
    sample.part !== r.part ||
    sample.epoch !== r.epoch
  const reasons = []
  if (stale) reasons.push('板、构建、测试点或实装已变化，需复测')
  if (
    r.kind === 'uart' &&
    (probeView(p).state !== 'bound' || r.elf !== p.probe?.elf || r.build !== p.probe?.id)
  )
    reasons.push('参考构建不再匹配')
  if (!r.calibration) reasons.push('缺校准信息')
  else reasons.push('校准为人工声明，未独立核验')
  if (!r.condition) reasons.push('缺测量条件')
  if (!r.capturedAt) reasons.push('缺采集时间')
  if (r.exercise) reasons.push('合成输入，非实测')
  return { obsolete: stale || reasons.includes('参考构建不再匹配'), reasons, physical: 'unchecked' }
}
export function addMeasurement(db, p, d) {
  check(['scope', 'uart'].includes(d.kind), '不支持的测量类型')
  const sample = check(
    p.samples.find((t) => t.id === d.sample),
    '请选择已登记的样机',
  )
  check(
    sample.epoch === d.epoch && sample.build === d.build && sample.part === d.part,
    '实装或软件变化，请重新核对测量条件',
  )
  const signal = check(
    trace(p).find((t) => t.name === d.signal && t.tests.includes(d.point)),
    '找不到所选网络与测试点',
  )
  check(
    signal.pcb && signal.sch && signal.tests.length === 1 && signal.pin !== null,
    '请先核对双侧网络和唯一测试点',
  )
  const channel = clean(d.channel, '通道', 40),
    device = clean(d.device, '设备编号', 80)
  const raw = Buffer.from(d.base64, 'base64')
  check(raw.length > 0 && raw.length <= 8 * 1024 * 1024, '测量文件为空或超过 8 MB')
  const text = new TextDecoder('utf8', { fatal: true }).decode(raw)
  const name = clean(d.name, '文件名', 100)
  check(!/[\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..', '文件名非法')
  const stamp = d.capturedAt ? clean(d.capturedAt, '采集时间', 55) : null
  if (stamp)
    check(
      /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(stamp) &&
        Number.isFinite(Date.parse(stamp)),
      '使用带时区的 ISO 采集时间',
    )
  const hash = sha(raw),
    exercise =
      d.exercise !== false ||
      files.some((f) => sha(exampleMeasurement(f)[1]) === hash) ||
      /generated exercise/i.test(text.slice(0, 240))
  const condition = d.condition ? clean(d.condition, '测试条件', 180) : null,
    calibration = d.calibration ? clean(d.calibration, '校准记录', 120) : null
  const uart = d.kind === 'uart'
  if (uart)
    check(
      probeView(p).state === 'bound' &&
        p.probe.id === sample.build &&
        d.signal === 'SDA' &&
        d.point === 'TP2',
      'BP1 需要绑定的参考构建、相同样机构建号和 SDA / TP2',
    )
  const stat = uart ? parseBP1(text) : parseScope(text, channel)
  const items = (p.measurements ??= [])
  check(items.length < 150, '工作区测量过多，请分版归档')
  check(
    !items.some((t) => t.hash === hash && t.channel === channel && !t.retired),
    '同一原文与通道已关联，不能重复报作另一台样机。先撤销原关联',
  )
  const entry = {
    ...stat,
    id: id(),
    hash: db.put(raw),
    name,
    device,
    channel,
    exercise,
    capturedAt: stamp,
    condition,
    calibration,
    board: p.board,
    rev: p.rev,
    variant: p.variant,
    sample: sample.id,
    part: sample.part,
    epoch: sample.epoch,
    build: sample.build,
    signal: signal.name,
    net: identity(p, signal),
    point: d.point,
    elf: uart ? p.probe.elf : null,
    at: now(),
    production: false,
  }
  items.unshift(entry)
  return (
    '记录 ' +
    sample.id +
    ' ' +
    entry.point +
    ' ' +
    channel +
    ' · ' +
    entry.n +
    ' 条 · 原件 ' +
    hash.slice(0, 10)
  )
}
export function retireMeasurement(p, d) {
  const r = check(
    p.measurements?.find((m) => m.id === d.id && !m.retired),
    '关联记录已变化',
  )
  r.retired = { at: now(), reason: clean(d.reason, '撤销理由', 180) }
  return '撤销关联 ' + r.sample + ' ' + r.point + ' · ' + r.retired.reason
}
export function measureReport(p) {
  return {
    format: 'boardpilot.capture.1',
    production: false,
    items: (p.measurements || []).map((m) => ({ ...m, check: measurementState(p, m) })),
  }
}
