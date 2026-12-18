// A draft is text and references only. Never persist commands or consent here.
// Use a separate, user-scoped file for each writer so concurrent windows cannot
// replace one another. Only the exact original conversation may reconcile it.
import {join,resolve} from 'node:path'
import {userInfo} from 'node:os'
import {existsSync,lstatSync,readdirSync,unlinkSync,mkdirSync,realpathSync} from 'node:fs'
import {ensure,hash,space,readJSON,writeRecord} from './release.mjs'
import {pathKey,binding} from './library.mjs'
import {openPostgres} from '../storage/connection.mjs'
import {editThread,readThreads,assertThreadRefs} from '../threads.mjs'

const fingerprint=x=>hash(JSON.stringify(x))
const same=(a,b)=>a.draft===b.draft&&fingerprint(a.refs)===fingerprint(b.refs)
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const allowed=ui=>typeof ui?.draft==='string'&&ui.draft.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(ui.draft)&&
  Array.isArray(ui.refs)&&ui.refs.length<=16&&Buffer.byteLength(JSON.stringify(ui.refs))<180000
function userKey(){
  const {username,uid,homedir}=userInfo()
  return [username,uid,homedir,process.env.USERDOMAIN||'']
}
export class DraftVault{
  constructor({profile,id,engine,session},user=userKey(),free){
    this.profile=resolve(profile)
    this.home=join(this.profile,'drafts')
    this.library=id
    this.engine=engine
    this.session=session
    this.free=free
    this.owner=fingerprint([user,pathKey(profile),id,engine?.token||'sqlite'])
    this.tickets=new Map()
  }
  key(p,tid){
    this.identity??=binding(this.profile)?.identity||this.library
    return fingerprint([this.owner,this.identity,p.id,p.board,p.rev,p.variant,tid])
  }
  folder(ticket,create=false){
    ensure(this.tickets.has(ticket)&&/^[a-f0-9]{64}$/.test(ticket),'原对话尚未核对。')
    const path=join(this.home,ticket)
    for(const d of [this.home,path]){
      if(create&&!existsSync(d))mkdirSync(d,{mode:0o700})
      if(existsSync(d))ensure(lstatSync(d).isDirectory()&&pathKey(realpathSync.native(d))===pathKey(d),'草稿目录不可用。')
    }
    return path
  }
  check(ticket,project,thread){
    const pair=this.tickets.get(ticket)
    ensure(pair&&pair.project===project&&pair.thread===thread,'草稿不属于当前工程或对话。')
  }
  read(file,ticket){
    ensure(lstatSync(file).isFile()&&lstatSync(file).size<300000,'无法读取本机稿。')
    const {record,digest}=readJSON(file)
    ensure(record?.ticket===ticket&&allowed(record)&&Number.isSafeInteger(record.version)&&fingerprint(record)===digest,'本机稿校验失败。')
    return record
  }
  save(project,{draftTicket:ticket,writer,ui,thread,version}){
    this.check(ticket,project,thread)
    ensure(uuid.test(writer)&&allowed(ui)&&Number.isSafeInteger(version)&&version>=0,'草稿或引用不完整。')
    try{
      const root=this.folder(ticket,true)
      const file=join(root,writer+'.json')
      const record={ticket,version,draft:ui.draft,refs:ui.refs,at:new Date().toISOString()}
      const digest=fingerprint(record)
      space(root,Buffer.byteLength(JSON.stringify(record))*3+65536,this.free)
      writeRecord(file,{record,digest})
      ensure(fingerprint(this.read(file,ticket))===digest,'未能读回本机稿。')
      return {localDraft:true,version,at:record.at,digest}
    }catch(e){
      return {localDraft:false,version,reason:/空间|ENOSPC|EDQUOT/.test(e.message)?'磁盘空间不足':'写入或读回失败'}
    }
  }
  reconnect(db,project,d){
    this.check(d.draftTicket,project,d.thread)
    const active=binding(this.profile)
    ensure(active?.id===this.library&&active.identity===this.identity&&active.session===this.session&&active.engine===this.engine?.token&&!db.tx.owner,
      '当前工作区发生变化，请重新打开原工程。')
    if(this.engine&&db.driver.channel.lost){
      // Acquire a fresh connection to exactly this workspace. Do not retry the
      // command that failed, change the storage mode or restart task runners.
      const fresh=openPostgres(this.engine)
      db.driver.close()
      db.driver.channel=fresh.channel
    }
    const p=db.read(project)
    ensure(this.key(p,d.thread)===d.draftTicket&&db.data.threads.openKind(project,d.thread),'原对话或版次已变化。')
    return p
  }
  remember(db,project,{thread,draftTicket,version,point}){
    this.check(draftTicket,project,thread)
    const current=db.data.threads.checkpoint(thread,project)
    ensure(current&&!current.archived&&current.version===version&&db.option('current')===project&&
      db.option('thread:'+project)===thread&&draftTicket===this.key(db.read(project),thread),'工作位置已改变。')
    ensure(point&&Number.isFinite(point.top)&&Number.isInteger(point.start)&&Number.isInteger(point.end)&&
      !point.pointer&&(!point.view||Array.isArray(point.view.layers)&&point.view.view&&
        ['cx','cy','scale'].every(k=>Number.isFinite(point.view.view[k])))&&
      JSON.stringify(point).length<120000,'未保存无效的位置。')
    const data={project,thread,version,point}
    writeRecord(join(this.profile,'positions',draftTicket+'.json'),{data,hash:fingerprint(data)})
    return {ok:true}
  }
  show(db,p,group,index){
    const t=group.thread
    const ticket=this.key(p,t.id)
    this.tickets.set(ticket,{thread:t.id,project:p.id})
    group.draftTicket=ticket
    const available=[]
    const inspect=()=>{
      const folder=this.folder(ticket)
      for(const name of existsSync(folder)?readdirSync(folder):[]){
        if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue
        try{
          const file=join(folder,name)
          const row=this.read(file,ticket)
          available.push({file,row})
        }catch{group.draftWarning='另有本机稿未通过校验，原件已保留。'}
      }
    }
    try{inspect()}catch{group.draftWarning='暂时无法核对本机稿，原件已保留。'}
    const pending=available.filter(a=>!same(a.row,t.ui))
    const live=!t.archived&&db.option('current')===p.id&&db.option('thread:'+p.id)===t.id
    if(live&&pending.length===1&&pending[0].row.version===t.version&&!group.draftWarning){
      const {row}=pending[0]
      try{
        assertThreadRefs(db,p,row.refs)
        editThread(db,p,{op:'save',thread:t.id,version:t.version,ui:{draft:row.draft,refs:row.refs}})
        const fresh=readThreads(db,p,{thread:t.id})
        ensure(same(fresh.thread.ui,row),'回读本机稿失败。')
        group={...fresh,draftTicket:ticket,draftRestored:true}
      }catch{group.draftWarning='原稿或引用有变化。另存的本机稿已保留。'}
    }
    const extras=[]
    for(const {file,row} of available){
      if(same(row,group.thread.ui)){
        if(live)try{unlinkSync(file)}catch{}
      }else extras.push({draft:row.draft,refs:row.refs,at:row.at,source:'本机断线稿'})
    }
    extras.push(...(index?.drafts?.(p,group.thread)||[]))
    group.alternates=Array.from(new Map(extras.filter(r=>!same(r,group.thread.ui)).map(r=>[fingerprint([r.draft,r.refs]),r])).values())
    group.starter=db.option('boardpilot.firstThread',null)===t.id||db.option('boardpilot.teaching',null)?.thread===t.id
    try{
      const f=join(this.profile,'positions',ticket+'.json')
      if(existsSync(f)){
        const saved=readJSON(f)
        if(fingerprint(saved.data)===saved.hash&&saved.data.version===group.thread.version)group.savedPoint=saved.data
      }
    }catch{/* Ignore incomplete position metadata. Never apply it to another project. */}
    return group
  }
}
