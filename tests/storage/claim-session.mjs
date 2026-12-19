import {workerData,parentPort,threadId} from 'node:worker_threads'
import assert from 'node:assert/strict'
import {relative,resolve} from 'node:path'
import {Work} from '../../server/agents/work.mjs'
import {Store} from '../../server/store.mjs'
import {Postgres} from '../../server/storage/postgres.mjs'
import {unlock} from '../../server/storage/connection.mjs'
import {verifyRoot} from './worker-env.mjs'
verifyRoot(workerData.name)
const {barrier,root,engine}=workerData
assert(process.env.BOARDPILOT_OFFLINE==='1'&&/^upgrade-[\d.]+-\d+[\\/]/.test(relative(resolve('lab/runs'),resolve(root))))
const gate=new Int32Array(barrier)
const db=engine?new Store(engine.files,()=>new Postgres(unlock(engine.target),engine)):new Store(root)
try{
  // Participating dispatchers share the tested profile. Starting two full
  // workbenches here would correctly revoke each other's volatile identity.
  const w=Object.create(Work.prototype)
  Object.assign(w,{db,dialogEnabled:true,enabled:()=>true,capabilities:()=>({start:true})})
  Atomics.add(gate,0,1)
  Atomics.notify(gate,0)
  if(Atomics.load(gate,0)!==2)assert.notEqual(Atomics.wait(gate,0,1,10000),'timed-out')
  const j=w.claim()
  parentPort.postMessage({worker:threadId,rootName:workerData.name,claimed:j?.id||null})
}finally{db.close()}
