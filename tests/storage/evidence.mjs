// Each transport is a local protocol peer. Successful assertions cover local
// isolation, delivery scope and provenance, never a provider account or hardware.
import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {randomUUID} from 'node:crypto'
import {logs,check,refuse} from '../updates/helpers.mjs'
import {work,read,save,fresh} from './scenarios.mjs'
import {suite,button,click,scope,select,list,cite} from './gates.mjs'
import {localPage,current} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {actors,ended,item,preview,wire,owner,say,short,packet,submit} from './handoff-host.mjs'
import {collaborate,part,division,askOne,draft,invite,groupOf,control,arrive,endPeer,awaitAll} from './collaboration-host.mjs'
import {jsonHash as hash} from '../../server/agents/facts.mjs'
import {threadStamp} from '../../server/threads.mjs'
import {inspectReference,currentMaterial} from '../../server/references.mjs'
import {parseParts} from '../../core/sources.mjs'
const [A,B,C,D,E,F,G]=Array.from({length:7},(_,i)=>'20-0'+(i+1))
const saved=retained('0.8.20-G2')
const proof=(name,data)=>(logs[name]??=[]).push(data)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const tally=(h,c)=>[h.runs.length,c.runs.length]
const lab=(ctx,fn,host=actors())=>collaborate(ctx,host,async x=>{
 x.h.service.sideEnabled=true
 return fn(x)
})
const room=(g,i=1)=>({group:g.group,key:g.jobs[i].key,origin:g.jobs[i].attempt})
const view=(v,g,i)=>work(v,'sideView',room(g,i))
const evidence=async(v,g)=>(await groupOf(v,g)).group.evidence
const target=(g,e)=>({group:g.group,digest:e.id,proof:e.proof})
const source=async(v,g,e,field,review=false)=>work(v,'evidenceRecord',{...target(g,e),field,review})
const review=(v,g,e)=>work(v,'reviewEvidence',{...target(g,e),fields:e.needs,confirm:true})
const permit=async(v,spec,share=false)=>{
 const {expires,digest,count}=await work(v,share?'previewShare':'previewSide',spec)
 return {...spec,expires,digest,...share?{}:{count},consent:true,requestId:randomUUID()}
}
const run=(v,spec)=>work(v,'confirmSide',spec)
const privateDraft=async(v,g,text,i=1)=>{
 const slot=room(g,i),prior=await view(v,g,i)
 const {version}=await work(v,'saveSide',{...slot,text,version:prior.version})
 return {...slot,text,version,receivers:[prior.provider],kind:'private'}
}
async function paired(h,v,number=43){
 h.auto=true
 await draft(v,'一起核对这处 '+number,number)
 const g=await invite(v)
 await awaitAll(h,g)
 return g
}

