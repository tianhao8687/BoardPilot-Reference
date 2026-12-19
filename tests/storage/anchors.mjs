// A real teaching archive, no editor or model. The only view operations are
// against the fixed adapter below. No editor SDK, network or paid credentials.
import assert from 'node:assert/strict'
import {mock} from 'node:test'
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as same} from 'node:util'
import {check,refuse,logs} from '../updates/helpers.mjs'
import {read,work,save,fresh,ask} from './scenarios.mjs'
import {suite,job,raw,send,scope,grants,button,click} from './gates.mjs'
import {serve,localHost,waitFor} from './dialog-host.mjs'
import {enableTools} from './tool-host.mjs'
import {localPage} from './workbench.mjs'
import {retained} from './inheritance.mjs'
import {projectDocuments} from '../../server/drawing.mjs'
import {CurrentSelection} from '../../server/native/current-selection.mjs'
import {anchorSource,projection} from '../../server/anchors.mjs'

const saved=retained('0.8.23-G2')
const A='23-01',B='23-02',C='23-03',D='23-04',E='23-05',F='23-06'
const denied=/SCOPE_DENIED|STALE_BASE|MISSING_INPUT/
const data=v=>({project:v.p.id,board:v.p.board,doc:v.p.g.doc,thread:v.group.thread.id,
   source:v.group.source,stamp:v.group.stamp})
const request=(v,ref)=>({...data(v),op:'snapshot',ref,object:v.p.g.parts.find(t=>t.ref===ref).id})
const select=async(v,ref)=>(await v.call('selectedObject',request(v,ref))).ref
const look=(v,r,edge='object',token=null)=>v.call('inspectReference',{...data(v),revision:v.p.rev,
    variant:v.p.variant,kind:'anchor',citation:r,expected:r.proof,edge,token})
