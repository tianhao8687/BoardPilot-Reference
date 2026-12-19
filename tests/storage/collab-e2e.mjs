// No real account, editor or project. Two independent connections race a single
// command, then the production job and disk verifier run on the teaching copy.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mock} from 'node:test'
import {workerEnv} from './worker-env.mjs'
import {Worker} from 'node:worker_threads'
import {join,dirname,basename} from 'node:path'
import {cpSync,existsSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {logs,check,refuse,running} from '../updates/helpers.mjs'
import {work,read,save,fresh} from './scenarios.mjs'
import {seven} from './collab-chain.mjs'
import {suite,button,click,list,raw,send} from './gates.mjs'
import {localPage,current,engineAt,fixtureAt,transition} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {actors,owner,hand,ended,item,short,say,wire} from './handoff-host.mjs'
import {collaborate,groupOf} from './collaboration-host.mjs'
import {waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {jsonHash as hash} from '../../server/agents/facts.mjs'
import {body} from '../../server/agents/ledger.mjs'
import {host} from './silk-host.mjs'
import {readTree} from '../../server/native/tree.mjs'
import {relativeSilk} from '../../server/native/silk.mjs'

const [A,B,C,D,E]=Array.from({length:5},(_,i)=>'21-0'+(i+1))
const saved=retained('0.8.21-G2')
const proof=(name,data)=>(logs[name]??=[]).push(data)
const same=(x,y)=>hash(x)===hash(y)
const delta=(dx,dy=0)=>({dx,dy,unit:'mm'})
const both=[delta(1),delta(.8)]
const msg=(op,d={})=>({op,v:1,requestId:randomUUID(),...d})
const copy=(v,op,d={})=>v.call('copy',msg(op,d))
const silk=async(v,thread)=>(await copy(v,'silkCatalog',{thread})).objects.find(t=>t.citation.ref==='BUS2').citation
const details=async(v,{anchor,thread,digest})=>copy(v,'silkComparison',{anchor,thread,digest})
const manual=async(v,thread,moves=both)=>details(v,await copy(v,'silkCompare',{ref:await silk(v,thread),thread,moves}))
const base=({id,digest})=>({job:id,digest,confirm:true})
const pick=(pair,n=0)=>({anchor:pair.anchor,comparisonDigest:pair.digest,job:pair.choices[n].job,digest:pair.choices[n].digest})
const checkWinner=(db,key,id)=>body(db.data.native.plan(key,id))
const entryCount=db=>{
 const root=join(db.root,'native-copies')
 return existsSync(root)?readdirSync(root).length:0
}
const sprint=(ctx,key,seq,tickets)=>{
 const barrier=new SharedArrayBuffer(4)
 const engine=engineAt(ctx.profile)
 return Promise.all(tickets.map((d,i)=>new Promise((resolve,reject)=>{
   const {env,name}=workerEnv(i)
   const w=new Worker(join(process.cwd(),'tests/storage/claim-copy.mjs'),
     {env,workerData:{root:ctx.root,barrier,engine,key,seq,d,name},execArgv:[]})
   let value
   w.once('message',r=>{value=r})
   w.once('error',reject)
   w.once('exit',code=>!code&&value?resolve(value):reject(Error('隔离窗口没有返回结果')))
 })))
}

async function numbers({h,v,k},a,thread){
 const ref=await silk(v,thread),pair=await manual(v,thread)
 const [m,n]=pair.choices.map(c=>c.preview)
 check(A,k+'从 BUS2 第 3680 行读回 1160、85 mil，两案请求 1000、800 µm，目标独立计算',
    pair.doc===ref.docId&&pair.hash===ref.fileHash&&pair.object===ref.objectId&&pair.line===3680&&
    pair.layer==='TOP_SILK'&&same(pair.fromMil,{x:1160,y:85})&&same(m.fromUM,{x:29464,y:2159})&&
    m.requestedUM.x===1000&&n.requestedUM.x===800&&m.toUM.x===30464&&n.toUM.x===30264&&
    [m,n].every(x=>x.errorUM.x===0&&x.actualUM.x===x.requestedUM.x&&x.toUM.y===2159)&&
    pair.border.x2===34010.6&&pair.border.y2===26009.6&&pair.protectedAtoms===873)
 check(A,k+'真实启动入口仅展示预览，缺轮廓、障碍和间隙规则不判安全',pair.clearance==='unknown'&&pair.missing.length===3&&
    pair.choices.every(c=>!c.allowed)&&!entryCount(h.db))
 const fractional=await manual(v,thread,[delta(-1.5014,-.5),delta(.8004)])
 const [x,y]=fractional.choices.map(c=>c.preview)
 check(A,k+'负方向、非整数微米与量化误差',x.requestedUM.x===-1501.4&&x.toUM.x===27963&&x.toUM.y===1659&&
    x.errorUM.x===.4&&y.requestedUM.x===800.4&&y.actualUM.x===800&&y.errorUM.x===-.4)
 const idx=a.idx,rows=structuredClone(idx.rows)
 rows.find(r=>r.id===ref.objectId).value.y+=.01
 const partial=relativeSilk({...idx,rows:rows.filter(r=>r.value.layerId!==11)},ref,delta(.1))
 check(A,k+'缺板框时明确未知，未移动的 Y 轴保留原精度，无伪造的取整误差',!partial.border&&partial.warnings.some(t=>t.includes('板框'))&&
    partial.silk.actualUM.y===0&&partial.silk.errorUM.y===0&&partial.silk.toUM.y===2159.254)
 const history=async()=>hash((await copy(v,'history')).jobs)
 const before=await history()
 for(const [name,moves,re] of [
  ['板外',[both[0],delta(5)],/OUT_OF_BOARD|板框/],['负向越界',[both[0],delta(0,-3)],/OUT_OF_BOARD|板框/],
  ['英寸',[{...both[0],unit:'in'},both[1]],/INVALID_POSITION|毫米/],
  ['重复位置',[delta(.8004),delta(.8)],/INVALID_POSITION|位置相同/],
  ['零位移',[delta(0),both[0]],/EMPTY_MOVE|位移|位置|改变/],
  ['超精度',[delta(.001),both[0]],/INVALID_POSITION|容差/],
  ['夹带写入',[both[0],{...both[1],execute:true}],/SCOPE_DENIED|未知字段/]
 ])await refuse(A,k+name+' · 整组不入库',()=>copy(v,'silkCompare',{ref,thread,moves}),re)
 check(A,k+'拒绝后没有半组预览、授权或副本',await history()===before&&!entryCount(h.db))
 proof('positions',{db:k,board:ref.board,object:ref.objectId,line:ref.line,hash:ref.fileHash,layer:pair.layer,
   unit:pair.unit,border:pair.border,unknown:pair.missing,preview:[m,n,x,y],partial:partial.silk})
 return pair
}
function rig(ctx,h,v){
 const {db}=h,p=db.read(v.p.id),a=host(ctx,db,p)
 let runner=a.start()
 const issue=d=>runner.handle(p.id,p.seq,d)
 const act=(op,d)=>issue(msg(op,d))
 const job=id=>checkWinner(db,p.id,id)
 const inspect=async entry=>(await act('inspect',{entry,confirm:true,saved:true})).token
 const preview=async(token,pair,i=0,patch={})=>{
   const ans=await act('preview',{token,silkPreview:{...pick(pair,i),...patch}})
   return job(ans.proposal)
 }
 const grant=async j=>msg('execute',{...base(j),approval:(await act('approve',base(j))).approval})
 const trace=id=>db.data.native.history(id).map(e=>e.kind)
 const recover=async j=>{await act('reconcile',base(j));await runner.close();return job(j.id)}
 return {a,p,db,act,issue,job,grant,preview,inspect,trace,recover,idle:()=>runner.close(),
   start:j=>runner.schedule(j,false),restart:()=>{runner=a.start()}}
}

async function incorrect(x,w,thread,pair){
 const {h,v,k}=x,{a,p,act,issue,job,grant,preview,inspect,db}=w
 const token=await inspect(a.entry)
 const denies=[]
 const reject=async (name,fn,re)=>{
    let why
    await refuse(C,k+name,async()=>{try{await fn()}catch(e){why=e.message;throw e}},re)
    denies.push({name,why})
 }
 const ref=await silk(v,thread)
 const go=await preview(token,pair)
 const permit=await grant(go)
 await reject('同名文字换板卡',()=>copy(v,'silkCompare',{thread,moves:both,ref:{...ref,board:ref.board+'2'}}),/STALE_BASE|已改变/)
 await reject('同名文字换文档',()=>copy(v,'silkCompare',{thread,moves:both,ref:{...ref,docId:randomUUID()}}),/STALE_BASE|已改变/)
 await reject('换用其他提案摘要',()=>preview(token,pair,0,{digest:pair.choices[1].digest}),/SCOPE_DENIED/)
 await reject('换用其他对照摘要',()=>preview(token,pair,0,{comparisonDigest:'0'.repeat(64)}),/STALE_BASE/)
 await reject('只拿旧入口的单项标识绕过所选对照',()=>act('preview',{token,silkPreview:{job:pair.choices[1].job,digest:pair.choices[1].digest}}),/SCOPE_DENIED/)
 await reject('直接批准只读提案',()=>copy(v,'approve',{job:pair.choices[0].job,digest:pair.choices[0].digest,confirm:true}),/SCOPE_DENIED|仅预览/)
 const old=readFileSync(a.path)
 try{
   for(const [name,d,re] of [['起点',{x:1161},/起点/],['所在图层',{layerId:4},/图层/],['文字属性',{angle:90},/文字属性/]]){
     const lines=old.toString('utf8').split('\n'),row=lines[ref.line-1],idx=row.indexOf('||')+2
     lines[ref.line-1]=row.slice(0,idx)+JSON.stringify({...JSON.parse(row.slice(idx)),...d})
     writeFileSync(a.path,lines.join('\n'))
     await reject('批准后更改 '+name,()=>issue(permit),re)
   }
 }finally{writeFileSync(a.path,old)}
 const read=db.read
 const swapped=mock.method(db,'read',function(key){const cur=read.call(this,key);return {...cur,seq:cur.seq+1,rev:'另一版本'}})
 try{await reject('换版本后不能派发',()=>issue(permit),/STALE_BASE/)}finally{swapped.mock.restore()}
 const alternate=await preview(token,pair,1)
 const next=await grant(alternate)
 await reject('甲的批准不能用于乙',()=>issue({...next,approval:permit.approval}),/SCOPE_DENIED/)
 await act('revoke',base(go))
 await reject('撤权后重发',()=>issue(permit),/SCOPE_DENIED/)
 const rebuilt=await preview(token,pair)
 await reject('重建预览不能复用旧批准',()=>issue({...permit,job:rebuilt.id,digest:rebuilt.digest}),/SCOPE_DENIED/)
 const prior=await owner(v)
 const transfer=await hand(v,'claude','只接手本对话，不得执行工程变更。')
 await ended(h,transfer,'returned')
 const current=await owner(v)
 await refuse(B,k+'负责人改变后不继承已批准的乙',()=>issue(next),/STALE_BASE/)
 await refuse(B,k+'旧预览不能交给新负责人签发',()=>preview(token,pair,1),/STALE_BASE/)
 const archived=await details(v,pair)
 check(C,k+'原始对照可追溯，所有拒绝均无工程写入',archived.problem&&prior.epoch+1===current.epoch&&
   !!job(go.id).grant.withdrawn&&!a.writes&&!entryCount(db)&&readTree(a.entry).hash===a.original)
 proof('denied',{db:k,original:a.original,after:readTree(a.entry).hash,target:go.scope.selection.keys,
   approvals:[short(permit.approval),short(next.approval)],owner:[prior.epoch,current.epoch],denies})
 await act('revoke',base(alternate))
}
async function accidents(x,w,thread){
 const {k,v}=x,{a,p,db,act,issue,job,grant,preview,inspect,restart,idle,recover,trace}=w
 const one=async()=>preview(await inspect(a.entry),await manual(v,thread),1)
 for(const fault of ['after-modify','before-save-receipt','after-save','reopen','extra']){
   const j=await one(),ticket=await grant(j)
   const writes=a.writes,count=entryCount(db)
   a.fault=fault
   let wake,resume
   const paused=new Promise(done=>{wake=done}),release=new Promise(done=>{resume=done})
   a.checkpoint=async stage=>{if(stage===fault){wake();await release}}
   await issue(ticket)
   const first=idle()
   let initial
   try{
     if(['reopen','extra'].includes(fault))await first
     else{
       let timer
       await Promise.race([paused,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('没有进入 '+fault)),24000)})]).finally(()=>clearTimeout(timer))
       restart()
     }
     initial=job(j.id)
     if(fault==='extra'){
       check(D,k+'意外多改一项，只能隔离，未登记工作版本',initial.state==='quarantine'&&initial.receipt?.reopened&&
          initial.receipt.issues.length&&!db.data.native.currentRevision(p.id))
     }else{
       check(D,k+fault+' · 重开失败或中断时留在未知，现场锁未放行',initial.state==='uncertain'&&!!db.data.native.leaseForJob(j.id)&&
          !db.data.native.currentRevision(p.id)&&!db.option('copy-choice:'+j.scope.selection.keys[0]).closed)
       await refuse(D,k+fault+' · 未核清不接新作业',one,/LEASE_BUSY/)
       await refuse(D,k+fault+' · 重发旧作业也拒绝',()=>issue({...ticket,requestId:randomUUID()}),/SCOPE_DENIED/)
       a.busy=initial.copy
       await refuse(D,k+fault+' · 旧执行者状态不明保留现场',()=>recover(j),/SESSION_BUSY/)
       a.busy=null;a.fault=''
       const reviewed=await recover(j)
       check(D,k+fault+' · 核对原目录不补写',fault==='after-modify'?reviewed.state==='quarantine'&&a.writes===writes:
          reviewed.state==='review'&&reviewed.receipt.reopened&&reviewed.receipt.recovered&&reviewed.receipt.poses[0].actual.x===30264&&
          reviewed.receipt.disk.changed.length===1&&reviewed.receipt.original.after===a.original)
     }
   }finally{resume();await first;a.checkpoint=null;a.busy=null;a.fault=''}
   const done=job(j.id),events=trace(j.id)
   check(D,k+fault+' · 晚到进程不能再次写入、覆盖或替换结果',
     done.state===(['after-modify','extra'].includes(fault)?'quarantine':'review')&&entryCount(db)===count+1&&
     a.writes===writes+(fault==='after-modify'?0:1)&&readTree(a.entry).hash===a.original&&
     !db.data.native.leaseForJob(j.id)&&events.filter(t=>t==='target.claimed').length===1)
   proof('accidents',{db:k,mode:'offline-editor-replay',fault,events,initial:initial.state,after:done.state,
     saves:a.writes-writes,reopened:done.receipt?.reopened,changed:done.receipt?.disk?.changed,reason:done.reason,issues:done.receipt?.issues,source:readTree(a.entry).hash})
   if(done.state==='review')await act('silkSource',base(done))
 }
}