async function ui(ctx,sizes=[[1280,720],[1440,900],[390,844]]){
 await lab(ctx,async({origin,h,c,v,k})=>{
   for(const [width,height] of sizes){
     const g=await paired(h,v),ref=await evidence(v,g)
     const main='主线只保留这一段文字 '+width,aside='私聊中的中文草稿 '+width,label=ctx.kind+'-'+width
     const before=tally(h,c)
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿',{exact:true}),field=page.getByLabel('单独追问草稿')
       const record=page.locator('.bpGroup'),side=page.getByLabel('工程区',{exact:true}),reader=page.locator('.dScroll')
       const open=()=>record.locator('.bpPeople .bpWho').last().press('Enter')
       const place=async(input,start,end)=>input.evaluate((el,pos)=>{el.focus();el.setSelectionRange(...pos)},[start,end])
       const cursor=input=>input.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd])
       const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
         [...document.querySelectorAll('.bpGroup,.bpPrivate,.bpReview,.bpInline,.bpEvidence,.bpPeople,.bpFactQuestion,.bpPrivateInput')]
         .every(x=>x.scrollWidth<=x.clientWidth+1)&&document.querySelectorAll('.dEngineering:not([hidden])').length===1)
       const scroll=()=>reader.evaluate(el=>el.scrollTop)
       const focus=label=>page.waitForFunction(t=>document.activeElement?.getAttribute('aria-label')===t,label,{timeout:5000})
       const press=async el=>width===390?el.tap():el.press('Enter')
       try{
         await record.locator('.bpComparison').waitFor()
         await box.fill(main);await place(box,2,7)
         await record.locator('.bpPeople').scrollIntoViewIfNeeded()
         const initial=await scroll()
         await shot(label+'-facts')
         await open()
         await focus('单独追问草稿')
         await field.dispatchEvent('compositionstart',{data:'正式'})
         await field.fill('这个依据来自哪个版本？')
         await field.press('Control+Enter')
         await field.dispatchEvent('compositionend',{data:'正式'})
         check(G,k+width+' 中文候选不预览或发送，只有一个详情区',same(before,tally(h,c))&&
           await fit()&&!await side.locator('.bpReview').count())
         await field.fill('这条 PB6 来自哪个固件版本？')
         await side.getByText('附上固件行摘录').click()
         await press(button(side,'预览追问'))
         await side.locator('.bpReview').waitFor()
         await shot(label+'-preview')
         const shown=await side.locator('.bpReview').innerText()
         check(A,k+width+' 只预览所选固件、私聊原问和接收方',shown.includes('PB6')&&shown.includes('Claude Code')&&!shown.includes(main)&&await fit())
         await press(button(side,'只发给 Claude Code'))
         await side.locator('.bpSideReceipt[data-phase="returned"]').waitFor({timeout:12000})
         await field.fill(aside);await place(field,2,6)
         await shot(label+'-private')
         for(const i of [0,1]){
           await press(side.locator('.bpSources button').nth(i))
           await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor({timeout:5500})
           await shot(label+'-source-'+i)
           check(G,k+width+' 一击打开原件 '+i+'，一处详情同时核对第 43 脚和第 5 行',await fit()&&
             await side.locator('.ixLine[data-line="5"]').isVisible()&&await side.locator('[data-proof="'+ref.proof+'"]').isVisible()&&
             !await field.count())
           if(i===0)await page.keyboard.press('Escape')
           else await press(button(side,'返回上一条依据'))
           await focus('单独追问草稿')
           check(G,k+width+' 返回私聊 '+i+' 保持文字与选区',same(await cursor(field),[true,2,6])&&await field.inputValue()===aside)
         }
         await page.context().setOffline(true)
         await field.fill(aside+' 断线')
         await press(button(side,'返回主对话'))
         await side.getByRole('alert').waitFor({timeout:4000})
         assert.equal(await field.inputValue(),aside+' 断线')
         await page.context().setOffline(false)
         await press(button(side,'返回主对话'))
         await focus('对话草稿')
         const restored=await scroll(),selection=await cursor(box)
         const d=await view(v,g)
         check(G,k+width+' 断线不丢两份草稿，回原滚动与主线选区，全文不带回',Math.abs(initial-restored)<3&&
           same(selection,[true,2,7])&&await box.inputValue()===main&&d.draft===aside+' 断线'&&
           !((await reader.innerText()).includes(aside))&&same([before[0],before[1]+1],tally(h,c)))
         await shot(label+'-back')
         await page.reload()
         await record.locator('.bpPeople').waitFor()
         await open();await focus('单独追问草稿')
         assert.equal(await field.inputValue(),aside+' 断线')
         const cap=h.service.capabilities.bind(h.service)
         h.service.capabilities=provider=>provider==='claude'?{...cap(provider),readOnly:true,start:false}:cap(provider)
         try{
           await click(side,'返回主对话')
           await focus('对话草稿')
           await open()
           await side.locator('.bpPrivateRows .dFine').waitFor({timeout:5000})
           check(G,k+width+' 重开保留记录，切为只读时不显示无效输入框',await fit()&&!await field.count()&&
             !!await side.locator('.bpSideReceipt').count())
           await shot(label+'-readonly')
         }finally{h.service.capabilities=cap}
         proof('focus',{label,initial,restored,selection,child:[2,6]})
         proof('recording',{label,video:(await page.video().path()).split(/[\\/]/).at(-1)})
       }catch(e){await shot(label+'-fault');throw e}
     },{viewport:{width,height},touch:width===390,record:true})
   }
 })
}


