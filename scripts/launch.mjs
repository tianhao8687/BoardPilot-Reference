import { spawn } from 'node:child_process'
const port = Number(process.env.BOARDPILOT_PORT || 7426)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('端口应为 1024 到 65535')
if (Number(process.versions.node.split('.')[0]) < 24) throw Error('请使用 Node.js 24 或以上版本')
const url = 'http://127.0.0.1:' + port + '/'
const open = () => {
  console.log('BoardPilot · ' + url)
  console.log('保留此窗口以继续工作。按 Ctrl+C 正常关闭。')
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
if(process.argv.includes('--test-codex'))process.env.BOARDPILOT_CODEX_TEST='6.3a-medium'
try{
  if(process.env.BOARDPILOT_CODEX_TEST==='6.3a-medium')
    console.log('Codex 接入测试指定 gpt-6.3-astra · medium。宿主不支持时停止。')
  const {supervise}=await import('../server/updates/supervisor.mjs')
  await supervise({port,open})
}catch(e){
  console.error('没有切换工作台。'+e.message+' 请在原窗口保存后正常关闭，再重试。')
  process.exitCode=1
}
