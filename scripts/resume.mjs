import { readFileSync, statSync } from 'node:fs'
import { replay } from '../server/handoff.mjs'
const file = process.argv[2]
if (!file || statSync(file).size > 8 * 1024 * 1024) throw Error('请输入小于 8 MB 的交接文件路径')
console.log(JSON.stringify(replay(JSON.parse(readFileSync(file))), null, 2))
