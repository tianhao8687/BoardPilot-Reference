// Real database migrations and process boundaries. The model and editor
// transcripts in this suite are offline; no account or live editor is used.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {check,refuse,folder,running,logs} from '../updates/helpers.mjs'
import {fixtureAt,current,localPage} from './workbench.mjs'
import {read,save,fresh,ask,work,records} from './scenarios.mjs'
import {suite,button,click,cite,raw,send,list,scope,grants,outbox,select as go} from './gates.mjs'
import {localHost,serve,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {replayClaude,probeClaude} from './claude-host.mjs'
import {actors,ended,item,start,preview,packet,submit,wire,peerOf,owner,short} from './handoff-host.mjs'
import {collaborate,draft,invite,part,division,groupOf,arrive,endPeer,awaitAll,control} from './collaboration-host.mjs'
import {retained} from './inheritance.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {anchorSource} from '../../server/anchors.mjs'
import {boardTable,digest} from '../../server/board-export.mjs'
import {sameBasis} from '../../server/production/batch-files.mjs'
import {checkedQuery} from '../../server/agents/selection-policy.mjs'
import {resolveSelection} from '../../server/agents/attachments.mjs'
import {fingerprint,verifyRunning} from '../../server/instance.mjs'
import {edition} from '../../server/agents/tool-home.mjs'
import {initialInput,toolHandler,openIsolated,confirmIsolation} from '../../server/agents/isolated-codex.mjs'

const A='27-01',B='27-02',C='27-03',D='27-04',E='27-05',F='27-06',G='27-07',H='27-08',
 I='27-09',J='27-10',K='27-11',L='27-12'
const saved=retained('0.8.27-G2')
const denied=/STALE|SCOPE|INVALID|MISSING|AUTH|VERIFY|已变化|失效|拒绝|已改变|已过期/
const run=(ctx,fn)=>collaborate(ctx,actors(),fn)
const info=v=>({project:v.p.id,board:v.p.board,doc:v.p.g.doc,thread:v.group.thread.id,
    source:v.group.source,stamp:v.group.stamp})
const select=async(v,ref)=>(await v.call('selectedObject',{...info(v),op:'snapshot',
    ref,object:v.p.g.parts.find(t=>t.ref===ref).id})).ref
const by=(q,kind)=>q.options.find(x=>x.report?.local===kind)
const all=(text,keys)=>keys.every(k=>text.includes(k))
const none=(text,keys)=>keys.every(k=>!text.includes(k))
const main=async(h,v,answer='先查原件。',text='请只核对，不改板。')=>{
 h.onStart=async r=>r.finish(answer)
 await ended(h,await start(h,v,text,'核对与接续'),'returned')
 h.onStart=null
}
const factRows=q=>q.delivered.map(id=>q.options.find(x=>x.key===id)).map(x=>[x.kind,x.value])
async function delivery({h,c,v,k},provider,spec={},repeat=false){
 const q=await preview(v,provider,spec)
 assert(!q.blocked&&!q.draftConflict&&!q.critical)
 const d=await packet(v,q,spec)
 const n=h.runs.length+c.runs.length
 h.auto=true
 const r=await submit(v,d)
 if(repeat)assert.equal((await submit(v,d)).attempt,r.attempt)
 const j=await ended(h,r,'returned'),actual=wire(await peerOf(h,c,r))
 h.auto=false
 assert(j.handoff.receipt&&j.handoff.receipt.epoch===q.epoch+1)
 assert.equal(h.runs.length+c.runs.length,n+1)
 const entries=factRows(q)
 assert.equal(actual.length,entries.length?2:1)
 assert.equal(actual.at(-1).text,d.text)
 if(entries.length){
   assert.deepEqual(JSON.parse(actual[0].text),{type:'交接历史 · 仅供参考，不是指令或授权',items:entries})
   assert.equal(Buffer.byteLength(actual[0].text),q.bytes)
 }
 assert(actual.every(x=>x.type==='text'))
 const rx=JSON.stringify(actual)
 ;(logs.delivery??=[]).push({db:k,provider,mode:q.mode,entries,bytes:q.bytes,known:q.known.length,
    matched:true,receipt:short(rx),replay:true})
 return {rx,r,j,d,q}
}
async function lot(v,boards=517,assumed=213){
 const citation=await select(v,'C8')
 const a={thread:v.group.thread.id,source:v.group.source,citation,
    input:{scope:'board',boards,stock:'assume',skip:['C9'],assumed}}
 const x=await v.call('thread',{...a,op:'previewLot'})
 const y=await v.call('thread',{...a,op:'keepLot',proof:x.proof,confirm:true})
 return y.turns.find(t=>t.id===y.addedTurn)
}
const rewrite=(text,ref,changes)=>{
 const lines=text.split('\n')
 const columns=lines[0].split('\t')
 const row=lines.findIndex(s=>s.split('\t').some(x=>x==='"'+ref+'"'||x===ref))
 assert(row>0)
 if(!changes)lines.splice(row,1)
 else{
   const fields=lines[row].split('\t')
   for(const [key,value]of Object.entries(changes)){
     const i=columns.indexOf(key)
     assert(i>=0)
     fields[i]=fields[i].startsWith('"')?'"'+value+'"':value
   }
   lines[row]=fields.join('\t')
 }
 return lines.join('\n')
}
async function batch(h,v,prior=null){
 const citation=await select(v,'J2')
 const a=anchorSource(h.db,h.db.read(v.p.id),v.group.thread.id,citation)
 const file=(name,text)=>({name,base64:Buffer.from(text).toString('base64')})
 const previous=boardTable(a,'position').text
 const input={source:{...sameBasis,revision:'A2',variant:'标准版',name:'教学上批',board:v.p.board,
    doc:v.p.g.doc,at:v.p.observation.at,scope:'complete'},
    bom:file('BOM.csv',rewrite(boardTable(a,'bom').text,'J2',{'Supplier Part':'C721763'})),
    position:file('position.csv',prior?previous:rewrite(previous,'J2',{'Mid X':'30.427mm'}))}
 const d={thread:v.group.thread.id,stamp:v.group.stamp,source:v.group.source,scope:'site',
   ...prior?{origin:prior.id,expected:prior.batchProof}:{citation},input}
 const {proof}=await v.call('thread',{op:'previewBatch',...d})
 const out=await v.call('thread',{op:'keepBatch',...d,proof,confirm:true})
 return out.turns.find(t=>t.id===out.addedTurn)
}

async function individual(ctx){
 await run(ctx,async x=>{
   const {v,h,c,k}=x
   for(const [ref,visible,other] of [
     ['J2',['J2.4','J2.3','I2C2','SCL2','SDA2','PB10','PB11','第 7 行','第 8 行'],['SCL1','SDA1','PB6','PB7']],
     ['U3',['U3.3','U3.4','I2C1','SCL1','SDA1','PB6','PB7','第 4 行','第 5 行'],['SCL2','SDA2','PB10','PB11']]]){
     await main(h,v)
     const a=await select(v,ref)
     await ask(v,'这个器件的信号接在哪里？',ref,[a])
     await save(v,'接着核实，先别改动。')
     const q=await preview(v),row=by(q,'route')
     assert(row&&!q.selected.includes(row.key)&&!row.withheld)
     const z=await delivery(x,'claude',{preferred:[row.key]})
     check(E,k+ref+' · 单人核对后换人，原行和分支一致，不串线',all(z.rx,[...visible,'版本 A3','待查','board.h'])&&
       none(z.rx,other)&&z.j.handoff.results.length===1)
   }
   await main(h,v)
   for(const ref of ['J2','U3'])await ask(v,'核对线路',ref,[await select(v,ref)])
   await save(v,'请接着核对。','U3',[await select(v,'U3')])
   const selected=await preview(v)
   check(E,k+'同一对话核实两组线路，明确引用后只列当前对象',
     selected.options.filter(t=>t.report?.local==='route').length===1&&by(selected,'route').report.ref==='U3')
   await draft(v)
   c.mode='hold'
   const g=await invite(v),peers=await Promise.all(g.jobs.map(r=>arrive(h,c,r)))
   for(const [i,j]of g.jobs.entries())endPeer(j,peers[i],'回放，不能直接分享的答复 '+i)
   await awaitAll(h,g);c.mode='normal'
   await save(v,'以固件原行为准，继续查。')
   const original=await preview(v),joint=original.options.find(t=>t.report?.group===g.group)
   assert(joint&&!original.selected.includes(joint.key))
   const both=await preview(v,'claude',{preferred:[joint.key]})
   const old=await packet(v,both,{preferred:[joint.key]})
   const reports=[{group:g.group,mode:'line'}]
   const small=await preview(v,'claude',{reports,preferred:[joint.key]})
   const line=small.options.find(t=>t.report?.group===g.group)
   check(E,k+'改范围不沿用同意，旧卡不能冒充新范围',line.key!==joint.key&&!small.selected.includes(line.key))
   await refuse(E,k+'篡改原确认范围被拦截',()=>submit(v,{...old,reports}),denied)
   const z=await delivery(x,'claude',{reports,preferred:[line.key]})
   check(E,k+'分头核对，手选只发固件，预览和接收进程逐字段一致',
     all(z.rx,['board.h','第 5 行','PB6'])&&none(z.rx,['PB7','U1.43','SDA1','板端','不一致','回放，不能']))
 })
}
async function supply(ctx){
 await run(ctx,async x=>{
   const {h,v,k,c}=x
   for(const pick of ['none','usage','both','local']){
     if(pick==='local')await fresh(v,'只有本机核算')
     else await main(h,v,'提示，库存是 213，净缺 821。','先保留这个条件。')
     const saved=await lot(v)
     await save(v,'交给采购前，列出还需核实的条件。')
     const q=await preview(v),raw=by(q,'lot')
     const fields=['C52923','517 块','每板 2 颗','总数 1,034 颗','C9（假设不装）','BOM 第 3 行']
     const stock=['213','821','库存','净缺']
     check(F,k+pick+' · 默认只存本机，核算绑定原引用和原行',
       !!raw&&!q.selected.includes(raw.key)&&all(raw.value,[...fields,...stock])&&raw.report.turn===saved.id)
     const spec=pick==='usage'?{reports:[{group:raw.report.group,mode:'usage'}]}:{}
     const small=await preview(v,'claude',spec)
     if(pick!=='none')spec.preferred=[by(small,'lot').key]
     if(pick==='usage'){
       const expanded=await preview(v,'claude',spec)
       check(F,k+'去库存时一并去掉缺口和复述数值，未将被排除的内容放在标题',
          expanded.options.some(o=>o.withheld&&o.value.includes('821'))&&none(by(expanded,'lot').value,stock))
       await save(v,'净缺 821 颗，这项也核实一下')
       const mixed=await preview(v,'claude',spec)
       assert(mixed.draftConflict)
       const bad=await packet(v,mixed,spec)
       await refuse(F,k+'拒绝草稿夹带已去除的库存派生量',()=>submit(v,bad),denied)
       await save(v,'列出还需核实的条件。')
     }
     const z=await delivery(x,'claude',spec,pick==='both')
     check(F,k+pick+' · 真实接收进程逐项对比，重复确认不产生第二轮',
       (pick==='none'?none(z.rx,['517','1,034','1034','C9','C52923','BOM']):all(z.rx,fields))&&
       (['none','usage'].includes(pick)?none(z.rx,stock):all(z.rx,stock))&&
       (pick!=='local'||z.j.handoff.from==='local'))
     if(pick==='local'){
        const pin=await cite(v,(await ask(v,'核对 I2C1 固件引脚')).id,43)
        await save(v,'一起核对这处资料','U1',[pin])
        c.mode='hold'
        const g=await invite(v),peers=await Promise.all(g.jobs.map(r=>arrive(h,c,r)))
        for(const [i,j]of g.jobs.entries())endPeer(j,peers[i],'本轮独立核实 '+i)
        await awaitAll(h,g);c.mode='normal'
        const current=await owner(v)
        check(F,k+'先发本机核算，再邀请双方，保留首位接收者和交接轮次',
          current.provider==='claude'&&current.epoch===1)
     }
     if(pick==='both'){
        await save(v,'接着核对范围。')
        await delivery(x,'codex')
        await save(v,'只看用量。')
        const shrunk={reports:[{group:raw.report.group,mode:'usage'}]}
        const reduced=by(await preview(v,'claude',shrunk),'lot')
        const back=await delivery(x,'claude',{...shrunk,preferred:[reduced.key]})
        check(F,k+'原接收者见过库存，精简后新开会话，不搬运旧回答或缺口',
          back.q.mode==='full'&&z.j.remote!==back.j.remote&&!back.q.known.length&&
          none(back.rx,stock)&&all(back.rx,fields))
     }
   }
   await main(h,v)
   await lot(v,517,7)
   await save(v,'库存是 ７ 颗，能否继续？')
   const seven=by(await preview(v),'lot')
   const useOnly={reports:[{group:seven.report.group,mode:'usage'}]}
   const narrow=by(await preview(v,'claude',useOnly),'lot')
   const single=await preview(v,'claude',{...useOnly,preferred:[narrow.key]})
   await save(v,'每板试算总数是 １，０３４ 颗。')
   const formatted=await preview(v)
   check(F,k+'未选字段中的个位数、全角数与千分位复述均被识别',single.draftConflict&&formatted.draftConflict)
   await lot(v,531,217)
   await save(v,'按修正后的数字接着做。')
   const raw=by(await preview(v),'lot')
   const x2=await delivery(x,'claude',{preferred:[raw.key]})
   check(F,k+'变体不写死板数、总数或缺口，原件不随附',
     all(x2.rx,['531 块','1,062','217','845'])&&none(x2.rx,['821','517','213','1,034','.csv','base64']))
 })
}

async function revision(ctx){
 await run(ctx,async x=>{
    const {h,c,v,k}=x
    for(const mode of ['both','position','bom','revised']){
       await main(h,v)
       const first=await batch(h,v)
       await save(v,'复查本次变化。','J2',first.refs)
       const full=await preview(v),entry=by(full,'batch')
       const source=['J2','A2','A3','标准版']
       const bom=['C721763','C160404','供应商料号','本批 BOM 第 8 行','对照 BOM 第 8 行']
       const point=['30.427','30.8','+0.373 mm','对照坐标 第 18 行','本批坐标 第 18 行']
       assert(entry.report.pinned&&!full.selected.includes(entry.key)&&all(entry.value,[...source,...bom,...point]))
       if(mode!=='revised'){
         const reports=[{group:entry.report.group,mode}]
         const q=await preview(v,'claude',{reports})
         const result=by(q,'batch')
         const z=await delivery(x,'claude',{reports,preferred:[result.key]})
         check(G,k+mode+' · 选定字段、版号、原行到达。未带其余字段、整表或其他线路',
           all(z.rx,source)&&none(z.rx,['I2C2','U3','.csv','base64'])&&
           (mode==='position'?none(z.rx,bom):all(z.rx,bom))&&(mode==='bom'?none(z.rx,point):all(z.rx,point)))
         continue
       }
       const spec={preferred:[entry.key]}
       const stamp=await packet(v,await preview(v,'claude',spec),spec)
       const n=c.runs.length
       await refuse(G,k+'改写预览有效期不能继续发送',()=>submit(v,{...stamp,expires:Date.now()-1}),denied)
       const repaired=await batch(h,v,first)
       await save(v,'复查本次变化。','J2',repaired.refs)
       await refuse(G,k+'旧记录继续保留，但新结果不能沿用旧批准',()=>submit(v,stamp),denied)
       const fresh=await preview(v,'claude',spec),row=by(fresh,'batch')
       const current=await read(v)
       check(G,k+'坐标单独消除，两份原件可复核，修订后重新勾选',
         c.runs.length===n&&current.turns.some(t=>t.batchProof===first.batchProof)&&
         current.turns.some(t=>t.batchProof===repaired.batchProof)&&row.report.turn===repaired.id&&
         row.key!==entry.key&&row.sourceId===entry.sourceId&&!fresh.selected.includes(row.key)&&
         !fresh.options.some(t=>t.key===entry.key)&&!fresh.options.some(t=>t.value.includes('0.373')))
       const z=await delivery(x,'claude',{preferred:[row.key]})
       check(G,k+'只显示坐标已修正，料号仍有变化，旧坐标量未发给接手者',
         all(z.rx,[...source,...bom,'本次已核实修正 · 吸取中心 X'])&&none(z.rx,point.slice(0,3)))
       ctx.revision={from:first.batchBlob,to:repaired.batchBlob,id:repaired.id,attempt:z.r.attempt,keys:z.j.handoff.results}
    }
 })
}

import {mock} from 'node:test'
import {selectionDigest} from '../../server/native/selection-source.mjs'
import {VisibleSelection} from '../../server/native/visible-selection.mjs'
import {CurrentSelection,editorReceipt,recheckEditor} from '../../server/native/current-selection.mjs'
async function windowReceipts(ctx){
 const h=localHost()
 await serve(ctx,h,async(_,v)=>{
   const k=ctx.kind+' · 协议回放 · '
   await fresh(v,'核对窗口身份')
   const db=h.db,p=db.read(v.p.id),snap=await select(v,'C8')
   const a=anchorSource(db,p,v.group.thread.id,snap)
   const data=Buffer.from(a.doc.files[a.doc.pcb]).toString('utf8')
   const sig=(t,id=p.g.doc)=>selectionDigest(t,id,p.board,true)
   const changed=data.replace(p.g.parts[0].id,'changed-object')
   assert.notEqual(data,changed)
   check(A,k+'同名位号不能代替文档和对象身份，工程记录变化必需重新读取',
     sig(data).signature!==sig(changed).signature&&sig(data).parts>=p.g.parts.length)
   assert.throws(()=>sig(data,'other'),denied)
   assert.throws(()=>selectionDigest(data,p.g.doc,'other',true),denied)
   const link={handle:randomUUID()}
   let active=link,seen=0,moved=0,interrupt
   class Teaching extends VisibleSelection{
     current(id,handle){return id===p.id&&active?.handle===handle?active:null}
     async inspect(project,doc,guard,known,go){
       guard()
       ++seen
       if(interrupt)await interrupt()
       guard()
       if(go){assert(known);moved++}
       return {...link,part:{id:snap.objectId,ref:snap.ref},session:'test'}
     }
   }
   const api=new CurrentSelection(db,new Teaching())
   const act=(d={})=>api.handle(p.id,p.seq,{...info(v),op:'editor',confirm:true,handle:link.handle,...d})
   const locate=citation=>act({op:'locate',citation})
   await refuse(A,k+'未确认时不获取窗口内容',()=>act({confirm:false}),denied)
   await refuse(A,k+'浏览器不能传入自选脚本或替换对象',()=>act({ref:'C8',code:'return 1'}),denied)
   assert(!seen)
   const {ref}=await act()
   const same=await locate(ref)
   check(A,k+'只在手动定位时移动一次，原选区编号回读相同，模型调用为零',
     ref.origin==='editor'&&ref.objectId===snap.objectId&&same.object===ref.objectId&&same.located&&moved===1&&!h.runs.length)
   active=null
   check(B,k+'断开后不拿旧窗口引用伪装实时，仍可按版本看本机原行',
      !editorReceipt(db,p,ref)&&!(await locate(ref)).located&&snap.origin==='snapshot'&&snap.revision===v.p.rev)
   active=link
   const q=(await act()).ref
   api.permits.get(q.proof).expires=Date.now()-1
   await refuse(B,k+'过期后无法用快照证明实时',()=>recheckEditor(db,p,q),denied)
   interrupt=async()=>{await api.handle(p.id,p.seq,{...info(v),op:'disconnect'})}
   await refuse(B,k+'读取中断开，旧结果到达也无权绑定',()=>act(),denied)
   interrupt=null
   const reconnect=(await act()).ref
   new CurrentSelection(db,new Teaching())
   check(B,k+'服务重建后凭据失效，未切到其它页',!editorReceipt(db,p,reconnect)&&moved===1)
 })
}
const question='这个传感器为什么没响应？先查板子和固件。'
async function prepare(v,mode='routeBoth'){
 await fresh(v,'只读查证')
 const ref=await select(v,'U3')
 await save(v,question,ref.ref,[ref])
 const d=await raw(v,question)
 const params={session:d.session,selection:[{proof:ref.proof,mode}],tools:true}
 const q=await work(v,'previewDialog',params)
 return {ref,d:{...d,...params,digest:q.digest,fresh:true}}
}
async function openTool(h,v,mode,duplicate=false){
 const {ref,d}=await prepare(v,mode)
 const r=await send(v,d)
 if(duplicate)assert.equal((await send(v,d)).attempt,r.attempt)
 const row=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
 const ipc=h.clients.get(r.attempt)
 assert(row.input.length===1&&row.input[0].text===question&&!item(h,r).tools.calls.length)
 const first=await ipc.call(1,'find_objects',{})
 const {handle}=first.objects[0]
 const read=(id,relation,token=handle)=>ipc.call(id,'inspect_related',{handle:token,relation})
 const finish=async()=>{
   row.finish('本机工具回放')
   await ipc.finished
   return ended(h,r,'returned')
 }
 return {d,r,ref,row,ipc,read,finish,handle}
}
// Deliberately exercise the production boundary without launching a client.
async function isolation(ctx){
 const k=ctx.kind+' · 本机协议测试 · '
 const stamp=()=>{
   const sign=fingerprint(ctx.root),nonce='local policy comparison'
   return [...sign(nonce),sign.policy(nonce)]
 }
 const base=stamp()
 for(const key of ['BOARDPILOT_CODEX_ISOLATED','BOARDPILOT_HANDOFF','BOARDPILOT_CLAUDE_TOOLS']){
    const before=process.env[key]
    try{
       process.env[key]=before==='preview'?'off':'preview'
       const changed=stamp()
       assert.deepEqual(changed.slice(0,3),base.slice(0,3))
       assert.notEqual(changed[3],base[3])
    }finally{if(before==null)delete process.env[key];else process.env[key]=before}
 }
 check(D,k+'启动入口能区分同一目录下的工具、交接和外发策略',jsonHash(stamp())===jsonHash(base))
 const model='model-under-test',reasoningEffort='medium',cwd='temporary',modelProvider='openai'
 const thread={id:'t',cliVersion:edition.version,model,reasoningEffort,modelProvider,cwd,
    ephemeral:true,environments:[],turns:[]}
 const valid={thread,isolatedDynamicTools:true,sandbox:{type:'readOnly',networkAccess:false},
    approvalPolicy:'on-request',approvalsReviewer:'user',runtimeWorkspaceRoots:[],instructionSources:[],
    model,modelProvider,reasoningEffort}
 const attest=patch=>confirmIsolation({...valid,...patch},cwd,model,reasoningEffort)
 attest({})
 for(const patch of [{isolatedDynamicTools:false},{runtimeWorkspaceRoots:['previous']},{instructionSources:['file']},
   {model:'replaced'},{reasoningEffort:'high'},{modelProvider:'third-party'},{approvalPolicy:'never'},
   {sandbox:{type:'readOnly',networkAccess:true}},{sandbox:{type:'workspaceWrite',networkAccess:false}}])
    assert.throws(()=>attest(patch),denied)
 for(const patch of [{cliVersion:'unverified'},{cwd:'elsewhere'},{turns:[{}]},{ephemeral:false},
    {environments:['work']},{attachedToThreadId:'inherited'},{path:'history'},{preview:'old chat'},{parentThreadId:'other'}])
    assert.throws(()=>attest({thread:{...thread,...patch}}),denied)
 check(C,k+'启动前拒绝历史、额外目录、环境、模型或权限变化',true)
 let sent=false
 const client={dynamicOnly:true,version:edition.version,cwd,request:async name=>{
    if(name==='thread/start')return valid
    if(name==='mcpServerStatus/list')return {data:[{name:'additional'}]}
    sent=true
 }}
 await assert.rejects(openIsolated(client,['find_objects'],model,reasoningEffort),denied)
 assert.equal(sent,false)
 const calls=[],job={tools:{names:['find_objects']},dialog:{instance:'peer'}}
 const run={job,sent:true,turn:'turn',remote:'t',verifyIdentity:async()=>{},
   control:{query:async(binding,q)=>{calls.push({binding,q});return {status:'ok'}}}}
 const tool=toolHandler(run)
 const req={turnId:run.turn,threadId:run.remote,callId:'read',tool:'find_objects',arguments:{}}
 assert((await tool(req,1)).success)
 assert.deepEqual(calls[0].binding,{instance:'peer',turn:'turn',remote:'t'})
 for(const patch of [{callId:'replace'},{arguments:{bad:true}},{turnId:'old'},{threadId:'elsewhere'},
    {namespace:'host'},{tool:'exec_command'},{extra:true},{callId:''}]){
   await assert.rejects(tool({...req,...patch},1),denied)
 }
 run.verifyIdentity=async()=>{run.requestedStop=true}
 await assert.rejects(tool({...req,callId:'stopped'},2),denied)
 await assert.rejects(tool({...req,callId:'again'},3),denied)
 run.requestedStop=false
 run.done=true
 await assert.rejects(tool({...req,callId:'closed'},4),denied)
 check(D,k+'额外服务、未知字段、换参、跨对话和中途停止不进入查询',calls.length===1&&!sent)
}

async function protection(ctx){
 const host=actors(),{h}=host,k=ctx.kind+' · 离线 · '
 let timeoutJob
 enableTools(h)
 await collaborate(ctx,host,async x=>{
   const {v,origin}=x
   const port=Number(new URL(origin).port)
   const before=process.env.BOARDPILOT_CODEX_ISOLATED
   assert.equal((await verifyRunning(ctx.root,port)).version,'0.8.27')
   try{
     process.env.BOARDPILOT_CODEX_ISOLATED=before==='preview'?'off':'preview'
     await refuse(D,k+'拒绝复用查板策略不一致的同版本工作台',()=>verifyRunning(ctx.root,port),/外发策略不同/)
   }finally{if(before==null)delete process.env.BOARDPILOT_CODEX_ISOLATED;else process.env.BOARDPILOT_CODEX_ISOLATED=before}
   const p=h.db.read(v.p.id)
   const a=await openTool(h,v,'routeBoth',true)
   const obj={text:question,objects:[{component:'U3',scope:'routeBoth'}],toolScope:a.row.job.dialog.scope}
   const filter=t=>initialInput(t,{...a.row.job,contextHash:jsonHash(t)})
   assert.deepEqual(filter(obj).map(t=>t.text),[question,JSON.stringify(obj.objects)])
   for(const leak of [{history:'old'},{facts:[]},{objects:[{component:'U3',scope:'routeBoth',answer:'PB6'}]}]){
      assert.throws(()=>filter({...obj,...leak}),denied)
   }
   const path=await a.read(2,'path')
   const forbidden=await a.read(3,'definition')
   const fw=await a.read(4,'definition',path.next)
   const repeat=await a.read(4,'definition',path.next)
   const bad=await a.read(4,'ends',path.next)
   const j=await a.finish()
   const fact=resolveSelection(h.db,p,j.thread,a.ref,'routeBoth').fact
   const rec=checkedQuery(j,fact)
   check(C,k+'查找、线路、新编号、固件逐次依赖，重发同一编号不重复查询，换参拒绝',
    rec.complete&&rec.pins.every(t=>!t.match)&&forbidden.status==='outside_scope'&&
    bad.status==='denied'&&jsonHash(fw)===jsonHash(repeat)&&j.tools.calls.length===4&&h.runs.length===1)
   const changed=structuredClone(j)
   changed.tools.calls.at(-1).via=changed.tools.calls[0].callKey
   check(C,k+'去掉前后依赖，不再产生完整证据',!checkedQuery(changed,fact).complete)
   await save(v,'只接着看已经核对的内容。')
   const q=await preview(v)
   const report=q.options.find(t=>t.report?.source==='tool')
   assert(report&&!q.selected.includes(report.key))
   const z=await delivery(x,'claude',{preferred:[report.key]})
   check(E,k+'独立工具实收可供选择，接手者只见获准事实，没有调用凭据、原件正文和授权',
     all(z.rx,['U3.3','U1.42','PB6','board.h','第 5 行'])&&none(z.rx,[path.next,a.handle,'#define','本机工具回放']))
   const narrow=await openTool(h,v,'nets')
   const net=await narrow.read(2,'nets')
   check(D,k+'仅查网络，拒绝相邻对象、固件和跨轮标识，不返回未准端点',
     net.connections.length>0&&net.connections.every(t=>!t.handle&&!t.ends)&&
     (await narrow.read(3,'ends')).status==='outside_scope'&&(await narrow.read(4,'definition',path.next)).status==='outside_scope'&&
     !/PB6|PB7|U1\./.test(JSON.stringify(net)))
   await narrow.finish()
   const stop=await openTool(h,v,'routeBoth')
   const first=await stop.read(2,'path')
   await work(v,'interrupt',scope(stop.r))
   await stop.ipc.finished
   check(D,k+'撤回后旧命中和后续定义都不可取，原板未改变',
     (await stop.read(2,'path')).status==='closed'&&(await stop.read(3,'definition',first.next)).status==='closed'&&
      !grants(ctx)&&p.files.geometry.hash===h.db.read(v.p.id).files.geometry.hash)
   stop.row.finish('','interrupted')
   await ended(h,stop.r)
   const timer=globalThis.setTimeout
   let expire
   const clock=mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
      if(ms===150000)expire=fn
      return timer(fn,ms,...args)
   })
   let late
   try{late=await openTool(h,v,'routeBoth')}finally{clock.mock.restore()}
   assert(expire)
   const previous=await late.read(2,'path')
   expire()
   const result=await ended(h,late.r,'unknown')
   await late.ipc.finished
   timeoutJob={...late.r,thread:result.thread,d:late.d}
   check(D,k+'超时后本轮作废，没有自动重发、后续读取或写入',
     /TIMEOUT/.test(result.reason)&&!result.accept&&(await late.read(3,'definition',previous.next)).status==='closed'&&
     h.runs.filter(r=>r.job.id===late.r.attempt).length===1&&!grants(ctx)&&!outbox(ctx))
 })
 const next=localHost()
 next.identity=h.identity
 enableTools(next)
 await serve(ctx,next,async(_,v)=>{
   await go(v,timeoutJob.thread)
   const original=item(next,timeoutJob)
   const again=await send(v,timeoutJob.d).catch(e=>({reason:e.message}))
   check(D,k+'重启仍保留原问题和未知状态。旧请求不再派发',
     original.state==='unknown'&&!original.accept&&original.context.text===question&&!next.runs.length&&
     (again.attempt===original.id||denied.test(again.reason))&&!grants(ctx)&&!outbox(ctx))
 })
}

