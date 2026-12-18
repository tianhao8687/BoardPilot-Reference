// Offline adapter contract and deliberate faults. Only the client transport
// is replaced. The CodexRun protocol parser, Work queue, storage, authorization
// and verification code are production code. No SDK, CLI, account or network.
import {EventEmitter} from 'node:events'
import {randomUUID} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {Store,now} from '../../server/store.mjs'
import {Work} from '../../server/agents/work.mjs'
import {CodexRun} from '../../server/agents/codex-run.mjs'
import {profileParams,checkProfile} from '../../server/agents/codex-transport.mjs'
import {findAttempt,findItem} from '../../server/agents/ledger.mjs'
import {openPostgres} from '../../server/storage/connection.mjs'
import {engineAt} from './workbench.mjs'
import {check,refuse,logs} from '../updates/helpers.mjs'

const A='0.8.8-1',B='0.8.8-2',C='0.8.8-3',D='0.8.8-4'
export const fields=(ref,x)=>({ref,provider:x.provider,alias:x.alias,digest:x.digest,ticket:x.ticket,
  epoch:x.epoch,confirm:true,consent:true})
export const address=({item,attempt,epoch,request,thread})=>({item,attempt,epoch,request,thread})
const task=({item,attempt,epoch})=>({item,attempt,epoch})
const account='offline-'+randomUUID(),profile={model:'gpt-6.3-astra',effort:'medium'}
const network={net:'SDA1',pads:['U1.43'],line:5,firmwarePin:'PB6',state:'conflict'}
const result=data=>JSON.stringify({findings:[data||network],unknowns:['仅静态复核']})
const output=(id,text)=>({status:'completed',id,items:[{type:'agentMessage',phase:'final_answer',id:randomUUID(),text}]})