async function race(ctx,x,w,thread,legacy){
 const {k,v}=x,{a,p,db,issue,act,job,grant,preview,inspect,start,idle,trace}=w
 const label=k+(legacy?'对照与旧入口':'同组两个窗口')+' · '
 const pair=await manual(v,thread)
 const left=await inspect(a.entry)
 const dir=join(ctx.profile,'another-path-'+Number(legacy))
 cpSync(dirname(a.entry),dir,{recursive:true,force:false,errorOnExist:true})
 const entry=join(dir,basename(a.entry))
 const right=await inspect(entry)
 const one=await preview(left,pair)
 const rawOp={id:pair.object,name:pair.label,kind:'move_text',mode:'relative',x:800,y:0}
 const two=legacy?job((await act('preview',{token:right,ops:[rawOp]})).proposal):await preview(right,pair,1)
 check(B,label+'两个路径有独立目录锁，同一图元共用一个标识，两次许可分离',one.tree.pathKey!==two.tree.pathKey&&
    one.digest!==two.digest&&one.plan.ops[0].to.x===30464&&two.plan.ops[0].to.x===30264&&
    same(one.scope.selection.keys,two.scope.selection.keys)&&one.scope.selection.keys.length===1)
 const tickets=await Promise.all([grant(one),grant(two)])
 const count=entryCount(db),writes=a.writes
 const races=await sprint(ctx,p.id,p.seq,tickets)
 const winner=races.find(r=>r.claim)?.claim
 const i=winner===one.id?0:1,loser=[one,two][1-i],ticket=tickets[i]
 const state=job(winner),poison=job(loser.id)
 check(B,label+'两个数据库连接同时提交，只有一条命令获得执行权，另一条批准失效',
   races.map(w=>w.rootName).join()==='SYSTEMROOT,SystemRoot'&&races[0].worker!==races[1].worker&&races.filter(r=>!!r.claim).length===1&&state.state==='staging'&&
   state.claimId&&state.grant.used&&state.grant.id===ticket.approval&&poison.state==='revoked'&&
   poison.grant.withdrawn&&poison.replacedBy===winner&&db.data.native.leaseForJob(winner)&&!db.data.native.leaseForJob(loser.id))
 const attempts=await Promise.all(Array.from({length:20},()=>issue(ticket)))
 const extra=await Promise.allSettled(Array.from({length:20},(_,j)=>issue({...tickets[j%2],requestId:randomUUID()})))
 check(B,label+'同号连续 20 次全部只读回，另起编号轮流 20 次全拒绝',attempts.every(r=>r.replay&&r.job===winner)&&
     extra.every(t=>t.status==='rejected'&&/SCOPE_DENIED|LEASE_BUSY/.test(t.reason.message))&&entryCount(db)===count)
 start(state);await idle()
 const done=job(winner),receipt=done.receipt,events=trace(winner)
 const original=readTree(a.entry)
 if(done.state!=='review')console.error(done.state,done.reason,receipt?.issues)
 check(B,label+'模拟仅保存一次，重开后只改所选坐标，原件逐文件未变',
    done.state==='review'&&receipt.reopened&&receipt.original.before===a.original&&receipt.original.after===a.original&&
    same(original.files,a.source.files)&&readTree(entry).hash===a.original&&receipt.poses[0].actual.x===(i===0?30464:30264)&&
    receipt.disk.changed.length===1&&receipt.disk.changed[0].fields.join(',')==='x'&&
    entryCount(db)===count+1&&a.writes===writes+1&&events.filter(n=>n==='target.claimed').length===1&&
    events.filter(n=>n==='save.intent').length===1&&db.data.native.currentRevision(p.id).job===winner)
 proof('races',{db:k,mode:'offline-editor-replay',legacy,races,source:receipt.original,files:original.files.length,
    target:state.scope.selection.keys,command:ticket.requestId,claim:state.claimId,generation:state.generation,
    replaced:loser.id,events,duplicate:attempts.length,denied:extra.length,copies:entryCount(db)-count,saves:a.writes-writes,
    pose:receipt.poses[0],difference:receipt.disk.changed,raw:receipt.raw,hash:receipt.files.result})
 if(!legacy)await act('silkSource',base(done))
 return {job:winner,hash:receipt.files.result}
}


