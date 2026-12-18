import {join} from 'node:path'
import {previewStorage,checkSource} from '../storage/transfer.mjs'
import {displayEngine} from '../storage/connection.mjs'
import {randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {findRelease,download,compare,ensure,unpack,verifyFolder,prepare,writeRecord,readJSON,sameBundle,bundle} from './release.mjs'
import {latestBackup,readBackup,renderBackup} from './backup-view.mjs'
import {DraftVault} from './drafts.mjs'
import {projectIndex} from './projects.mjs'
import {attachIdentity,binding} from './library.mjs'
import {inspectBeforeOpening,safeToStop} from './safety.mjs'

const when=()=>new Date().toISOString()
export const stageFile=profile=>join(profile,'prepared.json')
const online=()=>process.env.BOARDPILOT_OFFLINE!=='1'
export function validatePoint(store,project,seq,body){
  const {thread,version,draft,point}=body
  ensure(store.option('current')===project&&store.read(project).seq===seq&&store.option('thread:'+project)===thread,
    '工程或对话已切换。请回到最后编辑的位置再试。')
  const t=store.data.threads.checkpoint(thread,project)
  ensure(t&&!t.archived&&version===t.version&&JSON.parse(t.ui).draft===draft,'草稿未保存或另一窗口有新修改，已暂停切换。')
  ensure(point&&JSON.stringify(point).length<180000&&Number.isFinite(point.top)&&point.top>=0,'当前位置无法保存')
  return {project,thread,version,point}
}
export class UpdateControl{
  constructor({profile,id,plan,notice,session,position,onSwitch,entry,autoIndex,resume,engine,row}){
    this.engine=engine
    this.drafts=new DraftVault({profile,id,session,engine})
    this.indexOptions={profile,entry,autoIndex,anchor:engine?row.path:null}
    this.resume=resume
    this.empty=!!row?.fresh||!!row?.welcome
    this.profile=profile
    this.id=id
    this.plan=plan
    this.ready=false
    this.session=session
    this.position=position
    this.notice=notice
    this.onSwitch=onSwitch
    this.runtime=bundle()
    this.published=null
    this.prepared=null
    this.phase=''
    this.failure=''
    if(existsSync(stageFile(profile))){
      try{
        const target=readJSON(stageFile(profile))
        if(compare(target.version,this.runtime.version)>0){
          verifyFolder(target.dir,target.version)
          ensure(sameBundle(target,bundle(target.dir)),'已准备程序的界面已变化')
          this.prepared=target
        }
      }catch{this.failure='上次准备的更新包不完整，请重新检查或选择本地包。'}
    }
  }
  before(root){
    if(this.engine)checkSource(this.engine)
    else inspectBeforeOpening(root,this.plan)
  }
  attach(store){
    attachIdentity(store,this.id)
    if(!store.list().length){
      ensure(!this.engine&&this.empty,'原项目暂时无法打开，请核对原资料和完整备份。')
      store.set('boardpilot.welcome',this.id)
    }
    if(this.resume)ensure(store.list().some(p=>p.id===this.resume),'项目已改变，暂停打开。')
    this.store=store
  }
  launch(){
    const position=this.position
    this.position=null
    if(this.resume){this.store.set('current',this.resume);this.resume=null}
    this.index??=projectIndex(this.indexOptions,this.store)
    return {runtime:this.runtime,storage:displayEngine(this.engine),continuation:position,updateNotice:this.notice,continuedProjects:this.index.projects,unavailable:this.index.unavailable}
  }
  status(){
    const storage=displayEngine(this.engine)
    if(this.engine){
      try{this.store.option('boardpilot.library');storage.connected=true}
      catch{storage.connected=false}
    }
    return {running:this.runtime,storage,backup:binding(this.profile)?.backup,published:this.published?.version,prepared:this.prepared?.version,online:online(),
      phase:this.phase,failure:this.failure,notice:this.notice,managed:true}
  }
  async handle(store,project,seq,body,quiet){
    const {op}=body
    if(op==='status')return this.status()
    if(op==='backupInfo'){
      this.recent=latestBackup(this.profile)
      return {at:this.recent?.at,receipt:this.recent?.receipt}
    }
    if(op==='viewBackup'){
      ensure(this.recent&&body.receipt===this.recent.receipt,'请重新核对最新备份。')
      return {html:renderBackup(await readBackup(this.profile,this.recent))}
    }
    ensure(!this.phase,'正在准备更新，请稍候')
    this.failure=''
    if(op==='storagePreview'){
      this.move=null
      const {publicInfo,plan}=previewStorage(this,body)
      this.move=plan
      return publicInfo
    }
    if(op==='storageMove'){
      const current=binding(this.profile)
      ensure(current?.session===this.session&&current.id===this.id&&quiet(),'仍有写入或其他窗口在操作，请稍后重试。')
      ensure(this.move&&body.token===this.move.token&&this.move.expires>Date.now(),'目标已改变或核对已过期，请重新验证。')
      safeToStop(store)
      const position=validatePoint(store,project,seq,body)
      const session=randomUUID()
      this.ready=false
      this.next={storage:this.move,position,session}
      this.move=null
      return {session}
    }
    if(op==='continueProject'){
      const current=binding(this.profile)
      ensure(current?.id===this.id&&current.session===this.session,'工程已切换，请重新连接。')
      const workspace=this.index?.find(body.projectTo)
      ensure(workspace&&quiet(),'其他写入还未完成，请稍后再打开工程。')
      safeToStop(store)
      const saved=validatePoint(store,project,seq,body)
      const session=randomUUID()
      this.ready=false
      this.next={workspace,saved,project:body.projectTo,session}
      return {session}
    }
    if(op==='switch'){
      const target=this.prepared
      ensure(target&&body.versionTo===target.version,'请先准备并核验目标版本')
      verifyFolder(target.dir,target.version)
      ensure(sameBundle(target,bundle(target.dir)),'准备后的版本发生变化，请重新准备')
      const b=binding(this.profile)
      ensure(b?.id===this.id&&quiet(),'仍有其他写入或窗口在操作，请稍后重试。')
      safeToStop(store)
      const position=validatePoint(store,project,seq,body)
      const session=randomUUID()
      this.ready=false
      this.next={target,position,session}
      return {session,version:target.version}
    }
    try{
      if(op==='check'){
        ensure(online(),'当前是离线模式，请选择本地更新包')
        this.phase='正在检查发布版本'
        this.published=await findRelease()
      }else if(op==='local'||op==='prepare'){
        const local=op==='local'
        ensure(local||online()&&this.published&&compare(this.published.version,this.runtime.version)>0,'请先检查可用的新版')
        this.phase=local?'正在核验本地包':'正在下载新版'
        const bytes=local?Buffer.from(body.zip,'base64'):await download(this.published)
        const next=unpack(bytes,join(this.profile,'programs'),this.runtime.version,local?null:this.published.version)
        this.phase='正在验证新版能否启动，可继续编辑'
        const built=await prepare(next.dir,!online()||local)
        verifyFolder(next.dir,next.version)
        this.prepared={...next,...built,at:when()}
        writeRecord(stageFile(this.profile),this.prepared)
      }else throw Error('不支持的更新请求')
    }catch(e){
      this.failure=(/[\u4e00-\u9fa5]/.test(e.message)&&!e.message.includes('\n')?e.message:
        op==='check'?'更新源暂时不可达':'下载或验证未完成，请重试')+'。当前版本和原资料仍可用。'
    }finally{this.phase=''}
    return this.status()
  }
}