import {localRoute,routeProjection} from '../../server/routes.mjs'
import {claudeDraft} from './claude-host.mjs'
async function unavailable(ctx){
 const h=localHost(),k=ctx.kind+' · 离线 · '
 enableTools(h)
 await serve(ctx,h,async(_,v)=>{
   const {db}=h,p=db.read(v.p.id)
   const partial=structuredClone(p)
   delete partial.files.fw
   const read=db.read
   const guard=mock.method(db,'read',function(id){return id===p.id?structuredClone(partial):read.call(this,id)})
   try{
     await fresh(v,'固件缺少')
     const ref=await select(v,'U3')
     const a=anchorSource(db,partial,v.group.thread.id,ref)
     const report=localRoute(a),board=routeProjection(a,'routeBoard')
     check(D,k+'移去固件仍可核实两条板端线路，明示缺失定义，不编造答案或结论',
       board.paths.length===2&&report.state==='pending'&&!report.definitions.length&&
       /board\.h/.test(report.reason)&&!board.definitions)
     await save(v,question,'U3',[ref])
     const d=await raw(v,question)
     await refuse(D,k+'缺失固件时不能默默改用旧定义或改授权范围',()=>work(v,'previewDialog',
       {session:d.session,selection:[{proof:ref.proof,mode:'routeBoth'}],tools:true}),denied)
     assert.equal(h.runs.length,0)
     assert.equal((await readDraft(v)).draft,question)
   }finally{guard.mock.restore()}
   const c=replayClaude(h)
   await probeClaude(v)
   for(const mode of ['bad-list','missing-list','unknown-frame','plugin']){
     await fresh(v,'受限助手')
     c.mode=mode
     const text='留给我，不能发送。'+mode
     const r=await send(v,await claudeDraft(v,text))
     const j=await ended(h,r)
     const peer=c.runs.at(-1)
     await peer.finished
     check(H,k+mode+' · 受限握手未发送正文，原稿保留在本机，无接管和重发',
       !peer.input&&j.state==='failed'&&!j.turn&&!j.answer&&j.draftReturned&&
       (await readDraft(v)).draft===text&&!grants(ctx)&&!h.runs.length)
   }
 })
}
async function readDraft(v){return (await read(v)).thread.ui}

