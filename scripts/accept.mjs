import { scenarios } from '../tests/domain.mjs'
import { write, setup } from '../tests/support.mjs'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../server/eda.mjs'
const start = new Date().toISOString()
const out = process.env.BP_EVIDENCE || join('lab', 'runs', 'replay-' + start.replaceAll(/[:.]/g, '-'))
const log = {
  started: start,
  mode: 'offline',
  runtime: process.version,
  os: process.platform,
  fixtures: sha(readFileSync('fixtures/cases.json')),
  checks: [],
}
const selection = process.argv.slice(2)
const groups = {
  K1: ['F06-2', 'S01', 'S02'],
  K2: ['F01-1', 'F01-2', 'F01-3', 'F03-2', 'F03-3', 'F04-2', 'F04-3', 'F06-3', 'F11-1'],
  K3: ['F05-1', 'F05-2', 'F05-3', 'F08-1', 'F08-2', 'F08-3'],
  K4: ['F07-1', 'F07-2', 'F07-3', 'F10-1', 'F10-2'],
  K5: ['F09-1', 'F09-2', 'F09-3'],
  K6: ['F04-1', 'F02-2'],
}
const ids = selection.length
  ? [...new Set(selection.flatMap((s) => groups[s] || s))]
  : Object.keys(scenarios)
const dir = selection.length ? join(out, 'subset') : out
for (const name of ids) {
  if (!Object.hasOwn(scenarios, name)) {
    console.error('没有这个回放用例 · ' + name)
    process.exitCode = 2
    continue
  }
  const t = setup(),
    c = { name, at: new Date().toISOString(), mode: 'replay' }
  try {
    c.actual = await scenarios[name](t)
    c.result = 'passed'
  } catch (e) {
    c.result = 'failed'
    c.error = e.stack
    process.exitCode = 1
  } finally {
    c.events = t.c.db.events(t.key).slice(0, 35)
    t.stop()
    const content = JSON.stringify(c, null, 2)
    write(join(dir, name + '.json'), content)
    log.checks.push({ name, result: c.result, hash: sha(content) })
    console.log(c.result, name, c.error?.slice(0, 400) || '')
  }
}
log.end = new Date().toISOString()
write(join(dir, 'run.json'), log)
console.log(
  log.checks.filter((r) => r.result === 'passed').length +
    '/' +
    log.checks.length +
    ' local cases · ' +
    dir,
)