const exercise=(ctx,fn)=>{
 const h=localHost()
 return serve(ctx,h,(url,v)=>fn(h,v,ctx.kind+' · ',url))
}
async function basics(ctx){
 await exercise(ctx,async(h,v,k)=>{
   const db=h.db,p=db.read(v.p.id)
   const doc=projectDocuments(db,p)
   await fresh(v,'来自板的选择')
   const a=request(v,'C8')
   const boards=Object.values(doc.profile.pcbs)
   assert.equal(boards.length,4)
   const ids=new Set()
   for(const x of boards){
     assert(/^[A-Za-z0-9_]+$/.test(x.title))
     const lines=readFileSync('fixtures/refactor/qwiic/project/pcb/'+x.title+'.epcb2','utf8').split(/\r?\n/)
     const matches=lines.filter(s=>s.includes('"key":"Designator","value":"C8"'))
     assert.equal(matches.length,1)
     const object=JSON.parse(matches[0].split('||')[1].replace(/\|\s*$/,'')).parentId
     assert(lines.some(s=>s.includes('"type":"COMPONENT"')&&s.includes('"id":"'+object+'"')))
     ids.add(object)
     ;(logs.fourBoards??=[]).push({kind:ctx.kind,board:x.board,doc:x.uuid,title:x.title,object,line:lines.indexOf(matches[0])+1})
     const d={...a,object,board:x.board,doc:x.uuid}
     if(x.board===a.board)assert.equal((await v.call('selectedObject',d)).ref.objectId,object)
     else{
       await refuse(A,k+'拒绝其他板 '+x.title+' 上的同名 C8',()=>v.call('selectedObject',d),denied)
       await refuse(A,k+'不能把 '+x.title+' 的 C8 图元借给当前板',()=>v.call('selectedObject',{...a,object}),denied)
     }
   }
   check(A,k+'从四份 PCB 原件独立查得四个不同的 C8 图元',ids.size===4&&ids.has(a.object))
   const r=await select(v,'C8')
   const j=await select(v,'J2')
   const [pcb,sch,quote]=await Promise.all(['object','sheet','material'].map(t=>look(v,r,t)))
   check(A,k+'板、文档、器件、会话、采集时间和同版三个原行明示',
     r.thread===a.thread&&r.source===doc.meta.key&&r.docId==='pcb:'+a.doc&&r.projectId===p.id&&
     r.objectId===a.object&&r.variant===p.variant&&r.revision===p.rev&&Number.isFinite(Date.parse(r.captured))&&
     pcb.line===2292&&pcb.original.includes(r.objectId)&&pcb.hash===p.files.geometry.hash&&
     sch.line===1387&&sch.original.includes(doc.meta.mapping.find(x=>x.ref==='C8').object)&&
     quote.line===2&&quote.original.includes('CL05A105KA5NQNC')&&quote.hash===p.files.parts.hash)
   const base=await look(v,j)
   const pin=base.links.find(x=>x.pin==='3')
   const net=await look(v,j,'net',pin.line)
   const end=net.ends.find(t=>t.ref==='U1')
   const source=await look(v,j,'end',end.line)
   check(A,k+'换成 J2 后沿网络取端点，不串到别的板或其他网络。无记录处显示缺项',
     base.source.sheet.line===591&&!base.source.material&&base.line===2376&&pin.net==='SDA2'&&
     end.pin==='22'&&source.focus.ref==='U1'&&source.line===2456&&source.original.includes('SDA2')&&
     net.ends.every(x=>x.net===pin.net)&&source.citation.proof===j.proof)
   await refuse(A,k+'拒绝查询 J2 没有的报价',()=>look(v,j,'material'),denied)
   await refuse(A,k+'不能跳到无关联的端点',()=>look(v,j,'end',p.pcb.find(t=>t.name==='SDA1').line),denied)
   const result=await ask(v,'核对这处器件的接线','J2',[r])
   check(D,k+'用户已改点 J2，原委托仍查 C8 且没有代入其他器件',
     result.reply.anchors.length===1&&result.reply.anchors[0].proof===r.proof&&
     result.reply.anchors[0].ref==='C8'&&!result.reply.roles.length)
   for(const [label,patch] of [['旧板',{board:'changed'}],['删件',{g:{...p.g,parts:p.g.parts.filter(t=>t.ref!=='C8')}}],
      ['固件目标改变',{fw:{...p.fw,target:'other'}}],['更换装配版本',{variant:p.variant+'2'}],
      ['缺少原件',{files:{...p.files,geometry:null}}],['改了连接',{pcb:p.pcb.slice(1)}],
      ['同位号换图元',{g:{...p.g,parts:p.g.parts.map(t=>t.ref==='C8'?{...t,id:'new'}:t)}}]]){
      await refuse(D,k+label+'，旧证据失效',async()=>anchorSource(db,{...p,...patch},r.thread,r),denied)
   }
   assert.deepEqual(projection(anchorSource(db,p,j.thread,j),'material'),{component:'J2',material:null})
   for(const patch of [{source:'other'},{object:j.objectId},{ref:'J2'},{stamp:'old'},{doc:'other'},{cmd:'mutate'}]){
     await refuse(A,k+'目标校验 '+Object.keys(patch)[0],()=>v.call('selectedObject',{...a,...patch}),denied)
   }
   await fresh(v,'不可转借')
   await refuse(D,k+'另一对话不能借用旧选择',()=>look(v,r),denied)
   await refuse(D,k+'未配对不能读窗口',()=>v.call('selectedObject',{...data(v),op:'editor',confirm:true}),denied)
   check(D,k+'不能核实原生窗口时，仅留快照',!(await v.call('selectedObject',{...data(v),op:'locate',citation:j,confirm:true})).located&&!h.runs.length)
 })
}