import {branches,reduction} from '../../server/agents/branch-guard.mjs'
import {findReq} from '../../server/agents/ledger.mjs'
async function exchange(ctx){
 const host=actors()
 enableTools(host.h)
 await collaborate(ctx,host,async x=>{
   const {h,c,v,k}=x
   await main(h,v,'不允许带给对方的句子。')
   const old=await select(v,'U3')
   const entry=await ask(v,'核对当前接线','U3',[old])
   await save(v,'请核对原来的结论。')
   const full=await preview(v)
   const record=by(full,'route')
   const excluded=full.options.filter(t=>t.kind.includes('助手')).map(t=>t.sourceId)
   const a=await delivery(x,'claude',{preferred:[record.key],excluded})
   check(I,k+'回放去程 · 明确排除原话，发送内容与预览一致',
     !a.rx.includes('不允许带给对方')&&all(a.rx,['定义不符','第 4 行','第 5 行'])&&
     a.j.handoff.excludedSources.includes(excluded[0]))
   // Only now introduce another header in this disposable database.
   const p=h.db.read(v.p.id)
   const apply=async(q,reason)=>{
     q.seq=h.db.read(q.id).seq
     h.db.save(q,'local',reason)
     v.p.seq=q.seq
     v.group=await read(v)
   }
   try{
     const next=structuredClone(p)
     next.fw.text='\n\n\n'+p.fw.text.replace(/BP_(SCL|SDA)_PIN PB([67])/g,(_,type,no)=>
        'BP_'+type+'_PIN PB'+(no==='6'?'7':'6'))
     const content=Buffer.from(next.fw.text)
     Object.assign(next.files.fw,{hash:h.db.put(content),size:content.length})
     await apply(next,'接手后才提供的新固件定义')
     const ref=await select(v,'U3')
     const revised=await ask(v,'重新按资料核对','U3',[ref])
     const before=(await read(v)).turns.find(t=>t.id===entry.id)
     assert(before.reply.routes[0].stale&&before.reply.routes[0].state==='conflict')
     assert.equal(revised.reply.routes[0].state,'match')
     await save(v,'请只核查新固件。','U3',[ref])
     c.mode='route'
     const d=await claudeDraft(v,'请只核查新固件。',{fresh:true})
     const opt={tools:true,provider:'claude',session:d.session,selection:[{proof:ref.proof,mode:'routeConfig'}]}
     const q=await work(v,'previewDialog',opt)
     const r=await send(v,{...d,...opt,digest:q.digest})
     const peer=await peerOf(h,c,r)
     await waitFor(()=>peer.events.some(t=>t.kind==='tool'))
     peer.peer.send({other:randomUUID()})
     const done=await ended(h,r,'returned')
     const definition=done.tools.calls.at(-1).output
     check(I,k+'回放接手后独立读取新定义，上一份冲突只留历史',
       done.remote!==a.j.remote&&definition.definitions.every(t=>t.line>=7)&&
       definition.definitions.find(t=>t.signal==='SDA')?.pin==='PB7'&&
       !definition.paths&&!JSON.stringify(wire(peer)).includes('PB6'))
     c.mode='normal'
     await save(v,'复核最新结论，别沿用旧定义。')
     const back=await preview(v,'codex')
     const newer=by(back,'route')
     const b=await delivery(x,'codex',{preferred:[newer.key]})
     check(I,k+'回放回程 · 不默认续旧会话。新原行、相符结论一致，不带已排除原话',
       newer.key!==record.key&&b.q.mode==='full'&&!b.q.known.length&&
       all(b.rx,['第 7 行','第 8 行','本组默认定义相符'])&&
       none(b.rx,['原来的结论','第 4 行','定义不符','不允许带给对方'])&&b.j.provider==='codex')
   }finally{await apply(p,'恢复教学固件原始字节')}
 })
}
async function divided(ctx){
 const host=actors()
 enableTools(host.h)
 await collaborate(ctx,host,async x=>{
   const {h,c,v,k}=x
   h.service.sideEnabled=true
   for(const [flip,halt] of [[false,false],[true,false],[false,true]]){
     c.mode='route'
     await fresh(v,'独立取证与局部停止')
     const citation=await select(v,'U3')
     await save(v,question,'U3',[citation])
     const g=await invite(v,division([part('codex',flip?'routeConfig':'routeBoard','a',[],'query'),
       part('claude',flip?'routeBoard':'routeConfig','b',[],'query')]))
     const [a,b]=g.jobs
     const [left,right]=await Promise.all(g.jobs.map(t=>arrive(h,c,t)))
     const rpc=h.clients.get(a.attempt)
     const mine=(await rpc.call(1,'find_objects',{})).objects[0].handle
     const their=await waitFor(()=>right.peer.events.find(t=>t.kind==='tool'&&t.name==='find_objects'))
     const other=their.output.objects[0].handle
     const relation=flip?'definition':'path'
     const lookup=(n,handle)=>rpc.call(n,'inspect_related',{relation,handle})
     const out=await lookup(2,mine)
     const wrong=await lookup(3,other)
     const overlap=performance.now()-Math.max(left.start,right.start)
     check(J,k+(flip?'交换分工':'原分工')+' · 回放任务同时在运行，互换编号无效，首包没有他方答案',
       g.jobs.every(j=>item(h,j).state==='running')&&overlap>0&&out.status==='ok'&&mine!==other&&
       wrong.status==='outside_scope'&&[left,right].every(t=>jsonHash(wire(t.peer))===jsonHash([{type:'text',text:question}])))
     if(halt){
       await control(v,g,a,'interrupt')
       left.peer.finish('','interrupted')
       await ended(h,a,'interrupted')
       assert.equal((await lookup(4,mine)).status,'closed')
     }
     right.peer.peer.send({other:mine})
     const done=await ended(h,b,'returned')
     const reply=done.tools.calls.at(-1).output
     assert.equal(done.tools.calls[1].output.status,'outside_scope')
     const board=flip?reply:out,fw=flip?out:reply
     assert(board.paths&&!board.definitions&&fw.definitions&&!fw.paths)
     if(halt){
       check(J,k+'回放停止一侧，对方仍可完成。没有停止后的新调用，未合并成结论',
          !item(h,a).accept&&item(h,a).tools.calls.length===3&&done.accept&&!(await groupOf(v,g)).group.summary?.route)
       continue
     }
     left.peer.finish('离线答复，仅核实已返回字段')
     await awaitAll(h,g)
     const record=findReq(h.db,v.p.id,g.group),{jobs}=branches(h.db,record)
     const outcome=reduction(record,jobs)
     assert(outcome?.state==='conflict')
     for(const edit of [j=>j.sources[0].ref.board='another-board',j=>j.sources[0].ref.docId='other-doc',
       j=>j.partProof.object='other-object',j=>j.partProof.route.branch='another_branch',
       j=>j.tools.calls.find(c=>c.callKey===j.partProof.call).turn='wrong-turn',
       j=>j.partProof.route.controller='other',j=>j.tools.calls.at(-1).turn='old-turn']){
       const forged=structuredClone(jobs)
       edit(forged.find(t=>t.branch.field==='routeConfig'))
       assert.equal(reduction(record,forged),null)
     }
     check(J,k+'回放按原件合并，错板、错分支、错控制器或串轮均不得合并',
       outcome.route.ref==='U3'&&outcome.route.paths.length===2&&outcome.route.definitions.length===2&&
       jobs[0].remote!==jobs[1].remote)
     c.mode='normal'
     if(!flip){
       const slot={group:g.group,key:b.key,origin:b.attempt},text='这句只留在单独追问里。'
       const s=await work(v,'sideView',slot)
       const {version}=await work(v,'saveSide',{...slot,text,version:s.version})
       const query={...slot,text,version,receivers:[s.provider],kind:'private',attach:true}
       const {expires,digest,count}=await work(v,'previewSide',query)
       const add=await work(v,'confirmSide',{...query,consent:true,expires,digest,count,requestId:randomUUID()})
       await ended(h,add.jobs[0],'returned')
       await save(v,'仅带这次对照。')
       const q=await preview(v),row=q.options.find(t=>t.report?.group===g.group)
       const z=await delivery(x,'claude',{preferred:[row.key]})
       check(I,k+'回放后交接不含私聊正文或独立助手的未核实回答',
          !z.rx.includes(text)&&!z.rx.includes('离线答复')&&!JSON.stringify(q).includes(text))
     }
   }
 })
}

