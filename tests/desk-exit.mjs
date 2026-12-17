import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { temp, write } from './support.mjs'
import { limitedEnv } from '../server/eda.mjs'
const report = {
  id: 'P25b',
  time: new Date().toISOString(),
  pass: false,
  prior:
    'HTTP checks passed. Child still alive after the session file disappeared. Ended that isolated child during P25. Closing the input stream is now checked separately.',
  trials: [],
}
try {
  for (const action of ['explicit', 'eof']) {
    const root = temp()
    const cp = spawn(process.execPath, ['scripts/quote-desk.mjs'], {
      windowsHide: true,
      env: { ...limitedEnv(), BOARDPILOT_DATA: root },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const done = once(cp, 'exit')
    const timeout = setTimeout(() => cp.kill(), 5500)
    let message = ''
    cp.stdout.on('data', (v) => (message += v.toString()))
    await once(cp.stdout, 'data')
    const lease = join(root, 'quote-desk.session.json')
    assert.ok(existsSync(lease))
    if (action === 'explicit') cp.stdin.write('退出\n')
    else cp.stdin.end()
    const [code, signal] = await done
    clearTimeout(timeout)
    const row = {
      action,
      code,
      signal,
      sessionRemoved: !existsSync(lease),
      message: message.includes('报价台已关闭'),
    }
    report.trials.push(row)
    assert.ok(code === 0 && row.sessionRemoved && row.message)
  }
  report.pass = true
  console.log(report.trials)
} finally {
  write('evidence/planners/desk-exit.json', report)
}
