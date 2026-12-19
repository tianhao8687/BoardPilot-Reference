import {waitingRoom} from './waiting-room.mjs'
import {rememberBackup} from './backup-view.mjs'
import {fork} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {existsSync,unlinkSync} from 'node:fs'
import {activeEngine,remember,marker} from '../storage/connection.mjs'
import {prepareStorage} from '../storage/transfer.mjs'
import {once} from 'node:events'
import {reserve,verifyRunning} from '../instance.mjs'
import {confirmLibrary,binding,saveBinding,discover,inspectLibrary,sameLibrary,profilePath,lockDirectory,lockQuotes} from './library.mjs'
import {bundle,buildProgram,compare,ensure,verifyFolder,versionAt,sameBundle,readJSON,writeRecord} from './release.mjs'
import {secureData,recoveryPath,inventory,assertPreserved} from './safety.mjs'

const journal=profile=>join(profile,'transition.json')
const describe=e=>e.message.replace(/[\r\n].*/s,'').slice(0,250)
function listen(child,kind,limit=60000){
  return new Promise((accept,reject)=>{
    const finish=(ok,value)=>{
      clearTimeout(timer)
      child.off('message',message)
      child.off('exit',exit)
      child.off('error',error)
      if(ok)accept(value)
      else reject(value)
    }
    const message=data=>{
      if(data.type===kind)finish(true,data)
      else if(data.type==='failed')finish(false,Error(data.error))
    }
    const exit=()=>finish(false,Error('工作台进程未能正常启动'))
    const error=e=>finish(false,e)
    const timer=setTimeout(()=>finish(false,Error('工作台启动核对超时')),limit)
    child.on('message',message)
    child.once('exit',exit)
    child.once('error',error)
  })
}
async function stop(child){
  if(!child||child.exitCode!=null||child.signalCode)return
  const waiting=once(child,'exit')
  if(child.connected)child.send({type:'stop'},()=>{})
  await waiting
}
function selectProgram(dir,prior){
  if(prior?.managed&&compare(prior.version,versionAt(dir))>0){
    verifyFolder(prior.program,prior.version)
    return prior.program
  }
  return dir
}
export async function supervise(options){
  const profile=resolve(options.profile||profilePath())
  const dir=resolve(options.dir||process.cwd())
  let opened=false
  const open=()=>{if(!opened){opened=true;options.open()}}
  for(;;){
    try{return await launchWorkspace({...options,dir,profile,open})}
    catch(e){
      const previous=binding(profile)
      if(!previous||options.inherited||e.code==='BP_PORT_MISMATCH'||!/原磁盘|资料库未连接|PostgreSQL|工作区身份|资料目录不完整|资料库身份与上次/.test(e.message)||
          /占用|另一工作台/.test(e.message))throw e
      console.error('没有切换资料，等待原连接恢复。')
      const retry=await waitingRoom({profile,previous,open,port:options.port,reason:describe(e)})
      if(!retry)return
    }
  }
}
async function launchWorkspace({port,open,profile=profilePath(),dir=process.cwd(),inherited,fault=(_step)=>{}}){
  profile=resolve(profile)
  dir=resolve(dir)
  const previous=binding(profile)
  let program=selectProgram(dir,previous)
  const initial=inherited?inspectLibrary(previous.path):await discover({profile,dir})
  if(inherited)ensure(sameLibrary(previous,initial),'切换前工作区已改变')
  let row=initial
  // A fresh build is required even when only CSS changed or an old dist still exists.
  const built=await buildProgram(program)
  console.log('已准备 v'+built.version+' · JS '+built.js.slice(0,12)+' · CSS '+built.css.slice(0,12))
  process.chdir(program)
  const canStart=await reserve(row.path,port)
  if(!canStart){
    console.log('已核实同一资料库、版本和接入设置，复用当前工作台。')
    open()
    return
  }
  await new Promise(done=>canStart.close(done))
  if(!inherited&&!row.fresh)confirmLibrary(row)
  const unlock=inherited?()=>{}:lockDirectory(profile,'launcher.sqlite')
  let active,stopping=false
  const shutdown=()=>{stopping=true;if(active?.connected)active.send({type:'stop'},()=>{})}
  process.on('SIGINT',shutdown)
  process.on('SIGTERM',shutdown)
  const storeJournal=data=>writeRecord(journal(profile),data)
  let current=previous
  let info=built
  let next=inherited||null,alreadyOpen=!!inherited
  let interrupted=false
  try{
    if(existsSync(journal(profile))){
      const old=readJSON(journal(profile))
      if(old.pending&&old.session!==previous?.session&&sameLibrary(old.row,initial)){
        interrupted=true
        console.log('上次切换未完成，保留原资料和已验证备份，恢复上次程序。')
      }
    }
    while(!stopping){
      const prior=row,priorInfo=info,priorProgram=program
      let session=next?.session||randomUUID(),notice=current?.notice?{...current.notice,history:true}:null
      const switching=!!next?.workspace
      const priorEngine=activeEngine(profile,prior,current)
      let engine=priorEngine,newMarker=false
      let position=next?.position,sourcePlan=null
      let plan=null,releaseQuote=null,phase='检查当前资料库',nextRow=row
      let changed=!!next||!row.fresh&&(!sameLibrary(current,row)||current.version!==info.version)
      if(!next&&interrupted&&current&&sameLibrary(current,row)&&current.version===info.version)changed=false
      const launch=async()=>{
        ensure(!stopping,'已取消启动')
        process.chdir(program)
        const id=nextRow.id||randomUUID()
        if(plan)releaseQuote=lockQuotes(engine?.files||nextRow.path)
        active=fork(join(program,'scripts/host.mjs'),[],{cwd:program,windowsHide:true,execArgv:[],
          env:{...process.env,BOARDPILOT_DATA:nextRow.path,BOARDPILOT_PROFILE:profile},
          stdio:['ignore','inherit','inherit','ipc']})
        const child=active
        const ready=listen(child,'checked')
        const result=new Promise((done,fail)=>{
          let handoff
          child.on('message',m=>{if(m.type==='switch')handoff=m.next})
          child.once('exit',code=>done({handoff,code}))
          child.once('error',err=>done({err}))
        })
        child.send({type:'start',storageControl:true,snapshotRecovery:true,checkpointFormat:3,engine,launcher:info.version,entry:dir,resume:plan&&switching?next.project:null,autoIndex:!process.env.BOARDPILOT_DATA||!!inherited,row:nextRow,session,profile,id,port,position,plan:engine?null:plan,notice})
        const check=await ready
        phase='核对正在运行的程序、资料和附件'
        ensure(sameBundle(check.runtime,info)&&check.root.id===id,'服务版本或资料库身份变化')
        ensure(check.engine===engine?.token,'正在运行的数据源与核对结果不符。')
        const live=await verifyRunning(nextRow.path,port)
        ensure(sameBundle(live,info),'正在运行的前端与准备版本不一致')
        if(plan){
          if(!engine)assertPreserved(plan.before,inventory(nextRow.path))
          fault('startup')
        }
        const predecessors=plan?.mode==='returned'?
          [...(current?.predecessors||[]),{identity:prior.identity,path:prior.path}]:
          current?.id===id?current.predecessors:undefined
        // After launching an unpacked signed upgrade directly, remember it for
        // older shortcuts too. Never register an unsigned development tree.
        let managed=program!==dir||!!(current?.managed&&program===current.program)
        if(!managed&&current?.version&&compare(info.version,current.version)>0&&sameLibrary(current,check.root)){
          try{verifyFolder(program,info.version);managed=true}catch{/* Unmanaged development build. */}
        }
        const state={engine:engine?.token,predecessors,path:check.root.path,identity:check.root.identity,id,program,version:info.version,
          managed,session,notice,backup:plan?.backup||sourcePlan?.backup||current?.backup||null}
        if(next?.storage&&engine&&engine.token!==priorEngine?.token){
          remember(profile,nextRow,engine)
          newMarker=true
        }
        if(plan?.backup)rememberBackup(profile,state)
        saveBinding(profile,state)
        const opened=listen(child,'opened')
        child.send({type:'open'})
        await opened
        current=state
        row=check.root
        releaseQuote?.();releaseQuote=null
        storeJournal({pending:false,session,version:state.version,at:new Date().toISOString()})
        console.log('正在运行 v'+state.version+' · 已核对服务、脚本、样式和资料库')
        if(notice&&!notice.history)console.log(notice.text)
        if(!alreadyOpen){open();alreadyOpen=true}
        return {result}
      }
      let started
      try{
        if(next&&!switching&&!next.storage){
          phase='核对更新包'
          verifyFolder(next.target.dir,next.target.version)
          ensure(compare(next.target.version,info.version)>0&&sameBundle(bundle(next.target.dir),next.target),'准备版本已变化，未切换')
          program=next.target.dir
          info=next.target
        }
        if(changed){
          phase='备份并核对资料'
          storeJournal({pending:true,session,row:prior,from:current?.version,to:info.version})
          console.log('正在备份并核对原资料。')
          if(switching){
            phase='备份当前工作区'
            sourcePlan=priorEngine?await prepareStorage({profile,row:prior,engine:priorEngine,fault}):await secureData(prior,profile,{fault})
            storeJournal({pending:true,session,row:prior,backup:sourcePlan.backup,rescue:sourcePlan.rescue,to:info.version})
            fault('leaving')
            phase='核对并备份所选工作区'
            const selected=confirmLibrary(next.workspace)
            engine=activeEngine(profile,selected,current)
            plan=engine?await prepareStorage({profile,row:selected,engine,fault}):await secureData(selected,profile,{fault})
          }else if(next?.storage||engine){
            phase=next?.storage?'备份并核对存储切换':'备份并核对 PostgreSQL'
            plan=await prepareStorage({profile,row:prior,engine,move:next?.storage,fault})
            engine=plan.engine
          }else plan=await secureData(prior,profile,{fault})
          storeJournal({pending:true,session,row:prior,sourceBackup:sourcePlan?.backup,backup:plan.backup,rescue:plan.rescue,from:current?.version,to:info.version})
          nextRow=inspectLibrary(plan.root)
          notice={ok:true,sourceBackup:sourcePlan?.backup,text:plan.text||(switching?'已接续项目，原草稿已保存。':'已更新到 v'+info.version+'，已接续上次工作。'),at:new Date().toISOString(),mode:plan.mode,
            totals:plan.before.totals,warnings:plan.before.warnings,backup:plan.backup,position:!!position}
        }else if(interrupted){
          notice={ok:false,text:'上次切换中断。当前 v'+info.version+'，原资料仍可用。请重新检查更新。'}
        }
        phase='启动并核对工作台'
        started=await launch()
      }catch(e){
        await stop(active)
        releaseQuote?.();releaseQuote=null
        if(!next||stopping)throw e
        console.error(phase+'失败。'+describe(e))
        const previousPlan=switching?sourcePlan:plan
        if(switching)position=next.saved
        if(newMarker){
          if(priorEngine)remember(profile,prior,priorEngine)
          else if(readJSON(marker(prior.path)).token===engine.token)unlinkSync(marker(prior.path))
        }
        engine=priorEngine
        const path=engine||next.storage?prior.path:recoveryPath(prior,previousPlan)
        nextRow=inspectLibrary(path)
        info=priorInfo
        program=priorProgram
        notice={ok:false,text:phase+'失败。'+describe(e)+' 已恢复 v'+info.version+'，'+
          (path===prior.path?'原资料已保留。':'使用已核验的恢复副本，原目录保留。')+' 可重试。',at:new Date().toISOString(),backup:previousPlan?.backup}
        plan=null
        notice.text+=' 当前使用 '+(engine?'PostgreSQL':'SQLite')+'。'
        started=await launch()
      }
      const result=await started.result
      active=null
      if(result.err)throw result.err
      if(!result.handoff){
        ensure(stopping||!result.code,'服务已退出，未继续切换。')
        break
      }
      next=result.handoff
    }
  }finally{
    process.off('SIGINT',shutdown)
    process.off('SIGTERM',shutdown)
    await stop(active)
    unlock()
  }
}