function fixture(){
 const sessions=new Map(),calls=[],messages=[]
 class Contract extends CodexRun{
   async connect(){
     const j=this.job
     this.cwd=j.workspace
     const client=this.client=new EventEmitter()
     client.close=()=>client.removeAllListeners()
     client.version='contract-only'
     client.profile=profile
     client.account=async()=>({loggedIn:true,kind:'chatgpt',ref:account})
     client.request=async(method,params)=>{
       const req=profileParams(profile,method,params)
       calls.push(method)
       if(method==='thread/start'){
         assert.equal(req.model,profile.model)
         assert.equal(req.config.model_reasoning_effort,profile.effort)
         assert.equal(req.sandbox,'read-only')
         const thread={id:randomUUID(),cwd:this.cwd}
         return checkProfile(profile,method,{thread,sandbox:{type:'readOnly',networkAccess:false},model:req.model,reasoningEffort:profile.effort})
       }
       if(method==='mcpServerStatus/list')return {data:[]}
       if(method==='turn/start'){
         assert(req.sandboxPolicy.networkAccess===false&&req.sandboxPolicy.type==='readOnly'&&req.effort==='medium')
         assert(req.model===profile.model&&req.input.length===1&&req.input[0].type==='text'&&req.clientUserMessageId===j.id)
         const prompt=req.input[0].text
         assert(!/SCL1|U1\.42|BP_SCL_PIN|不得发送的草稿|练习|其他消息/.test(prompt))
         const data=JSON.parse(prompt.split('\n').at(-1))
         assert.deepEqual(data,{source:'board.h',lines:[{line:5,text:'#define BP_SDA_PIN PB6'}],
           networks:[{net:'SDA1',pads:['U1.43'],confirmedPin:{id:'U1.43',port:'PB7'}}]})
         messages.push(j.id)
         const session={threadId:req.threadId,turn:randomUUID(),client}
         sessions.set(j.id,session)
         return {turn:{id:session.turn}}
       }
       const record=sessions.get(j.id)
       assert.equal(req.threadId,record.threadId)
       if(method==='turn/interrupt'){
         assert.equal(req.turnId,record.turn)
         return {}
       }
       if(method==='thread/read')return {thread:{id:record.threadId,cwd:this.cwd,turns:[record.history]}}
       throw Error('Unexpected operation '+method)
     }
     return client
   }
 }
 return {factory:(j,c)=>new Contract(null,j,c),sessions,calls,messages}
}
export async function contract({kind,profile:home,pg,root,ref}){
 const engine=pg?engineAt(home):null
 if(pg)assert(engine&&engine.target.port===pg.port&&engine.target.database==='pinreview')
 else assert(!engine)
 const db=pg?new Store(engine.files,()=>openPostgres(engine)):new Store(root)
 const {factory,sessions,calls,messages}=fixture()
 const prefix=kind+' · 适配器契约（无外发）· '
 const fault=kind+' · 注入异常 · '
 let service
 const start=()=>{service=new Work(db,null,{factory})}
 const connect=(name=account)=>db.data.providers.save({provider:'codex',status:'ready',account:name,alias:name.slice(0,9),
   at:now(),model:profile.model,reasoningEffort:profile.effort,version:'contract-only'})
 try{
   start()
   const p=db.read(ref.projectId)
   db.set('thread:'+p.id,ref.thread)
   const call=(op,args={})=>service.handle(p.id,p.seq,{v:1,requestId:randomUUID(),op,thread:ref.thread,...args})
   const describe=()=>call('previewPin',{ref,provider:'codex'})
   const read=j=>findAttempt(db,p.id,j.attempt)
   const record=j=>call('pinRecord',address(j))
   const granted=j=>!!db.data.grants.valid(j.attempt,p.id,now(),read(j).contextHash)
   const run=async()=>{
     const j=await call('runPin',fields(ref,await describe()))
     await tick()
     const s=sessions.get(j.attempt)
     assert(s&&read(j).turn===s.turn&&read(j).remote===s.threadId&&read(j).state==='running')
     s.notice=(type,params)=>s.client.emit('notice',type,{threadId:s.threadId,turnId:s.turn,...params})
     s.notice('item/started',{item:{id:randomUUID(),type:'agentMessage'}})
     s.complete=(turn,patch={})=>s.notice('turn/completed',{turn,...patch})
     return {j,s}
   }
   await refuse(A,prefix+'无连接不创建任务',describe,/AUTH_REQUIRED/)
   connect()
   const initial=await describe()
   check(A,prefix+'预览阶段没有请求，标明费用边界和只读限制',
     !calls.length&&initial.alias===account.slice(0,9)&&initial.scope.lines.length===1&&initial.cost.includes('无法预估')&&initial.rights.includes('只读'))
   const args=fields(ref,initial)
   for(const patch of [{provider:'local'},{epoch:7},{alias:'other'},{digest:'stale'},{confirm:false},{consent:false},{scope:{nets:['SCL1']}},{script:'no'}])
     await refuse(A,prefix+'拒绝变更 '+Object.keys(patch)[0],()=>call('runPin',{...args,...patch}),/SCOPE_DENIED/)
   connect('another-'+randomUUID())
   await refuse(A,prefix+'登录身份改变必须重新确认',()=>call('runPin',args),/SCOPE_DENIED/)
   connect()
   check(A,prefix+'未获有效授权时零传输',!calls.length)
   const first=await run()
   const handle=service.executors.get(first.j.attempt).engine
   const material=handle.control.read({op:'context',project:p.id,attempt:first.j.attempt,digest:initial.digest})
   assert.throws(()=>handle.control.read({op:'context',project:p.id,attempt:first.j.attempt,digest:initial.digest,path:'board.h'}),/SCOPE_DENIED/)
   check(A,prefix+'只允许取已授权的单脚单行，拒绝文件路径和工具',granted(first.j)&&messages.length===1&&
     material.lines.length===1&&material.networks[0].pads.join()==='U1.43')
   first.s.complete(output(first.s.turn,result()))
   const signed=read(first.j)
   check(B,prefix+'原生线程、轮次、消息与本机复算指向同一处',
     signed.state==='returned'&&signed.message.thread===first.s.threadId&&signed.message.turn===first.s.turn&&!!signed.message.item&&
     signed.finding?.line===5&&signed.review.proof===ref.proof&&signed.finding.state==='conflict'&&!granted(first.j))
   const {j,s}=await run()
   await refuse(C,fault+'第一轮不得中断第二轮',()=>call('interrupt',task(first.j)),/STALE_ATTEMPT/)
   const sent=messages.length
   const state=await call('interrupt',task(j))
   const late=service.executors.get(j.attempt).engine.control
   assert.throws(()=>late.read({op:'context',project:p.id,attempt:j.attempt,digest:initial.digest}),/SCOPE_DENIED/)
   check(C,fault+'宿主接受中断请求时尚不能报已停止',
     state.state==='stopping'&&read(j).state==='stopping'&&calls.at(-1)==='turn/interrupt'&&!granted(j))
   s.complete({id:first.s.turn,status:'interrupted'})
   s.complete({id:s.turn,status:'interrupted'},{threadId:first.s.threadId})
   check(C,fault+'忽略错轮次、错线程的停止通知',read(j).state==='stopping')
   s.complete({id:s.turn,status:'interrupted'})
   late.end('returned',result(),'late')
   check(C,fault+'原轮确认停止，迟到结果不复活，记录仍回 43 脚',
     read(j).state==='interrupted'&&!read(j).finding&&(await record(j)).ref.proof===ref.proof&&
     (await record(first.j)).state==='returned'&&messages.length===sent)
   const third=await run()
   await call('withdraw',task(third.j))
   third.s.complete(output(third.s.turn,result()))
   check(C,fault+'撤权后先收到完成回执，只归档，不谎报已停止或已通过',
     read(third.j).state==='superseded'&&!read(third.j).accept&&!read(third.j).finding&&!granted(third.j))
   const fourth=await run()
   fourth.s.complete(output(fourth.s.turn,result({...network,pads:['U1.42']})))
   const failures=await call('inbox',{filter:'failed'})
   check(D,fault+'相邻脚回信被拒绝，失败筛选保留具体任务',read(fourth.j).state==='rejected'&&
     !findItem(db,p.id,fourth.j.item).result&&failures.list.some(v=>v.id===fourth.j.request))
   const fifth=await run()
   fifth.s.client.emit('disconnect')
   const count=messages.length
   check(C,fault+'失联保留未知，既不当失败也不重发',read(fifth.j).state==='unknown'&&!granted(fifth.j))
   await refuse(C,fault+'未知期间不允许再次派发',async()=>call('runPin',fields(ref,await describe())),/CALL_UNKNOWN/)
   service.close();start()
   await refuse(C,fault+'重启后未验证身份禁止查询远程记录',()=>call('reconcile',task(fifth.j)),/AUTH_REQUIRED/)
   connect()
   fifth.s.history=output(first.s.turn,result())
   await call('reconcile',task(fifth.j))
   check(C,fault+'重开查询没找到原轮次，仍未知',read(fifth.j).state==='unknown'&&messages.length===count)
   fifth.s.history=output(fifth.s.turn,result())
   await call('reconcile',task(fifth.j))
   check(C,fault+'只读原线程对账，已撤去的采纳权不会恢复',read(fifth.j).state==='superseded'&&
     messages.length===count&&!read(fifth.j).accept&&(await record(fifth.j)).ref.proof===ref.proof)
   const sixth=await run()
   service.close();start()
   check(C,fault+'执行中服务重开，旧授权作废且保留未知',read(sixth.j).state==='unknown'&&
     !read(sixth.j).accept&&!granted(sixth.j)&&messages.length===count+1)
   connect()
   sixth.s.history={id:sixth.s.turn,status:'interrupted',items:[]}
   await call('reconcile',task(sixth.j))
   check(C,fault+'原远端轮次确认中断后显示已停止，六轮只发六次测试文本',
     read(sixth.j).state==='interrupted'&&messages.length===6&&new Set(messages).size===6)
   const seven=await run()
   seven.s.complete({id:seven.s.turn,status:'failed',error:{message:'contract failure'}})
   check(D,fault+'失败不会清空旧轮的任务来源或记为成功',read(seven.j).state==='failed'&&
     (await record(j)).ref.line===5&&(await record(seven.j)).state==='failed')
   logs.contract??={}
   logs.contract[kind]={mode:'protocol only, injected transport, no external host',profile,rounds:messages.length,
      distinctMarkers:new Set(messages).size,historyReads:calls.filter(t=>t==='thread/read').length,externalCalls:0}
 }finally{
   service?.close()
   db.data.providers.clearRemote()
   db.close()
 }
}