async function isolation(ctx){
 await lab(ctx,async({h,c,k,v})=>{
   const g=await paired(h,v)
   const own=await owner(v),keep='只带这一句'+randomUUID()+'。'
   const secrets=[randomUUID(),randomUUID(),randomUUID()]
   const clean=data=>secrets.every(t=>!JSON.stringify(data).includes(t))
   const draftText='主线单独留着'+randomUUID()
   await save(v,draftText)
   const privateText='核实 PB6 的依据 '+secrets[0]
   const d=await privateDraft(v,g,privateText)
   const peerDraft=await privateDraft(v,g,'另一个草稿 '+secrets[2],0)
   await refuse(A,k+'另一个窗口不能覆盖新草稿',()=>work(v,'saveSide',{...room(g),version:0,text:'覆盖'}),/STALE/)
   await refuse(A,k+'不能把私聊暗换为另一位',()=>permit(v,{...d,receivers:['codex']}),/SCOPE/)
   c.mode='hold'
   const q=await permit(v,{...d,attach:true})
   await refuse(A,k+'预览后增减附件拒绝发送',()=>run(v,{...q,attach:false}),/STALE/)
   const outcome=await run(v,q),r=outcome.jobs[0]
   const peer=await arrive(h,c,r)
   endPeer(r,peer,'只在私聊保留'+secrets[1]+'。'+keep)
   const j=await ended(h,r,'returned'),wire1=JSON.stringify(wire(peer.peer))
   assert((await run(v,q)).replay)
   await refuse(A,k+'同一预览另起请求不重派',()=>run(v,{...q,requestId:randomUUID()}),/STALE|SCOPE/)
   check(A,k+'全新隔离会话只发原问和固件单行，主草稿及板端未出站',!j.dialog.previous&&!j.parentTurn&&j.dialog.target.purpose==='private'&&
     wire1.includes(privateText)&&wire1.includes('PB6')&&!wire1.includes('PB7')&&!wire1.includes(draftText)&&
     (await read(v)).thread.ui.draft===draftText&&(await view(v,g,0)).draft===peerDraft.text&&
     !JSON.stringify(await view(v,g,0)).includes(secrets[0]))
   for(const [op,args] of [['history',{attempt:j.id}],['list',{anchor:j.request}],['report',{request:j.request}],
      ['dialogRecord',{...scope({...j,item:j.requirement,attempt:j.id}),request:j.request,index:0,proof:j.sources[0].ref.proof}],
      ['dialogReceipt',{command:q.requestId}],['exportWorkflow',{request:j.request,confirm:true}]]){
     await refuse(A,k+'非私聊入口 '+op+' 不能按编号提取私聊',()=>work(v,op,args),/SCOPE|AUTH/)
   }
   const secretDraft=await privateDraft(v,g,'下一条草稿 '+secrets[1])
   const exports=async()=>{
     const files={}
     for(const type of ['handoff','procurement','draft'])files[type]=await v.call('download',{type})
     return files
   }
   const before=await exports(),inbox=()=>work(v,'inbox',{filter:'all'})
   const inspect=async()=>[await list(v),await inbox(),await read(v),await preview(v),await work(v,'inbox',{search:secrets[0]})]
   const raw=await inspect()
   check(A,k+'分享前，主线、事件、收件箱、交接预览、三个实际导出均无暗号及保留句',clean([raw,before])&&
      !JSON.stringify(raw).includes(keep)&&!JSON.stringify(before).includes(keep)&&raw[4].list.length===0)
   const seen=await view(v,g),sentence=seen.records[0].options.find(x=>x.text===keep)
   const choice={...room(g),runId:j.id,sentence:sentence.id}
   const selection=await permit(v,choice,true)
   await refuse(A,k+'篡改一句或换回合均拒绝',()=>work(v,'shareSentence',{...selection,sentence:seen.records[0].options[0].id}),/STALE/)
   const count=tally(h,c)
   const share=await work(v,'shareSentence',selection)
   const main=(await list(v)).list[0],after=await inspect()
   const pick=after[3].options.find(t=>t.value===keep)
   const files=await exports()
   check(A,k+'只带回选中原文，负责人不变。这步外发零次，交接默认不勾选',main.id===share.request&&
     main.shared.text===keep&&same(count,tally(h,c))&&same(own,await owner(v))&&clean([after,files])&&
     !!pick&&!after[3].selected.includes(pick.key)&&(await view(v,g)).draft===secretDraft.text)
   await say(h,v,'下一轮不能自动读另一位的私聊')
   const ordinary=JSON.stringify(wire(h.runs.at(-1)))
   check(A,k+'普通下一轮没有附加私聊或带回的原句',clean(ordinary)&&!ordinary.includes(keep))
   const rebroadcast={kind:'forward',line:main.id,text:'请复述这句',receivers:['codex']}
   const forwarded=await permit(v,rebroadcast)
   await refuse(A,k+'再发给别人仍须独立确认',()=>run(v,{...forwarded,receivers:['claude']}),/STALE/)
   const out=await run(v,forwarded)
   const sent=await ended(h,out.jobs[0],'returned'),wire2=wire(h.runs.at(-1))
   check(A,k+'另行确认的请求只有原句和新问题，不带原行与未选文字',!sent.sources&&clean(wire2)&&wire2.length===2&&
       JSON.stringify(wire2).includes(keep)&&!JSON.stringify(wire2).includes('PB6')&&!sent.dialog.previous)
   c.mode='normal'
   const delayed=await permit(v,secretDraft)
   await save(v,'请接手本轮')
   const chosen=await preview(v,'claude',{selected:[pick.key]})
   const transfer=await submit(v,await packet(v,chosen))
   const received=await ended(h,transfer,'returned')
   const req=wire(c.runs.at(-1))
   check(F,k+'交接只含主动勾选的有效原句，旧组冻结，仍能回到原私聊和草稿',clean(req)&&
     JSON.stringify(req).includes(keep)&&!!received.handoff.receipt&&
     (await evidence(v,g)).state==='frozen'&&(await view(v,g)).draft===secretDraft.text)
   await refuse(F,k+'换负责人后不能复用先前的追问预览',()=>run(v,delayed),/STALE|SCOPE/)
   const pending=await permit(v,rebroadcast)
   await work(v,'withdrawShare',{line:main.id,confirm:true})
   await refuse(A,k+'撤回后，旧转发预览失效',()=>run(v,pending),/STALE/)
   const afterWithdraw=await preview(v,'codex')
   const trail=(await list(v)).list
   const entry=trail.find(x=>x.shared),receipt=trail.find(x=>x.id===transfer.request)
   check(A,k+'撤回后不再列入新交接，已授权的旧回执和私聊保留供追溯',!JSON.stringify(afterWithdraw).includes(keep)&&
      entry.shared.withdrawn&&!JSON.stringify(entry).includes(keep)&&JSON.stringify(receipt).includes(keep)&&
      !JSON.stringify(trail.filter(x=>x.id!==transfer.request)).includes(keep)&&clean(trail)&&(await view(v,g)).records[0].answer.includes(keep))
   await save(v,'请继续本机核对')
   const resend=await preview(v,'codex')
   const afterRun=await submit(v,await packet(v,resend))
   await ended(h,afterRun,'returned')
   check(A,k+'撤回后实查回程协议输入，原句未重发',!JSON.stringify(wire(h.runs.at(-1))).includes(keep)&&clean(wire(h.runs.at(-1))))
   const cipher=h.identity
   h.login(randomUUID())
   await refuse(A,k+'切换账号后不能读到原账号的草稿',()=>view(v,g,0),/SCOPE/)
   h.login(cipher)
   proof('separation',{kind:ctx.kind,only:short(keep),exports:Object.entries(files).map(([file,data])=>({file,hash:hash(data)})),
     slot:short(j.dialog.target.lane),privateWire:hash(wire1),shareSent:0,forwardWire:hash(wire2),handoffWire:hash(req),
     untouched:own.epoch,next:(await owner(v)).epoch,hidden:secrets.map(short)})
 })
}


