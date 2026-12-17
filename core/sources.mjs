import {readPrice,economics,computeOrder,assemblyOf,omitted} from './pricing.mjs'
import{activeConfig,resolvePorts}from'./pin-config.mjs'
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
function purchaseTerms(row) {
  const declared=row.price_breaks||row['阶梯价分']||''
  const thresholds=declared?declared.split('|'):[]
  check(thresholds.length <= 30, '阶梯数量最多 30 档')
  let last = 1
  const breaks = thresholds.map((raw) => {
    check(/^\d+:\d+(?:\.\d{1,4})?$/.test(raw), '阶梯格式为 数量:单价分，多档用 | 隔开')
    const [count,fen]=raw.split(':')
    const threshold=Number(count)
    check(threshold > last, '阶梯按数量递增，首档用基础报价')
    last = threshold
    return { threshold: int(threshold, '阶梯数量', 2, 1e9), ...readPrice(fen,null) }
  })
  return {
    ...economics(row),
    moq: int(row.moq || 1, '最少起订', 1, 1e7),
    multiple: int(row.multiple || 1, '整包倍数', 1, 1e7),
    lossBps: int(row.loss_bps || 0, '损耗附加比例', 0, 10000),
    assembly: optional(row.assembly_stock, (v) => int(v, '可贴库存', 0, 1e8)),
    breaks,
  }
}
export function parseParts(text) {
  const seen = new Set()
  return csv(text).map((row, i) => {
    const ref = clean(column(row, 'ref', '位号', 'Designator'), '位号'),
      part = clean(column(row, 'part', '料号', '型号', 'Manufacturer Part', 'Supplier Part'), '料号')
    check(!seen.has(JSON.stringify([ref.toUpperCase(),part.toUpperCase()])), '同一位号和料号重复，请拆分报价或选择唯一来源')
    seen.add(JSON.stringify([ref.toUpperCase(),part.toUpperCase()]))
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
    const fitted=column(row,'fitted','装配')||'yes'
    check(/^(?:yes|no|true|false|1|0|dnp|装|不装|实装|装配)$/i.test(fitted),'装配状态不明，请明确是否实装')
    check(!/[;,，；、\s]/.test(ref),'报价每行一个位号，合并位号请拆开后重试')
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
      ...readPrice(unit,column(row, 'unit_cny', '单价元')),
      date,
      status,
      bias,
      source: column(row, 'source', '来源') || '',
      dnp: /^(?:0|no|false|DNP|不装)$/i.test(fitted),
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
export function quoteForSets(p,quantity=p.lot){
  const boards=quantity*assemblyOf(p)?.boards
  return Number.isSafeInteger(boards)&&boards>0&&boards<=1e6?quote(p.parts,p.ref,boards,omitted(p,p.ref)):[]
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
      const page=column(r,'page','图页')||''
      const space=(r.scope||'global').trim()
      const unit=column(r,'unit','单元')||''
      const physical=column(r,'pad','焊盘')||''
      const logical=column(r,'pin','引脚','Pin')
      const state=r.state||(!net?'suspect':'connected')
      check(['local','global'].includes(space),'未知网络作用域，请选择 local 或 global')
      check(['connected','suspect','missing','nc','unknown'].includes(state),'引脚状态不明确，请核对记录 '+(i+1))
      const issue=space==='local'&&!page?'局部网络缺少图页':unit&&!physical?'多单元符号缺少物理焊盘号':
         state==='connected'&&!net?'已连接行缺网名':net&&state==='nc'?'明确未连接的引脚仍有网名':''
      insert(net,column(r,'ref','位号','Designator'),physical||logical,i+2,{
        board:clean(column(r,'board','板卡')||scope.board,'板卡',128),
        page:page?clean(page,'图页',160):scope.page,
        state:issue?'unknown':state,
        scope:space,
        ...(unit?{unit:clean(unit,'单元'),logicalPin:netPin(logical),physical:physical||null}:{}),
        ...(issue?{issue}:{})
      })
    })
  check(rows.length > 0 && rows.length <= 40000, '未发现端点或端点过多')
  const assigned=new Map()
  for(const row of rows){
    if(!row.unit||!row.physical)continue
    const token=JSON.stringify([row.board,row.ref,row.physical])
    const prior=assigned.get(token)
    if(prior){
       prior.issue=row.issue='同一物理焊盘被多个单元声明，需工程师确认'
       prior.state=row.state='unknown'
    }else assigned.set(token,row)
  }
  return rows
}
export const endpoint = (r) =>
  /\./.test(r.ref) || /\./.test(r.pin) ? '位号「' + r.ref + '」 引脚「' + r.pin + '」' : r.ref + '.' + r.pin
// Escape delimiters so the literal global name 'A/B' never collides with local B on page A.
const scopeSegment=value=>String(value).replaceAll('%','%25').replaceAll('/','%2F')
export const networkKey=r=>r.scope==='local'?scopeSegment(r.sourcePage||r.page)+'/'+scopeSegment(r.name):scopeSegment(r.name)
export function groups(rows, board) {
  const map = new Map()
  for (const r of rows.filter((r) => r.name && r.board === board && r.state === 'connected')) {
    const key = networkKey(r)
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
  const signature = (rows) => JSON.stringify([rows[0]?.scope==='local'?(rows[0].sourcePage||rows[0].page):null,rows.map(identity).sort()])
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
    if (added.length || removed.length || signature(old) !== signature(next)){
      // Multiple physical lands can share a designator and pin number.
      const counts=new Map()
      for(const [rows,field]of [[old,'sch'],[next,'pcb']])for(const row of rows){
        const k=identity(row)
        if(!counts.has(k))counts.set(k,{endpoint:endpoint(row),sch:[],pcb:[]})
        counts.get(k)[field].push(row.line)
      }
      const multiplicity=[...counts.values()].filter(t=>t.sch.length&&t.pcb.length&&t.sch.length!==t.pcb.length)
      delta.push({ name, added, removed, ...(multiplicity.length?{multiplicity}:{}) })
    }
  }
  for (const [name, ends] of b)
    if (!a.has(name) && !used.has(name)) delta.push({ name, added: ends.map(endpoint), removed: [] })
  return delta
}
export const pinText=value=>value==null?'未核实':typeof value==='number'?'GPIO'+value:String(value)
export function trace(p) {
  const scoped=activeConfig(p)
  let bound=[]
  if(scoped)try{bound=resolvePorts(p,scoped).pins}catch{/* Unverified targets stay unknown. */}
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
    const hw=bound.find(t=>t.net===name)
    if(hw&&!foreign.has(name)&&!changed.has(name)&&diff){
       const line=hw.source.line,source=lines[line-1],value=hw.source.pin,pin=hw.port
       return {name,ends,macro:'BP_'+hw.signal+'_PIN',pin,value,line,source,reason:'',mismatch:pin!==value,
           bound:scoped.key,proposed:source.replace(value,pin),tests:tests.map(t=>t.ref),pcb:pcb.get(name),sch:sch.get(name)}
    }
    const macro = name + '_PIN'
    const hit = readable.get(macro)
    let reason = ''
    if (foreign.has(name) || name.includes('/') || ends.some(t=>t.scope==='local')) reason = '同名网络或局部网络，需手工选板与图页'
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
          ' → 复核 ' +
          pinText(r.value) +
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