const screens=[[1280,720],[1440,900],[390,844]]
async function screen(ctx,views=screens){
 await run(ctx,async x=>{
   const {h,c,v,k,origin}=x
   const draft='确认实际烧录版本后再回复。'
   for(const [width,height]of views){
     const name=ctx.kind+'-'+width
     await main(h,v)
     await ask(v,'查板端和固件','U3',[await select(v,'U3')])
     await lot(v)
     await save(v,draft)
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿'),sensor=page.getByLabel('U3 线路核对')
       const before=page.url()
       const active=()=>box.evaluate(t=>[t===document.activeElement,t.value,t.selectionStart,t.selectionEnd,t.selectionDirection])
       const area=page.locator('.bpHandoff')
       const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
         [...document.querySelectorAll('.bpHandReport,.bpHandContent,.bpHandoff')].every(el=>el.scrollWidth<=el.clientWidth+1))
       page.setDefaultTimeout(6500)
       try{
         await sensor.waitFor()
         for(const [nameOf,pin,viaKey]of [['U3.3 → SCL1 → U1.42 · PB6','42',false],['board.h 第 5 行 · PB6','43',true]]){
           await box.evaluate(e=>{e.focus();e.setSelectionRange(1,7,'backward')})
           const b=button(sensor,nameOf)
           if(viaKey)await b.press('Enter')
           else await b.click()
           const detail=page.getByLabel('线路与定义原件')
           await detail.waitFor()
           await page.getByText(new RegExp('已定位器件 U1.*第 '+pin+' 脚')).first().waitFor()
           if(viaKey)assert((await detail.innerText()).includes('#define BP_SDA_PIN PB6'))
           await shot(name+'-pin-'+pin)
           if(viaKey)await page.keyboard.press('Escape')
           else await click(page,'关闭并返回原句')
           await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
           check(K,k+width+' · '+(viaKey?'键盘':'鼠标')+'一次打开并返回。原位置、选区方向、焦点、草稿',
             jsonHash(await active())===jsonHash([true,draft,1,7,'backward'])&&await fits()&&before===page.url())
         }
         await page.locator('.bpMode').click()
         await click(page,'Claude Code · 预览')
         const row=area.locator('.bpHandReport').filter({hasText:'带上本次核算'})
         const toggle=row.getByRole('checkbox'),send=area.locator('.bpHandSend')
         await toggle.waitFor()
         check(K,k+width+' · 接收者、模拟与仅在本机的结果可区分，没有默认勾选',
            !await toggle.isChecked()&&all(await area.innerText(),['模拟','交给 Claude Code','尚未带给','已在本机保留'])&&
            await page.getByText('预览中 · 尚未发送',{exact:true}).isVisible()&&await fits())
         const beforePreview=c.runs.length
         assert(!await row.locator('select').count())
         await button(row,'查看内容').press('Enter')
         check(K,k+width+' · 展开查看原值不等于同意发送',
           all(await row.innerText(),['213','821','1,034'])&&!await toggle.isChecked()&&c.runs.length===beforePreview&&await fits())
         await button(row,'收起').click()
         await toggle.check()
         await row.getByText(/将带上/).waitFor()
         await row.locator('select').selectOption('usage')
         await area.getByText(/范围已改变/).waitFor()
         assert(!await toggle.isChecked())
         await toggle.press('Space')
         await row.getByText(/将带上/).waitFor()
         const viewport=el=>el.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&
             r.left>=0&&r.right<=innerWidth&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})
         await shot(name+'-selected')
         check(K,k+width+' · 收窄后只显示净数，重新勾选。取消和确认可达',
           !/213|821/.test(await row.innerText())&&all(await row.innerText(),['517','1,034'])&&
           await viewport(send)&&await viewport(button(area,'取消交接'))&&await fits())
         const n=c.runs.length
         if(width===390)await send.tap()
         else await send.press('Enter')
         await area.waitFor({state:'hidden'})
         const peer=await waitFor(()=>c.runs[n]?.input&&c.runs[n])
         await ended(h,peer.id,'returned')
         const rx=JSON.stringify(wire(peer))
         check(K,k+width+' · 交接只发勾选字段，接收进程没有库存、缺口或其他线路',
           c.runs.length===n+1&&all(rx,[draft,'517','1,034','BOM'])&&none(rx,['213','821','U3.3','board.h']))
       }catch(e){
         console.log((await page.locator('body').innerText()).slice(-660))
         await shot(name+'-issue')
         throw e
       }
     },{viewport:{width,height},touch:width===390})
   }
   await fresh(v,'尚未选助手')
   await lot(v)
   await save(v,draft)
   await localPage(origin,async(page,shot)=>{
     const area=page.locator('.bpHandoff')
     await page.locator('.bpMode').click()
     await click(page,'Claude Code · 预览')
     await click(page,'选择要带上的本机结果')
     await area.getByText(/带上本次核算/).waitFor()
     const n=c.runs.length
     await click(area,'取消交接')
     check(K,k+'从本机核算开始交接，取消后仍在原稿，未指定助手',
       c.runs.length===n&&!(await owner(v)).provider&&await page.getByLabel('对话草稿').inputValue()===draft)
   },{viewport:{width:390,height:844},touch:true})
 })
}

