import Papa from 'papaparse'
import { createTwoFilesPatch } from 'diff'
export function check(ok, msg) {
  if (!ok) throw Error(msg)
  return ok
}
export function number(n, what = '数值', min = 0, max = 1e7) {
  check(
    n != null && String(n).trim() !== '' && Number.isFinite(Number(n)) && +n >= min && +n <= max,
    what + ' 超出范围或为空',
  )
  return Number(n)
}
export function int(n, what, min = 0, max = 10000000) {
  const v = number(n, what, min, max)
  check(Number.isSafeInteger(v), what + ' 要填整数')
  return v
}
export function clean(s, what = '标识', len = 80) {
  check(
    typeof s === 'string' &&
      s.trim() &&
      s.length <= len &&
      !/[\u0000-\u001f]/.test(s) &&
      !['__proto__', 'constructor', 'prototype'].includes(s.trim()),
    what + ' 为空、过长或含非法字符',
  )
  return s.trim()
}
export function csv(text) {
  const result = Papa.parse(text.replace(/^\uFEFF/, '').replace(/^[\r\n]+|[\r\n]+$/g, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (v) => v.trim(),
    transform: (v) => v.trim(),
    delimitersToGuess: [',', '\t', ';'],
  })
  check(result.data.length && result.data.length <= 30000, '表格无数据或超过 30000 行')
  check(
    !result.errors.length && !result.meta.renamedHeaders,
    '列数、引号或表头有误，检查第 ' + (2 + (result.errors[0]?.row ?? 0)) + ' 行',
  )
  return result.data
}
const column = (row, ...keys) => keys.map((k) => row[k]).find((c) => c != null)
const optional = (v, f) => (v == null || v === '' ? null : f(v))
function price(v) {
  check(/^\d+(\.\d{1,2})?$/.test(v), '单价须为非负人民币金额，最多两位小数')
  return int(Math.round(Number(v) * 100), '单价', 0, 10000000)
}
function purchaseTerms(row) {
  const thresholds = (row.price_breaks || '').split('|').filter(Boolean)
  check(thresholds.length <= 30, '阶梯数量最多 30 档')
  let last = 1
  const breaks = thresholds.map((raw) => {
    check(/^\d+:\d+$/.test(raw), '阶梯格式为 数量:单价分，多档用 | 隔开')
    const [threshold, fen] = raw.split(':').map(Number)
    check(threshold > last, '阶梯按数量递增，首档用基础报价')
    last = threshold
    return { threshold: int(threshold, '阶梯数量', 2, 1e9), fen: int(fen, '阶梯价') }
  })
  return {
    moq: int(row.moq || 1, '最少起订', 1, 1e7),
    multiple: int(row.multiple || 1, '整包倍数', 1, 1e7),
    lossBps: int(row.loss_bps || 0, '损耗附加比例', 0, 10000),
    assembly: optional(row.assembly_stock, (v) => int(v, '可贴库存', 0, 1e8)),
    breaks,
  }
}
function computeOrder(p, demand, today) {
  const expired = !!p.date && p.date < today,
    denied = ['denied', '无权查询'].includes(p.status),
    eol = ['EOL', '停产'].includes(p.status)
  const known = !denied && !expired
  const { moq = 1, multiple = 1, lossBps = 0, assembly = null, breaks = [] } = p
  const extra = Math.ceil((demand * lossBps) / 10000)
  const order = demand === 0 ? 0 : Math.ceil(Math.max(demand + extra, moq) / multiple) * multiple
  const tier = breaks.filter((v) => v.threshold <= order).at(-1)
  const fen = known ? (tier?.fen ?? p.fen) : null
  const stock = known ? p.stock : null
  const cost = order === 0 ? 0 : fen == null ? null : order * fen
  if (cost !== null) check(Number.isSafeInteger(cost), '金额过大，拆批后再算')
  const gap = order === 0 ? 0 : stock == null ? null : Math.max(0, order - stock)
  const assemblyGap =
    demand === 0 ? 0 : !known || assembly == null ? null : Math.max(0, demand + extra - assembly)
  const availability = !demand
    ? '不装'
    : denied
      ? '无权查询'
      : eol
        ? '停产'
        : expired
          ? '报价过期'
          : gap == null
            ? '库存未知'
            : gap
              ? '缺 ' + gap + ' 颗'
              : '账面足量'
  return {
    ...p,
    order,
    extra,
    tier: tier?.threshold ?? 1,
    assembly: known ? assembly : null,
    assemblyGap,
    fen,
    stock,
    demand,
    expired,
    availability,
    cost,
    gap,
  }
}
export function parseParts(text) {
  const seen = new Set()
  return csv(text).map((row, i) => {
    const ref = clean(column(row, 'ref', '位号', 'Designator'), '位号'),
      part = clean(column(row, 'part', '料号', '型号', 'Manufacturer Part', 'Supplier Part'), '料号')
    check(!seen.has(ref + '|' + part), '同一位号和料号重复，请拆分报价或选择唯一来源')
    seen.add(ref + '|' + part)
    const unit = column(row, 'unit_fen', '单价分'),
      date = column(row, 'valid_until', '有效期') || ''
    if (date)
      check(
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().startsWith(date),
        '有效期须为 YYYY-MM-DD',
      )
    const qty = int(column(row, 'qty', '每板', 'Quantity') || 1, '单板数量', 1, 10000)
    const status = column(row, 'status', '状态') || 'catalog'
    const bias = column(row, 'dc_bias', '偏压资料') || null
    return {
      ...purchaseTerms(row),
      line: i + 2,
      ref,
      part,
      qty,
      pack: column(row, 'package', '封装', 'Footprint') || '',
      nominal: column(row, 'nominal', '标称', 'Value') || '',
      stock: optional(column(row, 'stock', '库存'), (v) => int(v, '库存', 0, 100000000)),
      fen:
        unit != null
          ? optional(unit, (v) => int(v, '单价分'))
          : optional(column(row, 'unit_cny', '单价元'), price),
      date,
      status,
      bias,
      source: column(row, 'source', '来源') || '',
      dnp: /^(?:0|no|false|DNP|不装)$/i.test(column(row, 'fitted', '装配') || 'yes'),
    }
  })
}
export function quote(
  rows,
  ref,
  lot,
  dnp = false,
  today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10),
) {
  int(lot, '批量', 1, 1000000)
  const choices = rows.filter((p) => p.ref === ref)
  const base = choices[0]
  if (!base) return []
  const demand = dnp || base.dnp ? 0 : base.qty * lot
  const reference = computeOrder(base, demand, today)
  return choices.map((p) => {
    const q = p === base ? reference : computeOrder(p, demand, today)
    const delta = q.cost == null || reference.cost == null ? null : q.cost - reference.cost
    return { ...q, delta, equivalence: p === base ? '原料' : p.bias ? '待工程师复核' : '缺偏压资料' }
  })
}
export function netName(name) {
  if (name == null || name === '') return ''
  check(clean(name, '网络名', 320) === name, '网络名首尾含空格，需在源工程核对')
  return name
}
export function netPin(pin) {
  check(typeof pin === 'string' || Number.isSafeInteger(pin), '引脚序号格式不正确')
  return clean(String(pin), '引脚')
}
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
export function parseNet(text, scope) {
  const rows = []
  const insert = (name, ref, pin, line, extra = {}) =>
    rows.push({
      name: netName(name),
      ref: clean(ref, '位号'),
      pin: netPin(pin),
      line,
      board: scope.board,
      page: scope.page,
      state: name ? 'connected' : 'suspect',
      ...extra,
    })
  if (/^\s*\{/.test(text)) {
    const board = JSON.parse(text)
    check(record(board.components), '需要 JLCEDA 导出网表，找不到 components')
    for (const [uid, c] of Object.entries(board.components)) {
      check(record(c) && record(c.props), '器件属性格式不正确')
      const ref = c.props.Designator
      if (c.pinInfoMap == null) {
        insert('', ref, '?', uid, { state: 'missing' })
        continue
      }
      check(record(c.pinInfoMap), '引脚表格式不正确')
      for (const [num, p] of Object.entries(c.pinInfoMap)) {
        check(record(p), '引脚记录格式不正确')
        insert(p.net, ref, p.number ?? num, uid + '/pinInfoMap/' + num, { uid })
      }
    }
  } else
    csv(text).forEach((r, i) => {
      const net = column(r, 'net', '网络', 'Net') || ''
      insert(net, column(r, 'ref', '位号', 'Designator'), column(r, 'pin', '引脚', 'Pin'), i + 2, {
        board: column(r, 'board', '板卡') || scope.board,
        page: column(r, 'page', '图页') || scope.page,
        state: r.state || (!net ? 'suspect' : 'connected'),
        scope: r.scope || 'global',
      })
    })
  check(rows.length > 0 && rows.length <= 40000, '未发现端点或端点过多')
  return rows
}
export const endpoint = (r) =>
  /\./.test(r.ref) || /\./.test(r.pin) ? '位号「' + r.ref + '」 引脚「' + r.pin + '」' : r.ref + '.' + r.pin
export function groups(rows, board) {
  const map = new Map()
  for (const r of rows.filter((r) => r.name && r.board === board && r.state === 'connected')) {
    const key = r.scope === 'local' ? r.page + '/' + r.name : r.name
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(r)
  }
  return map
}
export function netDiff(left, right, board) {
  if (!left.length || !right.length) return null
  const a = groups(left, board),
    b = groups(right, board)
  const delta = [],
    used = new Set()
  if (!a.size && !b.size) return null
  // Index unpaired nets once. Ref and pin remain separate even if either contains a dot.
  const identity = (r) => JSON.stringify([r.ref, r.pin])
  const signature = (rows) => JSON.stringify(rows.map(identity).sort())
  function unmatched(left, right) {
    const byPins = new Map()
    for (const [name, rows] of left)
      if (!right.has(name)) {
        const key = signature(rows)
        byPins.set(key, byPins.has(key) ? null : name)
      }
    return byPins
  }
  const before = unmatched(a, b),
    after = unmatched(b, a)
  for (const [name, old] of a) {
    if (!b.has(name)) {
      const key = signature(old),
        found = after.get(key)
      if (found && before.get(key) === name) {
        delta.push({ name, renamed: found, added: [], removed: [] })
        used.add(found)
        continue
      }
    }
    const next = b.get(name) || []
    const left = new Set(old.map(identity)),
      right = new Set(next.map(identity))
    const removed = old.filter((r) => !right.has(identity(r))).map(endpoint)
    const added = next.filter((r) => !left.has(identity(r))).map(endpoint)
    if (added.length || removed.length || signature(old) !== signature(next))
      delta.push({ name, added, removed })
  }
  for (const [name, ends] of b)
    if (!a.has(name) && !used.has(name)) delta.push({ name, added: ends.map(endpoint), removed: [] })
  return delta
}
export function trace(p) {
  const board = p.board,
    sch = groups(p.sch, board),
    pcb = groups(p.pcb, board),
    diff = netDiff(p.sch, p.pcb, board)
  const lines = p.fw.text.split(/\r?\n/)
  const conditional =
    lines.some((x) => /^\s*#\s*(?:if|elif|else|undef)/.test(x)) || /\/\*|\\\r?\n/.test(p.fw.text)
  const keys = new Set([...sch.keys(), ...pcb.keys()])
  const foreign = new Set([...p.sch, ...p.pcb].filter((r) => r.board !== board).map((r) => r.name))
  const changed = new Set((diff || []).flatMap((d) => [d.name, d.renamed]))
  const definitions = new Map(),
    readable = new Map()
  for (const [i, s] of lines.entries()) {
    const name = s.match(/^\s*#\s*define\s+(\w+)/)?.[1]
    if (!name) continue
    definitions.set(name, (definitions.get(name) || 0) + 1)
    const m = s.match(/^(\s*#\s*define\s+)(\w+)(\s+)(\d+)(\s*(?:\/\/.*)?)$/)
    if (m && !readable.has(name)) readable.set(name, { s, i, m })
  }
  return [...keys].map((name) => {
    const ends = pcb.get(name) || sch.get(name),
      gpio = ends.filter((r) => /^GPIO\d+$/i.test(r.pin)),
      tests = ends.filter((r) => /^TP\d+/i.test(r.ref))
    const macro = name + '_PIN'
    const hit = readable.get(macro)
    let reason = ''
    if (foreign.has(name) || name.includes('/')) reason = '同名网络或局部网络，需手工选板与图页'
    else if (new Set((sch.get(name) || []).map((row) => row.sourcePage).filter(Boolean)).size > 1)
      reason = '同一网络跨原理图页，需先核对局部和全局网络'
    else if (!sch.has(name) || !pcb.has(name) || !diff || changed.has(name)) reason = '缺少双侧一致网表'
    else if (
      gpio.length !== 1 ||
      tests.length !== 1 ||
      [sch.get(name), pcb.get(name)].some((a) => new Set(a.map(endpoint)).size !== a.length)
    )
      reason = 'GPIO 或测试点不唯一'
    else if (!p.fw.target || conditional || !hit || definitions.get(macro) !== 1)
      reason = '需指定目标并提供已展开的单一宏定义'
    const pin = gpio.length === 1 ? Number(gpio[0].pin.slice(4)) : null
    const value = !reason ? Number(hit.m[4]) : null
    const mismatch = !reason && value !== pin
    const proposed = mismatch ? hit.m[1] + macro + hit.m[3] + pin + hit.m[5] : null
    return {
      name,
      ends,
      macro,
      pin,
      value,
      mismatch,
      reason,
      tests: tests.map((r) => r.ref),
      line: hit ? hit.i + 1 : null,
      source: hit?.s,
      proposed,
      pcb: pcb.get(name),
      sch: sch.get(name),
    }
  })
}
export function patchText(p) {
  const changes = trace(p)
    .filter((r) => r.mismatch)
    .sort((a, b) => a.line - b.line)
  check(changes.length, '没有能唯一定位的冲突，未生成补丁')
  if (p.keep === 'firmware')
    return changes
      .map(
        (r) =>
          r.name +
          ' · ' +
          r.ends.map(endpoint).join(' / ') +
          ' → 复核 GPIO' +
          r.value +
          ' 的复用、电平、共享总线和重布，原理图与 PCB 同步后重跑检查',
      )
      .join('\n')
  const file = p.fw.name.replace(/[^\w.-]/g, '_')
  const lines = p.fw.text.split('\n')
  for (const r of changes) lines[r.line - 1] = r.proposed + (lines[r.line - 1].endsWith('\r') ? '\r' : '')
  return createTwoFilesPatch('a/' + file, 'b/' + file, p.fw.text, lines.join('\n'), '', '', { context: 3 })
}
export function requirements(text) {
  const items = []
  text.split(/\r?\n/).forEach((line, i) =>
    line
      .split(/[。；;]/)
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((s) => {
        const kind = /未知|缺少|待确认|不详/.test(s)
          ? '未知'
          : /必须|不得|禁止|至少/.test(s)
            ? '硬约束'
            : /偏好|尽量|优先/.test(s)
              ? '偏好'
              : '目标'
        items.push({
          source: s,
          line: i + 1,
          text: s,
          kind,
          verify:
            kind === '未知'
              ? '补充来源并由工程师确认'
              : /续航|电池/.test(s)
                ? '实测负载和可用容量，再做持续运行试验'
                : /尺寸|mm|开孔/.test(s)
                  ? '核对基准与实测尺寸'
                  : '设计复核并记录实测条件',
        })
      }),
  )
  check(items.length && items.length <= 300, '需求为空或超过 300 条，请分段')
  return items
}
export function power(plan) {
  const missing = [!plan.current && '平均电流或负载曲线', !plan.capacity && '可用容量'].filter(Boolean)
  const hours = missing.length
    ? null
    : number(plan.capacity, '可用容量', 0.001) / number(plan.current, '平均电流', 0.000001)
  return { missing, hours, verified: false }
}
export function parseLogs(text) {
  return csv(text).map((r, i) => {
    check(r.result || r['结果'], '第 ' + (i + 2) + ' 行缺少 result / 结果')
    return {
      sample: r.sample || r['板号'] || '',
      build: r.build || r['构建'] || '',
      part: r.part || r['实装'] || '',
      channel: r.channel || '',
      condition: r.condition || '',
      point: r.point || '',
      result: r.result || r['结果'],
      line: i + 2,
      unit: r.unit || '',
      time: r.time || '',
    }
  })
}
