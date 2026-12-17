import { createDesk } from '../server/quote-desk.mjs'
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
const desk = await createDesk(resolve(process.env.BOARDPILOT_DATA || 'data-v06'))
const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: !!process.stdin.isTTY,
})
console.log('BoardPilot · 本机报价台 · 未共享')
console.log('仅限同一系统用户在受信任的设备上核对。请把报价 CSV 拖入窗口或输入路径，然后按回车。')
console.log('只选择有权共享的文件。命令有 授权 摘要、撤回、状态、退出。')
rl.on('line', (text) => {
  const value = text.trim()
  if (!value) return
  try {
    if (['退出', 'exit'].includes(value)) return rl.close()
    if (['状态', 'status'].includes(value)) return console.log('状态', JSON.stringify(desk.state()))
    if (['撤回', 'revoke'].includes(value)) {
      desk.withdraw('人工撤回')
      console.log('已撤回，原先导入工程的快照仍保留')
      return
    }
    if (/^(?:授权|allow) /.test(value)) {
      const end = desk.grant(value.split(' ')[1])
      console.log('已授权 30 分钟，截止 ' + end + '。可输入 撤回 提前终止。')
      return
    }
    const file = desk.select(value.replace(/^"(.*)"$/, '$1'))
    console.log('已选 ' + file.name + ' · ' + file.count + ' 条。文件变化自动停止共享。')
    console.log('确认共享请输入　授权 ' + file.digest.slice(0, 12))
  } catch (e) {
    console.error('未完成 · ' + (e.code || e.message))
  }
})
rl.once('close', () => {
  desk.close()
  console.log('报价台已关闭')
  process.stdin.pause()
  if (!process.stdin.isTTY) process.stdin.destroy()
  process.stdin.unref?.()
})
rl.on('SIGINT', () => rl.close())
process.once('SIGINT', () => rl.close())
process.once('SIGTERM', () => rl.close())