// The test uses real local objects and the normal parser. Substitute a changing
// teaching snapshot at read time; never import another project or edit the seed.
async function withCopy(h,v,fn){
 const p=h.db.read(v.p.id),read=h.db.read,seq=v.p.seq
 const change=mock.method(h.db,'read',function(id){return id===p.id?structuredClone(p):read.call(this,id)})
 const bump=rev=>{
   v.p.seq=++p.seq
   if(rev){
     p.rev=p.index.rev=rev
     for(const x of Object.values(p.files))x.rev=rev
   }
 }
 const bytes=(key,data)=>{
   const b=Buffer.from(data)
   Object.assign(p.files[key],{hash:h.db.put(b),size:b.length})
 }
 try{return await fn(p,bump,bytes)}finally{v.p.seq=seq;change.mock.restore()}
}
async function revisions(ctx){
 await lab(ctx,async({h,c,v,k,origin})=>{
   const g=await paired(h,v)
   const before=await evidence(v,g),baseline=tally(h,c)
   const id=before.comparison
   const j=item(h,g.jobs[0]),file=j.sources[0].ref
   const base=await source(v,g,before,'net'),fw=await source(v,g,before,'line')
   check(B,k+'同版板端 PB7、固件 PB6，各自一击回到 U1.43、board.h 第 5 行',
     before.state==='conflict'&&id.pad==='U1.43'&&id.board==='PB7'&&id.firmware==='PB6'&&
     base.ref.pad.id===file.pad.id&&fw.ref.line===5&&fw.ref.lineHash===hash(fw.value.code.find(x=>x.line===5))&&
     file.proof===fw.ref.proof&&file.proof===base.ref.proof)
   const delayed=await permit(v,await privateDraft(v,g,'之前授权的追问'))
   const inspection=async (name,pattern,readOnly=false)=>{
     await localPage(origin,async(page,shot)=>{
       const record=page.locator('.bpGroup')
       try{
         await record.getByText(pattern).first().waitFor({timeout:6500})
         await shot(ctx.kind+'-'+name)
         const links=record.locator('.bpEvidence .bpSources .ixLink')
         assert.equal(await links.count(),2)
         for(const i of [0,1]){
           await links.nth(i).click()
           const side=page.getByLabel('工程区',{exact:true})
           await side.locator('.bpPadMark[data-pin="43"]:not([hidden])').waitFor({timeout:5500})
           assert(await side.locator('.ixLine').isVisible())
           if(readOnly)assert(!(await side.getByText(/带回草稿|用这个提问/).count())&&(await side.innerText()).includes('当前目标未知'))
           await shot(ctx.kind+'-'+name+'-view-'+i)
           await click(side,'关闭并返回原句')
         }
       }catch(e){await shot(ctx.kind+'-'+name+'-fault');throw e}
     })
   }
   await withCopy(h,v,async(p,bump)=>{
     p.fw.target=null;bump()
     const current=await evidence(v,g)
     check(B,k+'当前构建目标未知，停用比较。只回看摘要仍吻合的历史原件',current.state==='unavailable'&&
       !current.comparison&&current.archive&&current.oldFirmware===file.firmware.slice(0,12)&&
       !(await groupOf(v,g)).group.summary&&(await source(v,g,current,'line')).value.archive)
     await inspection('unavailable',/暂不可比 · 固件/,true)
   })
   const get=h.db.get
   const missing=mock.method(h.db,'get',function(key){if(key===file.firmware)throw Error('MISSING_INPUT');return get.call(this,key)})
   try{
     const e=await evidence(v,g)
     check(C,k+'原件缺失时不生成推测位置，旧结论仅作历史',!e.comparison&&!e.archive&&e.state==='unavailable'&&
       !e.proof&&!(await groupOf(v,g)).group.summary)
     await refuse(C,k+'原件丢失后，旧链接不能继续定位',()=>source(v,g,before,'line'),/STALE/)
   }finally{missing.mock.restore()}
   await refuse(C,k+'引用摘要伪造，原件入口拒绝',()=>source(v,g,{...before,proof:randomUUID()},'net'),/STALE/)
   await withCopy(h,v,async(p,bump,bytes)=>{
     p.fw.text=p.fw.text.replace('BP_SCL_PIN PB7','BP_SCL_PIN PB6').replace('BP_SDA_PIN PB6','BP_SDA_PIN PB7')
     bytes('fw',p.fw.text);bump('B1')
     const moved=await evidence(v,g),board=await source(v,g,moved,'net')
     const changed=await source(v,g,moved,'line',true)
     check(D,k+'固件独改，新版重读同一焊盘与网络，重绑不重发，只请求复核固件',
       moved.state==='review'&&same(moved.needs,['line'])&&same(moved.rebound,['net'])&&moved.old.state==='conflict'&&
       moved.proof!==before.proof&&moved.oldVersion===before.oldVersion&&moved.currentVersion==='B1'&&
       board.ref.pad.id===file.pad.id&&board.ref.fileHash===file.fileHash&&board.ref.net===file.net&&board.ref.revision==='B1'&&
       changed.ref.firmware!==file.firmware&&changed.ref.lineHash!==file.lineHash&&same(baseline,tally(h,c)))
     await refuse(D,k+'旧版私聊许可不得继续发送',()=>run(v,delayed),/STALE|SCOPE/)
     await refuse(D,k+'旧版原件链接不能当作新版',()=>source(v,g,before,'net'),/STALE/)
     await refuse(D,k+'重查范围不可扩大',()=>work(v,'reviewEvidence',{...target(g,moved),fields:['net','line'],confirm:true}),/STALE/)
     await review(v,g,moved)
     const match=await evidence(v,g)
     check(B,k+'只确认本项 PB7 与 PB7 一致，没有样机或整板通过状态',match.state==='match'&&match.reviewed&&
       match.comparison.board==='PB7'&&match.comparison.firmware==='PB7'&&!match.question&&
       !match.needs.length&&!(await groupOf(v,g)).complete&&!await groupOf(v,g).then(t=>t.group.summary))
     await inspection('match',/本项两份资料一致/)
     const netlist=JSON.parse(h.db.get(p.files.sch.hash).toString('utf8').replace(/^\uFEFF/,''))
     bytes('sch',JSON.stringify(netlist,null,3)+'\n')
     p.index.enet=p.observation.enet=p.files.sch.hash
     bump('B2')
     const boardOnly=await evidence(v,g)
     const line=await source(v,g,boardOnly,'line')
     check(D,k+'再次更换板端网表来源，只重查板端，沿用已验证的 B1 固件内容',
       same(boardOnly.needs,['net'])&&same(boardOnly.rebound,['line'])&&line.ref.revision==='B2'&&
       line.ref.firmware===changed.ref.firmware&&line.ref.netlistHash!==file.netlistHash&&line.ref.proof!==moved.proof)
     await review(v,g,boardOnly)
     const p2=await evidence(v,g)
     assert(p2.reviewed&&p2.state==='match')
     p.fw.text='// moved\n'+p.fw.text
     bytes('fw',p.fw.text);bump('B3')
     const shifted=await evidence(v,g),actual=await source(v,g,shifted,'line',true)
     check(D,k+'同名固件原行移动到第 6 行，按映射重新定位',same(shifted.needs,['line'])&&
       actual.ref.line===6&&actual.ref.file===file.file&&actual.ref.lineHash!==line.ref.lineHash)
     p.g.doc=randomUUID();bump('B4')
     const lost=await evidence(v,g)
     check(D,k+'同名图纸换文档身份，缺乏对应关系，不拼接资料',!lost.comparison&&lost.state==='unavailable'&&!lost.archive)
     await refuse(D,k+'文档换版后旧复核令牌无效',()=>review(v,g,shifted),/STALE/)
     proof('rebinding',{db:ctx.kind,old:{board:file.fileHash,firmware:file.firmware,pad:file.pad.id,line:file.line,proof:file.proof},
       updates:[moved,match,boardOnly,p2,shifted,lost].map(e=>({version:e.currentVersion,state:e.state,old:e.oldVersion,
         proof:e.proof,needs:e.needs,rebound:e.rebound,fw:e.firmware})),sent:tally(h,c).map((n,i)=>n-baseline[i])})
   })
   const away=v.state.projects.find(x=>x.name==='便携记录仪')
   await v.act('switch',away.id,away.seq,{})
   const other=await current(origin)
   await fresh(other,'核对')
   await refuse(C,k+'另一工程不能使用同名 U1.43 的来源',()=>source(other,g,before,'net'),/SCOPE|STALE/)
   await refuse(C,k+'另一工程不能打开私聊',()=>view(other,g),/SCOPE|STALE/)
   await other.act('switch',v.p.id,v.p.seq,{})
   await select(v,g.thread)
   check(D,k+'重查与失败路径没有外发，切回原版本继续核对原附件',same(baseline,tally(h,c))&&
      (await evidence(v,g)).proof===before.proof)
 })
}


