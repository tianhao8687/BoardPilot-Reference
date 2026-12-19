import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {read,work,save,fresh,ask} from './scenarios.mjs'
import {suite,job,raw,send,scope,grants,button,click} from './gates.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {localPage} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {importSource} from '../../server/project.mjs'
import {anchorSource,capture} from '../../server/anchors.mjs'
import {threadStamp} from '../../server/threads.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'

const denied=/STALE_BASE|SCOPE_DENIED|INVALID_INPUT|MISSING_INPUT/
const data=v=>({project:v.p.id,board:v.p.board,doc:v.p.g.doc,thread:v.group.thread.id,
   source:v.group.source,stamp:v.group.stamp})
const select=async(v,ref)=>(await v.call('selectedObject',{...data(v),op:'snapshot',ref,
   object:v.p.g.parts.find(t=>t.ref===ref).id})).ref
const exercise=(ctx,fn)=>{
 const h=localHost()
 return serve(ctx,h,(url,v)=>fn(h,v,ctx.kind+' · ',url))
}
function repo(h,v){
 const db=h.db,p=db.read(v.p.id)
 const anchor=(current=p,ref='C8')=>{
   const d={...data(v),ref,object:current.g.parts.find(t=>t.ref===ref)?.id,stamp:threadStamp(current)}
   return anchorSource(db,current,d.thread,capture(db,current,d.thread,d))
 }
 const apply=async(q,why)=>{
   q.seq=db.read(p.id).seq
   db.save(q,'local',why)
   v.p.seq=q.seq
   v.group=await read(v)
 }
 return {db,p,anchor,apply}
}

import {localRoute,routeProjection,routeOriginal} from '../../server/routes.mjs'
import {actors,ended,item,preview,submit,packet,wire,owner,peerOf} from './handoff-host.mjs'
import {collaborate,part,division,plan,confirmed,commit,invite,groupOf,control,retry,arrive,awaitAll} from './collaboration-host.mjs'
import {reduction,branches} from '../../server/agents/branch-guard.mjs'
import {findReq} from '../../server/agents/ledger.mjs'
import {randomUUID} from 'node:crypto'
import {previewSelection} from '../../server/agents/attachments.mjs'

const saved=retained('0.8.25-G2')
const A='25-01',B='25-02',C='25-03',D='25-04',E='25-05',F='25-06',G='25-07'
const message='外接模块没反应，刚才发现的错脚会不会就是原因？'
const original=(v,r,edge,token)=>v.call('inspectReference',{...data(v),kind:'anchor',revision:v.p.rev,
   variant:v.p.variant,expected:r.proof,citation:r,edge,token})
