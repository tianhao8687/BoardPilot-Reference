import {workerData,parentPort} from 'node:worker_threads'
import {Store} from '../../server/store.mjs'
import {editThread} from '../../server/threads.mjs'
import {Postgres} from '../../server/storage/postgres.mjs'

const {engine,connection,project,thread,barrier,number}=workerData
const state=new Int32Array(barrier)
function sync(i){
  Atomics.add(state,i,1)
  Atomics.notify(state,i)
  if(Atomics.load(state,i)!==2&&Atomics.wait(state,i,1,15000)==='timed-out')throw Error('另一连接未到达')
}
function attempt(fn,message){
  try{fn();return true}
  catch(e){if(!message.test(e.message))throw e;return false}
}
const db=new Store(engine.files,()=>new Postgres(connection,engine))
try{
  const pid=db.driver.channel.one('SELECT pg_backend_pid() AS pid').pid
  const p=db.read(project),initial=p.seq,version=db.data.threads.read(project,thread).version
  sync(0)
  const saved=attempt(()=>db.transaction(()=>{
    Atomics.wait(state,3,0,100)
    p.name='并发写入 '+number
    db.save(p,'local','教学修改')
  }),/工程已变化/)
  sync(1)
  const draft=attempt(()=>editThread(db,db.read(project),{op:'save',thread,version,ui:{draft:'同步保存 '+number}}),/另一窗口/)
  sync(2)
  const claim=db.transaction(()=>{
    Atomics.wait(state,3,0,100)
    return db.data.queue.claimNext()
  })
  parentPort.postMessage({pid,saved,draft,initial,version,claimed:claim.claimed,job:claim.job?.id})
}finally{db.close()}