async function prices(ctx){
 await lab(ctx,async({h,c,v,k})=>withCopy(h,v,async(p,bump,bytes)=>{
   const start=Date.now()-3600000,until=Date.now()+120000
   const utc=n=>new Date(n).toISOString().slice(0,19)+'Z'
   const update=(from,end)=>{
     const csv='ref,part,package,nominal,qty,fitted,stock,unit_fen,source,status,quoted_at,expires_at\n'+
       'C8,TEMP1,0402,1uF,1,yes,200,4,教学快照,catalog,'+utc(from)+','+utc(end)+'\n'
     bytes('parts',csv)
     p.parts=parseParts(csv)
   }
   p.lot=360
   update(start,until)
   await fresh(v,'报价对照')
   const thread=v.group.thread.id,stamp=threadStamp(p)
   const {row,hash:file}=currentMaterial(h.db,p,thread,stamp,'C8')
   const value=inspectReference(h.db,p,p.seq,{kind:'price',thread,stamp,project:p.id,board:p.board,revision:p.rev,
      variant:p.variant,doc:p.g.doc,key:'C8',part:row.part,record:row.line,hash:file,lookup:true,pick:true})
   assert(value.citation)
   h.auto=true
   await save(v,'只查这一条的库存','C8',[value.citation])
   const g=await invite(v,askOne('codex','stock'))
   const [j]=await awaitAll(h,g)
   const e=await evidence(v,g)
   const old=await source(v,g,e,'stock')
   assert.equal(old.value.stock,200)
   const before=tally(h,c)
   const delayed=await permit(v,await privateDraft(v,g,'旧报价追问',0))
   update(start+60000,until);bump()
   const newer=await evidence(v,g)
   const changed=await source(v,g,newer,'stock',true)
   check(D,k+'C8 同单位同数量同库存，更换报价时间仍需复核库存',e.unit==='块板'&&
     newer.proof!==e.proof&&same(newer.needs,['stock'])&&changed.value.lot===value.lot&&old.value.qty===changed.value.qty&&
     old.ref.lineHash!==changed.ref.lineHash&&j.partProof.source.deadline===Date.parse(utc(until)))
   await refuse(D,k+'旧报价附带的追问预览已失效',()=>run(v,delayed),/SCOPE|STALE/)
   await review(v,g,newer)
   update(start+60000,until+8000);bump()
   const revised=await evidence(v,g)
   check(D,k+'更换报价有效期单独复核，旧有效期不能沿用',revised.deadline===Date.parse(utc(until+8000))&&same(revised.needs,['stock']))
   await review(v,g,revised)
   const valid=await evidence(v,g)
   const clock=mock.method(Date,'now',()=>until+9000)
   try{
     const expired=await evidence(v,g)
     check(D,k+'超过有效期，原报价不再作为可用依据',expired.state==='unavailable'&&
       expired.reason.includes('过期')&&!expired.proof&&same(before,tally(h,c)))
     await refuse(D,k+'过期原行不能通过旧指针继续打开',()=>source(v,g,valid,'stock'),/STALE/)
     proof('quoteProof',{db:ctx.kind,usage:j.partProof.source.usage,stock:j.partProof.source.stock,
       changed:changed.ref.lineHash,before:e.deadline,after:valid.deadline,expired:expired.reason,lot:value.lot,unit:e.unit,sent:0})
   }finally{clock.mock.restore()}
 }))
}


