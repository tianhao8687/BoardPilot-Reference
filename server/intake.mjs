import { check, clean, netDiff } from '../core/sources.mjs'
import { parsePCB } from '../core/board.mjs'
import { makeProject, raw, importSource } from './project.mjs'
import { sources } from './source-archive.mjs'
import { readSchNet, singleDocument, sheetPoints, matchReferences } from './source-map.mjs'
import { finger, now, id } from './store.mjs'
import { zipSync } from 'fflate'

const seen = new WeakMap()
const slim = ({ path, hash, size }) => ({ path, hash, size })
const explanation = (e, label) =>
  e instanceof SyntaxError ? label + ' 不是可识别的完整记录' : String(e.message).slice(0, 140)
function table(map, kind) {
  check(!map || (typeof map === 'object' && !Array.isArray(map)), '项目索引缺少 ' + kind)
  const list = Object.entries(map || {})
  check(list.length <= 128, kind + ' 数量超限')
  return list.map(([uuid, v]) => {
    check(v && v.uuid === uuid && clean(uuid, kind, 80) === uuid, '索引中的 ' + kind + ' ID 不一致')
    return v
  })
}
function readPackage(base64) {
  const pack = sources(base64)
  let profile
  try {
    profile = JSON.parse(raw(pack.index.bytes))
  } catch {
    throw Error('无法解析 .eprj3 索引，请选择文件夹化工程')
  }
  check(profile?.format === 'folder' && profile.profile, '不支持此工程类型，请在嘉立创另存 .eprj3 文件夹')
  const index = profile.profile,
    boards = table(index.boards, '板卡'),
    pcbs = table(index.pcbs, 'PCB'),
    sheets = table(index.sheets, '图页'),
    schematics = table(index.schematics, '原理图')
  check(pcbs.length > 0 && pcbs.length <= 24, '未发现可选 PCB 或一次包含超过 24 块板')
  const children = pack.list.filter((f) => f.path.startsWith(pack.root))
  const files = (end, pattern) =>
    children.filter(
      (f) => f.name.toLowerCase().endsWith(end) && pattern.test(f.path.slice(pack.root.length)),
    )
  const enets = pack.list.filter((f) => f.name.toLowerCase().endsWith('.enet'))
  check(enets.length <= 12 && enets.length * pcbs.length <= 48, '请减少批次或只选择与当前板相关的网表')
  const pcbFiles = files('.epcb2', /^pcb\/[^/]+$/i)
  const schFiles = files('.esch2', /^sch\/[^/]+\/[^/]+$/i)
  const cfgFiles = files('.ecfg', /^sch\/[^/]+\/[^/]+$/i)
  const pcbDocs = [],
    pages = [],
    cfgs = [],
    notices = []
  for (const f of pcbFiles)
    try {
      const { g, board, nets } = parsePCB(raw(f.bytes))
      check(g.parts.length <= 5000 && nets.length <= 40000, 'PCB 器件或端点过多')
      pcbDocs.push({ file: f, g, board, nets })
    } catch (e) {
      notices.push(f.path + ' · ' + explanation(e, 'PCB'))
    }
  for (const [list, type, out] of [
    [schFiles, 'SCH_PAGE', pages],
    [cfgFiles, 'SCH', cfgs],
  ])
    for (const file of list)
      try {
        const { doc, meta,bundle } = singleDocument(raw(file.bytes), type)
        if (type === 'SCH_PAGE') {
          const title = file.name.slice(0, -6)
          const refs = sheetPoints(doc, title, file.path.slice(pack.root.length),bundle)
          check(refs.length <= 5000, '图页元件过多')
          out.push({ file, uuid: doc.uuid, meta, title, refs })
        } else out.push({ file, uuid: doc.uuid, meta })
      } catch (e) {
        notices.push(file.path + ' · ' + explanation(e, type))
      }
  const options = pcbs.map((row) => {
    const title = clean(row.title || row.uuid, 'PCB 名', 128)
    const owner = boards.find((t) => t.uuid === row.board)
    const matches = pcbDocs.filter((v) => v.g.doc === row.uuid)
    const head = {
      doc: row.uuid,
      title,
      board: row.board || '',
      boardName: owner ? clean(owner.title || owner.uuid, '板名') : '',
    }
    if (!owner || matches.length !== 1 || matches[0].board !== owner.uuid)
      return {
        view: {
          ...head,
          blocked: !owner
            ? '索引中没有对应板卡'
            : matches.length !== 1
              ? 'PCB 文档缺失或重复'
              : 'PCB 记录与索引的板号不同',
        },
      }
    const { file, g, nets } = matches[0]
    const attached = schematics.filter((x) => x.board === owner.uuid)
    const warnings = [],
      selected = [],
      configs = []
    if (!attached.length) warnings.push('没有同板原理图')
    for (const group of attached) {
      const conf = cfgs.filter((t) => t.uuid === group.uuid)
      if (conf.length !== 1 || conf[0].meta.board !== owner.uuid) {
        warnings.push('缺少匹配的原理图配置 · ' + group.uuid)
        continue
      }
      configs.push(conf[0].file)
      const list = sheets.filter((s) => s.schematic_uuid === group.uuid)
      if (!list.length) warnings.push('索引没有列出图页 · ' + group.uuid)
      for (const s of list) {
        const page = pages.filter((v) => v.uuid === s.uuid)
        const folder = (f) => f.path.slice(0, -f.name.length)
        if (
          page.length !== 1 ||
          page[0].meta.schematic !== group.uuid ||
          folder(page[0].file) !== folder(conf[0].file)
        ) {
          warnings.push('图页缺失、重复或所属原理图不符 · ' + String(s.title || s.uuid).slice(0, 80))
          continue
        }
        selected.push(page[0])
      }
    }
    const refs = selected.flatMap((x) => x.refs)
    check(refs.length <= 10000, '选择的原理图元件过多')
    const { rows: mapping, extras } = matchReferences(g, refs)
    const mapped = mapping.filter((v) => !v.issue).length
    const complete = warnings.length === 0 && selected.length > 0
    const potential = { mode: complete ? 'sheets' : 'board', board: owner.uuid, mapping, extras }
    const candidates = enets.map((f) => {
      try {
        const list = readSchNet(raw(f.bytes), potential)
        const differences = netDiff(list, nets, owner.uuid)
        return {
          ...slim(f),
          eligible: true,
          connected: list.filter((t) => t.state === 'connected').length,
          delta: differences?.length ?? null,
        }
      } catch (e) {
        return { ...slim(f), eligible: false, why: explanation(e, '原理图网表') }
      }
    })
    const pageList = selected.map(({ file, title, uuid, refs }) => ({
      title,
      uuid,
      count: refs.length,
      ...slim(file),
    }))
    const view = {
      ...head,
      blocked: null,
      pcb: slim(file),
      pcbName: file.name,
      components: g.parts.length,
      connected: nets.length,
      boardFrame: !!g.frame,
      complete,
      pages: pageList,
      mapped,
      extraCount: extras.length,
      unmatched: mapping
        .filter((t) => t.issue)
        .slice(0, 8)
        .map((t) => t.ref + ' · ' + t.issue),
      warnings,
      candidates,
    }
    return { view, file, pages: selected, configs, mapping, extras, net: nets }
  })
  const preview = {
    hash: pack.hash,
    name: clean(profile.name || pack.index.name.slice(0, -6), '项目名'),
    file: slim(pack.index),
    boards: options.map((o) => o.view),
    skipped: pack.ignored,
    notices,
    panels: Object.keys(index.panels || {}).length,
  }
  return { preview, options, pack, enets }
}
function tickets(db) {
  if (!seen.has(db)) seen.set(db, new Map())
  return seen.get(db)
}
function currentInput(db,key,seq) {
  return key===null&&seq===0?db.option('boardpilot.welcome')===db.option('boardpilot.library')&&
    !!db.option('boardpilot.library')&&!db.list().length:db.read(key).seq===seq
}
export function inspectArchiveProject(db, key, seq, d) {
  check(currentInput(db,key,seq), '工程已变化，请重新核对')
  const { preview } = readPackage(d.base64)
  const session = tickets(db)
  for (const [k, v] of session) if (v.until < Date.now()) session.delete(k)
  if (session.size >= 32) session.delete(session.keys().next().value)
  const ticket = id()
  session.set(ticket, { key, seq, hash: preview.hash, until: Date.now() + 15 * 60 * 1000 })
  return { ...preview, ticket }
}
export function commitArchiveProject(db, key, seq, d, attachLocal=null) {
  check(
    d.confirm === true &&
      Object.keys(d).every((k) =>
        ['ticket', 'base64', 'doc', 'mode', 'net', 'name', 'rev', 'variant', 'reason', 'confirm'].includes(
          k,
        ),
      ),
    '只允许确认新建只读索引',
  )
  const session = tickets(db),
    entry = session.get(d.ticket)
  check(
    entry &&
      entry.until >= Date.now() &&
      entry.key === key &&
      entry.seq === seq &&
      currentInput(db,key,seq),
    '预览已变化或过期，请重新选择资料',
  )
  const { options, pack, enets } = readPackage(d.base64)
  check(entry.hash === pack.hash, '来源摘要已变化，请重新预览')
  const choice = check(
    options.find((t) => t.view.doc === d.doc),
    '请从索引里选择 PCB',
  )
  const v = choice.view,
    connect = d.mode === 'sheets'
  check(!v.blocked, v.blocked)
  check(connect ? v.complete : d.mode === 'board', '原理图不完整。可补齐文件，或明确选择仅 PCB')
  const reason = connect ? '' : clean(d.reason, '只取 PCB 的原因', 180)
  const chosen = d.net
    ? check(
        enets.find((f) => f.path === d.net),
        '网表不在本次输入中',
      )
    : null
  if (chosen)
    check(
      connect && v.candidates.find((f) => f.path === chosen.path)?.eligible,
      '必须选择与本板图页身份相符的原理图网表',
    )
  const selected = [
    pack.index,
    choice.file,
    ...(connect ? [...choice.configs, ...choice.pages.map((q) => q.file)] : []),
  ]
  const names = selected.map((f) => f.path.slice(pack.root.length))
  check(new Set(names).size === selected.length, '被选文件存在同名项')
  const bytes = Buffer.from(
    zipSync(Object.fromEntries(selected.map((f, i) => [names[i], f.bytes])), {
      level: 4,
      mtime: new Date(2000, 0, 1),
    }),
  )
  check(bytes.length <= 8388608, '选定的资料包超过 8 MB，请拆分工程')
  const p = makeProject(db, {
    name: clean(d.name, '项目名称'),
    rev: clean(d.rev, '版本', 32),
    variant: clean(d.variant, '变体'),
  })
  p.family = p.id
  p.slot = v.boardName
  const origin = importSource(db, p, 'geometry', choice.file.name, choice.file.bytes)
  const source = importSource(db, p, 'source', 'selected-source.zip', bytes)
  const index = {
    format: 'boardpilot.source-index.1',
    at: now(),
    archive: pack.hash,
    source: source.hash,
    geometry: origin.hash,
    doc: v.doc,
    pcbName: v.pcbName,
    board: v.board,
    boardName: v.boardName,
    mode: d.mode,
    reason,
    rev: p.rev,
    files: selected.map((f, i) => ({ path: names[i], hash: f.hash, size: f.size })),
    pages: connect ? v.pages.map((t) => ({ ...t, path: t.path.slice(pack.root.length) })) : [],
    mapping: connect ? choice.mapping : [],
    extras: connect ? choice.extras : [],
    missing: connect ? [] : v.warnings,
    enet: null,
    verifiedElectrical: false,
  }
  p.index = index
  if (chosen) {
    const net = importSource(db, p, 'sch', chosen.name, chosen.bytes)
    index.enet = net.hash
  }
  p.sourceType = 'indexed'
  check(
    p.g.readOnly && p.g.doc === v.doc && p.board === v.board && finger(p.pcb) === finger(choice.net),
    '保存前复核未通过',
  )
  if(attachLocal)attachLocal(p)
  db.transaction(() => {
    check(currentInput(db,key,seq), '来源工程已变化，请重新预览')
    db.save(
      p,
      'intake',
      '从文件夹工程新建只读索引 · ' +
        v.doc +
        ' · ' +
        (connect ? '同板图页' : '仅 PCB') +
        ' · ' +
        pack.hash.slice(0, 10),
    )
    db.set('current', p.id)
    db.set('nav:' + p.id, { page: 'tools', selected: p.g.ref, signal: p.pcb[0]?.name || '' })
  })
  session.delete(d.ticket)
  return p.id
}
