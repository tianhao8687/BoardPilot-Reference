// Intentionally exit the disposable Node process, bypassing server shutdown.
// The only caller supplies a test folder and a simulated identity.
import assert from 'node:assert/strict'
import {resolve,dirname,join,basename} from 'node:path'
import {writeFileSync} from 'node:fs'
import {localHost,serve,waitFor} from './dialog-host.mjs'
import {fresh} from './scenarios.mjs'
import {raw,send} from './gates.mjs'
import {body} from '../../server/agents/ledger.mjs'
import {folder} from '../updates/helpers.mjs'
const [profile,stage,account,port,dbname]=process.argv.slice(2)
const parent=dirname(resolve(profile))
assert(process.env.BOARDPILOT_OFFLINE==='1'&&dirname(parent)===dirname(folder)&&
  /^upgrade-[\d.]+-\d+$/.test(basename(parent))&&['queued','sending','received','stored'].includes(stage))
const ctx={profile,root:join(profile,'data-v06'),pg:port?{port:Number(port)}:null,dbname}
const h=localHost()
h.identity=account
function cut(id){
  const j=body(h.db.data.attempts.byId(id))
  writeFileSync(join(parent,'cut-'+dbname+'-'+stage+'.json'),JSON.stringify({id,stage,state:j.state,
    intended:j.accept,delivered:h.runs.length,command:j.dialog.command,thread:j.thread}))
  process.exit(86)
}
await serve(ctx,h,async(_,v)=>{
  await fresh(v,'强退演练 · '+stage)
  if(stage==='queued')h.service.pump=()=>{}
  if(stage==='sending')h.service.run=j=>cut(j.id)
  if(stage==='received')h.onStart=run=>cut(run.job.id)
  if(stage==='stored')h.auto=true
  const r=await send(v,await raw(v,'回放 · '+stage))
  if(stage==='stored')await waitFor(()=>body(h.db.data.attempts.byId(r.attempt)).state==='returned')
  if(stage==='stored'||stage==='queued')cut(r.attempt)
  await waitFor(()=>false)
},parent)
throw Error('未执行退出注入')
