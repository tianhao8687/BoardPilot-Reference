// One process owns the workspace. The launcher opens editing only after readback.
import {once} from 'node:events'
import {start,launchLocal} from '../server/start.mjs'
import {checkAssets} from '../server/instance.mjs'
import {bundle,ensure} from '../server/updates/release.mjs'
import {UpdateControl} from '../server/updates/control.mjs'
import {inspectLibrary,sameLibrary} from '../server/updates/library.mjs'
import {inventory,assertPreserved} from '../server/updates/safety.mjs'

if(process.argv.includes('--preflight')){
  ensure(process.env.BOARDPILOT_OFFLINE==='1'&&process.env.BOARDPILOT_DATA,'预检须在独立工作区进行')
  const service=start(process.env.BOARDPILOT_DATA,0)
  await once(service,'listening')
  try{await checkAssets('http://127.0.0.1:'+service.address().port,bundle())}
  finally{await new Promise(done=>service.close(done))}
}else if(process.send){
  let service,control,closing=false
  const close=async next=>{
    if(closing)return
    closing=true
    if(service?.listening)await new Promise(resolve=>{service.close(resolve);service.closeIdleConnections()})
    if(process.connected&&next)process.send({type:'switch',next})
    if(process.connected)process.disconnect()
  }
  process.on('disconnect',()=>close())
  process.on('SIGINT',()=>close())
  process.on('SIGTERM',()=>close())
  process.on('message',async message=>{
    if(message.type==='stop')return close()
    if(message.type==='open'&&service){
      control.ready=true
      process.send({type:'opened'})
      return
    }
    if(message.type!=='start'||control)return
    try{
      const {row,port,plan}=message
      if(!row.fresh)ensure(sameLibrary(row,inspectLibrary(row.path)),'资料库身份不一致，停止启动')
      control=new UpdateControl({...message,onSwitch:close})
      service=await launchLocal(row.path,port,control)
      ensure(service,'已有实例正在使用该资料库')
      const info=inspectLibrary(row.path)
      ensure(info.id===message.id&&info.schema===6,'读取资料库身份或格式失败')
      if(plan)assertPreserved(plan.before,inventory(row.path))
      process.send({type:'checked',root:info,runtime:control.runtime})
    }catch(e){
      if(process.connected)process.send({type:'failed',error:e.message})
      await close()
    }
  })
}