async function dispute(ctx){
 await lab(ctx,async({origin,h,c,v,k})=>{
   c.mode='hold'
   const ref=await draft(v,'只核对这一项')
   const spec=division([part('codex','net','board'),part('claude','net','second'),part('claude','line','fw')])
   const g=await invite(v,spec)
   const report=(field,value,sourceId='source-1')=>JSON.stringify({observation:{field,sourceId,value},question:'firmwareVersion'})
   const responses=[report('net','PB7'),report('net','PB6'),report('line','PB4','outside')]
   for(const [i,r] of g.jobs.entries()){
     endPeer(r,await arrive(h,c,r),responses[i])
     await ended(h,r,'returned')
   }
   const conflict=await evidence(v,g)
   const reread=await source(v,g,conflict,'net')
   check(C,k+'同一焊盘两个不同判断只采原件 PB7。伪造来源不参与取值',conflict.state==='conflict'&&
     conflict.comparison.board==='PB7'&&conflict.comparison.firmware==='PB6'&&reread.value.boardPin==='PB7'&&
     conflict.claims.length===2&&conflict.claims.some(m=>m.status==='differs'&&m.reported==='PB6'&&m.actual==='PB7')&&
     conflict.claims.some(m=>m.status==='unbound'&&!m.reported)&&conflict.fields.length===2)
   const old=conflict.question
   const a=item(h,g.jobs[0]),get=h.db.data.requests.branches
   const fake=mock.method(h.db.data.requests,'branches',function(...args){
     return get(...args).map(row=>{
       const t=JSON.parse(row.body)
       if(t.id===a.id){t.sources[0].ref.pad.id='other';return {...row,body:JSON.stringify(t)}}
       return row
     })
   })
   try{
     const invalid=await groupOf(v,g)
     check(C,k+'篡改已存焊盘标识不能借旧摘要生成当前结论',!invalid.group.summary&&invalid.group.evidence.state==='unavailable')
     await refuse(C,k+'拒绝伪造焊盘的旧依据入口',()=>source(v,g,conflict,'net'),/STALE/)
   }finally{fake.mock.restore()}
   h.auto=true;c.mode='normal'
   await save(v,'同一对象再次核对','U1',[ref])
   const repeat=await invite(v)
   await awaitAll(h,repeat)
   const pin42=await cite(v,ref.message.turn,42)
   await save(v,'同名器件另一脚','U1',[pin42])
   const other=await invite(v)
   await awaitAll(h,other)
   const groups=(await list(v)).list.filter(x=>x.group)
   const questions=groups.flatMap(x=>x.group.evidence.question||[])
   const original=groups.find(x=>x.group.evidence.question?.id===old.id)
   const diff=(await evidence(v,other)).question
   check(E,k+'同版同范围 43 脚整条主线问一次，42 脚保持独立',
      groups.length===3&&questions.length===2&&new Set(questions.map(x=>x.id)).size===2&&old.id!==diff.id&&
      original.group.evidence.comparison.pad==='U1.43'&&old.providers.length===2)
   const secret='实装版本-'+randomUUID()
   const choice={kind:'answer',text:secret,receivers:['codex'],group:original.id,question:old.id}
   const proof1=await permit(v,choice),count=tally(h,c)
   await refuse(E,k+'跨引脚问题键不复用',()=>permit(v,{...choice,group:other.group}),/STALE/)
   await refuse(E,k+'临时多勾选未授权人员被拒绝',()=>run(v,{...proof1,receivers:['codex','claude']}),/STALE|SCOPE/)
   const answer=await run(v,proof1)
   await ended(h,answer.jobs[0],'returned')
   assert((await run(v,proof1)).replay)
   const updated=(await list(v)).list.find(r=>r.id===original.id).group.evidence.question
   check(E,k+'只有同意的 Codex 收到一次，Claude 仍待确认。另一脚未收到',same(tally(h,c),[count[0]+1,count[1]])&&
      JSON.stringify(wire(h.runs.at(-1))).includes(secret)&&!c.runs.some(x=>JSON.stringify(wire(x)).includes(secret))&&
      same(updated.delivered,['codex'])&&same(updated.pending,['claude'])&&!JSON.stringify(await evidence(v,other)).includes(secret))
   await refuse(E,k+'换另一组相同事实也不重复派发',()=>permit(v,{...choice,group:g.group}),/CALL_UNKNOWN|STALE/)
   await localPage(origin,async(page,shot)=>{
     await page.locator('.bpFactQuestion').last().waitFor()
     const message=page.locator('.bpGroup[data-request="'+g.group+'"]')
     await message.scrollIntoViewIfNeeded()
     check(E,k+'浏览器中三组只留两条事实问题，显示谁已收到',await page.locator('.bpFactQuestion').count()===2&&
        (await page.locator('.dScroll').innerText()).includes('已送达 Codex')&&
        (await message.innerText()).includes('以本机核对值为准')&&(await message.innerText()).includes('不采信'))
     await shot(ctx.kind+'-dispute')
   })
   proof('disputes',{db:ctx.kind,group:g.group,verified:reread.ref.proof,reported:conflict.claims,keys:questions.map(x=>x.id),
      dispatched:updated.delivered,waiting:updated.pending,turns:tally(h,c).map((x,i)=>x-count[i])})
 })
}


