// Offline integration suites. No real EDA, model, browser or instrument is invoked.
import { spawnSync } from 'node:child_process'
import { write } from '../tests/support.mjs'
const checks = {
  smoke: 'public-smoke', P27: 'intake', P27b: 'intake-validation', P22: 'workflow',
  P28a: 'replan', P26: 'agenda', P26b: 'interpret', P19: 'mount',
  P17: 'measurements', P12: 'fit', P08: 'interruption', P14: 'reviews',
  P14b: 'request-schema', P25b: 'desk-exit', S04: 'concurrent',
  'F01-3b': 'subboards', 'F06-3b': 'combined', 'F04-4': 'design-options',
}
const requested = process.argv.slice(2)
const ids = requested.length ? [...new Set(requested)] : Object.keys(checks)
const report = { at: new Date().toISOString(), runtime: process.version, checks: [] }
for (const id of ids) {
  if (!Object.hasOwn(checks, id)) throw Error('未知检查编号 ' + id)
  const file = 'tests/' + checks[id] + '.mjs'
  const result = spawnSync(process.execPath, [file], {
    timeout: 90000, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, BOARDPILOT_EDA: 'off', BOARDPILOT_CODEX: 'off', BOARDPILOT_WB_GATEWAY: '', BOARDPILOT_PAIR_QUOTES: '0', BOARDPILOT_CATALOG_PORT: '' },
  })
  const pass = result.status === 0 && !result.error
  report.checks.push({ id, file, pass, code: result.status, stdout: result.stdout, stderr: result.stderr, error: result.error?.message })
  console.log(pass ? 'PASS' : 'FAIL', id)
  if (!pass) {
    console.error(result.error?.message || result.stderr || result.stdout)
    process.exitCode = 1
  }
}
const path = 'lab/runs/verify-' + report.at.replaceAll(/[:.]/g, '-') + '.json'
write(path, report)
console.log(report.checks.filter((x) => x.pass).length + '/' + report.checks.length, '→', path)
