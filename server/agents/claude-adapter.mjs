import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {check} from '../../core/sources.mjs'
import {body,findAttempt} from './ledger.mjs'
import {jsonHash} from './facts.mjs'
import {currentAgent} from './account-view.mjs'
import {attached} from './sessions.mjs'
import {adapterEvents,allows} from './adapter.mjs'
import {ClaudeStream,checkControl} from './claude-stream.mjs'
import {claudeTools,mcpName} from './claude-tools.mjs'
import {stateOf,checkInstallation,workspace,inspectArea,official,launchParameters,reasons,fingerprint} from './claude-profile.mjs'

const denied='SCOPE_DENIED · Claude Code 身份、预算或隔离条件已变化。请重新检测。'
const disconnected='本机已断开，远端结果未知。没有自动重发。'
const stale='STALE_ATTEMPT · 无法确认原会话。请明确新开会话，未自动搬运记录。'
const transportError='Claude Code 未能安全启动，本轮未发送。'
const commands=['find_objects','inspect_related','estimate_lot','inspect_pin','get_material','estimate_material','propose_change']
export class ClaudeCliAdapter{
  constructor(work){this.work=work}
  status(){return stateOf()}
  inspectInstallation(){return checkInstallation()}
  current(profile){return this.status()==='candidate'&&profile.seal===fingerprint()}
  async probe(){
    const proof=this.probing=randomUUID()
    const info=await this.inspectInstallation()
    check(!this.work.closed&&this.probing===proof,denied)
    const valid=info.status==='ready'&&this.current(info)
    if(valid)this.exhausted=null
    const record={provider:'claude',at:new Date().toISOString(),status:valid?'ready':info.status==='ready'?'expired':info.status}
    if(info.observation)record.observation=info.observation
    if(valid)Object.assign(record,{account:info.account,alias:'API · '+info.account.slice(0,8),version:info.version,
      model:info.model,limit:info.limit,restricted:info.restricted===true,tools:info.tools,resume:info.resume,seal:info.seal})
    this.work.db.data.providers.save(record)
    return this.diagnosis()
  }
  profile(){return body(this.work.db.data.providers.profile('claude'))}
  diagnosis(){
    const state=this.status(),profile=this.profile()
    const ok=state==='candidate'&&profile?.status==='ready'&&this.current(profile)&&currentAgent(this.work.db,'claude')===profile.account
    const status=state!=='candidate'?state:ok?this.exhausted===profile.seal?'budget':'ready':profile?.status==='ready'?'expired':profile?.status||'unchecked'
    const ready=status==='ready'
    const seen=profile?.observation
    const checkedCli=!!(ready&&profile.restricted&&seen?.status==='compatible'&&seen.init&&seen.tools===0&&
      seen.permission==='dontAsk'&&seen.version===profile.version&&profile.version==='2.1.353')
    const reason=state==='account'&&seen&&profile.status==='account'&&seen.version===process.env.BOARDPILOT_CLAUDE_VERSION?
      '上次检查 '+seen.version+' · '+(reasons[seen.status]||'未登录。')+' '+reasons.account:reasons[status]
    return {status,ready,checkedCli,allowed:state==='candidate',enabled:ready,canProbe:true,tools:ready&&profile.tools===true,
      resume:ready&&profile.resume===true,budgetUSD:ready?profile.limit:null,
      queryReason:ready&&profile.tools?'本轮可查询获准字段。':'工具验证尚未开放。可以只附明确选中的摘录。',reason:ready?'':reason||'请先检查独立 API 连接。'}
  }
  capabilities(d){
    return {start:d.ready,resume:d.resume,steer:false,questions:false,history:false,inspect:false,interrupt:d.ready,
      attach:d.ready,tools:d.tools,...d.checkedCli?{checkedCli:true,selection:!!d.tools}:{},events:true,close:true,budgetUSD:d.budgetUSD,autoQueue:false}
  }
  confirmTools(names){check(this.diagnosis().tools&&names.length&&names.every(n=>commands.includes(n)),denied)}
  events(j,records){return adapterEvents(j,records)}
  prepare(j,control){
    check(j.provider==='claude'&&j.dialog,denied)
    return new ClaudeRun(this,j,control)
  }
  launch(profile,spec){
    const command=official(profile,spec)
    return spawn(command.file,command.args,command.options)
  }
  run(engine,j){
    const caps=this.work.capabilities('claude')
    check(allows(caps,j,'start')&&attached(this.work.db,j)&&(!j.tools||allows(caps,j,'tools'))&&
      (!j.sources||j.tools||allows(caps,j,'attach')),denied)
    return j.dialog.previous?this.resume(engine,j,caps):this.start(engine,j)
  }
  start(engine,j){check(!j.remote&&!j.parentTurn,denied);return engine.start()}
  resume(engine,j,caps){
    check(allows(caps,j,'resume')&&j.remote&&j.parentTurn&&!j.tools&&!j.sources,stale)
    return engine.start()
  }
  interrupt(engine,j){check(allows(this.work.capabilities('claude'),j,'interrupt'),denied);return engine.interrupt()}
  steer(){throw Error('SCOPE_DENIED · 当前只支持排队。')}
  inspect(){throw Error('SCOPE_DENIED · 暂不能向 Claude Code 核对原轮。')}
  close(engine){engine.close()}
}

