import { Store } from '../server/store.mjs'
import { applyApproved } from '../server/changes.mjs'
const [root, key, stage] = process.argv.slice(2)
const s = new Store(root)
const p = s.read(key),
  token = p.pending.approval
s.publish(
  key,
  p.seq,
  token,
  (a) => applyApproved(a, token),
  (point) => {
    if (point === stage) process.exit(73)
  },
)
throw Error('没有进入故障点')
