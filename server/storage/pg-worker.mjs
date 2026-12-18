// One worker owns exactly one pg.Client. The connection is never replaced or
// automatically retried. No exception text from the driver crosses this boundary.
import {workerData} from 'node:worker_threads'
const {port,signal,config}=workerData
const flag=new Int32Array(signal)
let client,broken=false
const safe=code=>['28P01','28000','3D000','42501','23505','23503','40001','40P01','55P03','57014',
  'ECONNRESET','ECONNREFUSED','ETIMEDOUT','57P01','57P02','57P03','08006','42P01','42703','42601',
  'ERR_MODULE_NOT_FOUND','22021','22003','22P02','42P07','25P02','42704','42883','3F000','42710'].includes(code)?code:'PG_FAILURE'
function send(data){
  port.postMessage(data)
  Atomics.store(flag,0,1)
  Atomics.notify(flag,0)
}
port.on('message',async ({type,text,values})=>{
  try{
    if(type==='close'){
      if(client)await client.end().catch(()=>{})
      send({})
      port.close()
      return
    }
    if(type==='connect'){
      const {Client,types}=await import('pg')
      types.setTypeParser(20,input=>{
        const n=Number(input)
        if(!Number.isSafeInteger(n))throw Object.assign(Error(),{code:'22003'})
        return n
      })
      client=new Client({...config,host:'127.0.0.1',ssl:false,connectionTimeoutMillis:4800,
        statement_timeout:20000,lock_timeout:4800,query_timeout:25000,idle_in_transaction_session_timeout:180000,
        application_name:'BoardPilot'})
      client.on('error',()=>{broken=true})
      client.on('end',()=>{broken=true})
      await client.connect()
      await client.query('SET search_path TO boardpilot, pg_catalog')
      send({connected:true})
      return
    }
    if(broken||!client){send({error:'08006'});return}
    const result=await client.query(text,values)
    send(Array.isArray(result)?{}:{rows:result.rows,changes:result.rowCount,command:result.command})
  }catch(e){send({error:broken?'08006':safe(e.code)})}
})