async function fromAnswers(ctx){
 const peers=actors()
 enableTools(peers.h)
 await collaborate(ctx,peers,async({h,v,k})=>{
   for(const kind of ['tools','attached','claim']){
     const thread=await fresh(v,'原答复 · '+kind)
     const ref=await silk(v,thread),text='只需要对照两个位移。'
     await save(v,text,'U1',[ref])
     const d=await raw(v,text),selection=[{proof:ref.proof,mode:'position'}],flags=kind==='tools'?{tools:true}:{}
     const {digest}=await work(v,'previewDialog',{session:d.session,selection,...flags})
     const r=await send(v,{...d,fresh:true,selection,digest,...flags})
     const run=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
     if(kind==='tools'){
       const client=h.clients.get(r.attempt)
       const {objects}=await client.call(1,'find_objects',{})
       const {handle}=objects[0]
       for(const [i,m] of both.entries()){
         const q=await client.call(i+2,'propose_change',{handle,...m})
         assert(q.preview&&!q.committed)
       }
       run.finish('模拟 · 两个位置已提出，未经批准。')
       await client.finished
     }else run.finish(JSON.stringify({moves:both,...(kind==='claim'?{approved:true}:{})}))
     const j=await ended(h,r,'returned')
     const view=async()=>(await list(v)).list.find(t=>t.id===j.request).items[0].attempts[0]
     const q=await view()
     if(kind==='claim'){
       check(A,k+' · 带伪批准字段的回复只保留原话，不生成建议或执行命令',!q.comparison&&!entryCount(h.db))
       continue
     }
     assert(q.comparison?.seal)
     const key=msg('silkCompare',{thread,anchor:j.request,seal:q.comparison.seal})
     const result=await v.call('copy',key)
     const opened=await details(v,result)
     const again=await v.call('copy',key)
     const second=await v.call('copy',{...key,requestId:randomUUID()})
     check(A,k+kind+' · 同一回答两种建议，反复查看只存一组，工具回执与附资料分开',
       opened.simulated&&!opened.problem&&opened.choices.every((s,i)=>s.provider==='codex'&&same(s.move,both[i])&&!s.allowed)&&
       (j.tools?.calls.length||0)===(kind==='tools'?3:0)&&!entryCount(h.db)&&again.replay&&
       again.digest===result.digest&&second.digest===result.digest&&(await view()).comparison.digest===opened.digest)
     const actor=h.identity
     h.login(randomUUID())
     try{
       await refuse(C,k+kind+' · 换号不能按原编号读对照',()=>details(v,result),/SCOPE_DENIED|原对话/)
       await refuse(C,k+kind+' · 换号不能重放同一读取命令取回位置',()=>v.call('copy',key),/SCOPE_DENIED|原对话/)
       await refuse(C,k+kind+' · 换号不能按旧副本接口取回建议',()=>copy(v,'detail',{job:opened.choices[0].job}),/SCOPE_DENIED|原账号/)
       const history=await copy(v,'history')
       assert(!(await view()).comparison&&!history.jobs.some(row=>row.scope.silk?.thread===thread))
     }finally{h.login(actor)}
     proof('answerPairs',{db:k,kind,origin:short(j.id),output:j.receiveHash,pair:opened.digest,original:opened.hash,
       calls:j.tools?.calls.map(c=>[c.name,c.hash])||[],proposals:opened.choices.map(t=>t.digest)})
   }
 })
}

