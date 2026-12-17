// One rail per alternative. All loads, supply limits and usable capacity refer to this same rail.
import { check, clean, csv } from './sources.mjs'
export const moduleTypes = ['控制器', '传感器', '存储', '显示', '通信', '其他']
export const interfaces = ['I2C', 'SPI', 'UART', 'GPIO', '模拟', '无信号']
export const specFields = {
  rail: '电源 / V',
  io: '逻辑 / V',
  limit: '可供峰值 / mA',
  capacity: '同轨可用容量 / mAh',
  hours: '续航目标 / h',
  ceiling: '单板上限 / 元',
}
export const loadFields = {
  qty: '件数',
  price: '单价 / 元',
  run: '工作 / mA',
  idle: '休眠 / mA',
  duty: '占空比 / %',
  peak: '峰值 / mA',
  vmin: '最低 / V',
  vmax: '最高 / V',
  vio: '逻辑 / V',
}
const electrical = ['run', 'idle', 'duty', 'peak', 'vmin', 'vmax', 'vio']
export const blankBudget = () => ({
  selected: 0,
  options: ['方案 A', '方案 B'].map((name) => ({ name, loads: [] })),
})
export function newLoad() {
  return { name: '', kind: '传感器', bus: 'I2C', qty: 1, authorized: false }
}
const pick = (v, range, label) => check(range.includes(v), label + '不受支持') && v
function numeric(key, val) {
  if (val == null || val === '') return null
  const label = specFields[key] || loadFields[key]
  check(
    ['string', 'number'].includes(typeof val) && /^\d+(\.\d{1,3})?$/.test(String(val)),
    label + ' 需填非负十进制数，最多三位小数',
  )
  const n = +val
  check(n <= (key === 'duty' ? 100 : key === 'qty' ? 10000 : 1000000), label + ' 超出范围')
  if (['qty', 'rail', 'io', 'capacity', 'limit', 'hours', 'vmin', 'vmax', 'vio'].includes(key))
    check(n > 0, label + ' 必须大于零')
  if (key === 'qty') check(Number.isInteger(n), '件数需为整数')
  if (['ceiling', 'price'].includes(key))
    check(Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, '金额最多两位小数')
  return n
}
function shape(o, fields) {
  return Object.fromEntries(Object.keys(fields).map((k) => [k, numeric(k, o[k])]))
}
function normalizeLoad(o) {
  const r = {
    name: clean(o.name, '模块名称', 60),
    kind: pick(o.kind, moduleTypes, '模块类型'),
    bus: pick(o.bus, interfaces, '接口'),
    ...shape(o, loadFields),
    authorized: o.authorized === true,
  }
  if (r.bus === '无信号') r.vio = null
  check(r.qty !== null, '需记录件数')
  check(r.vmin == null || r.vmax == null || r.vmin <= r.vmax, r.name + ' 的电压范围倒置')
  check(
    r.peak == null || r.peak >= Math.max(r.run ?? 0, r.idle ?? 0),
    r.name + ' 峰值不能低于工作或休眠电流',
  )
  return r
}
export function normalizeBudget(value) {
  check(Array.isArray(value?.options) && value.options.length === 2, '需分别提供 A 与 B 两个方案')
  return {
    selected: pick(value.selected, [0, 1], '当前方案'),
    options: value.options.map((o) => {
      check(Array.isArray(o.loads) && o.loads.length <= 40, '每个方案最多比较 40 组负载')
      return {
        name: clean(o.name, '方案名', 60),
        ...shape(o, specFields),
        loads: o.loads.map(normalizeLoad),
      }
    }),
  }
}
export function budgetCSV(text) {
  const rows = csv(text),
    b = blankBudget(),
    seen = {}
  check(rows.length <= 80, '方案表行数超限')
  for (const [i, r] of rows.entries()) {
    const n = ['A', 'B'].indexOf(r.side)
    check(n !== -1, '第 ' + (i + 2) + ' 行方案须为 A 或 B')
    const o = b.options[n]
    const spec = { name: clean(r.option, '方案名', 60), ...shape(r, specFields) }
    if (seen[n]) check(JSON.stringify(spec) === seen[n], '同一方案的供电、成本或续航条件不一致')
    seen[n] = JSON.stringify(spec)
    Object.assign(o, spec)
    // User authorization never comes from a spreadsheet.
    o.loads.push(normalizeLoad({ ...r, authorized: false }))
  }
  check(seen[0] && seen[1], '请同时给出 A 与 B 的输入')
  return normalizeBudget(b)
}
const round = (n) => Math.round(n * 1e6) / 1e6
const knownSum = (rows, k) =>
  rows.length && rows.every((r) => r[k] != null) ? round(rows.reduce((a, r) => a + r[k], 0)) : null