function editor(p,d){
 const part=p.g.parts.find(t=>t.ref==='C8')
 const x=(part.x+p.g.origin[0])/.0254,y=(part.y+p.g.origin[1])/.0254
 const project='active-project'
 const stamp={window:'visible-1',generation:'read-1',project,visible:true,dirty:false,read:true,view:true,
    source:d.source,hash:p.files.geometry.hash,board:p.board,doc:p.g.doc}
 const doc={uuid:p.g.doc,parentProjectUuid:project}
 const selected={getState_PrimitiveId:()=>part.id,getState_Designator:()=>part.ref,getState_X:()=>x,getState_Y:()=>y,
   getState_Layer:()=>part.side==='top'?1:2,getState_Rotation:()=>part.rotation,getState_PrimitiveLock:()=>part.locked}
 const record={stamp,doc,selected,ids:[part.id],actions:[],x,y,part}
 const eda={
   dmt_Project:{getCurrentProjectInfo:()=>({uuid:project})},
   dmt_Board:{getAllBoardsInfo:()=>[{uuid:p.board,pcb:{uuid:p.g.doc}}]},
   dmt_SelectControl:{getCurrentDocumentInfo:()=>doc},dmt_Pcb:{getCurrentPcbInfo:()=>doc},
   pcb_PrimitiveComponent:{get:id=>id===part.id?selected:null},
   pcb_SelectControl:{getAllSelectedPrimitives_PrimitiveId:()=>[...record.ids],
     doSelectPrimitives:ids=>{record.actions.push(['select',...ids]);record.ids=ids;return true}},
   pcb_Document:{navigateToRegion:(...bounds)=>{record.actions.push(['view',...bounds]);return true}}
 }
 return Object.assign(record,{eda,identity:()=>({...stamp})})
}
async function windowed(ctx){
 await exercise(ctx,async(h,v,k)=>{
   await fresh(v,'选区协议回放')
   const db=h.db,p=db.read(v.p.id)
   const d={...data(v),op:'editor',confirm:true}
   const link=()=>{
     const host=editor(p,d),api=new CurrentSelection(db,host)
     const call=(extra={})=>api.handle(p.id,p.seq,extra.op==='snapshot'?extra:{...d,...extra})
     const point=async()=>(await call()).ref
     const view=citation=>call({op:'locate',citation})
     return {host,api,call,point,view}
   }
   const good=link(),r=await good.point(),g=good.host
   check(B,k+'明确操作后只读一项。协议回放不代表原生接入',r.origin==='editor'&&r.objectId===g.part.id&&!g.actions.length)
   g.ids=[]
   const go=await good.view(r)
   check(B,k+'单次定位、回读目标与坐标。没有保存、切页或写入',
     go.located&&same(g.actions,[['view',g.x-300,g.x+300,g.y+300,g.y-300],['select',g.part.id]]))
   await refuse(B,k+'缺少本次确认',()=>good.call({confirm:false}),denied)
   for(const [why,alter] of [
     ['切页',s=>s.doc.uuid='another'],['切工程',s=>s.stamp.project='changed'],['切板',s=>s.stamp.board='another'],
     ['拒绝读取',s=>s.stamp.read=false],['未保存',s=>s.stamp.dirty=true],['未显式报告保存状态',s=>delete s.stamp.dirty],
     ['窗口不可见',s=>s.stamp.visible=false],['文件过期',s=>s.stamp.hash='other'],['多选',s=>s.ids.push('another')],
     ['没有选中',s=>s.ids=[]],['同名图元变化',s=>s.selected.getState_PrimitiveId=()=>'changed'],
     ['选中途切窗',s=>s.eda.pcb_PrimitiveComponent.get=()=>{s.stamp.window='other';return s.selected}],
     ['选中途切件',s=>s.eda.pcb_PrimitiveComponent.get=()=>{s.ids=[];return s.selected}],
     ['偏移',s=>s.selected.getState_X=()=>s.x+1],['删除',s=>s.eda.pcb_PrimitiveComponent.get=()=>null]
   ]){
     const a=link()
     alter(a.host)
     await refuse(B,k+why+' 不误绑',a.point,denied)
     assert(!a.host.actions.length)
   }
   for(const [why,alter] of [
      ['换别的选区',s=>s.ids=['not-selected']],['关闭定位',s=>s.stamp.view=false],
      ['新窗口',s=>s.stamp.window='visible-2'],['同名删除',s=>s.eda.pcb_PrimitiveComponent.get=()=>null],
      ['移动',s=>s.selected.getState_Y=()=>s.y+5]
   ]){
     const a=link(),old=await a.point()
     alter(a.host)
     const out=await a.view(old)
     check(B,k+why+' 不执行视图操作',!out.located&&out.mode==='snapshot'&&!a.host.actions.length)
   }
   const failed=link(),ref=await failed.point()
   failed.host.eda.pcb_SelectControl.doSelectPrimitives=()=>{failed.host.ids=[];return true}
   check(B,k+'选择回读不同，定位回退到快照',!(await failed.view(ref)).located)
   for(const op of ['snapshot','disconnect']){
     const a=link(),start=Promise.withResolvers(),end=Promise.withResolvers()
     a.host.eda.pcb_PrimitiveComponent.get=()=>{start.resolve();return end.promise}
     const pending=a.point()
     await start.promise
     await a.call(op==='snapshot'?request(v,'J2'):{op})
     end.resolve(a.host.selected)
     await refuse(B,k+op+' 后旧响应不能覆盖新选择',()=>pending,denied)
     assert(!a.host.actions.length)
   }
   check(B,k+'不借用另一次配对的窗口',!(await link().view(r)).located)
   ;(logs.simulatedWindows??=[]).push({kind:ctx.kind,transport:'isolated editor replay',view:g.actions,raw:r.line,sha:r.fileHash})
 })
}