const review=(v,t,patch={})=>v.call('thread',{...data(v),op:'reviewRoute',origin:t.id,proof:t.refs[0].proof,...patch})
const request=async(v,ref)=>ask(v,message,ref,[await select(v,ref)])
const result=t=>t.reply.routes[0]
function setup(db,p,fn){
 const q=structuredClone(p)
 q.fw.text=fn(p.fw.text)
 const bytes=Buffer.from(q.fw.text)
 q.files.fw.hash=db.put(bytes)
 q.files.fw.size=bytes.length
 return q
}
const swap=s=>s.replace(/PB[67]\b/g,t=>t==='PB6'?'PB7':'PB6')
async function basics(ctx){
 await exercise(ctx,async(h,v,k)=>{
   const {p,db,apply,anchor}=repo(h,v)
   await fresh(v,'同一块板上的两组线路')
   const j=await request(v,'J2'),x=result(j)
   const u=await request(v,'U3'),y=result(u)
   const reaches=r=>r.paths.map(a=>[a.from,a.net,a.to,a.port,a.fromLine,a.line])
   const defines=r=>r.definitions.map(a=>[a.line,a.pin,a.match])
   check(A,k+'起点不含脚号，J2 接到第二组，两个端点出自同版文件',
     j.text===message&&j.refs.length===1&&j.refs[0].ref==='J2'&&!j.reply.trace&&x.controller==='I2C2'&&
     same(reaches(x),[['J2.4','SCL2','U1.21','PB10',2372,2455],['J2.3','SDA2','U1.22','PB11',2373,2456]])&&
     same(defines(x),[[7,'PB10',true],[8,'PB11',true]]))
   check(A,k+'未切换项目目标，未给外接模块认定故障或修复，无第一组错脚或修订建议',
     x.state==='match'&&x.target==='BP_I2C1'&&x.branch==='BP_I2C2'&&x.flashed===null&&x.compiled===null&&
     !x.definitions.some(f=>f.proposal)&&!JSON.stringify(x).includes('PB7')&&x.limit.includes('烧录')&&db.read(p.id).fw.target===p.fw.target)
   check(B,k+'同一个问题改点 U3，板端接到第一组，固件第 4、5 行反接，仅提供文本建议',
     y.controller==='I2C1'&&y.state==='conflict'&&y.compiled===null&&y.flashed===null&&!u.reply.trace&&
     same(reaches(y),[['U3.3','SCL1','U1.42','PB6',2498,2476],['U3.4','SDA1','U1.43','PB7',2499,2477]])&&
     same(defines(y),[[4,'PB7',false],[5,'PB6',false]])&&same(y.definitions.map(f=>f.proposal),
       ['#define BP_SCL_PIN PB6','#define BP_SDA_PIN PB7'])&&db.read(p.id).files.fw.hash===p.files.fw.hash)
   ;(logs.routes??=[]).push({db:ctx.kind,question:message,records:[x,y].map(r=>({controller:r.controller,
     paths:reaches(r),config:defines(r),state:r.state,target:r.target,flashed:r.flashed,files:r.files}))})
   for(const [t,id]of [[j,A],[u,B]]){
     for(const path of result(t).paths){
       const def=result(t).definitions.find(d=>d.signal===path.signal)
       const board=await original(v,t.refs[0],'path',path.line)
       const header=await original(v,t.refs[0],'definition',def.line)
       const source=JSON.parse(board.route.source)
       check(id,k+path.from+' · PCB 端点、原理图网表、条件定义都回到相符的原行',
        board.focus.pad.number===source.number&&header.focus.pad.linkLine===path.line&&
        board.line===path.line&&board.original.includes(path.net)&&board.route.from.includes(path.net)&&
        source.name===path.port&&source.net===path.net&&source.number===path.to.split('.')[1]&&
        header.line===def.line&&header.original===p.fw.text.split('\n')[def.line-1]&&header.route.controller===result(t).controller&&
        board.hash===p.files.geometry.hash&&header.hash===p.files.fw.hash&&board.citation.proof===t.refs[0].proof)
     }
   }
   await refuse(A,k+'不能拿另一个组件的固件行号打开本引用',()=>original(v,j.refs[0],'definition',4),denied)
   await refuse(B,k+'不接受跨线路的端点',()=>original(v,u.refs[0],'path',2456),denied)
   const other=localRoute(anchor(p,'U4'))
   check(B,k+'另一图页的 U4 通过独立的端点追到第一组，C8 没有两线总线',
     same(other.paths.map(s=>s.from).sort(),['U4.5','U4.6'])&&other.controller==='I2C1'&&localRoute(anchor()).state==='pending')
   const subset=setup(db,p,s=>s.replace(/#elif[^]*?(?=#else)/,''))
   check(B,k+'固件仅保留第一组时不能替代第二组，仍可查板端',
     localRoute(anchor(subset,'U3')).state==='conflict'&&localRoute(anchor(subset,'J2')).state==='pending'&&
     routeProjection(anchor(subset,'J2'),'routeBoard').paths.length===2)
   const alter=fn=>{const q=structuredClone(p);fn(q);return q}
   for(const [why,variant] of [
     ['缺固件',alter(o=>delete o.files.fw)],['旧文件摘要',alter(o=>o.fw.text=swap(o.fw.text))],
     ['缺收据',alter(o=>delete o.observation.receipt)],['重映射未知',alter(o=>o.fw.remap='unknown')],
     ['同名跨页的数据冲突',alter(o=>o.sch.push({...o.sch.find(r=>r.name==='SDA1'),sourcePage:'P9'}))],
     ['控制器封装不明',alter(o=>o.sch.forEach(r=>{if(r.ref==='U1')r.package='' }))],
     ['原始图页错配',alter(o=>o.sch.find(r=>r.ref==='U3'&&r.pin==='3').sourcePage='P0')],
     ['控制器映射冲突',alter(o=>o.index.mapping.push(o.index.mapping.find(x=>x.ref==='U1')))],
     ['板端少一脚',alter(o=>o.pcb=o.pcb.filter(r=>r.line!==2477))],
     ['网表对象不符',alter(o=>o.sch.find(r=>r.ref==='U1'&&r.pin==='43').port='PB9')],
     ['第二个相同的条件',setup(db,p,s=>s.replace('BP_I2C2','BP_I2C1'))],
     ['未经支持的预处理',setup(db,p,s=>'#include "other.h"\n'+s)]]){
     const a=anchor(variant,'U3'),unknown=localRoute(a)
     check(B,k+why+' · 未比较，不提供修订或伪造原件',unknown.state==='pending'&&!unknown.definitions.length&&!!unknown.reason)
     assert.throws(()=>routeProjection(a,'routeBoth'),denied)
     assert.throws(()=>routeOriginal(a,'definition',4),denied)
   }
   try{
     await save(v,'保留这一条草稿')
     const fixed=setup(db,p,swap)
     await apply(fixed,'教学副本 · 对调两行定义')
     const prior=await read(v)
     check(C,k+'变更后原答复标为历史，当时的定义仍可查看',
       [j,u].every(t=>result(prior.turns.find(row=>row.id===t.id)).stale)&&result(prior.turns.find(row=>row.id===u.id)).state==='conflict')
     await refuse(C,k+'旧行不跳到新资料',()=>original(v,u.refs[0],'definition',4),denied)
     await refuse(C,k+'不能把两条任务拼成一个',()=>review(v,u,{proof:j.refs[0].proof}),denied)
     const jj=await review(v,j),uu=await review(v,u)
     const current=(g)=>result(g.turns.find(z=>z.id===g.addedTurn))
     const q=current(jj),r=current(uu)
     check(C,k+'第 4、5 行互换后，J2 两条对照未变，U3 两项定义更新',
       same(q.diff.kept,['SCL','SDA'])&&!q.diff.updates.length&&same(defines(q),defines(x))&&
       same(r.diff.updates,['SCL','SDA'])&&!r.diff.kept.length&&r.diff.previous==='conflict'&&
       r.state==='match'&&same(defines(r),[[4,'PB6',true],[5,'PB7',true]])&&r.flashed===null&&
       uu.thread.ui.draft==='保留这一条草稿'&&(await review(v,u)).addedTurn===uu.addedTurn)
     const moved=setup(db,p,s=>'\n'+s.replace('PB11','PB9'))
     moved.fw.target='BP_I2C2'
     await apply(moved,'教学副本 · 改变第二组且行号后移')
     const check2=current(await review(v,j))
     check(C,k+'只改第二组的一行并切换构建选择，定位随原文变动，不影响已存记录',
       check2.state==='conflict'&&check2.target==='BP_I2C2'&&check2.diff.changed.includes('构建选择')&&
       same(defines(check2),[[8,'PB10',true],[9,'PB9',false]])&&check2.definitions[1].proposal.endsWith('PB11'))
     const absent=alter(o=>{delete o.files.fw;delete o.fw})
     await apply(absent,'教学副本 · 暂缺头文件')
     const gap=current(await review(v,u))
     check(C,k+'缺文件的复查明确待核，先前更正不自动沿用',gap.state==='pending'&&!gap.diff.kept.length&&!gap.definitions.length&&!!gap.paths.length)
     await fresh(v,'另一条对话')
     await refuse(C,k+'旧任务不会借用其他对话的工作区',()=>review(v,j),denied)
   }finally{await apply(p,'恢复教学固件')}
 })
}

const allowed=(o,f)=>Object.entries(f).every(([key,v])=>same(o[key],v))
async function tools(ctx){
 const h=localHost()
 enableTools(h)
 await serve(ctx,h,async(origin,v)=>{
   const {p,db,apply}=repo(h,v)
   const k=ctx.kind+' · '
   const text=message
   let old
   try{
     const redacted=setup(db,p,s=>s.replace('PIN PB6','PIN PB6 // PRIVATE-NOTE-75'))
     await apply(redacted,'教学注释不得外发')
     for(const [ref,mode] of [['J2','routeBoth'],['U3','routeBoard'],['U3','routeConfig'],['U3','routeBoth']]){
       await fresh(v,mode+' · '+ref)
       const citation=await select(v,ref)
       await save(v,text,ref,[citation])
       const d=await raw(v,text)
       const selection=[{proof:citation.proof,mode}],opt={session:d.session,selection}
       await refuse(D,k+'不能改为预附摘录 '+mode,()=>work(v,'previewDialog',opt),denied)
       const params={...opt,tools:true}
       assert.throws(()=>previewSelection(db,db.read(p.id),{...params,thread:v.group.thread.id},
         {ready:true,session:d.session,version:'not-verified'}),denied)
       const summary=await work(v,'previewDialog',params)
       const r=await send(v,{...d,...params,digest:summary.digest,fresh:true})
       const row=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
       const rpc=h.clients.get(r.attempt)
       const start=Date.now()
       check(D,k+ref+' · '+mode+' 提问前未读，首包只有问题，没有网络、脚号、分支或答案',
         same(row.input,[{type:'text',text}])&&!job(ctx,r).tools.calls.length&&!job(ctx,r).context.facts)
       const first=await rpc.call(1,'find_objects',{})
       const {handle}=first.objects[0]
       const follow=(id,relation,h=handle)=>rpc.call(id,'inspect_related',{handle:h,relation})
       const a=await follow(2,'path')
       const b=await follow(3,'definition')
       const c=await follow(4,'definition',a.next||'invalid')
       const isBoard=mode!=='routeConfig',isBoth=mode==='routeBoth'
       const actual=[a,b,c].filter(t=>t.status==='ok')
       const output=Object.assign({},...actual)
       const clipped=JSON.stringify([first,a,b,c],(key,x)=>['handle','next'].includes(key)?null:x)
       check(D,k+ref+' · '+mode+' 工具逐项对照预览。两侧查证要用本轮线路返回的临时编号。无注释、修订、其他资料或比较结论',
         first.objects.length===1&&first.objects[0].label===ref&&a.status===(isBoard?'ok':'outside_scope')&&
         b.status===(isBoard?'outside_scope':'ok')&&c.status===(isBoth?'ok':'outside_scope')&&
         allowed(output,summary.facts[0])&&(!isBoard?!/SCL1|SDA1|U1\.|paths|PCB/.test(clipped):true)&&
         (mode==='routeBoard'?!/board\.h|definitions|branch/.test(clipped):true)&&
         !/proposal|match|conflict|PRIVATE-NOTE|GND|inventory|报价|实时/.test(clipped))
       const no=(await Promise.all([follow(5,'nets'),follow(6,'usage'),follow(7,'ends'),follow(8,'definition',old||'invalid'),
          rpc.call(9,'inspect_related',{handle,relation:'path',line:5})])).every(x=>x.status==='outside_scope')
       check(D,k+'禁止扩大到其他网、物料、其他轮次和任意行',no)
       old=a.next||old
       const j=job(ctx,r)
       ;(logs.wire??=[]).push({kind:ctx.kind,mode,initial:row.input,approved:summary.facts[0],received:JSON.parse(clipped),
         turn:j.turn,ms:Date.now()-start,receipts:j.tools.calls.map(t=>[t.name,t.callKey,t.hash,t.output.status])})
       row.finish('协议回放 · 只读')
       await rpc.finished
       await waitFor(()=>job(ctx,r)?.state==='returned')
       const get=(index,edge,line)=>work(v,'dialogRecord',{...scope(r),request:r.request,index:0,proof:citation.proof,
           related:{callKey:j.tools.calls[index].callKey,edge,line}})
       if(isBoard)assert.equal((await get(1,'path',a.paths[1].line)).value.route.path.net,a.paths[1].net)
       const fi=isBoth?3:2
       if(output.definitions)assert.equal((await get(fi,'definition',output.definitions[1].line)).value.file,'board.h')
       await refuse(D,k+'工具读过的一侧不能冒充另一侧',()=>get(isBoard?1:2,isBoard?'definition':'path',isBoard?5:2477),denied)
       check(D,k+'停止后不能继续读取，无残留授权',!grants(ctx)&&(await follow(10,'path')).status==='closed')
     }
   }finally{await apply(p,'还原教学注释')}
 })
}

const specFor=flip=>division([
 part('codex',flip?'routeConfig':'routeBoard','a',[],'query'),
 part('claude',flip?'routeBoard':'routeConfig','b',[],'query')])
async function divided(ctx){
 const host=actors()
 enableTools(host.h)
 await collaborate(ctx,host,async({h,c,v,k,origin})=>{
   h.service.sideEnabled=true
   for(const [ref,mode,stop]of [['U3','net',true],['J2','line',false],['U3','both',false]]){
     c.mode='route'
     const text='请各自查一下这里对应的配置'
     await fresh(v,ref+' · 独立核对')
     const citation=await select(v,ref)
     await save(v,text,ref,[citation])
     const flip=mode==='line',spec=specFor(flip)
     if(stop)await localPage(origin,async(page,shot)=>{
       const pop=page.locator('.bpInvites')
       await page.locator('.bpAt').click()
       await click(pop,'分别查 U3 线路和固件')
       await button(pop,'确认并启动 2 项').waitFor()
       const facts=await pop.locator('.bdFact').allInnerTexts()
       check(F,k+' · 界面两份接收范围分列，首次分工不预附原行',
         facts.length===2&&facts[0].includes('SDA1')&&!facts[0].includes('board.h')&&
         !facts[1].includes('SDA1')&&facts[1].includes('board.h'))
       await click(pop,'互换线路与固件分工')
       await pop.locator('.bdFact').first().getByText(/board.h/).first().waitFor()
       await shot(ctx.kind+'-joint')
       await click(pop,'取消')
     },{viewport:{width:390,height:844},touch:true})
     const expected=await plan(v,spec),pass=await confirmed(v,spec)
     await refuse(E,k+'不得借用确认更换线路分工',()=>commit(v,{...pass,parts:specFor(!flip).parts}),/STALE/)
     for(const patch of [{via:'attached'},{field:'routeBoth'},{dependencies:['b']}]){
       await refuse(E,k+'拒绝串接答案或额外权限 '+Object.keys(patch),()=>plan(v,division([{...spec.parts[0],...patch},spec.parts[1]])),denied)
     }
     const g=await commit(v,pass)
     let [a,b]=g.jobs
     const [left,right]=await Promise.all(g.jobs.map(j=>arrive(h,c,j)))
     const first=await waitFor(()=>right.peer.events.find(t=>t.kind==='tool'&&t.name==='find_objects'))
     let rpc=h.clients.get(a.attempt)
     const mine=(await rpc.call(1,'find_objects',{})).objects[0].handle
     const theirs=first.output.objects[0].handle
     const rel=flip?'definition':'path',alt=flip?'path':'definition'
     const readSide=(id,handle=mine,relation=rel)=>rpc.call(id,'inspect_related',{handle,relation})
     const seen=performance.now(),start=Math.max(left.start,right.start)
     const batch=[left,right].map(t=>wire(t.peer))
     check(E,k+ref+' · 双端独立运行重叠，入口只有用户原话，首包不含另一方答案',
       g.jobs.every(j=>item(h,j).state==='running')&&seen>start&&mine!==theirs&&
       item(h,a).remote!==item(h,b).remote&&batch.every(t=>same(t,[{type:'text',text}])))
     const blocked=await Promise.all([readSide(2,theirs),readSide(3,mine,alt)])
     const l=await readSide(4)
     right.peer.peer.send({other:mine})
     const completed=await ended(h,b)
     assert.equal(completed.state,'returned',completed.reason)
     const responses=right.peer.events.filter(t=>t.kind==='tool').map(t=>t.output)
     const r=responses.at(-1)
     const dataOf=x=>JSON.stringify(x)
     const net=flip?r:l,line=flip?l:r
     check(E,k+ref+' · 两端实收值与各自预览一致，无跨端编号、比较或隐藏字段',
       [...blocked,...responses.slice(1,3)].every(t=>t.status==='outside_scope'&&!t.sourceId)&&
       [l,r].every((x,i)=>x.status==='ok'&&allowed(x,expected.items[i].fact))&&
       net.paths.length===2&&line.definitions.length===2&&
       !/board\.h|definitions|branch|proposal|match/.test(dataOf(net))&&
       !/SCL[12]|SDA[12]|U1\.|paths|fromLine|proposal|match/.test(dataOf(line)))
     const end=[null,performance.now()]
     let reply=left
     if(stop){
       const prior=a
       await control(v,g,a,'interrupt')
       left.peer.finish('','interrupted')
       await ended(h,prior,'interrupted')
       const partial=await groupOf(v,g)
       check(E,k+'停止一方保留另一方回执，拒绝停止后读取，未把单侧回答升为结论',
         partial.group.complete===1&&!partial.group.summary&&item(h,b).partProof.call===completed.partProof.call&&
         (await readSide(5)).status==='closed'&&!item(h,a).accept)
       const next=await invite(v,retry(g,prior))
       assert.equal(next.jobs.length,1)
       a=next.jobs[0]
       reply=await arrive(h,c,a)
       rpc=h.clients.get(a.attempt)
       const freshId=(await rpc.call(1,'find_objects',{})).objects[0].handle
       const old=await readSide(2)
       const again=await readSide(3,freshId)
       check(E,k+'只重开停止的一项，须重新许可。另一位不重发，旧编号无法复用',
         a.attempt!==prior.attempt&&a.epoch===2&&old.status==='outside_scope'&&same(l,again)&&
         c.runs.filter(t=>t.id===b.attempt).length===1&&same(wire(reply.peer),batch[0]))
     }
     reply.peer.finish('未核实回答，不转发原句')
     const j=await ended(h,a)
     assert.equal(j.state,'returned',j.reason)
     end[0]=performance.now()
     const curr=await groupOf(v,g),summary=curr.group.summary
     const parent=findReq(h.db,v.p.id,g.group)
     const {jobs}=branches(h.db,parent)
     check(E,k+ref+' · 只比较同一工程、分支和相应信号，两个原件回执齐全',
       summary?.state===(ref==='J2'?'match':'conflict')&&summary.route.ref===ref&&
       same(summary.route.paths,net.paths)&&jobs.every(j=>j.partProof.object===citation.proof&&j.partProof.call)&&
       curr.group.routeSource.proof===citation.proof&&!curr.group.canExplain)
     for(const alter of [
        j=>j.partProof.route.controller='OTHER',j=>j.partProof.object='old',
        j=>j.partProof.route.definitions[1].signal='SCL',j=>j.tools.calls.at(-1).turn='previous']){
       const fake=structuredClone(jobs)
       alter(fake.find(j=>j.branch.field==='routeConfig'))
       assert.equal(reduction(parent,fake),null)
     }
     c.mode='normal'
     if(stop){
       const slot={group:g.group,key:b.key,origin:b.attempt},text='仅私聊，不带到交接'
       const prior=await work(v,'sideView',slot)
       const {version}=await work(v,'saveSide',{...slot,text,version:prior.version})
       const query={...slot,text,version,receivers:[prior.provider],kind:'private',attach:true}
       const {expires,digest,count}=await work(v,'previewSide',query)
       const receipt=await work(v,'confirmSide',{...query,consent:true,expires,digest,count,requestId:randomUUID()})
       const extra=receipt.jobs[0]
       await ended(h,extra,'returned')
       const response=JSON.stringify(wire(await peerOf(h,c,extra)))
       check(E,k+' · 本人单独追问复用获准固件摘录，未扩为板端或接续旧会话',
         response.includes(text)&&response.includes('board.h')&&!response.includes('SDA1')&&
         item(h,extra).remote!==item(h,b).remote)
     }
     const question='接着查未确认的条件'
     await save(v,question)
     const option=(await preview(v)).options.find(x=>x.report?.group===g.group)
     assert(option?.report?.route)
     const share={reports:[{group:g.group,mode}]}
     const detail=(await preview(v,'claude',share)).options.find(x=>x.report?.group===g.group)
     share.preferred=[detail.key]
     const q=await preview(v,'claude',share)
     const hand=await submit(v,await packet(v,q,share))
     const delivered=await ended(h,hand)
     assert.equal(delivered.state,'returned',delivered.reason)
     const got=wire(await peerOf(h,c,hand))
     const sent=got[0].text
     const lines=q.delivered.map(id=>q.options.find(x=>x.key===id)).map(x=>[x.kind,x.value])
     check(E,k+ref+' · 换人继续 '+mode+'，逐项对照真实回放接收内容，不带未授权侧和独立原话',
       got.length===2&&got[1].text===question&&q.delivered.includes(detail.key)&&same(JSON.parse(sent).items,lines)&&
       Buffer.byteLength(sent)===q.bytes&&sent.includes('板端不符')===(mode==='both')&&sent.includes('board.h')===(mode!=='net')&&
       sent.includes('PCB 第')===(mode!=='line')&&sent.includes('设备烧录')&&!sent.includes('未核实回答')&&!sent.includes('仅私聊')&&
       (await owner(v)).provider==='claude'&&!grants(ctx))
     ;(logs.joint??=[]).push({kind:ctx.kind,ref,mode,stop,first:batch,
       clock:'performance.now',interval:{start:[left.start,right.start],observed:seen,end,overlapAtLeast:seen-start},
       received:[l,r],preview:expected.items.map(x=>x.fact),receipts:jobs.map(j=>[j.remote,j.turn,j.partProof.call,j.partProof.fact]),
       comparison:summary.route,approved:lines,delivery:got})
     if(mode==='both'){
       const {db,p,apply}=repo(h,v)
       const counts=[h.runs.length,c.runs.length]
       try{
         await apply(setup(db,p,swap),'教学改版 · 交接后复查')
         const group=(await groupOf(v,g)).group
         check(E,k+' · 换版后协作对照转为历史，只能重读本机原件',!group.summary&&group.frozen?.state==='conflict'&&group.routeSource?.proof===citation.proof)
         const reviewed=await v.call('thread',{...data(v),op:'reviewRoute',viaGroup:true,origin:g.group,proof:citation.proof})
         const after=result(reviewed.turns.find(t=>t.id===reviewed.addedTurn))
         check(E,k+' · 改后从原分工再次核对，保留当时的冲突，不重发外部任务',
           after.state==='match'&&after.diff.previous==='conflict'&&after.diff.updates.length===2&&
           same(counts,[h.runs.length,c.runs.length]))
         await save(v,'查看这次改动')
         const afterChange=await preview(v,'codex')
         check(E,k+' · 原协作结果在新版交接中不可复用',!afterChange.options.some(o=>o.report?.group===g.group))
       }finally{await apply(p,'恢复原始定义')}
     }
   }
 })
}

async function screen(ctx,views=[[1280,720],[1440,900],[390,844]]){
 await exercise(ctx,async(h,v,k,origin)=>{
   const {db,p,apply}=repo(h,v)
   const draft='先确认实际烧录版本，再继续判断'
   for(const [width,height] of views){
     const label=ctx.kind+'-'+width
     await fresh(v,'线路到固件 · '+width)
     await request(v,'J2')
     await request(v,'U3')
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿')
       const port=page.getByLabel('J2 线路核对')
       const sensor=page.getByLabel('U3 线路核对')
       page.setDefaultTimeout(8000)
       async function verify(el,name,line,net,token){
         await box.evaluate(e=>{e.focus();e.setSelectionRange(1,7,'backward')})
         await click(el,name)
         const panel=page.getByLabel('线路与定义原件')
         await panel.waitFor()
         const pin=token.startsWith('U1.')?token.split('.')[1]:line===5?'43':'21'
         await page.getByText(new RegExp('已定位器件 U1.*第 '+pin+' 脚')).first().waitFor()
         const body=await panel.innerText()
         assert(body.includes(net)&&body.includes(token)&&body.includes('PCB 第'))
         if(line===5)await shot(label+'-fw')
         if(line===2456)await shot(label+'-ends')
         await click(page,'关闭并返回原句')
         await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
         check(F,k+width+' · '+name+' 一次直达，返回原稿与原选区',
           same(await box.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e.selectionDirection]),[draft,1,7,'backward']))
       }
       try{
         await box.fill(draft)
         await sensor.waitFor()
         const j=await port.innerText(),u=await sensor.innerText()
         check(F,k+width+' · 两组分开，目标和待查项可见，第二组没有第一组建议',
           j.includes('另一组线路')&&!j.includes('修订')&&j.includes('相符')&&u.includes('2 处定义')&&
           u.includes('I2C1')&&u.includes('烧录')&&u.includes(p.rev))
         await sensor.getByText('查看两行修订建议').click()
         assert.deepEqual(await sensor.locator('ins').allTextContents(),['#define BP_SCL_PIN PB6','#define BP_SDA_PIN PB7'])
         await shot(label+'-review')
         await verify(port,'J2.3 → SDA2 → U1.22 · PB11',2456,'SDA2','U1.22')
         await verify(port,'board.h 第 7 行 · PB10',7,'SCL2','#define BP_SCL_PIN PB10')
         await verify(sensor,'U3.3 → SCL1 → U1.42 · PB6',2476,'SCL1','U1.42')
         await verify(sensor,'board.h 第 5 行 · PB6',5,'SDA1','#define BP_SDA_PIN PB6')
         check(F,k+width+' · 无横向溢出、外发或固件改写',
           !h.runs.length&&db.read(p.id).files.fw.hash===p.files.fw.hash&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
               [...document.querySelectorAll('.bpRoute,.bpRouteRow')].every(x=>x.scrollWidth<=x.clientWidth+1)))
       }catch(e){console.log((await page.locator('body').innerText()).slice(-850));await shot(label+'-error');throw e}
     },{viewport:{width,height},touch:width===390})
   }
   try{
     await apply(setup(db,p,swap),'界面复查 · 改正定义')
     await localPage(origin,async(page,shot)=>{
       const sensor=page.getByLabel('U3 线路核对')
       await click(sensor.first(),'按当前资料核对线路')
       await sensor.nth(1).waitFor()
       const updated=await sensor.last().innerText()
       await shot(ctx.kind+'-rechecked')
       check(F,k+' · 历史保留，按当前版本重读显示两项变化及未核实的实机状态',
         (await sensor.first().innerText()).includes('历史')&&updated.includes('定义与板端相符')&&
         updated.includes('已更新')&&updated.includes('烧录')&&!updated.includes('修订建议'))
     },{viewport:{width:1280,height:720}})
   }finally{await apply(p,'还原教学固件')}
 })
}
await suite('0.8.24','0.8.23','routes',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
 await basics(ctx)
 await tools(ctx)
 await divided(ctx)
 await screen(ctx)
 await saved.restore(ctx,prep,(b,r,before,after)=>check(G,ctx.kind+' · 恢复原件与原库摘要一致',b!==r&&
     same(before.key,after.key)&&same(before.totals,after.totals)&&same([...before.objects].sort(),[...after.objects].sort())&&
     same([...before.sessionKeys].sort(),[...after.sessionKeys].sort())&&after.warnings.authorizations===0),{changedInputs:true})
}})
