// Run only as a child in a disposable test profile.
import {resolve,sep} from 'node:path'
import {api,running} from './helpers.mjs'
import assert from 'node:assert/strict'
const [profile,dir,other]=process.argv.slice(2)
assert(process.env.BOARDPILOT_OFFLINE==='1'&&[profile,dir,other].every(p=>resolve(p).startsWith(resolve('lab/runs')+sep)))
await running({dir,profile,fault:step=>{if(step==='leaving')process.exit(78)}},async origin=>{
  const request=await api(origin)
  const {p,continuedProjects}=await request('launch')
  const {thread}=await request('threads',p.id,p.seq)
  const update=body=>request('updates',p.id,p.seq,body)
  const projectTo=continuedProjects[0].id
  await update({op:'continueProject',projectTo,thread:thread.id,version:thread.version,draft:thread.ui.draft,point:{top:0}})
  await new Promise(r=>setTimeout(r,30000))
})