async function tools(ctx){
 const h=localHost(),k=ctx.kind+' · '
 enableTools(h)
 await serve(ctx,h,async(origin,v)=>{
   async function begin(ref,mode){
     await fresh(v,'隔离工具 · '+mode)
     const source=await select(v,ref),text='查查这里的资料'
     await save(v,text,ref,[source])
     const d=await raw(v,text)
     const selection=[{proof:source.proof,mode}]
     const p={session:d.session,selection}
     if(mode!=='label')await refuse(C,k+'未允许工具，不能直接附 '+mode,()=>work(v,'previewDialog',p),denied)
     const shown=await work(v,'previewDialog',{...p,tools:true})
     const r=await send(v,{...d,fresh:true,tools:true,selection,digest:shown.digest})
     const row=await waitFor(()=>h.runs.find(a=>a.job.id===r.attempt&&a.engine.turn))
     const c=h.clients.get(r.attempt)
     assert.deepEqual(row.input,[{type:'text',text}])
     assert.equal(c.before.status,'denied')
     assert.equal(job(ctx,r).tools.calls.length,0)
     const started=Date.now()
     const found=await c.call(1,'find_objects',{})
     const obj=found.objects[0]
     check(C,k+ref+' · '+mode+' 首包无答案。一次查找只给位号、类型、已准范围和临时编号',
       found.objects.length===1&&obj.label===ref&&obj.kind==='anchor'&&obj.fields===mode&&
       same(Object.keys(obj).sort(),['fields','handle','kind','label'])&&!!obj.handle)
     const query=(id,relation,handle=obj.handle,extra={})=>c.call(id,'inspect_related',{handle,relation,...extra})
     const finish=async()=>{
       row.finish('隔离响应 · 此处仍需核对')
       await c.finished
       await waitFor(()=>job(ctx,r).state==='returned')
       const j=job(ctx,r)
       ;(logs.linked??=[]).push({kind:ctx.kind,ref,mode,turn:row.turn.id,ms:Date.now()-started,
          firstBody:row.input,calls:j.tools.calls.map(t=>[t.name,t.output.status,t.callKey,t.hash,t.index])})
       assert(j.tools.calls.every(t=>t.turn===row.turn.id&&t.callKey.length===64&&t.hash.length===64))
       assert(!grants(ctx))
       return j
     }
     return {source,r,c,row,obj,query,finish,shown}
   }
   const label=await begin('C8','label')
   assert.deepEqual(label.shown.facts,[{component:'C8'}])
   for(const [i,relation] of ['nets','ends','material','sheet'].entries()){
     const no=await label.query(2+i,relation)
     check(C,k+'位号授权拒绝 '+relation+'，不泄露值或数量',
       no.status==='outside_scope'&&!/C8|5V|GND|2292|200|CL05|connections|ends|count|material|sheet/.test(JSON.stringify(no)))
   }
   await label.finish()
   const n=await begin('J2','neighbors')
   const nets=await n.query(2,'nets')
   assert.equal(nets.status,'ok')
   const data=nets.connections.find(x=>x.net==='SDA2')
   const via=await n.query(3,'ends',data.handle)
   check(C,k+'第二步只能用已返回网络的编号。端点来自同网原行',
     data.pin==='3'&&data.line===2373&&!!data.handle&&via.net===data.net&&
     same(via.ends,n.shown.facts[0].adjacent.find(x=>x.net===data.net).ends)&&via.ends.some(t=>t.ref==='U1'&&t.pin==='22')&&
     !JSON.stringify(nets).includes('U1')&&!(await n.query(4,'ends')).ends)
   check(D,k+'重试返回同一个编号且不累计。工具调用号不能改参数',
     same(await n.query(2,'nets'),nets)&&(await n.query(2,'ends')).status==='denied'&&job(ctx,n.r).tools.calls.length===4)
   for(const [i,extra] of [{sql:'query'},{path:'project'},{project:'other'},{cmd:'action'}].entries()){
     assert.equal((await n.query(5+i,'nets',undefined,extra)).status,'outside_scope')
   }
   const receipt=await n.finish()
   const record=await work(v,'dialogRecord',{...scope(n.r),request:n.r.request,index:0,proof:n.source.proof})
   check(C,k+'回执绑定本次对象和工具记录。终态不再查询',receipt.tools.calls[2].proof===n.source.proof&&
      record.value.line===2376&&record.value.citation.proof===n.source.proof&&(await n.query(3,'ends',data.handle)).status==='closed')
   const lookup=related=>work(v,'dialogRecord',{...scope(n.r),request:n.r.request,index:0,proof:n.source.proof,related})
   const rel={callKey:receipt.tools.calls[2].callKey,edge:'end',line:2456}
   const original=await lookup(rel)
   check(C,k+'端点回执直达原件，不借用同一器件的其他读取',original.value.title==='U1.22 · SDA2'&&original.value.line===2456)
   await refuse(C,k+'一次工具调用不能越权打开另一条原行',()=>lookup({...rel,line:2373,edge:'net'}),denied)
   await localPage(origin,async(page,shot)=>{
     const box=page.getByLabel('对话草稿')
     const calls=page.locator('[data-request="'+n.r.request+'"] .bdTools')
     await calls.waitFor()
     assert(!(await calls.innerText()).includes(data.handle))
     await box.fill('保留输入，继续提问')
     await box.evaluate(e=>e.setSelectionRange(2,4))
     await click(calls,'U1.22 · 第 2456 行')
     await page.locator('.bpAnchorDetail').getByText('原行 · 第 2456 行').waitFor()
     await page.getByText('已定位器件 U1',{exact:true}).waitFor()
     await shot(ctx.kind+'-tool-end')
     await click(page,'关闭并返回原句')
     await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
     check(E,k+'工具实际回执一次直达 U1.22，返回原输入',
       same(await box.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd]),['保留输入，继续提问',2,4]))
   },{viewport:ctx.pg?{width:390,height:844}:{width:1280,height:720}})
   const other=await begin('C8','nets')
   const pins=await other.query(2,'nets')
   check(C,k+'跨轮编号失效，只准网络不能查相邻端点或其他值',
     (await other.query(3,'ends',data.handle)).status==='outside_scope'&&(await other.query(4,'nets',n.obj.handle)).status==='outside_scope'&&
     !pins.connections.some(t=>t.handle)&&same(pins.connections.map(x=>x.net).sort(),['5V','GND'])&&
     !/adjacent|ends|stock|U1/.test(JSON.stringify([pins,other.shown.facts])))
   await other.finish()
   for(const [ref,mode] of [['C8','material'],['C8','sheet'],['J2','material']]){
     const run=await begin(ref,mode)
     const value=await run.query(2,mode)
     const expected=ref==='J2'?null:mode==='sheet'?{page:'P3',line:1387}:{part:'CL05A105KA5NQNC',quantity:1,line:2}
     check(C,k+ref+' · '+mode+' 只回已授权值。缺原行不猜测',
       (expected?same(value[mode],expected):value.status==='missing')&&
       same(run.shown.facts[0][mode],expected)&&!/5V|GND|stock|200|connected|SDA2/.test(JSON.stringify(value)))
     await run.finish()
   }
   const last=await begin('J2','neighbors')
   const entry=await last.query(2,'nets')
   const get=h.db.read
   const stale=mock.method(h.db,'read',function(id){const p=get.call(this,id);return {...p,fw:{...p.fw,target:'changed'}}})
   try{
     check(D,k+'固件目标变更，缓存结果不复用',(await last.query(2,'nets')).status==='denied')
   }finally{stale.mock.restore()}
   await work(v,'interrupt',scope(last.r))
   await last.c.finished
   check(D,k+'停止后旧临时编号、重查和迟到消息不能继续',!grants(ctx)&&
     (await last.query(3,'ends',entry.connections[0].handle)).status==='closed')
   last.row.finish('','interrupted')
 })
}