class ClaudeRun{
  constructor(adapter,job,control){
    this.adapter=adapter;this.job=job;this.control=control
    this.db=adapter.work.db;this.done=false;this.sent=false
    this.session=job.remote||randomUUID()
    this.init=randomUUID()
    this.calls=new Map()
  }
  verifyIdentity(){
    const j=this.job,p=this.adapter.profile()
    check(!this.done&&this.adapter.diagnosis().ready&&this.adapter.current(p)&&p.account===j.account&&
      p.seal===this.profile.seal&&p.version===j.dialog.host&&p.model===j.dialog.requestedModel&&
      p.limit===j.dialog.budgetUSD&&(!j.tools||p.tools)&&!this.stopping,denied)
  }
  async start(){
    const j=this.job
    this.profile=this.adapter.profile()
    this.verifyIdentity()
    this.area=workspace(j.workspace,!!j.remote)
    const prior=inspectArea(this.area,j.remote,!!j.remote)
    if(j.remote){
      const parent=findAttempt(this.db,j.project,j.dialog.previous)
      check(parent.message?.transcript&&parent.message.transcript===prior&&parent.message.thread===j.remote&&
        parent.message.turn===j.parentTurn&&parent.dialog.scope==='text'&&parent.dialog.budgetUSD===this.profile.limit,stale)
    }
    if(j.tools){
      this.adapter.confirmTools(j.tools.names)
      this.bridge=await claudeTools(j,this.area.workspace,this.control.query,async()=>{
        this.verifyIdentity()
        if(j.dialog.readSelection)await this.control.verifySources()
        this.verifyIdentity()
      })
      if(this.done){this.bridge.close();return}
    }
    this.verifyIdentity()
    const tools=(j.tools?.names||[]).map(mcpName)
    const spec=launchParameters(this.profile,this.area,this.session,!!j.remote,this.bridge,tools)
    this.frames=new ClaudeStream({workspace:this.area.workspace,session:this.session,model:this.profile.model,
        version:this.profile.version,restricted:this.profile.restricted,limit:this.profile.limit,tools},(type,value)=>this.event(type,value))
    const child=this.child=this.adapter.launch(this.profile,spec,this)
    this.timer=setTimeout(()=>this.abort(),12000)
    this.timer.unref()
    child.once('error',()=>this.abort())
    child.stdin.on('error',()=>{if(!this.frames.result)this.abort()})
    child.stdout.on('error',()=>this.abort())
    child.stderr.on('error',()=>this.abort())
    child.stderr.resume() // No provider diagnostics or credentials reach the log.
    child.stdout.on('data',chunk=>{
      if(this.done)return
      try{this.frames.push(chunk)}catch{this.abort()}
    })
    child.once('close',code=>{
      if(this.done)return
      this.receive(code).catch(()=>this.abort())
    })
    this.write({type:'control_request',request_id:this.init,request:{subtype:'initialize',hooks:{}}})
  }
  protect(text){
    const key=process.env.BOARDPILOT_CLAUDE_API_KEY
    check((!key||!text.includes(key))&&(!this.bridge||!text.includes(this.bridge.env.BP_CLAUDE_BOARD)),denied)
  }
  write(packet){
    check(!this.done&&this.child?.stdin.writable,denied)
    this.child.stdin.write(JSON.stringify(packet)+'\n')
  }
  event(type,data){
    if(this.done)return
    const c=this.control,j=this.job
    if(type==='response'){
      const r=data.value
      if(r.request_id===this.stop&&this.stopping)return
      check(!this.initialized,denied)
      checkControl(r,this.init,this.frames.config)
      this.initialized=true
      return
    }
    // This path fails closed if a CLI build cannot attest the actual session
    // and permitted tools before the user message. No paid readiness turn.
    if(type==='accepted'){
      this.verifyIdentity()
      check(this.initialized&&!this.sent&&(!this.bridge||this.bridge.ready),denied)
      inspectArea(this.area,j.remote,!!j.remote)
      clearTimeout(this.timer)
      c.bind({remote:this.session,hostVersion:this.profile.version,model:this.profile.model})
      // Do not turn an init followed by an invalid frame in the same
      // chunk into permission to emit content.
      void Promise.resolve().then(()=>this.sendVerified()).catch(()=>this.abort())
      return
    }
    check(this.sent,denied)
    if(type==='textDelta'){
      this.protect(data.text)
      c.frame({...data,instance:j.dialog.instance,remote:this.session,turn:j.id})
    }else if(type==='toolRequested'){
      this.calls.set(data.id,{name:data.name,digest:jsonHash([data.name.slice('mcp__boardpilot__'.length),data.input])})
    }else if(type==='toolReturned'){
      const call=this.calls.get(data.id)
      check(call&&call.name===data.name,denied)
      call.done=true
    }else if(type==='usage')c.usage({...data,remote:this.session,turn:j.id})
    else if(type==='result')this.child.stdin.end()
  }
  async sendVerified(){
    const j=this.job,c=this.control
    if(j.dialog.readSelection)await c.verifySources()
    this.verifyIdentity()
    check(this.initialized&&!this.sent&&(!this.bridge||this.bridge.ready),denied)
    const context=c.read({op:'context',project:j.project,attempt:j.id,digest:j.contextHash})
    const content=[{type:'text',text:context.text}]
    if(context.history)content.unshift({type:'text',text:context.history})
    if(context.facts)content.push({type:'text',text:JSON.stringify(context.facts)})
    if(context.objects)content.push({type:'text',text:JSON.stringify(context.objects)})
    c.audit('turn.sending',{marker:j.id,scope:j.contextHash,model:this.profile.model})
    this.sent=true
    this.write({type:'user',session_id:this.session,uuid:j.id,parent_tool_use_id:null,message:{role:'user',content}})
    c.bind({turn:j.id})
    this.turn=j.id
    this.bridge?.bind(this.session,j.id)
    c.audit('turn/started',{id:j.id},'started:'+j.id)
  }
  async receive(code){
    const outcome=this.frames.finish(code)
    if(!this.sent)return this.end('failed','',transportError)
    const j=this.job
    if(outcome.budget)this.adapter.exhausted=this.profile.seal
    if(outcome.state==='returned'){
      if(j.dialog.readSelection)await this.control.verifySources()
      this.protect(outcome.text)
      const stored=findAttempt(this.db,j.project,j.id)
      const calls=stored.tools?.calls||[]
      const claimed=[...this.calls.values()]
      check(calls.length===claimed.length&&claimed.every((x,i)=>x.done&&x.digest===calls[i].input&&
         x.name===mcpName(calls[i].name)),denied)
      const message={item:outcome.item,turn:j.id,thread:this.session,result:outcome.nativeResult}
      if(!j.tools&&!j.sources&&j.dialog.capabilities.resume){
        try{message.transcript=inspectArea(this.area,this.session,true)}catch{} // final result valid, resume unavailable
      }
      this.control.bind({message})
    }
    this.end(outcome.state,outcome.text||'',outcome.reason||'')
  }
  interrupt(){
    if(this.done||this.stopping)return
    if(!this.sent)return this.end('cancelled','','尚未发出，已取消。')
    this.stop=randomUUID();this.stopping=true;this.frames.stopping=true
    this.bridge?.close()
    this.stopTimer=setTimeout(()=>this.abort(),2500)
    this.stopTimer.unref()
    this.write({type:'control_request',request_id:this.stop,request:{subtype:'interrupt'}})
  }
  abort(){
    if(!this.done)this.end(this.sent?'unknown':'failed','',this.sent?disconnected:transportError)
  }
  end(state,text,reason){
    if(this.done)return
    this.close()
    this.control.end(state,text,reason)
  }
  close(){
    this.done=true
    clearTimeout(this.timer);clearTimeout(this.stopTimer)
    this.bridge?.close()
    const child=this.child
    if(child&&child.exitCode===null&&!child.signalCode&&!child.killed)child.kill()
  }
}
