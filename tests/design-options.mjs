// Analytic reference: 7 + 2 mA vs 4 + 7.8 mA. No physical battery tests are inferred.
import assert from 'node:assert/strict'
import { setup, write } from './support.mjs'
import { sha } from '../server/eda.mjs'
import { budgetCSV } from '../core/budget.mjs'
import { unzipSync } from 'fflate'
const t = setup({
  name: 'Private_Project_Thomas',
  kit: null,
  prepare: false,
  text: '三天续航 72 小时\n客户私有标识 CCP7',
})
const report = {
  at: new Date().toISOString(),
  ids: ['F04-4', 'F11-4'],
  source: 'fixtures/options.csv',
  input: sha(t.file('options.csv')),
  pass: false,
  tests: [],
}
const budget = () => t.p().plan.budget
const exported = (type, path) => t.c.download(t.key, type, path)[1]
const draft = () => JSON.parse(exported('draft'))
const store = (k, v) => write('evidence/budget/' + k, v)
const reject = (name, fn, pattern) => {
  const before = t.p().seq
  assert.throws(fn, (e) => {
    report.tests.push({ name, rejected: e.message })
    return pattern.test(e.message)
  })
  assert.equal(t.p().seq, before)
}
try {
  const csv = t.file('options.csv')
  t.load('budget', 'options.csv', csv)
  const original = draft(),
    [a, b] = original.calculations.budget.options
  assert.deepEqual([a.current, a.peak, a.fen, a.runtime, a.verified], [9, 35, 1800, 80, false])
  assert.deepEqual(a.violations, [])
  assert.deepEqual(a.missing, [])
  assert.deepEqual([b.current, b.peak, b.fen, b.violations.length, b.verified], [11.8, 90, 2150, 3, false])
  assert.ok(Math.abs(b.runtime - 720 / 11.8) < 1e-6)
  assert.equal(original.editable, true)
  assert.equal(original.generatedSchematic, false)
  assert.equal(original.calculations.energy.verified, false)
  report.original = [a, b].map(({ name, current, peak, fen, runtime, violations }) => ({
    name,
    current,
    peak,
    fen,
    runtime,
    violations,
  }))
  const edit = budget()
  const share = () => exported('module', '0/1')
  reject('未授权模块', share, /确认模块参数/)
  const unit = edit.options[0].loads[1]
  Object.assign(unit, { name: 'PRIVATE_SN_88', authorized: true })
  t.act('budget', edit)
  const bytes = share(),
    raw = JSON.parse(bytes)
  const allowedKeys = ['bus', 'kind', 'run', 'idle', 'duty', 'peak', 'vmin', 'vmax', 'vio'].sort()
  assert.deepEqual(Object.keys(raw.parameters).sort(), allowedKeys)
  for (const token of [
    'Private_Project_Thomas',
    'PRIVATE_SN_88',
    'CCP7',
    'Thomas',
    'customer',
    '3.50',
    '5.5',
    'price',
    'name',
    'authorizationToken',
    t.key,
  ])
    assert.ok(!bytes.toString().includes(token), token)
  assert.equal(raw.tests.length, 5)
  assert.equal(raw.verified, false)
  store('module.json', bytes)
  report.template = { sha: sha(bytes), keys: allowedKeys, procedures: raw.tests }
  t.act('freeze')
  const frozen = t.p().releases[0]
  const replacement = budget()
  replacement.options[0].loads[1] = {
    ...unit,
    name: '高速采样头',
    run: 16,
    idle: 1,
    duty: 40,
    peak: 30,
    price: 10,
    authorized: false,
  }
  t.act('budget', replacement)
  const changed = draft()
  const calc = changed.calculations.budget.options[0]
  assert.deepEqual([calc.current, calc.peak, calc.fen, calc.violations.length], [14, 55, 2250, 3])
  assert.equal(changed.calculations.budget.options[1].current, 11.8)
  assert.ok(changed.checks.some((x) => x.item?.includes('高速采样头')))
  assert.ok(!changed.checks.some((x) => x.item?.includes('环境传感器')))
  assert.ok(t.v().analysis.obsolete[0].includes('需求与验证计划'))
  const oldZip = unzipSync(exported('object', frozen.hash))
  assert.equal(JSON.parse(Buffer.from(oldZip['design.json'])).calculations.budget.options[0].current, 9)
  t.resume()
  assert.equal(draft().calculations.budget.options[0].current, 14)
  store('replacement.json', changed)
  report.changed = {
    current: calc.current,
    peak: calc.peak,
    fen: calc.fen,
    runtime: calc.runtime,
    violations: calc.violations,
    frozenPrior: 9,
    checks: calc.checks,
  }
  const gap = budget()
  gap.selected = 1
  Object.assign(gap.options[1].loads[1], { run: null, price: null })
  t.act('budget', gap)
  const unknown = draft().calculations.budget.options[1]
  assert.deepEqual([unknown.current, unknown.runtime, unknown.fen], [null, null, null])
  assert.ok(unknown.missing.length >= 2)
  report.unknown = unknown.missing
  const bad = budget()
  bad.options[0].loads[0].duty = 101
  reject('无效占空比', () => t.act('budget', bad), /超出范围/)
  reject('同方案的源参数不一致', () => budgetCSV(csv.toString().replace('40,720', '35,720')), /不一致/)
  t.act('savePlan', { source: '改为另一套供电条件。', modules: [], interfaces: [] })
  assert.equal(draft().budgetNeedsReview, true)
  reject('要求改变后模板须复核', share, /复核/)
  const source = t.key,
    src = t.p()
  const target = t.add({ name: '另一个项目', rev: 'C' })
  t.setKey(target)
  const testFile = (data) => t.load('template', 'module.json', JSON.stringify(data))
  reject('混入原项目标识', () => testFile({ ...raw, project: 'secret' }), /额外字段/)
  reject('伪装验证通过', () => testFile({ ...raw, verified: true }), /额外字段/)
  reject('载入缺失复测步骤的旧模板', () => testFile({ ...raw, tests: [] }), /额外字段/)
  t.load('template', 'module.json', bytes)
  t.load('budget', 'options.csv', csv)
  const altered = budget()
  Object.assign(altered.options[0], { rail: 1.8, io: 1.8, limit: 40 })
  t.act('budget', altered)
  const request = { option: 0, hash: sha(bytes), authorized: true }
  reject('跨项目降至 1.8 V', () => t.act('reuseModule', request), /供电不符.*电平不符.*峰值/)
  assert.equal(t.p().plan.budget.options[0].loads.length, 2)
  const adjusted = budget()
  Object.assign(adjusted.options[0], { rail: 3.3, io: 3.3, limit: 55 })
  t.act('budget', adjusted)
  reject('缺少接收方授权确认', () => t.act('reuseModule', { ...request, authorized: false }), /人工确认/)
  t.act('reuseModule', request)
  const result = draft(),
    now = result.calculations.budget.options[0]
  assert.deepEqual([now.current, now.peak, now.fen, now.verified], [11, 45, null, false])
  assert.equal(result.reuseHistory[0].conditions.length, 5)
  assert.equal(result.reuseHistory[0].hash, sha(bytes))
  assert.equal(result.budget.options[0].loads[2].authorized, false)
  assert.equal(result.budget.options[0].loads[2].price, null)
  assert.deepEqual(t.c.db.read(source), src)
  t.act('fork', { rev: 'D' })
  t.setKey(t.c.db.option('current'))
  assert.ok(t.p().plan.budget.options.every((s) => s.loads.every((m) => !m.authorized)))
  assert.equal(draft().budgetNeedsReview, true)
  report.reused = {
    current: now.current,
    peak: now.peak,
    fen: now.fen,
    verified: false,
    history: result.reuseHistory[0],
    sourceUnchanged: true,
    branchRequiresReview: true,
  }
  report.pass = true
  console.log(
    'F04-4/F11-4 · K6 extension: A/B, replacement, missing data, export allowlist, 1.8V blocked, 3.3V accepted, original intact',
  )
} catch (e) {
  report.failure = e.stack
  throw e
} finally {
  store('log.json', report)
  t.stop()
}