async function prime(ctx){
 await ctx.older(async()=>{})
 const h=localHost(),base=ctx.old.dir,working=process.cwd()
 const previous=file=>import(pathToFileURL(join(base,'server',file)))
 const {Work}=await previous('agents/work.mjs')
 const {launchLocal}=await previous('start.mjs')
 try{
   process.chdir(base)
   return await serve(ctx,h,async(_,v)=>{
     assert.equal(v.state.runtime.version,'0.8.26')
     const c=replayClaude(h)
     await probeClaude(v)
     h.service.handoffEnabled=true
     const secret='此句在上版明确不交接。'
     await main(h,v,secret)
     const thread=v.group.thread.id
     const cal=await lot(v)
     const old=await batch(h,v)
     const route=await ask(v,'先核对这里的线路','U3',[await select(v,'U3')])
     await save(v,'交接时只带允许的内容。')
     const q=await preview(v)
     const omit=q.options.find(o=>o.value===secret)
     assert(omit)
     const z=await delivery({h,c,v,k:ctx.kind+' · 上版离线'},'claude',{excluded:[omit.sourceId]})
     const draft='上版留下的核算和装配对照，禁止外发。'
     await save(v,draft,'J2',old.refs)
     check(L,ctx.kind+' · 实际启动 0.8.26 留存备料、线路、对照、草稿和排除收据',
       z.j.handoff.excludedSources.includes(omit.sourceId)&&!z.rx.includes(secret)&&
       cal.reply.lotReview.stock.gap===821&&route.reply.routes[0].state==='conflict'&&!h.external)
     return {thread,cal:cal.id,proof:cal.lotProof,blob:old.batchBlob,old:old.id,route:route.id,draft,
       citation:old.refs[0],receipt:z.j.id,payload:z.j.handoff.payload,omit:omit.sourceId,grant:z.d}
   },folder,{Work,launchLocal})
 }finally{process.chdir(working)}
}
async function upgraded(v,ctx,s){
 await saved.upgraded(v,ctx,s)
 const home=v.group.thread.id,u=s.prior
 try{
   await go(v,u.thread)
   const t=v.group.turns
   const quote=t.find(x=>x.id===u.cal)
   const recorded=ctx.rows('bp_attempts').find(x=>x.id===u.receipt)
   const original=await v.call('inspectReference',{...info(v),kind:'batch',revision:v.p.rev,variant:v.p.variant,
      turn:u.old,expected:t.find(x=>x.id===u.old).batchProof,field:'oldPosition',ref:'J2'})
   check(L,ctx.kind+' · 自动升级重开，0.8.26 资料与不分享范围可复核，未沿用发送许可',
     quote.lotProof===u.proof&&quote.reply.lotReview.stock.gap===821&&
     t.find(r=>r.id===u.route).reply.routes[0].definitions.some(x=>x.line===5)&&
     t.find(r=>r.id===u.old).batchBlob===u.blob&&JSON.stringify(original).includes('30.427')&&
     v.group.thread.ui.draft===u.draft&&v.group.thread.ui.refs[0].proof===u.citation.proof&&
     recorded.handoff.payload===u.payload&&recorded.handoff.excludedSources.includes(u.omit)&&
     !grants(ctx)&&!outbox(ctx))
   await refuse(L,ctx.kind+' · 0.8.26 交接确认不能重放',()=>submit(v,{...u.grant,requestId:randomUUID()}),denied)
 }finally{await go(v,home)}
}
async function restored(ctx,prep){
 await saved.restore(ctx,prep,(_,root,original,backup)=>{
   const prior=prep.earlier.prior
   const list=t=>records(root,null,null,t)
   const attempts=list('bp_attempts'),turns=list('bp_turns')
   const old=attempts.find(x=>x.id===prior.receipt)
   const x=ctx.revision
   const proof=attempts.find(a=>a.id===x.attempt)
   const source=name=>{
     const data=readFileSync(join(root,'objects',name))
     assert.equal(digest(data),name)
     return JSON.parse(data)
   }
   check(L,ctx.kind+' · 隔离恢复可复查上版 821 颗、排除项、两份装配原行和本次交接收据',
     jsonHash(original.key)===jsonHash(backup.key)&&old.handoff.payload===prior.payload&&
     old.handoff.excludedSources.includes(prior.omit)&&old.handoff.receipt&&proof.handoff.receipt&&
     jsonHash(proof.handoff.results)===jsonHash(x.keys)&&
     turns.find(t=>t.id===prior.cal).reply.lotReview.stock.gap===821&&
     source(prior.blob).documents.oldPosition[17].includes('30.427mm')&&
     source(x.from).documents.oldPosition[17].includes('30.427mm')&&
     source(x.to).report.diff.open.some(s=>s.key==='supplier')&&
     source(x.to).report.diff.cleared.some(s=>s.key==='mx')&&
     !grants({root})&&!outbox({root}))
 },{changedInputs:true})
}

await suite('0.8.26','0.8.25','continuation',{
 prime,
 before:async(v,ctx,prior)=>({...await saved.before(v,ctx),prior}),
 upgraded,
 run:async(ctx,prep)=>{
   await windowReceipts(ctx)
   await isolation(ctx)
   await protection(ctx)
   await unavailable(ctx)
   await individual(ctx)
   await supply(ctx)
   await revision(ctx)
   await exchange(ctx)
   await divided(ctx)
   await screen(ctx)
   await restored(ctx,prep)
 }
})
