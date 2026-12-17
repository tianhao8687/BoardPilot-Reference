import { parsePCB, uniqueBinding } from '../core/board.mjs'
import { check, clean } from '../core/sources.mjs'
import { id, finger, now } from './store.mjs'
import { raw, makeProject, importSource, scope } from './project.mjs'

const slim = (c) => ({
  ref: c.ref,
  id: c.id,
  x: c.x,
  y: c.y,
  side: c.side,
  line: c.line,
  rotation: c.rotation,
})
export function compareBoard(p, bytes) {
  check(p.g?.readOnly && p.files.geometry, '在导入的只读 PCB 上才能重绑')
  const { g, board } = parsePCB(raw(bytes))
  check(p.g.doc === g.doc && p.board === board, '板卡或文档身份变化，拒绝覆盖。请新建空白项目分别导入')
  const options = g.parts.map((c) => ({ ...c, board, document: g.doc }))
  const rows = p.g.parts.map((c) => {
    const old = { ...c, board, document: g.doc }
    const { candidates, by } = uniqueBinding(old, options)
    const loose = candidates.length ? [] : options.filter((t) => c.pack && t.pack === c.pack)
    const full = candidates.length ? candidates : loose
    const suggested = candidates.length === 1 ? candidates[0].id : null
    return {
      old: slim(c),
      reason: candidates.length ? by : loose.length ? '仅封装相同，需人工判定' : '缺少同源依据',
      options: full.map(slim),
      suggested,
    }
  })
  const ids = rows.map((r) => r.suggested).filter(Boolean)
  for (const row of rows)
    if (row.suggested && ids.indexOf(row.suggested) !== ids.lastIndexOf(row.suggested)) {
      row.reason = '同一新器件对应多个旧对象'
      row.suggested = null
    }
  check(rows.reduce((n, r) => n + r.options.length, 0) < 12000, '匹配范围过大，请先在源文件恢复唯一标识')
  return { rows, toCount: g.parts.length, document: g.doc, board }
}
export function proposeBinding(db, p, name, bytes) {
  check(bytes.length && bytes.length <= 8 * 1024 * 1024, '空文件或超过 8 MB')
  check(!/[\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..', '非法文件名')
  const result = compareBoard(p, bytes)
  const hash = db.put(bytes)
  check(hash !== p.files.geometry.hash, '新文件和基线相同，无需重绑')
  p.rebind = {
    ...result,
    ref: id(),
    at: now(),
    name: clean(name, '文件名', 128),
    hash,
    base: p.files.geometry.hash,
  }
  return '等待确认 ' + result.rows.filter((r) => !r.suggested).length + ' 个映射 · 旧版未动'
}
export function confirmBinding(db, key, seq, d) {
  return db.transaction(() => {
    const p = db.read(key),
      r = p.rebind
    check(
      seq === p.seq && r && r.ref === d.ref && r.base === p.files.geometry.hash,
      '重绑请求已失效，请重新比较',
    )
    const bytes = db.get(r.hash),
      result = compareBoard(p, bytes)
    check(finger(result.rows) === finger(r.rows), '匹配条件变化，停止重绑')
    const rev = clean(d.rev, '新版本', 32)
    check(rev !== p.rev, '请给新版本一个与旧版本不同的标识')
    const used = new Set()
    const map = r.rows.map((row, i) => {
      const chosen = d.choices?.[i] ?? row.suggested
      check(chosen, '请先确认 ' + row.old.ref + ' 的对应对象')
      const target =
        chosen === '@retired'
          ? null
          : check(
              row.options.find((c) => c.id === chosen),
              '非法候选',
            )
      if (target) {
        check(!used.has(target.id), '同一对象不能重复匹配')
        used.add(target.id)
      }
      return {
        previous: row.old,
        current: target,
        by: row.reason,
        manual: !row.suggested || chosen !== row.suggested,
      }
    })
    const branch = makeProject(db, { name: p.name, rev, board: p.board, variant: p.variant })
    branch.family = p.family || key
    branch.slot = p.slot
    branch.parent = key
    branch.sourceSeq = seq
    branch.parentInputs = structuredClone(p.files)
    importSource(db, branch, 'geometry', r.name, bytes)
    branch.mapping = {
      format: 'boardpilot.binding.v1',
      at: now(),
      from: scope(p),
      to: scope(branch),
      base: r.base,
      hash: r.hash,
      map,
      added: branch.g.parts.filter((t) => !used.has(t.id)).map(slim),
      note: '仅位置索引。原物料、网表、实测、批准均留在旧版。',
    }
    branch.decisions.unshift({
      choice: 'bind',
      scope: scope(branch),
      source: r.name,
      reason: '人工核对 ' + map.length + ' 项，生成只读新版',
      at: now(),
    })
    p.rebind = null
    db.save(p, 'rebind', '已确认器件对应关系 · ' + scope(branch))
    db.save(branch, 'bound', '已生成新版本 · ' + r.name)
    db.set('current', branch.id)
    return branch.id
  })
}
