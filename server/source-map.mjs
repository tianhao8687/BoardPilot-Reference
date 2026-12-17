import {symbolLookup,combined,unitAddress,missingUnitPins} from './symbol.mjs'
// .enet provides actual electrical data. A drawing name or a coincident reference never proves a net.
import { check, clean, parseNet } from '../core/sources.mjs'
import { readEDADocuments } from '../core/board.mjs'
export function singleDocument(text, type) {
  const bundle=readEDADocuments(text)
  const docs = [...bundle.values()]
  const matching = docs.filter((t) => t.docType === type)
  check(matching.length === 1, '需要唯一的 ' + type + ' 文档')
  const doc = matching[0]
  const meta = [...doc.atoms.values()].filter((a) => a.type === 'META' && a.value)
  check(meta.length === 1, '缺少或重复 META')
  return { doc, meta: meta[0].value,bundle }
}
const field = (list, k, attr) => {
  const rows = list.filter((t) => t.value.key === k)
  check(rows.length <= 1, '同一器件的 ' + k + ' 属性重复')
  const v = rows.length ? rows[0].value.value : attr?.[k]
  return v ? clean(v, k, 128) : null
}
export function sheetPoints(doc, page, relative,bundle) {
  const lookup=symbolLookup(bundle)
  const parts = [],
    attrs = new Map()
  for (const row of doc.atoms.values()) {
    if (!row.value) continue
    if (row.type === 'COMPONENT') parts.push(row)
    if (row.type === 'ATTR') {
      const key = row.value.parentId
      if (!attrs.has(key)) attrs.set(key, [])
      attrs.get(key).push(row)
    }
  }
  const refs = []
  for (const a of parts) {
    const group = attrs.get(a.id) || [],
      read = (k) => field(group, k, a.value.attrs)
    const ref = read('Designator')
    if (!ref) continue
    refs.push({
      ref,
      uid: read('Unique ID'),
      ...lookup(read('Device'),read('Symbol'),read('Footprint'),a.value.partId),
      sheet: doc.uuid,
      page,
      file: relative,
      object: a.id,
      line: a.line,
    })
  }
  return refs
}
export function matchReferences(g, refs) {
  const byId = new Map(),
    duplicateRefs = new Map(),
    duplicates = new Set(),
    seen = new Set()
  for (const v of refs) {
    if (!v.uid) continue
    if(byId.has(v.uid)){
      duplicates.add(v.uid)
      if(!duplicateRefs.has(v.uid))duplicateRefs.set(v.uid,[byId.get(v.uid)])
      duplicateRefs.get(v.uid).push(v)
    }
    byId.set(v.uid, v)
  }
  const rows = g.parts.map((part) => {
    const obj = byId.get(part.uid)
    const multi=duplicateRefs.has(part.uid)?combined(duplicateRefs.get(part.uid),part):null
    let issue = null
    if (!part.uid || !obj) issue = '缺同一唯一 ID'
    else if ((duplicates.has(part.uid)&&!multi) || seen.has(part.uid)) issue = '唯一 ID 重复'
    else if (part.ref !== obj.ref) issue = '位号变化，需重新绑定'
    else if (part.pack && obj.pack && part.pack !== obj.pack) issue = '封装与图页不同'
    seen.add(part.uid)
    return {
      ref: part.ref,
      pcbId: part.id,
      pcbLine: part.line,
      uid: part.uid,
      issue,
      ...(multi&&!issue?multi:!issue
        ? {
            sheet: obj.sheet,
            page: obj.page,
            file: obj.file,
            object: obj.object,
            line: obj.line,
            symbol: obj.symbol,
            pack: part.pack || obj.pack,
          }
        : {}),
    }
  })
  const extras = refs.filter((v) => !seen.has(v.uid) || !v.uid).map((v) => v.ref)
  // Do not retain a single apparently valid member of a duplicate PCB identity.
  const pcbs = new Map()
  for (const row of rows) pcbs.set(row.uid, 1 + (pcbs.get(row.uid) || 0))
  for (const row of rows)
    if (!row.issue && pcbs.get(row.uid) > 1) {
      for (const k of ['sheet', 'page', 'file', 'object', 'line', 'symbol', 'pack','units','device']) delete row[k]
      row.issue = '唯一 ID 重复'
    }
  return { rows, extras }
}
export function readSchNet(text, index) {
  check(
    index.mode === 'sheets' && index.mapping.every((r) => !r.issue) && !index.extras.length,
    '原理图页或器件身份未对齐，请补齐资料后重新导入工程',
  )
  const net = JSON.parse(text)
  check(
    net?.components && typeof net.components === 'object' && !Array.isArray(net.components),
    '缺少原理图器件表',
  )
  const components = Object.entries(net.components)
  check(components.length === index.mapping.length, '原理图网表与当前板的器件数不同')
  const table = new Map(index.mapping.map((r) => [r.uid, r]))
  for (const [id, c] of components) {
    const r = table.get(id)
    check(
      r && c?.props && c.props['Unique ID'] === r.uid && c.props.Designator === r.ref,
      '网表中器件唯一 ID 或位号与图页不一致',
    )
    check(
      !Object.hasOwn(c, 'footprintAttrKeys') && r.symbol && c.props.Symbol === r.symbol,
      '缺少可核对的原理图符号，不能把 PCB 网表当成原理图',
    )
    check(
      c.pinInfoMap &&
        typeof c.pinInfoMap === 'object' &&
        !Array.isArray(c.pinInfoMap) &&
        Object.keys(c.pinInfoMap).length,
      '当前器件缺少可核对的引脚表 · ' + r.ref,
    )
    if (r.pack) check(c.props.Footprint === r.pack, '网表里的封装与来源不符')
  }
  const rows = parseNet(text, { board: index.board, page: '' })
  const seen = new Set()
  for (const row of rows) {
    const hit = table.get(row.uid)
    check(hit, '引脚缺唯一 ID 或原理图器件映射')
    const pair = JSON.stringify([row.uid, row.pin])
    check(!seen.has(pair), '同一器件引脚重复，需人工消歧')
    seen.add(pair)
    Object.assign(row,unitAddress(hit,net.components[row.uid],row))
  }
  return rows.concat(missingUnitPins(index.mapping,net.components,index.board))
}
export function sourceReport(p) {
  if (!p.index) return null
  const s = p.index
  const matches =
    p.files.geometry?.hash === s.geometry &&
    p.files.source?.hash === s.source &&
    p.board === s.board &&
    p.g?.doc === s.doc
  const bound = matches && !!p.files.sch && p.files.sch.hash === s.enet && s.mode === 'sheets'
  return {
    ...s,
    matches,
    bound,
    originOnly: true,
    noWrites: true,
    production: false,
    verifiedElectrical: false,
    note: '图页只用于器件定位。端点取自独立导出的原理图网表。仍需在客户端核对导出时间、网络作用域和实际连接。',
  }
}