async function native(ctx){
  let activeCopy
  const host=actors()
  host.h.auto=true
  await collaborate(ctx,host,async x=>{
    const {h,v}=x,thread=await fresh(v,'核对丝印建议')
    await say(h,v,'只对照，不实施。')
    const w=rig(ctx,h,v),pair=await numbers(x,w.a,thread)
    await incorrect(x,w,thread,pair)
    await accidents(x,w,thread)
    await race(ctx,x,w,thread,false)
    activeCopy=await race(ctx,x,w,thread,true)
  })
  assert(activeCopy?.job&&activeCopy.hash)
  return activeCopy
}


async function ui(ctx,sizes=[[1280,720],[1440,900],[390,844]]){
 for(const [width,height] of sizes){
   const profile={...await fixtureAt('travel-'+ctx.kind+'-'+width),kind:ctx.kind,pg:ctx.pg,dbname:'travel_'+width}
   await running({profile:profile.profile},async origin=>{
      assert.notEqual(new URL(origin).port,'7426')
      if(ctx.pg)await transition(origin,'postgres',ctx.pg.create(profile.dbname))
      assert.equal((await current(origin)).state.storage.kind,ctx.kind)
   })
 const actorsHere=actors()
 enableTools(actorsHere.h)
 await collaborate(profile,actorsHere,async({origin,h,c,v,k})=>{
   h.service.sideEnabled=true
   const count=()=>[h.runs.length,c.runs.length]
     const tag=ctx.kind+'-'+width,thread=await fresh(v,'走查 · '+width)
     const before=hash(h.db.read(v.p.id)),[b,n]=count()
     c.mode='normal';h.auto=false
     const steps=[]
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿',{exact:true}),mode=page.locator('.bpMode')
       const area=page.getByLabel('工程区',{exact:true}),at=page.locator('.bpAt'),pop=page.locator('.bpInvites')
       const field=page.getByLabel('单独追问草稿')
       const groups=page.locator('.bpGroup'),record=groups.first()
       const press=async el=>width===390?el.tap():el.press('Enter')
       const step=async(name,data={})=>{
         steps.push({name,time:performance.now(),actors:count(),...data})
         await shot(tag+'-'+name)
       }
       const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
         [...document.querySelectorAll('.bpCandidates,.bpCompareLinks,.bpChoiceButtons,.bpCandidateBody,.bpInvites,.bpPrivate,.bpGroup,.dComposer')]
           .every(x=>!x.offsetWidth||x.scrollWidth<=x.clientWidth+1)&&document.querySelectorAll('.dEngineering:not([hidden])').length<=1)
       const empty=()=>page.waitForFunction(()=>!document.querySelector('[aria-label="对话草稿"]')?.value)
       const main=()=>page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
       const move=async(x,shape='suggest')=>{
         await click(page,'添加引用或资料')
         await click(page,'移动丝印 · 先预览')
         const panel=page.getByRole('dialog',{name:'移动丝印'})
         await panel.locator('select').selectOption({index:1})
         if(shape==='suggest')await click(panel,'引用这处文字提问')
         else{
           await panel.getByLabel('左右 X（mm）').fill(x)
           await click(panel,'再比较一种位移')
           await panel.getByLabel('第二种 X（mm）').fill('0.8')
           await click(panel,'在对话中比较')
         }
         await panel.waitFor({state:'hidden'})
       }
       try{
         page.setDefaultTimeout(9700)
         const prompt='做 480 块板，C8 还差几颗？'
         await box.fill(prompt)
         await box.dispatchEvent('compositionstart',{data:'颗'})
         await box.press('Enter')
         await box.dispatchEvent('compositionend',{data:'颗'})
         assert(same(count(),[b,n]))
         if(!(await mode.innerText()).includes('Codex')){
           await mode.click()
           await click(page,'Codex 对话 · 预览')
           await click(page,'选择 Codex · 仅发正文')
         }
         await step('first')
         await press(button(page,'允许并提问'))
         const first=await waitFor(()=>h.runs[b]?.engine.turn&&h.runs[b])
         const tools=h.clients.get(first.job.id)
         const cite=await tools.call(1,'find_objects',{query:'C8'})
         const calc=await tools.call(2,'estimate_material',{handle:cite.objects[0].handle,boardCount:480})
         first.finish('模拟 · 本轮按 480 块板试算，差 '+calc.shortagePieces+' 颗。')
         await tools.finished
         await page.locator('.bdTurn [data-source-index="0"]').first().click()
         await area.locator('.ixLine[data-line="2"]').waitFor()
         check(E,tag+' · 中文输入未误发，空白首问、回放查 C8、试算 480 缺 280，点回原行',
           calc.shortagePieces===Math.max(0,480*1-200)&&first.input.length===1&&first.input[0].text===prompt&&
           item(h,first.job.id).tools.calls.length===2&&/200/.test(await area.innerText())&&await fit())
         await step('quote',{quantity:480,gap:calc.shortagePieces,attempt:short(first.job.id)})
         await click(area,'关闭并返回原句')
         await box.fill('U1.43 与固件一致吗？')
         await click(page,'仅发文字')
         const plain=await waitFor(()=>h.runs[b+1]?.engine.turn&&h.runs[b+1])
         plain.finish('模拟 · 需要对照板端和固件原行。')
         await ended(h,plain.job.id,'returned')
         await page.locator('.bdAnswer').getByText(/需要对照板端/).waitFor()
         await box.fill('接手核对这一脚的依据')
         await box.blur()
         await mode.click()
         await click(page,'Claude Code · 预览')
         const handoff=page.locator('.bpHandoff')
         await press(button(handoff,'交接并发送'))
         await page.waitForFunction(()=>document.querySelector('.bpMode')?.innerText.includes('Claude Code')&&
           !document.querySelector('[aria-label="对话草稿"]')?.value)
         await waitFor(()=>c.runs[n]?.input)
         await ended(h,c.runs[n].id,'returned')
         await page.getByText(/等待交接回执/).first().waitFor({state:'hidden'})
         const o=await owner(v)
         check(E,tag+' · 首次交接后仍是原对话，真实入口关闭，回放只收一次',
            o.epoch===1&&o.provider==='claude'&&c.runs.length===n+1&&same((await read(v)).thread.id,thread)&&await fit())
         await step('handoff',{provider:o.provider,epoch:o.epoch})
         await box.fill('一起核对 U1.43')
         await page.keyboard.press('Control+k')
         const search=page.getByLabel('搜索内容')
         await search.fill('U1.43')
         await page.locator('[data-highlighted="true"]').waitFor()
         await search.press('Enter')
         await area.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor()
         await area.locator('.ixLine[data-line="5"]').waitFor()
         await click(area,'用这个提问')
         await main()
         h.auto=true
         await at.click()
         await click(pop,'一起核对 U1.43')
         await press(button(pop,'确认并启动 2 项'))
         await record.locator('.bpComparison').waitFor()
         await empty()
         const rr=(await list(v)).list.find(r=>r.group?.kind==='check')
         const g={group:rr.id,jobs:rr.items.map(t=>({attempt:t.attempt,key:t.key,provider:t.provider}))}
         const fact=rr.group.evidence
         check(E,tag+' · 两位分工核实同一焊盘与原行，板端 PB7、固件 PB6，明确回放',
           fact.state==='conflict'&&fact.comparison.board==='PB7'&&fact.comparison.firmware==='PB6'&&
           (await record.innerText()).includes('模拟')&&same(count(),[b+3,n+2])&&await fit())
         await step('joint',{group:short(rr.id),evidence:fact.id})
         await press(record.locator('.bpPeople .bpWho').last())
         await field.fill('请单独解释这条固件依据。')
         await area.getByText('附上固件行摘录').click()
         await click(area,'预览追问')
         c.mode='hold'
         await press(button(area,'只发给 Claude Code'))
         const privatePeer=await waitFor(()=>c.runs[n+2]?.input&&c.runs[n+2])
         const secret=randomUUID(),phrase='仅供复核第 5 行。'
         privatePeer.peer.send({answer:phrase+'私聊标记 '+secret+'。'})
         await area.locator('.bpSideReceipt[data-phase="returned"]').waitFor()
         await area.getByText('选择原句',{exact:true}).click()
         await click(area,'带回主对话')
         await press(button(area,'确认带回主对话'))
         await area.getByText(/已带回主对话/).waitFor()
         await click(area,'返回主对话')
         await main()
         const shown=JSON.stringify(await list(v))
         check(E,tag+' · 私下追问只附一行，带回原句未发送其余内容',
           shown.includes(phrase)&&!shown.includes(secret)&&JSON.stringify(wire(privatePeer)).includes('PB6')&&
           !JSON.stringify(wire(privatePeer)).includes('PB7')&&same(count(),[b+3,n+3]))
         await step('chosen',{reply:short(privatePeer.id)})


         // Write the next revision only in this disposable test database.
         // The original firmware object remains independently readable.
         const old=h.db.read(v.p.id),project=structuredClone(old)
         assert(hash(old)===before&&old.fw.text.includes('BP_SDA_PIN PB6'))
         project.fw.text=old.fw.text.replace('BP_SCL_PIN PB7','BP_SCL_PIN PB6').replace('BP_SDA_PIN PB6','BP_SDA_PIN PB7')
         const bytes=Buffer.from(project.fw.text)
         Object.assign(project.files.fw,{hash:h.db.put(bytes),size:bytes.length})
         project.rev=project.index.rev='B1'
         for(const f of Object.values(project.files))f.rev=project.rev
         h.db.save(project,'teaching-revision','教学副本只换固件')
         const changed=hash(h.db.read(project.id))
         await page.reload()
         const recheck=record.getByRole('button',{name:/在本机重查固件/})
         await recheck.waitFor()
         await step('revision',{old:old.files.fw.hash,changed:project.files.fw.hash})
         await press(recheck)
         await record.getByText(/本项两份资料一致/).waitFor()
         const next=await current(origin)
         const reviewed=(await groupOf(next,g)).group.evidence
         check(E,tag+' · 独立副本 B1 固件改成 PB7，只复核发生变化的一项，没有新派发',
           next.group.thread.id===thread&&reviewed.state==='match'&&reviewed.reviewed&&reviewed.proof!==fact.proof&&
           project.files.geometry.hash===old.files.geometry.hash&&same(count(),[b+3,n+3]))
         await step('verified',{project:changed,evidence:reviewed.id})
         await box.fill('各提一种丝印位移')
         await move()
         h.auto=false;c.mode='hold'
         await at.click()
         await click(pop,'各提一种 BUS2 位移')
         const sendBoth=button(pop,'确认并启动 2 项')
         await sendBoth.waitFor()
         check(E,tag+' · 两项预览分别只附 BUS2 坐标，不附私聊和上轮固件',
           await pop.locator('.bpDivision').count()===2&&/模拟/.test(await pop.innerText())&&
           !/PB6|PB7|私聊标记/.test(await pop.innerText())&&await fit())
         await press(sendBoth)
         const left=await waitFor(()=>h.runs[b+3]?.engine.turn&&h.runs[b+3])
         const right=await waitFor(()=>c.runs[n+3]?.input&&c.runs[n+3])
         assert(!JSON.stringify([wire(right),left.input]).includes(secret))
         left.finish(JSON.stringify({move:both[0]}))
         right.peer.send({answer:JSON.stringify({move:both[1],reason:'先比较较小的偏移量。'})})
         const pair=groups.last(),links=pair.locator('.bpCompareLinks')
         await links.waitFor()
         const target=await pair.getAttribute('data-request')
         const offer=(await list(next)).list.find(r=>r.id===target).comparison
         await refuse(E,tag+' · 禁止手工替换一位的建议',()=>copy(next,'silkCompare',{thread,anchor:target,seal:offer.seal,moves:both}),/SCOPE_DENIED|额外参数/)
         await refuse(E,tag+' · 其他回执不匹配不能作为本轮建议',()=>copy(next,'silkCompare',{thread,anchor:target,seal:hash('other')}),/STALE_BASE|变化/)
         const after=count()
         await empty()
         const draft='下一步先核实文字轮廓。'
         await box.fill(draft)
         const place=async()=>box.evaluate(e=>{e.focus();e.setSelectionRange(2,6)})
         await place()
         await links.scrollIntoViewIfNeeded()
         const metrics=()=>links.evaluate(el=>{const main=el.closest('.dScroll');return [main.scrollTop,main.scrollHeight,main.clientHeight,el.getBoundingClientRect().top]})
         await waitFor(async()=>(await read(next)).thread.ui.draft===draft)
         await links.evaluate(el=>{
           const remember=()=>{const r=el.closest('.dScroll');el.dataset.before=JSON.stringify([r.scrollTop,r.scrollHeight,r.clientHeight,el.getBoundingClientRect().top])}
           el.addEventListener('pointerdown',remember,true)
           el.addEventListener('keydown',remember,true)
         })
         await step('offers',{offer:offer.seal})
         for(const i of [1,0]){
           await press(links.locator('button').nth(i))
           const win=area.locator('.bpCandidates')
           await win.getByText('间隙未核实').waitFor()
           const selected=await win.locator('[aria-pressed=true]').innerText()
           const data=await win.innerText()
           check(E,tag+' · 点击原回答中第 '+(i+1)+' 个位移，正确高亮和防越权',
             selected.includes(i?'30.264':'30.464')&&data.includes('模拟建议')&&data.includes('29.464')&&
             data.includes('缺少文字轮廓')&&data.includes('较小的偏移量')===!!i&&!data.includes('在副本中应用')&&await fit())
           if(i)await step('pair')
           if(i&&width!==390)await page.keyboard.press('Escape')
           else await press(button(win,'返回原消息'))
           await main()
           const range=await box.evaluate(e=>[e.selectionStart,e.selectionEnd])
           const atOpen=JSON.parse(await links.getAttribute('data-before')),atReturn=await metrics()
           proof('positionsUI',{tag,index:i,atOpen,atReturn,range})
           if(Math.abs(atOpen[0]-atReturn[0])>=4)console.error('scroll',atOpen,atReturn,range)
           check(E,tag+' · 回到原消息 '+i+'，保留选区和键盘焦点，没有横向溢出',Math.abs(atReturn[3]-atOpen[3])<4&&Math.abs(atOpen[0]-atReturn[0])<4&&
             same(range,[2,6])&&await box.inputValue()===draft&&await fit())
         }
         const refreshed=(await list(next)).list.find(r=>r.id===target)
         const expected=await details(next,refreshed.comparison)
         check(E,tag+' · 对照在原消息，未新建对话，证据来自同版同一文字',
            expected.hash===old.files.geometry.hash&&expected.revision===project.rev&&expected.thread===thread&&
            expected.simulated&&!expected.problem&&expected.choices.every(t=>!t.allowed))
         await page.context().setOffline(true)
         await press(links.locator('button').first())
         await area.getByRole('alert').waitFor()
         await step('offline')
         await press(button(area,'返回原消息'))
         await main()
         assert.equal(await box.inputValue(),draft)
         await page.context().setOffline(false)
         await waitFor(async()=>(await read(next)).thread.ui.draft===draft)
         await page.reload()
         const original=page.locator('[data-request="'+target+'"] .bpCompareLinks')
         await press(original.locator('button').last())
         await area.getByText('间隙未核实').waitFor()
         const reopened=await details(next,refreshed.comparison)
         check(E,tag+' · 断线和重开仍在原消息，选项和回执不变，无重发、无副本',same(expected,reopened)&&
           same(count(),after)&&!entryCount(h.db)&&await box.inputValue()===draft&&await fit())
         await step('reopened',{pair:expected.digest,thread:short(thread),source:expected.hash})
         await press(button(area,'返回原消息'))
         await main()
         await move('-1.5014','local')
         await click(page,'甲 · 左移 1.5014 mm')
         await area.getByText('间隙未核实').waitFor()
         check(E,tag+' · 无须模型的手填对照，负向误差可读，工程原件未变',
           (await area.innerText()).includes('0.4，0 µm')&&same(after,count())&&await fit()&&
           hash(h.db.read(v.p.id))===changed&&same(h.db.get(old.files.fw.hash),Buffer.from(old.fw.text))&&
           !h.external&&!entryCount(h.db))
         await step('manual',{before,verified:changed})

         proof('recording',{label:tag,video:basename(await page.video().path()),steps})
       }catch(e){
         await shot(tag+'-fault')
         console.error(steps.map(t=>t.name),count(),(await page.locator('body').innerText()).slice(-560))
         throw e
       }
     },{viewport:{width,height},touch:width===390,record:true})
  })
 }
}

await suite('0.8.20','0.8.19','collab_e2e',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
  await ui(ctx)
  await fromAnswers(ctx)
  const head=await native(ctx)
  await saved.restore(ctx,prep,null,head)
  await seven(ctx)
}})
