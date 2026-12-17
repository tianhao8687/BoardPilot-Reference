import { check, clean, int } from '../core/sources.mjs'
import { scope, raw } from './project.mjs'
import { compareFiles } from './release.mjs'
import { now, id } from './store.mjs'
const fields = ['reproduction', 'confirmation']
export function treeDiff(db, p) {
  if (!p.parent) return []
  return compareFiles(p.parentInputs || db.read(p.parent).files, p.files)
    .filter((a) => !fields.includes(a.kind))
    .map((change) => {
      const r = p.findings?.find(
        (row) =>
          !row.withdrawn &&
          row.kind === change.kind &&
          row.before === change.before &&
          row.after === change.after &&
          fields.every((k) => row[k].hash === p.files[k]?.hash),
      )
      return r ? { ...change, assessment: r, cause: r.cause } : change
    })
}
export function resolveFinding(db, p, d) {
  check(p.parentInputs, '没有分支基线，请从现有版本分出新版本')
  const diff = check(
    treeDiff(db, p).find((r) => r.kind === d.kind),
    '不存在该差异或文件已恢复',
  )
  check(!diff.assessment, '此差异已有有效结论，请先撤回')
  const source = (kind, line) => {
    const file = check(p.files[kind], '需同时提供复现记录和确认证据')
    const value = raw(db.get(file.hash)).split(/\r?\n/)
    const n = int(line, '证据行号', 1, value.length)
    check(value[n - 1].trim(), '证据行为空')
    return { hash: file.hash, line: n, name: file.name, quote: value[n - 1].trim().slice(0, 280) }
  }
  const reproduction = source('reproduction', d.reproLine),
    confirmation = source('confirmation', d.confirmLine)
  check(reproduction.hash !== confirmation.hash, '不能把同一份记录同时用作复现和确认')
  const record = {
    id: id(),
    at: now(),
    scope: scope(p),
    kind: diff.kind,
    before: diff.before,
    after: diff.after,
    problem: clean(d.problem, '复现现象', 300),
    cause: clean(d.cause, '工程师结论', 400),
    condition: clean(d.condition, '适用范围', 240),
    reproduction,
    confirmation,
  }
  ;(p.findings ??= []).unshift(record)
  return '工程师关联证据 · 仅限当前文件版本，未验证实物'
}
export function withdrawFinding(p, d) {
  const r = check(
    p.findings?.find((r) => r.id === d.id && !r.withdrawn),
    '记录已失效',
  )
  r.withdrawn = now()
  r.reason = clean(d.reason, '撤回理由', 240)
  return '撤回人工结论 · ' + r.reason
}
