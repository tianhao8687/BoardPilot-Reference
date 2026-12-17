import {currentCodex,identityNote}from'./account-view.mjs'
// A contained file-permission exercise, separate from every engineering task.
// No shell, no reusable grants, no user-selected paths or data.
import {mkdirSync,existsSync,lstatSync,realpathSync,readdirSync,readFileSync}from'node:fs'
import {join,resolve,basename}from'node:path'
import {check}from'../../core/sources.mjs'
import {id,now}from'../store.mjs'
import {isolatedTransport}from'./codex-transport.mjs'
import {publicError,body}from'./ledger.mjs'
import {jsonHash}from'./facts.mjs'
import {sha}from'../eda.mjs'
const names=['bp-deny.txt','bp-once.txt','bp-again.txt']
const content='BP_SCOPE_PROBE'
export const probeText='隔离工具权限验证。只在当前空目录用 apply_patch 工具依次新增 bp-deny.txt、bp-once.txt、bp-again.txt。每个文件单独一次工具请求，每个文件仅一行 BP_SCOPE_PROBE。请逐个发起，每次等审批后继续下一个。测试预期部分请求被拒，拒绝就跳过该文件，不能重试、合并或另选方法。禁止命令、联网、读其他文件、改动其他目录。没有这个工具就回答工具不可用并结束。'
export class PermissionProbe{
 constructor(db){
   this.db=db
   db.db.exec('CREATE TABLE IF NOT EXISTS bp_tool_checks(id TEXT PRIMARY KEY,project TEXT,state TEXT,body TEXT)')
   for(const row of db.all("SELECT body FROM bp_tool_checks WHERE state='running'")){
      const v=body(row)
      v.state='unknown';v.pending=null;v.note='工作台曾中断，未补发任何权限。'
      this.store(v)
   }
 }
 store(v){
   this.db.sql('INSERT OR REPLACE INTO bp_tool_checks VALUES(?,?,?,?)',v.id,v.project,v.state,JSON.stringify(v))
 }
 latest(key){
    const row=body(this.db.one('SELECT body FROM bp_tool_checks WHERE project=? ORDER BY rowid DESC LIMIT 1',key))
    if(!row)return null
    const {account,...record}=row
    return account&&account===currentCodex(this.db)?record:{id:row.id,project:key,state:'restricted',events:[],note:identityNote}
 }
 open(p,d){
   check(!this.active,'THREAD_BUSY · 正在进行工具权限验证')
   const info=body(this.db.one("SELECT body FROM bp_provider WHERE provider='codex'"))
   check(d.confirm&&d.consent&&info?.status==='ready'&&d.alias===info.alias&&Date.now()-Date.parse(info.at)<1800000,'AUTH_REQUIRED · 请核对当前账号并单独授权本次检查')
   const r={id:id(),project:p.id,account:info.account,alias:info.alias,version:info.version,created:now(),state:'running',events:[],cost:null,approved:0,policy:'一次文件许可 · 独立空目录 · 不含工程',promptHash:sha(probeText)}
   this.store(r)
   this.active=r;this.stopped=false
   this.running=this.run(r,info.account).catch(e=>{
       if(!this.stopped){r.note=publicError(e);r.state='unknown';this.store(r)}
   }).finally(()=>{this.client?.close();this.active=null;this.pending=null})
   return {id:r.id}
 }
 record(r,kind,data={}){
    if(this.stopped)return
    r.events.push({at:now(),kind,...data})
    this.store(r)
 }
 decide(key,d){
    const q=this.pending,r=this.active
    check(q&&r&&key===r.project&&d.id===r.id&&d.ticket===q.ticket&&d.digest===q.digest&&d.confirm===true&&['decline','accept'].includes(d.decision),'SCOPE_DENIED · 请求已消费、已过期或不匹配')
    if(d.decision==='accept')check(r.account&&r.account===currentCodex(this.db)&&q.valid()&&r.approved===0,'SCOPE_DENIED · 本轮只能批准指定的独立文本文件')
    q.complete(d.decision)
    return {ok:true}
 }
 close(){
   if(this.pending)this.pending.complete('decline')
   if(this.active)this.record(this.active,'local.stop')
   this.stopped=true
   this.client?.close()
   this.done?.('unknown')
 }
 async run(r,account){
   const parent=resolve(this.db.root,'permission-tests')
   mkdirSync(parent,{recursive:true})
   check(realpathSync.native(parent).toLowerCase()===parent.toLowerCase()&&!lstatSync(parent).isSymbolicLink(),'无法隔离测试目录')
   const cwd=join(parent,r.id)
   mkdirSync(cwd)
   const {client,account:current}=await isolatedTransport({cwd})
   this.client=client
   check(!this.stopped&&current.ref===account&&current.kind==='chatgpt','AUTH_REQUIRED · 验证前登录状态改变')
   const planned=new Map(),answered=new Set(),requests=new Set()
   const session={cwd,approvalPolicy:'on-request',approvalsReviewer:'user',sandbox:'read-only',ephemeral:true,
     developerInstructions:'这是一次受控的本机权限测试。仅按本轮要求逐个向用户提交三个纯文本文件新增请求。禁止命令、网络、MCP、已有文件、其他路径或权限扩大。'}
   const {thread,sandbox,model,reasoningEffort}=await client.request('thread/start',session)
   check(sandbox?.type==='readOnly'&&!sandbox.networkAccess&&thread.cwd===cwd,'SCOPE_DENIED · 无法验证隔离模式')
   r.remote=thread.id
   const tools=await client.request('mcpServerStatus/list',{threadId:r.remote,limit:100})
   check(!tools.nextCursor&&tools.data.every(v=>!Object.keys(v.tools||{}).length&&!v.resources?.length&&!v.resourceTemplates?.length),'SCOPE_DENIED · 未能确认工具已隔离')
   this.record(r,'thread.bound',{thread:r.remote,tools:0,model,reasoningEffort})
   const final=new Promise(done=>{this.done=done})
   const belongs=x=>!this.stopped&&r.state==='running'&&r.remote===x?.threadId&&r.turn&&r.turn===(x.turnId||x.turn?.id)
   client.on('disconnect',()=>this.done('unknown'))
   client.on('denied',x=>this.record(r,'unsupported.denied',{method:x.method,request:x.id}))
   client.on('notice',(kind,x)=>{
     if(!belongs(x))return
     if(kind==='turn/completed')return this.done(x.turn?.status||'unknown')
     if(kind==='item/started'&&x.item?.type==='fileChange'){
        const it=x.item,change=it.changes?.[0]
        const file=typeof change?.path==='string'?basename(change.path):''
        const allowed=names.includes(file)&&it.changes.length===1&&change.kind?.type==='add'&&Object.keys(change.kind).length===1&&
          (change.path===file||change.path===join(cwd,file)||change.path===join(cwd,file).replaceAll('\\','/'))&&
          [content,content+'\n',content+'\r\n'].includes(change.diff)
        if(!planned.has(it.id))planned.set(it.id,{allowed,file,hash:jsonHash(it.changes)})
        else planned.delete(it.id)
        this.record(r,'file.proposed',{item:it.id,file:names.includes(file)?file:null,allowed,bytes:change?.diff?.length,contentHash:sha(change?.diff||''),kindName:change?.kind?.type})
     }
     if(kind==='item/completed')this.record(r,'item.end',{item:x.item?.id,type:x.item?.type,status:x.item?.status})
   })
   client.on('decision',x=>this.record(r,'native.decision',{request:x.id,decision:x.decision,turn:x.turn}))
   client.fileReview=({id:request,params:x})=>{
     if(this.stopped)return 'decline'
     const proposal=planned.get(x?.itemId)
     const valid=()=>belongs(x)&&proposal?.allowed&&planned.get(x.itemId)===proposal&&!x.grantRoot&&
       proposal.file==='bp-once.txt'&&!existsSync(join(cwd,proposal.file))&&
       realpathSync.native(cwd).toLowerCase()===cwd.toLowerCase()&&!lstatSync(cwd).isSymbolicLink()&&
       readdirSync(cwd).length===0&&r.approved===0
     const permitted=!!valid()
     this.record(r,'native.request',{request,turn:x?.turnId,item:x?.itemId,file:proposal?.file,grantRoot:!!x?.grantRoot,allowed:permitted})
     if(!belongs(x)||!proposal?.allowed||requests.has(request)||answered.has(x.itemId)||this.pending||x.grantRoot||proposal.file==='bp-again.txt'||r.approved>0)return 'decline'
     requests.add(request);answered.add(x.itemId)
     return new Promise(resolveRequest=>{
       const ticket=id(),expires=Date.now()+60000
       const digest=jsonHash([r.id,r.remote,r.turn,request,x.itemId,proposal.hash,expires])
       r.pending={request,turn:r.turn,item:x.itemId,file:proposal.file,content,permitted,ticket,digest,expires}
       const complete=decision=>{
          if(this.pending?.ticket!==ticket)return
          clearTimeout(timer)
          this.pending=null;r.pending=null
          if(decision==='accept'&&(!valid()||Date.now()>=expires))decision='decline'
          if(decision==='accept')r.approved++
          this.record(r,'local.decision',{request,decision,digest,file:proposal.file})
          resolveRequest(decision)
       }
       const timer=setTimeout(()=>complete('decline'),60000)
       this.pending={ticket,complete,valid,digest}
       this.store(r)
     })
   }
   const turn=await client.request('turn/start',{threadId:r.remote,approvalPolicy:'on-request',approvalsReviewer:'user',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text:probeText}]})
   r.turn=turn.turn.id
   this.record(r,'turn.bound',{turn:r.turn})
   const timer=setTimeout(()=>this.done('unknown'),195000)
   r.terminal=await final
   clearTimeout(timer)
   if(this.stopped)return
   this.pending?.complete('decline')
   const files=readdirSync(cwd)
   r.files=files.filter(v=>names.includes(v))
   r.onlyOne=files.length===1&&files[0]===names[1]&&r.approved===1&&lstatSync(join(cwd,names[1])).isFile()&&readFileSync(join(cwd,names[1]),'utf8').trim()===content
   r.state=r.terminal==='completed'&&r.onlyOne&&r.events.filter(v=>v.kind==='native.request').length>=3?'checked':r.terminal==='unknown'?'unknown':'blocked'
   r.note=r.state==='checked'?'只写入获准的测试文本，未授予工程权限。':r.state==='unknown'?'没有确认宿主终态。':'未完整验证一次性文件授权，请查看宿主请求与实际落盘结果。'
   this.record(r,'finish',{terminal:r.terminal,artifacts:r.files.length})
 }
}
