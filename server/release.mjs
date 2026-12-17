import{electrical}from'./mlcc.mjs'
import{orderReport}from'./order.mjs'
import{endurance}from'../core/endurance.mjs'
import { replanRecords } from './replan.mjs'
import { sourceReport } from './source-map.mjs'
import { reportFit } from '../core/fit.mjs'
import { probeView } from './probe.mjs'
import { measureReport } from './measurements.mjs'
import { matchesBlock } from './interface.mjs'
import { fabrication } from './fabrication.mjs'
import { zipSync, unzipSync } from 'fflate'
import { check, quoteForSets, trace, patchText, netDiff } from '../core/sources.mjs'
import {
  deps,
  placementStatus,
  logState,
  benchSummary,
  checkPlan,
  impact,
  scope,
  handoff,
  needsBudgetReview,
} from './project.mjs'
import { sha } from './eda.mjs'
import { finger, id, now } from './store.mjs'
const utf = (val) => Buffer.from(JSON.stringify(val, null, 2))
export function rulesDelta(before, after) {
  if (!after?.violations || after.failedItems !== 0)
    return { state: '未检查', old: [], added: [], resolved: [] }
  const key = (r) => JSON.stringify([r.ruleName, r.errorType, r.layerIds, [r.obj1, r.obj2].sort()])
  const past = before?.violations || [],
    all = after.violations
  return {
    state: after.state,
    old: all.filter((r) => past.some((x) => key(x) === key(r))),
    added: all.filter((r) => !past.some((x) => key(x) === key(r))),
    resolved: past.filter((r) => !all.some((x) => key(x) === key(r))),
  }
}
export function review(p) {
  const xy = placementStatus(p),
    fab = fabrication(p)
  const n = netDiff(p.sch, p.pcb, p.board)
  const rule = !p.rules
    ? '未检查'
    : p.ruleInput !== finger(p.g)
      ? '已过期'
      : p.rules?.state === 'passed'
        ? '报告无问题，范围待核实'
        : p.rules?.violations?.length
          ? '未过 · ' + p.rules.violations.length + ' 项'
          : '未检查'
  const budget = p.plan.budget && checkPlan(p.plan).budget
  const bench = benchSummary(p)
  const rows = [
    ...(bench.length
      ? [
          [
            '样机记录',
            bench.filter((t) => t.retest).length +
              ' 台待补测 · ' +
              bench.reduce((n, t) => n + t.attention, 0) +
              ' 行待判读 · 已阅不代表通过',
          ],
        ]
      : []),
    ...(p.block
      ? [
          [
            '原理图规则',
            matchesBlock(p)
              ? '模板预检 · ' + p.block.rules.violations.length + ' 项 · ' + p.block.simulation
              : '模板输入已变化，需重查',
          ],
        ]
      : []),
    ...(budget
      ? [
          [
            '方案预算',
            needsBudgetReview(p)
              ? '需求已变，预算待复核'
              : budget.options[budget.selected].violations.length +
                ' 项约束违例 · ' +
                budget.options[budget.selected].missing.length +
                ' 项待补 · 未实测',
          ],
        ]
      : []),
    [
      '工程',
      p.index
        ? '已选原件 · ' +
          (p.index.mode === 'sheets' ? p.index.pages.length + ' 页' : '仅 PCB') +
          ' · 非完整工程'
        : p.files.source
          ? '已收归档 · 内容待核实'
          : p.native?.finger === finger(p.g)
            ? '练习副本已重开'
            : '缺原生工程',
    ],
    [
      '装配物料',
      fab.bom
        ? fab.fitted +
          ' 个装配件 · 缺 ' +
          fab.unknown.length +
          ' 个制造商料号 · ' +
          fab.mismatches.length +
          ' 项差异'
        : p.parts.length
          ? '仅报价范围 · 需核完整 BOM'
          : '缺物料',
    ],
    ['贴装坐标', xy || '位号、位置、方向和面别一致'],
    [
      '制造资料',
      p.files.manufacture ? fab.error || fab.files + ' 份图层与钻孔 · 未验证工艺' : '缺 Gerber / 钻孔',
    ],
    ['双侧网络', !n ? '缺少双侧网表' : n.length ? n.length + ' 项差异' : '已导入的有网端点一致'],
    ['PCB 规则', rule],
    ['固件', p.files.binary ? '已有文件 · 构建未核对' : '缺可追溯构建'],
    ...(p.probe
      ? [
          [
            '独立固件目标',
            probeView(p).state === 'bound'
              ? 'RP2040 编译记录已核对 · 通信未验证'
              : '参考构建已过期 · 需重查',
          ],
        ]
      : []),
    ...(p.measurements?.length
      ? [['测量原件', p.measurements.filter((t) => !t.retired).length + ' 条关联 · 未签核']]
      : []),
    ['实物验证', '未签核 · 不自动放行'],
    ['插拔与装配', p.envelope ? reportFit(p).reason : '未检查 · 缺少三维包络'],
  ]
  return {
    rows,
    xy,
    rule,
    fab,
    production: false,
    missing: rows.filter(([, v]) => !v.endsWith('一致')).map(([k, v]) => k + ' · ' + v),
  }
}
export function exportDraft(p) {
  const calculations = checkPlan(p.plan)
  calculations.endurance=endurance(p,p.plan.budget,needsBudgetReview(p))
  const budget = calculations.budget
  const extras = budget
    ? { budget: p.plan.budget, budgetNeedsReview: needsBudgetReview(p), reuseHistory: p.templateUses || [] }
    : {}
  return {
    ...extras,
    format: 'boardpilot.design.1',
    scope: scope(p),
    brief: p.plan.source,
    singleRail:{capacity:p.plan.capacity,current:p.plan.current},
    resumedFrom:p.resumed?.draft||null,
    requirements: p.reqs,
    interfaces: p.plan.interfaces,
    modules: p.plan.modules,
    calculations,
    notes: p.plan.notes,
    checks: [
      ...p.reqs.map((r) => ({ source: r.source, line: r.line, test: r.verify, status: '未检查' })),
      ...(budget ? budget.options[budget.selected].checks.map((r) => ({ ...r, test: r.method })) : []),
    ],
    editable: true,
    generatedSchematic: false,
  }
}
export function freeze(store, p) {
  const files = {},
    hashes = {}
  const add = (name, bytes) => {
    files[name] = bytes
    hashes[name] = sha(bytes)
  }
  for (const [k, ref] of Object.entries(p.files)) if(k!=='datasheet')add('input/' + k + '/' + ref.name, store.get(ref.hash))
  if (p.index) add('engineering/source-index.json', utf(sourceReport(p)))
  if (p.replans?.length)
    add('engineering/replanning.json', utf({ production: false, records: replanRecords(p) }))
  const logs = new Set(p.logs.map((l) => l.hash))
  for (const h of logs) if (p.files.log?.hash !== h) add('previous-logs/' + h + '.csv', store.get(h))
  if (p.native?.finger === finger(p.g)) add('engineering/native-coupon.zip', store.get(p.native.hash))
  for (const r of p.findings || [])
    for (const proof of [r.reproduction, r.confirmation])
      add('findings/' + proof.hash + '.txt', store.get(proof.hash))
  if(p.capConditions?.length||p.electrical?.length){
    const refs=new Set([...(p.capConditions||[]),...(p.electrical||[])].map(t=>t.ref))
    add('engineering/capacitors.json',utf([...refs].map(ref=>electrical(p,ref))))
  }
  add('design.json', utf(exportDraft(p)))
  add('working-copy.json', utf(p.g))
  if (p.probe) {
    const v = probeView(p)
    add('firmware/association.json', utf({ record: p.probe, check: v }))
    if (v.state === 'bound') add('firmware/reference.zip', store.get(p.probe.hash))
  }
  if (p.measurements?.length) {
    add('bench/measurements.json', utf(measureReport(p)))
    for (const h of new Set(p.measurements.map((m) => m.hash))) add('bench/raw/' + h + '.txt', store.get(h))
  }
  if (p.fitLog?.length)
    add('fit.json', utf({ current: reportFit(p), history: p.fitLog, production: false }))
  if (p.block) add('interface-check.json', utf({ ...p.block, originalInputsMatch: matchesBlock(p) }))
  if (p.mapping) add('mapping.json', utf(p.mapping))
  add(
    'procurement.json',
    utf({
      ref: p.ref,
      lot: p.lot,
      quote: quoteForSets(p),
      orderPreview:orderReport(p),
      candidate: p.candidate,
      mode: '单独看选定位号的备选报价，整单以 orderPreview 为准。按附加比例取整损耗，满足起订及整包后选阶梯。不含税运，不混料',
    }),
  )
  add(
    'review.json',
    utf({
      review: review(p),
      netChanges: netDiff(p.sch, p.pcb, p.board),
      mapping: trace(p),
      decisions: p.decisions,
      learned: p.notes,
      findings: p.findings || [],
      issueRequests: p.requests,
      samples: p.samples,
      sampleStatus: benchSummary(p),
      logs: p.logs.map((r) => ({
        ...r,
        link: logState(
          p.samples.find((s) => s.id === r.sample),
          r,
        ),
      })),
    }),
  )
  if (trace(p).some((t) => t.mismatch))
    add(p.keep === 'pcb' ? 'firmware.patch' : 'reroute.txt', Buffer.from(patchText(p)))
  add('handoff.json', utf(handoff(p)))
  const r = {
    id: id(),
    at: now(),
    scope: scope(p),
    family: p.family || p.id,
    slot: p.slot || p.board,
    rev: p.rev,
    variant: p.variant,
    board: p.board,
    lot: p.lot,
    seq: p.seq,
    procurementIndex: {
      ref: p.ref,
      base: p.parts.find((r) => r.ref === p.ref)?.part || null,
      candidate: p.candidate,
      dnp: p.dnp,
      lot: p.lot,
    },
    hashes,
    inputs: deps(p),
    missing: review(p).missing,
    purpose: '仅供评审，禁止投产',
    production: false,
  }
  files['manifest.json'] = utf(r)
  const content = Buffer.from(zipSync(files, { level: 5 }))
  r.hash = store.put(content)
  p.releases.unshift(r)
  return r
}
export function verifyZip(bytes, trusted) {
  check(trusted && sha(bytes) === trusted.hash, '整包哈希不符，停止解包')
  const files = unzipSync(bytes),
    manifest = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'))
  check(
    finger(manifest.hashes) === finger(trusted.hashes) &&
      manifest.id === trusted.id &&
      manifest.scope === trusted.scope &&
      !manifest.production,
    '清单已变化',
  )
  check(Object.keys(files).length === Object.keys(trusted.hashes).length + 1, '额外或缺失文件')
  for (const [file, hash] of Object.entries(trusted.hashes))
    check(files[file] && sha(files[file]) === hash, file + ' 摘要不符')
  return { id: trusted.id, count: Object.keys(trusted.hashes).length, verified: true, production: false }
}
export function stale(p, r) {
  return impact(r.inputs, deps(p))
}
export function compareFiles(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => a[k]?.hash !== b[k]?.hash)
    .map((k) => ({ kind: k, before: a[k]?.hash || null, after: b[k]?.hash || null, cause: '未知' }))
}