async function screen(ctx,views=[[1280,720],[1440,900],[390,844]]){
 await exercise(ctx,async(h,v,k,origin)=>{
   for(const [width,height] of views){
     await fresh(v,'选中查看 · '+width)
     await localPage(origin,async(page,shot)=>{
       page.setDefaultTimeout(6100)
       const box=page.getByLabel('对话草稿')
       const detail=page.locator('.bpAnchorDetail')
       const draft='保留这一段，回到选中处继续'
       const name=ctx.kind+'-'+width
       const focus=async()=>{
         await box.fill(draft)
         await box.evaluate(e=>{e.focus();e.setSelectionRange(2,6,'backward')})
       }
       const back=async label=>{
         await click(page,'关闭并返回原句')
         await detail.waitFor({state:'hidden'})
         await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
         check(E,k+width+' · '+label+' 原稿和选区保留',
            same(await box.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e.selectionDirection]),[draft,2,6,'backward']))
       }
       try{
         for(const ref of ['C8','J2']){
           const query='这处的连接和原件在哪里？'
           await box.fill(query)
           await click(page,'引用 EDA 选中项')
           const input=page.getByLabel('查找板上位号')
           await input.fill(ref)
           await button(page,'引用快照 · '+ref+' 第 '+(ref==='C8'?2292:2376)+' 行').waitFor()
           if(ref==='C8'){
             await shot(name+'-picker')
             await click(page,'取消引用')
             check(E,k+width+' · 未确认前没有引用和外发',!await page.locator('.dCitations').count()&&
                !h.runs.length&&(await box.inputValue())===query)
             await click(page,'引用 EDA 选中项')
             await input.fill(ref)
           }
           await input.press('Enter')
           const chip=page.locator('.dCitations button').first()
           await chip.waitFor()
           assert((await chip.innerText()).includes(ref+' · PCB 快照'))
           await focus()
           await chip.click()
           await detail.waitFor()
           assert((await detail.innerText()).includes('本机原件快照'))
           await back(ref+' 草稿引用')
           await box.fill(query)
           await box.press('Enter')
           const outcome=page.getByLabel(ref+' 关联原件')
           await outcome.waitFor()
           await focus()
           await shot(name+'-'+ref+'-turn')
           await click(outcome,ref+' · PCB 第 '+(ref==='C8'?2292:2376)+' 行')
           await detail.waitFor()
           if(ref==='J2'){
             await click(detail,'J2.3 · SDA2')
             await click(detail,'U1.22')
             await detail.getByText('原行 · 第 2456 行').waitFor()
             check(E,k+width+' · J2 取到同版端点原始行', (await detail.locator('pre').innerText()).includes('SDA2')&&
                (await outcome.innerText()).includes('没有可核对的单条报价'))
           }
           const expected=ref==='C8'?'C8':'U1'
           await page.getByText('已定位器件 '+expected,{exact:true}).waitFor()
           check(E,k+width+' · 板图已定位 '+expected+' 且图层可见',await page.locator('.dDrawing .dFrame iframe').isVisible()&&
             !await page.locator('.dDrawing .dOverlay:visible').count())
           await shot(name+'-'+ref+'-source')
           await back(ref+' 原件')
           if(ref==='C8'){
             await click(outcome,'报价第 2 行')
             await detail.waitFor()
             assert((await detail.locator('pre').innerText()).includes('CL05A105KA5NQNC'))
             await back('报价')
             await click(outcome,'原理图 P3 第 1387 行')
             await detail.waitFor()
             assert((await detail.locator('pre').innerText()).includes('COMPONENT'))
             await back('原理图')
           }
         }
         check(E,k+width+' · 保留两次结果。未外发，页面没有横向溢出',
           (await read(v)).turns.filter(t=>t.reply.anchors?.length).length===2&&!h.runs.length&&
           await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
       }catch(e){await shot(name+'-error');throw e}
     },{viewport:{width,height},touch:width===390})
   }
 })
}
await suite('0.8.22','0.8.21','anchors',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
 await basics(ctx)
 await windowed(ctx)
 await tools(ctx)
 await screen(ctx)
 await saved.restore(ctx,prep,(b,r,before,after)=>check(F,ctx.kind+' · 恢复原件与原库摘要一致',b!==r&&
     same(before.key,after.key)&&same(before.totals,after.totals)&&same([...before.objects].sort(),[...after.objects].sort())&&
     same([...before.sessionKeys].sort(),[...after.sessionKeys].sort())&&after.warnings.authorizations===0))
}})
