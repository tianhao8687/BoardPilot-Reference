// Two independent command handlers for the same isolated offline profile.
// The winning job is dispatched by the parent to its one editor replay.
import {parentPort,workerData,threadId} from 'node:worker_threads'
import {resolve,relative} from 'node:path'
import assert from 'node:assert/strict'
import {Store} from '../../server/store.mjs'
import {Postgres} from '../../server/storage/postgres.mjs'
import {unlock} from '../../server/storage/connection.mjs'
import {NativeJobs} from '../../server/native/jobs.mjs'
import {verifyRoot} from './worker-env.mjs'
verifyRoot(workerData.name)
const {root,engine,barrier,key,seq,d}=workerData
assert(process.env.BOARDPILOT_OFFLINE==='1'&&/^upgrade-[\d.]+-\d+[\\/]/.test(relative(resolve('lab/runs'),resolve(root))))
assert.equal(d.op,'execute')
const db=engine?new Store(engine.files,()=>new Postgres(unlock(engine.target),engine)):new Store(root)
try{
  const gate=new Int32Array(barrier)
  const slot=Object.create(NativeJobs.prototype)
  let claim=null
  Object.assign(slot,{db,clock:Date.now,silkHost:{},schedule:j=>{claim=j.id}})
  Atomics.add(gate,0,1)
  Atomics.notify(gate,0)
  if(Atomics.load(gate,0)!==2)assert.notEqual(Atomics.wait(gate,0,1,15000),'timed-out')
  try{
    const r=await slot.handle(key,seq,d)
    assert.equal(r.job,claim)
    parentPort.postMessage({worker:threadId,rootName:workerData.name,claim})
  }catch(err){
    if(!/LEASE_BUSY/.test(err.message))throw err
    parentPort.postMessage({worker:threadId,rootName:workerData.name,claim:null,reason:err.message})
  }
}finally{db.close()}
