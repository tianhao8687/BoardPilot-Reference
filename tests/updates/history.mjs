import {resolve,join,dirname} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync,existsSync,cpSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import {discover,binding,saveBinding,inspectLibrary,dbFile,lockQuotes} from '../../server/updates/library.mjs'
import {secureData,inventory,assertPreserved,recoveryPath} from '../../server/updates/safety.mjs'
import {claimWorkspace} from '../../server/owner.mjs'
import {createDesk} from '../../server/quote-desk.mjs'
import {verifyRunning,reserve} from '../../server/instance.mjs'
import {buildProgram,bundle,hash,sameBundle,readJSON,findRelease,download,unpack,verifyFolder,releaseFile} from '../../server/updates/release.mjs'
import {check,refuse,dir,folder,history,logs,copySeed,oldSeed,api,running,details,connection,write,official,version} from './helpers.mjs'
import assert from 'node:assert/strict'

const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export async function inheritance(){
  for(const v of ['0.7.5','0.6.0']){
    const id=v==='0.7.5'?'A1':'A2'
    const {root,fixture,old}=copySeed('history-'+v,v)
    const profile=join(folder,'new-location-'+v)
    // The original entry point is the only migration trigger on versions without an update button.
    const before=details(root,fixture)
    const row=inspectLibrary(root)
    const priorInstall=process.env.BOARDPILOT_INSTALLS
    process.env.BOARDPILOT_INSTALLS=dirname(root)
    if(v==='0.6.0'){
      const {start}=await import(pathToFileURL(join(old,'server/start.mjs')))
      const oldDir=process.cwd()
      process.chdir(old)
      const srv=start(root,0)
      await once(srv,'listening')
      process.chdir(oldDir)
      try{
        const {port}=srv.address()
        await refuse('A2','旧服务存在时不接管端口，运行版本待确认',()=>reserve(root,port),/运行版本待确认/)
        await refuse('A2','原资料库使用中不抢占',()=>secureData(row,profile),/WORKSPACE_BUSY/)
        check('A2','旧服务仍可正常提供界面',srv.listening&&(await fetch('http://127.0.0.1:'+port)).ok)
      }finally{await new Promise(done=>srv.close(done))}
    }
    await running({profile},async origin=>{
      const request=await api(origin)
      const state=await request('launch')
      const th=await request('threads',state.p.id,state.p.seq)
      const after=details(root,fixture)
      const record=binding(profile)
      write('from-'+v,{oldCommit:oldSeed(v).sha,version,before,after,mode:record.notice.mode,actual:state.runtime})
      check(id,v+' 升级后仍使用同一资料库，无需选择路径',root===record.path&&row.identity===record.identity&&record.notice.mode==='compatible')
      check(id,'项目、版次、父子关系与当前板均未变化',after.project===fixture.project&&after.board===fixture.board&&
        after.twin[1]===fixture.project&&after.twin[2]&&after.twin[0]!==after.rev&&state.p.id===fixture.project)
      // Pre-panelChoice records opened an unpinned drawing by default.
      // Keep the stored bytes and check the new read-only view separately.
      check(id,'已置顶与已归档对话、草稿、设置和引用完全一致',th.thread.id===fixture.thread&&
        equal(before.ui,fixture.ui)&&equal(after.ui,fixture.ui)&&after.archived===1&&after.pinned===1&&equal(before.key,after.key))
      check(id,'旧版默认图纸按需打开，其余界面字段逐项保留',!fixture.ui.panelChoice&&!fixture.ui.pinned&&
        equal(th.thread.ui,{...fixture.ui,right:false}))
      check(id,'附件、固件、图纸与逐条消息内容一致',after.attachment===before.attachment&&after.snapshot===fixture.geometry&&
        after.firmware===fixture.firmware&&before.message===after.message&&existsSync(join(record.backup,'恢复清单.json')))
      check('A7','原任务仍未知、旧审批转历史，不重发不重放',after.attempt===before.attempt&&after.state==='unknown'&&
        !after.accepted&&after.openGrants===0&&after.outbox===0&&after.history&&after.approval==='pending'&&before.totals.requests===after.totals.requests)
      const found=await request('inspectReference',state.p.id,state.p.seq,{project:state.p.id,board:state.p.board,revision:state.p.rev,variant:state.p.variant,
        doc:state.p.g.doc,stamp:th.stamp,thread:th.thread.id,turn:fixture.turn,geometry:fixture.geometry,firmware:fixture.firmware,net:'SCL1',line:4,kind:'pins',conflicts:true})
      check(id,'旧引用仍能回到 SCL1 和对应固件行',found.net==='SCL1'&&found.firmwarePin==='PB7'&&found.boardPin==='PB6')
      check('A3','实际服务、JS 和 CSS 均与构建一致',sameBundle(state.runtime,bundle(dir)))
    })
    if(priorInstall)process.env.BOARDPILOT_INSTALLS=priorInstall
    else delete process.env.BOARDPILOT_INSTALLS
    const first=binding(profile)
    await running({profile},async origin=>{
      const current=binding(profile),again=details(root,fixture)
      const live=await verifyRunning(root,Number(new URL(origin).port))
      check('A6','再次启动不重复转换、备份或生成消息 '+v,current.backup===first.backup&&current.id===first.id&&
        current.version===live.version&&equal(before.key,again.key)&&equal(before.totals,again.totals))
      write('restart-'+v,{actual:live,library:current.id,firstBackup:first.backup,reopenedBackup:current.backup,again})
    })
  }
}
export async function paths(){
  const one=copySeed('old1'),two=copySeed('old2')
  const profile=join(folder,'separate-profile'),unknown=join(folder,'absent-volume','workspace')
  const opts={dir:join(folder,'new-installation'),profile,explicit:'',installations:[one.profile,two.profile]}
  const chosen=inspectLibrary(two.root)
  await refuse('A4','同名副本的最后活动相同且未绑定，绝不盲选或弹窗',()=>discover(opts),/无法安全接续/)
  check('A4','未绑定时不会新建或覆盖',!binding(profile)&&!existsSync(join(profile,'data-v06')))
  saveBinding(profile,{...chosen,id:'legacy-test',version:'0.7.5'})
  await refuse('A4','同路径资料库标识不一致时先停下',()=>discover(opts),/身份/)
  const row=inspectLibrary(two.root)
  connection(two.root,db=>db.prepare("INSERT INTO options VALUES('boardpilot.library',?)").run(JSON.stringify('legacy-test')),true)
  check('A4','同一已确认库自动找回，显式资料库位置优先',(await discover(opts)).identity===row.identity&&(await discover({...opts,explicit:one.root})).path===one.root)
  saveBinding(profile,{...row,path:unknown,id:'missing-test',version:'0.7.5'})
  await refuse('A8','旧盘失联不走首次安装流程',()=>discover({...opts,installations:[]}),/未连接/)
  check('A4','资料失联不写入空库',!existsSync(unknown)&&!existsSync(join(profile,'data-v06')))
  const foreign=[]
  const server=createServer((req,res)=>{foreign.push(req.method+' '+req.url);res.end('BoardPilot')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
    await refuse('A4','其他程序占用端口时拒绝启动',()=>reserve(unknown,server.address().port),/旧版本/)
    check('A4','端口冲突仅探测请求头，不向占用者发送工程数据',equal(foreign,['HEAD /'])&&!existsSync(unknown))
  }finally{await new Promise(done=>server.close(done))}
  const fresh=join(folder,'fresh')
  await running({profile:fresh},async origin=>{
    const status=await (await api(origin))('updates',null,null,{op:'status'})
    check('A8','首次安装可离线启动并建立独立资料库',!!binding(fresh).id&&!status.online&&status.running.version===version&&!status.published&&!status.prepared)
  })
}

export async function failures(){
  const {profile,root,fixture}=copySeed('failure')
  const row=inspectLibrary(root),original=inventory(root)
  const before=details(root,fixture)
  const same=()=>assert.equal(inventory(root).summary,original.summary)
  const fail=step=>name=>{if(name===step)throw Error('离线故障 · '+name)}
  const get=async()=>{throw Error('离线断开')}
  await refuse('A5','更新源不可用时检查失败可见',()=>findRelease(get),/离线断开/)
  const next=await findRelease(async()=>Buffer.from(JSON.stringify(['v0.7.6','v0.8.0-beta','v0.7.11'].map(name=>({name,commit:{sha:'a'.repeat(40)}})))))
  check('A3','按数字比较稳定版，忽略预发布版',next.version==='0.7.11')
  await refuse('A5','下载中断不会启动安装',()=>download(next,get),/离线断开/)
  const {files,zip,pack}=official()
  const stage=join(profile,'rejected')
  await refuse('A5','截断 ZIP 不能加载',()=>unpack(zip.subarray(0,80),stage,'0.7.5'),/损坏/)
  const changed=Buffer.from('body{display:none}')
  const name=Object.keys(files).find(k=>k.endsWith('.css'))
  await refuse('A5','改动一个样式文件导致完整性核对失败',()=>unpack(pack({...files,[name]:changed}),stage,'0.7.5'),/缺失或校验失败/)
  const altered=JSON.parse(files[releaseFile])
  altered.release.version='99.0.1'
  await refuse('A5','假冒来源或版本不会通过签名核验',()=>unpack(pack({...files,[releaseFile]:Buffer.from(JSON.stringify(altered))}),stage,'0.7.5'),/签名/)
  await refuse('A5','目标版本错误时拒绝替换',()=>unpack(zip,stage,'0.7.5','0.0.1'),/目标版本/)
  await refuse('A5','磁盘预检拒绝空间不足',()=>secureData(row,profile,{free:()=>({bavail:0,bsize:4096})}),/空间不足/)
  await refuse('A5','无法备份时不启动升级',()=>secureData(row,profile,{fault:fail('backup')}),/故障/)
  const desk=await createDesk(root)
  try{await refuse('A5','报价台未关闭时不可升级',()=>secureData(row,profile),/报价台/)}
  finally{desk.close()}
  same()
  const plan=await secureData(row,profile)
  const restored=details(plan.rescue,fixture)
  check('A5','独立恢复库能读回同一消息、中文草稿、原件与工作副本',equal(restored.key,before.key)&&restored.attachment===before.attachment&&
    restored.thread===before.thread&&restored.message===before.message&&restored.openGrants===0)
  write('backup-restored',{before,restored})
  const dbPath=dbFile(root)
  connection(root,db=>db.exec('PRAGMA user_version=99'),true)
  const newer=inspectLibrary(root)
  await refuse('A6','高版本库拒绝降级并保持资料格式',()=>secureData(newer,profile),/拒绝降级/)
  await refuse('A6','旧写入者同样被独占锁入口拒绝',()=>claimWorkspace(root),/更新版本/)
  check('A6','新格式标志未被改动',inspectLibrary(root).schema===99)
  connection(root,db=>db.exec('PRAGMA user_version=6'),true)
  const draft='新版保存的新增内容不应被回退覆盖'
  connection(root,db=>db.prepare("UPDATE bp_threads SET ui=json_set(ui,'$.draft',?) WHERE id=?").run(draft,fixture.thread),true)
  check('A6','回退采用独立恢复库，保留含新增草稿的完整目录',recoveryPath(row,plan)===plan.rescue&&details(root,fixture).ui.draft===draft&&
    details(plan.rescue,fixture).ui.draft===before.ui.draft)
  const after=await secureData(row,profile)
  check('A6','含新增工作的新副本可单独恢复',details(after.rescue,fixture).ui.draft===draft)
}

export async function conversion(){
  const old=join(history,'0.4.0'),seed=join(history,'0.4.0-data')
  if(!existsSync(dbFile(seed))){
    const files=unzipSync(execFileSync('git',['archive','--format=zip','b0004dfaf825de367e128547e0bd8dc5f087d101'],{cwd:dir,maxBuffer:32e6}))
    for(const [f,bytes] of Object.entries(files))if(!f.endsWith('/')&&!f.includes('..')&&!f.includes('\\')&&!f.startsWith('/')){
      const to=join(old,f);mkdirSync(dirname(to),{recursive:true});writeFileSync(to,bytes)
    }
    execFileSync(process.execPath,['--input-type=module','-e',"import {Controller} from './server/controller.mjs';const c=new Controller(process.argv[1]);c.close()",seed],{cwd:old,windowsHide:true})
  }
  const profile=join(folder,'old-schema')
  const root=join(profile,'data-v06')
  cpSync(seed,root,{recursive:true})
  const prior=inventory(root),row=inspectLibrary(root)
  check('A6','旧格式样例来自 v0.4.0 历史版本',row.schema===0)
  await refuse('A5','转换副本中断不改原库',()=>secureData(row,profile,{fault:step=>{if(step==='migration')throw Error('副本中断')}}),/副本中断/)
  check('A5','迁移失败后原库和附件完整',inventory(root).summary===prior.summary&&inspectLibrary(root).schema===0)
  await running({profile},async origin=>{
    const b=binding(profile)
    const state=await (await api(origin))('launch')
    check('A6','旧格式仅在副本转换，原件仍为旧格式',b.path!==root&&state.p&&inspectLibrary(root).schema===0&&inspectLibrary(b.path).schema===6&&
      inventory(root).summary===prior.summary&&b.notice.mode==='converted')
  })
  const saved=binding(profile)
  await running({profile},async()=>{
    const b=binding(profile)
    const count=connection(b.path,db=>db.prepare('SELECT count(*) n FROM bp_upgrade_log').get().n)
    check('A6','重开已转换资料库，转换日志只有一次',b.path===saved.path&&b.id===saved.id&&count===1&&b.backup===saved.backup)
    write('converted',{prior:prior.key,after:inventory(b.path).key,schema:6,source:0,entries:count})
  })
}
