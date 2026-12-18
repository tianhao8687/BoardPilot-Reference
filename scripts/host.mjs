// One process owns the workspace. The launcher opens editing only after readback.
import {once} from 'node:events'
import {start,launchLocal} from '../server/start.mjs'
import {checkAssets} from '../server/instance.mjs'
import {bundle,ensure} from '../server/updates/release.mjs'
import {UpdateControl} from '../server/updates/control.mjs'
import {inspectLibrary,sameLibrary,binding} from '../server/updates/library.mjs'
import {activeEngine} from '../server/storage/connection.mjs'
import {inventory,assertPreserved} from '../server/updates/safety.mjs'

if(process.argv.includes('--preflight')){
  ensure(process.env.BOARDPILOT_OFFLINE==='1'&&process.env.BOARDPILOT_DATA,'预检须在独立工作区进行')
  const service=start(process.env.BOARDPILOT_DATA,0)
  await once(service,'listening')
  try{await checkAssets('http://127.0.0.1:'+service.address().port,bundle())}
  finally{await new Promise(done=>service.close(done))}
}else if(process.send){
  let service,control,config,closing=false,delegated=false
  const close=async next=>{
    if(delegated){process.emit('SIGINT');return}
    if(closing)return
    closing=true
    if(service?.listening)await new Promise(resolve=>{service.close(resolve);service.closeIdleConnections()})
    // A pre-0.8.1 launcher understands release switches only. Keep its profile
    // lock and delegate workspace handoff to the current signed supervisor.
    if(next&&process.connected&&(next.workspace&&!config.launcher||!config.storageControl&&(next.storage||control.engine||next.workspace))){
      delegated=true
      process.off('SIGINT',cancel)
      try{
        const {supervise}=await import('../server/updates/supervisor.mjs')
        await supervise({port:config.port,profile:config.profile,open:()=>{},inherited:next})
      }catch(e){console.error(e.message);process.exitCode=1}
    }else if(process.connected&&next)process.send({type:'switch',next})
    if(process.connected)process.disconnect()
  }
  process.on('disconnect',()=>close())
  const cancel=()=>close()
  process.on('SIGINT',cancel)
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
      config=message
      const {row,port,plan}=message
      if(!row.fresh)ensure(sameLibrary(row,inspectLibrary(row.path)),'资料库身份不一致，停止启动')
      if(!message.storageControl)message.engine=activeEngine(message.profile,row,binding(message.profile))
      control=new UpdateControl({...message,onSwitch:close})
      service=await launchLocal(row.path,port,control)
      ensure(service,'已有实例正在使用该资料库')
      const info=inspectLibrary(row.path)
      ensure(info.id===message.id&&info.schema===6,'读取资料库身份或格式失败')
      if(plan)assertPreserved(plan.before,inventory(row.path))
      process.send({type:'checked',root:info,runtime:control.runtime,engine:control.engine?.token})
    }catch(e){
      if(process.connected)process.send({type:'failed',error:e.message})
      await close()
    }
  })
}
