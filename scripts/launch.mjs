import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const port = Number(process.env.BOARDPILOT_PORT || 7419)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('端口应为 1024 到 65535')
if (Number(process.versions.node.split('.')[0]) < 24) throw Error('请使用 Node.js 24 或以上版本')
const url = 'http://127.0.0.1:' + port + '/'
const open = () => {
  console.log('BoardPilot · ' + url)
  if (
    process.platform === 'win32' &&
    process.env.BOARDPILOT_NO_BROWSER !== '1' &&
    !process.argv.includes('--no-browser')
  ) {
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', 'Start-Process -FilePath $env:BP_PREVIEW'],
      { env: { ...process.env, BP_PREVIEW: url }, windowsHide: true, stdio: 'ignore' },
    )
    proc.on('error', () => console.log('请手动打开上方网址'))
    proc.unref()
  }
}
let existing
try {
  existing = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1600) })
} catch {}
if (existing) {
  if (!existing.ok || !(await existing.text()).includes('BoardPilot · 硬件工作台'))
    throw Error('端口已被其他服务使用，请更换 BOARDPILOT_PORT')
  console.log('已检测到运行中的工作台。')
  open()
} else {
  const { start } = await import('../server/start.mjs')
  const service = start(process.env.BOARDPILOT_DATA || resolve('data'), port)
  await once(service, 'listening')
  open()
  console.log('保留此窗口以继续工作。按 Ctrl+C 停止本地服务。')
  process.on('SIGINT', () => service.close())
}