const need = (test, changes, info) => {
  if (test) changes.push(info)
}
function supply(o, m, errors, missing) {
  if (o.rail == null || m.vmin == null || m.vmax == null) missing.push(m.name + ' 需核供电范围')
  else
    need(
      o.rail < m.vmin || o.rail > m.vmax,
      errors,
      m.name + ' 供电不符，核对 ' + m.vmin + '–' + m.vmax + ' V 范围或另选电源',
    )
  if (m.bus !== '无信号') {
    if (o.io == null || m.vio == null) missing.push(m.name + ' 需核接口电平')
    else need(o.io !== m.vio, errors, m.name + ' 电平不符，复核 ' + m.bus + ' 的电平转换与时序')
  }
}
function calculate(o) {
  const missing = [],
    violations = [],
    checks = []
  if (!o.loads.length) missing.push('未录入模块')
  for (const [k, label] of Object.entries(specFields))
    if (o[k] == null && (k !== 'io' || o.loads.some((m) => m.bus !== '无信号'))) missing.push(label)
  const add = (item, method) => checks.push({ source: o.name, item, method, status: '未实测' })
  const rows = o.loads.map((m, i) => {
    const name = m.name + ' #' + (i + 1)
    for (const k of ['run', 'idle', 'duty', 'peak', 'price'])
      if (m[k] == null) missing.push(name + ' · ' + loadFields[k])
    supply(o, m, violations, missing)
    const average = [m.run, m.idle, m.duty].includes(null)
      ? null
      : (m.qty * (m.run * m.duty + m.idle * (100 - m.duty))) / 100
    add(name, '按 ' + (m.duty ?? '待补') + '% 占空比分别测工作、休眠和瞬态电流，核对供电上下限')
    if (m.bus !== '无信号')
      add(name + ' · ' + m.bus, '核对 ' + (m.vio ?? '待补') + ' V 电平、引脚、电气门限与实际通信')
    return {
      name,
      average,
      peak: m.peak == null ? null : m.peak * m.qty,
      fen: m.price == null ? null : Math.round(m.price * 100) * m.qty,
    }
  })
  const current = knownSum(rows, 'average'),
    peak = knownSum(rows, 'peak'),
    fen = knownSum(rows, 'fen')
  const runtime = current > 0 && o.capacity != null ? round(o.capacity / current) : null
  if (current === 0) missing.push('平均电流为零，无法估算续航')
  need(
    peak != null && o.limit != null && peak > o.limit,
    violations,
    '同时峰值超过电源能力 ' + round(peak - o.limit) + ' mA',
  )
  need(
    fen != null && o.ceiling != null && fen > Math.round(o.ceiling * 100),
    violations,
    '单板超预算 ' + ((fen - Math.round(o.ceiling * 100)) / 100).toFixed(2) + ' 元',
  )
  need(
    runtime != null && o.hours != null && o.capacity < current * o.hours,
    violations,
    '估算续航不足 ' + o.hours + ' 小时',
  )
  add(
    '整板工况',
    '在 ' +
      (o.rail ?? '待补') +
      ' V 记录同时峰值、压降、有效容量与 ' +
      (o.hours ?? '待补') +
      ' 小时运行结果',
  )
  add('成本', '按器件数量核对单板金额，补齐未计入的生产及配套费用')
  return { name: o.name, rows, current, peak, fen, runtime, violations, missing, checks, verified: false }
}
export function evaluate(b) {
  const clean = normalizeBudget(b)
  const options = clean.options.map(calculate)
  const delta = {}
  for (const key of ['current', 'peak', 'runtime', 'fen']) {
    const [a, b] = options.map((o) => o[key])
    delta[key] = a == null || b == null ? null : round(b - a)
  }
  return {
    model: '同一电源轨，峰值同时发生。输入已折算到负载侧。',
    selected: clean.selected,
    options,
    delta,
    verified: false,
  }
}
const templateChecks = ['supply-range', 'logic-and-bus', 'load-profile', 'peak-dip', 'bench-retest']
const format = 'boardpilot.module.1'
// Restricted numeric model and enumerated test procedures. Never copy free text, file names, prices or project IDs.
export function shareModule(raw) {
  const m = normalizeLoad(raw)
  check(m.authorized, '需由工程师明确确认模块参数可分享')
  const data = { kind: m.kind, bus: m.bus }
  for (const key of electrical) {
    check(
      m[key] != null || (key === 'vio' && m.bus === '无信号'),
      '分享前请补齐工作、峰值、供电范围和逻辑条件',
    )
    data[key] = m[key]
  }
  return {
    format,
    parameters: data,
    tests: [...templateChecks],
    authorization: 'declared-by-exporter',
    verified: false,
  }
}
export function readModule(raw) {
  check(
    raw?.format === format && raw.parameters && typeof raw.parameters === 'object',
    '请提供 boardpilot.module.1 格式模板',
  )
  const m = normalizeLoad({ ...raw.parameters, name: '导入模块', qty: 1, price: null, authorized: true })
  const expected = shareModule(m)
  const exact = (a, b) =>
    a === b ||
    (a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      Array.isArray(a) === Array.isArray(b) &&
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(b).every((k) => Object.hasOwn(a, k) && exact(a[k], b[k])))
  check(exact(raw, expected), '模板含额外字段、异常值或缺少验证步骤，请核对来源')
  return expected
}
export function assessModule(raw, side) {
  const data = readModule(raw)
  const m = {
    ...data.parameters,
    name: '复用' + data.parameters.kind,
    price: null,
    qty: 1,
    authorized: false,
  }
  const before = calculate(side)
  const problems = [],
    missing = []
  supply(side, m, problems, missing)
  if ((before.peak == null && side.loads.length) || side.limit == null)
    missing.push('核对目标电源峰值和已用电流')
  else if ((before.peak || 0) + m.peak > side.limit) problems.push('叠加后超过供电峰值，调整负载或电源')
  const checks = [
    '核对供电范围、上电次序和纹波',
    '复核 ' + m.bus + ' 接口、电平、引脚和时序',
    '复测工作与休眠电流',
    '测同时峰值与压降',
    '在目标板复测功能与续航',
  ]
  return {
    module: m,
    problems,
    missing,
    checks,
    allowed: !problems.length && !missing.length,
    verified: false,
  }
}