async function swap(ctx){
 await lab(ctx,async({h,c,v,k})=>{
   for(const scenario of ['unknown','late','safe']){
     h.auto=false;c.mode='hold'
     await draft(v)
     const g=await invite(v)
     const [a,b]=g.jobs
     const [one,two]=await Promise.all(g.jobs.map(j=>arrive(h,c,j)))
     const prior=item(h,a)
     const original=await owner(v)
     const hold=await preview(v)
     check(F,k+scenario+' · 两项运行中，明确提示等候，暂不生成交接许可',
        hold.group===g.group&&hold.wait&&hold.blocked&&!hold.digest&&original.provider==='codex')
     const first=await groupOf(v,g)
     const attempts=first.items.map(x=>[x.key,x.attempt,x.phase,x.epoch])
     const secret=randomUUID()
     if(scenario==='unknown'){
       const caps=h.service.capabilities.bind(h.service)
       h.service.capabilities=provider=>provider==='codex'?{...caps(provider),interrupt:false}:caps(provider)
       try{
         await refuse(F,k+'无法确认中断时不提供假停止',()=>control(v,g,a,'interrupt'),/SCOPE/)
         await control(v,g,a,'withdraw')
       }finally{h.service.capabilities=caps}
       endPeer(b,two,'另一项正常结束')
       await ended(h,b,'returned')
       const locked=await preview(v)
       check(F,k+'一项终态未明，等候提示改为核对原记录。另一项单独留存',
          item(h,a).state==='unknown'&&!locked.digest&&!locked.wait&&locked.blocked.includes('未知')&&
          !(await groupOf(v,g)).group.summary)
       h.service.finish(prior,'returned',secret)
       assert.equal(item(h,a).state,'unknown')
       one.peer.turn.status='interrupted'
       await control(v,g,a,'reconcile')
       await ended(h,a,'interrupted')
     }else if(scenario==='late'){
       await control(v,g,a,'withdraw')
       endPeer(b,two)
       await ended(h,b,'returned')
       assert((await preview(v)).blocked)
       one.peer.finish(secret)
       const stale=await ended(h,a)
       check(F,k+'迟到成功只记历史，不得参与汇总或重置负责人',!stale.accept&&!stale.answer&&
          stale.state!=='returned'&&!(await groupOf(v,g)).group.summary)
     }else{
       endPeer(b,two,'仅这次分工知道 '+secret)
       await ended(h,b,'returned')
       assert((await preview(v)).blocked)
       endPeer(a,one,'板端已查')
       await ended(h,a,'returned')
       assert.equal((await groupOf(v,g)).group.summary.state,'conflict')
     }
     await save(v,'这次交接只允许我的问题')
     c.mode='normal';h.auto=true
     const before=tally(h,c),proposal=await preview(v)
     const closed=await groupOf(v,g)
     check(F,k+scenario+' · 终态全部确认后才有预览，未分享的意见与原件不在交接内容',
       !!proposal.digest&&!JSON.stringify(proposal).includes(secret)&&
       proposal.options.length===(scenario==='safe'?1:0)&&
       proposal.options.every(y=>y.report?.group===g.group&&y.kind==='协作核对结果')&&
       !proposal.selected.length&&!proposal.delivered.length&&!proposal.known.length&&
       same(tally(h,c),before)&&(await owner(v)).epoch===original.epoch)
     if(scenario==='safe'){
       const stale=await packet(v,proposal)
       const extra=await invite(v,{kind:'explain',group:g.group})
       await awaitAll(h,extra)
       await refuse(F,k+'中间发生过额外解释，旧预览即使同一主草稿也失效',()=>submit(v,stale),/STALE/)
     }
     const approved=await preview(v)
     const m=await submit(v,await packet(v,approved))
     await ended(h,m,'returned')
     h.service.finish({...prior,epoch:prior.epoch+1},'returned',secret)
     h.service.finish(prior,'returned',secret)
     const last=await groupOf(v,g)
     const req=wire(c.runs.at(-1)),after=await owner(v)
     check(F,k+scenario+' · 明确确认后只交接一次。旧代次不能复活、重算或夹带私有原文',
       req.length===1&&req[0].text==='这次交接只允许我的问题'&&!JSON.stringify(req).includes(secret)&&
       after.epoch===original.epoch+1&&after.provider==='claude'&&!last.group.summary&&!last.group.canExplain&&
       (scenario!=='safe'||closed.group.summary.key===last.group.frozen?.key))
     proof('swaps',{db:ctx.kind,scenario,attempts,closed:closed.items.map(x=>[x.key,x.epoch,x.phase]),
       active:!!last.group.summary,frozen:last.group.frozen?.key||null,confirmed:short(m.attempt),
       epoch:[original.epoch,after.epoch],handoff:hash(req),blocked:hold.blocked})
   }
 })
}

await suite('0.8.19','0.8.18','evidence',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
  await isolation(ctx)
  await revisions(ctx)
  await prices(ctx)
  await dispute(ctx)
  await swap(ctx)
  await ui(ctx)
  await saved.restore(ctx,prep,async(a,b,before,after)=>{
    check('0.8.20-G2',ctx.kind+' · 私聊记录、带回原句、引用、复核和草稿的备份还原校验一致',
       before.key.settings===after.key.settings&&before.key.requests===after.key.requests&&
       before.sessionKeys.length>30&&before.sessionKeys.every(t=>after.sessionKeys.includes(t)))
  })
}})
