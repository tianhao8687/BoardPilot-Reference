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

import {computeLot,lotProjection} from '../../server/lots.mjs'
import {boardTable,manifestRows} from '../../server/board-export.mjs'
import {saveCondition} from '../../server/mlcc.mjs'

const saved=retained('0.8.24-G2')
const A='24-01',B='24-02',C='24-03',D='24-04',E='24-05',F='24-06',G='24-07'
const standard={scope:'board',boards:480,stock:'unknown',skip:[]}
const iso=ms=>new Date(ms).toISOString().replace(/\.\d{3}Z$/,'Z')
const simulate={...standard,stock:'assume',assumed:200}
const capturedAt=Date.now()
function terms(ref='C8',extra={}){
 return {ref,part:'CL05A105KA5NQNC',package:'C0402',nominal:'1uF',qty:1,fitted:'yes',stock:9931,
  unit_fen:12,source:'教学记录',status:'quoted',quote_id:'Q-'+ref,pool:'catalog-1',assembly_stock:200,
  assembly_pool:'line-2',quoted_at:iso(capturedAt-3600000),expires_at:iso(capturedAt+86400000),
  loss_bps:100,moq:500,multiple:100,...extra}
}
function prices(db,p,rows){
 const q=structuredClone(p)
 const text=[Object.keys(rows[0]),...rows.map(t=>Object.values(t))].map(a=>a.join(',')).join('\n')
 importSource(db,q,'parts','本机练习.csv',Buffer.from(text))
 return q
}
const bomOf=(db,p,text)=>{
 const q=structuredClone(p)
 importSource(db,q,'bom','本机对照.csv',Buffer.from('\ufeff'+text,'utf16le'))
 return q
}
async function counts(ctx){
 await exercise(ctx,async(h,v,k)=>{
    await fresh(v,'备料口径')
    const {db,p,anchor}=repo(h,v)
    const a=anchor(),table=boardTable(a,'bom')
    const lines=table.text.split('\n'),row=lines[2].split('\t')
    assert.equal(table.bytes[0],255)
    assert.equal(table.bytes[1],254)
    assert.equal(row[8],'C52923')
    assert.deepEqual(row[3].split(','),['C5','C8','C9'])
    check(A,k+'独立核验原生 BOM 第 3 行。UTF-16LE，制表符内 3 个逗号分隔的位号',
      row[1]==='3'&&manifestRows(a).complete&&p.g.parts.length===30)
    for(const [scope,skip,net,gap] of [['site',[],480,280],['board',[],1440,1240],['board',['C8'],960,760]]){
      const d={...simulate,scope,skip}
      const x=computeLot(a,d)
      check(A,k+scope+' · '+JSON.stringify(skip)+' · 净用量 '+net+'，仅在明确共用 200 后缺 '+gap,
        x.net===net&&x.perBoard===net/480&&x.stock.available===200&&x.stock.gap===gap&&x.stock.assumed&&
        !x.ordered&&!x.approved&&!x.production&&x.sources.length===1&&x.sources[0].line===3&&
        (scope==='site'?!/C5,|C9/.test(x.sources[0].text):x.sources[0].text===lines[2]))
      ;(logs.lots??=[]).push({db:ctx.kind,scope,skip,net,gap,measured:x.net,short:x.stock.gap,proof:x.bom})
    }
    check(A,k+'没有明确采用假设时，练习报价不算实际可贴库存',
       computeLot(a,standard).stock.gap===null&&computeLot(a,{...standard,stock:'assembly'}).stock.gap===null)
    const alt=computeLot(anchor(p,'C1'),{...standard,boards:117})
    check(A,k+'换位号 C1、板数 117 和料号后，九处全装共 1053 颗',alt.code==='C1525'&&alt.net===1053&&alt.perBoard===9)
    const no=computeLot(anchor({...p,omitted:['C5','C8']}),standard)
    const full=computeLot(a,{...standard,skip:['C5','C8','C9']})
    check(A,k+'工程装配和假设不装分别处理。全不装净用量归零',no.net===480&&full.net===0&&full.perBoard===0&&!p.omitted.length)
    for(const [idx,patch] of [{boards:0},{boards:1.5},{boards:1e6+1},{boards:'480'},{unit:'pcs'},
      {skip:['U1']},{skip:['C8','C8']},{assumed:-1},{stock:'unknown'},{order:true},{pack:'C0402'}].entries())
      await refuse(D,k+'无效条件 '+idx,async()=>computeLot(a,{...simulate,...patch}),denied)
    for(const [label,text] of [['重复位号',table.text.replace('C5,C8,C9','C8,C8,C9')],
      ['错把包装数当板上数量',table.text.replace('\t3\t1uF','\t3000\t1uF')],
      ['缺列',table.text.replace('Quantity','PackageCount')],['错板位号',table.text.replace('C5,C8,C9','C5,C8,C999')],
      ['漏了一行',lines.slice(0,-1).join('\n')],['没有供方编号',table.text.replace('C52923','')],
      ['表头不符',table.text.replace('Designator','sites')]]){
      await refuse(D,k+label+'，不猜一整板',
         async()=>computeLot(anchor(bomOf(db,p,text)),standard),/STALE|MISSING|INVALID|BOM|位号/)
    }
    const when=Date.now()
    const compare=(rows,patch={})=>computeLot(anchor(prices(db,p,rows)),{...standard,stock:'assembly',...patch},null,when).stock
    const pool=[terms('C5'),terms('C8'),terms('C9')]
    const share=compare(pool)
    check(B,k+'同一可贴库存池只扣一次，净数、损耗和整包分开',
       share.gap===1240&&share.extra===15&&share.lossGap===1255&&share.order===1500&&share.available===200)
    const mall=compare(pool,{stock:'mall'})
    check(B,k+'商城 9931 颗不能覆盖贴片缺口',mall.mallStock===9931&&mall.gap===null&&mall.available===null)
    const changes=[['缺少来源',{source:''}],['无适用池',{assembly_pool:''}],['无报价时间',{quoted_at:''}],
      ['无到期时间',{expires_at:''}],['已过期',{expires_at:iso(when-5000)}],['未来',{quoted_at:iso(when+3600000)}],
      ['无权',{status:'denied'}],['缺贴片量',{assembly_stock:''}],['规格不符',{package:'C0805'}],['同料号条件不符',{qty:2}]]
    for(const [label,patch] of changes){
      const s=compare([terms('C8',patch)])
      check(B,k+label+' 仍不报贴片缺口',s.gap===null&&s.available===null&&!!s.issue)
    }
    const conflict=compare([pool[0],{...pool[1],assembly_stock:800}])
    const many=[pool[0],{...pool[1],assembly_pool:'other',assembly_stock:800}]
    check(B,k+'同一池有冲突拒绝。不同池须选择一笔，禁止合并',
      conflict.gap===null&&compare(many).gap===null&&compare(many,{pool:3}).gap===640)
    check(B,k+'允许零库存。需求小于起订量不扩大净需求',
      compare([{...pool[1],assembly_stock:0}],{scope:'site',boards:3}).gap===3&&compare(pool,{boards:3}).order===500)
 })
}

const preview=(v,citation,input=standard,origin)=>v.call('thread',{op:'previewLot',thread:v.group.thread.id,source:v.group.source,citation,input,origin})
const keep=(v,x,patch={})=>v.call('thread',{op:'keepLot',thread:v.group.thread.id,source:v.group.source,
    citation:x.citation,proof:x.proof,input:x.value.options,confirm:true,...patch})
const source=(v,t,index=0)=>v.call('inspectReference',{...data(v),revision:v.p.rev,variant:v.p.variant,
    kind:'lot',turn:t.id,expected:t.lotProof,index})
function changedBOM(text){
 const lines=text.split('\n')
 const cells=lines[2].split('\t')
 assert.equal(cells[3],'C5,C8,C9')
 cells[1]='2';cells[3]='C5,C8'
 lines[2]=cells.join('\t')
 cells[0]='17';cells[1]='1';cells[3]='C9';cells[6]='EXERCISE-V2';cells[8]='C99999001'
 return [...lines,cells.join('\t')].join('\n')
}
async function compare(ctx){
 await exercise(ctx,async(h,v,k)=>{
   await fresh(v,'备料变动')
   const {anchor,apply,db,p}=repo(h,v)
   const a=anchor()
   const proposed={...standard,candidate:'TEST-ALTERNATE',pack:'C0402'}
   const draft=computeLot(a,proposed)
   const rows=draft.candidate.rows
   const result=ref=>rows.find(t=>t.ref===ref)
   check(C,k+'同料不同位置。C8 连 5V，C5 和 C9 连 3V3。网络名称不能推定额定电压',
     result('C8').nets.includes('5V')&&['C5','C9'].every(r=>result(r).nets.includes('3V3'))&&
     rows.every(t=>!t.allowed&&!t.doc&&/峰值/.test(t.missing.join())&&/耐压、容差和直流偏压/.test(t.missing.join()))&&!draft.candidate.allowed)
   const badPack=computeLot(a,{...proposed,pack:'C0603'})
   check(C,k+'封装不同直接标出不满足',badPack.candidate.rows.every(t=>t.state==='不满足'))
   const alternative=proposed.candidate
   const edited=prices(db,p,[terms(),terms('C8',{part:alternative,package:'0402',unit_fen:4})])
   const testRecord={schema:'boardpilot.mlcc.1',records:[{part:alternative,pack:'0402',url:'https://example.org/teaching.pdf',
      sourceHash:'b'.repeat(64),delta:[{v:2.5,temp:25,hz:1000,signal:1,deltaPct:-70,line:14}],minimum:-40,maximum:85,
      rated:3.3,uf:1,tolerance:10,dielectric:'X5R',locator:'教学页 14',revision:'假设参数'}]}
   importSource(db,edited,'datasheet','教学参数.json',Buffer.from(JSON.stringify(testRecord)))
   saveCondition(edited,{ref:'C8',confirm:true,voltage:2.5,peak:5,minimum:25,maximum:25,minUF:.7,nominal:1,
      package:'0402',hz:1000,signal:1,source:'独立教学工况',proof:edited.files.parts.hash})
   const assessed=computeLot(anchor(edited),{...proposed,pack:undefined}).candidate
   const c8=assessed.rows.find(t=>t.ref==='C8')
   check(C,k+'假设候选虽便宜，额定低于峰值且按直流偏压只余 0.3 μF。其他位置不借用此手册和条件',
      c8.state==='不满足'&&c8.doc.rated===3.3&&c8.doc.tolerance===10&&c8.point.line===14&&c8.typical===.3&&
      c8.reject.some(x=>x.includes('峰值'))&&c8.warnings.length>0&&!assessed.allowed&&
      assessed.rows.filter(t=>t.ref!=='C8').every(t=>!t.doc&&t.state==='缺证'))
   const x=await preview(v,a.ref,simulate)
   const first=await keep(v,x)
   const t=first.turns.find(u=>u.id===first.addedTurn)
   const again=await keep(v,x)
   check(D,k+'同一确认只保存一次，原件直达 BOM 第 3 行',t.id===again.addedTurn&&again.turns.length===first.turns.length&&
     (await source(v,t)).record.text.includes('C5,C8,C9'))
   await refuse(D,k+'不能偷换板数后保存旧预览',()=>keep(v,x,{input:{...simulate,boards:481}}),denied)
   const rep=await preview(v,null,{...standard,boards:481},t.id)
   check(D,k+'改变板数只产生新试算，需求从 1440 变 1443，不默认沿用假设库存',
      rep.value.net===1443&&rep.value.diff.previous===1440&&rep.value.diff.changes.includes('板数')&&rep.value.stock.gap===null)
   const revised=bomOf(db,p,changedBOM(boardTable(a,'bom').text))
   try{
     await apply(revised,'教学对照 · C9 新料号')
     const history=v.group.turns.find(u=>u.id===t.id)
     const archived=await source(v,t)
     check(D,k+'改版后历史单保留原来 1440，标记待重算，仍能核对当时的 BOM 原行',
       history.lotStale&&history.reply.lotReview.net===1440&&archived.archive&&archived.record.text.includes('C5,C8,C9'))
     await refuse(D,k+'改版后旧确认不复用',()=>keep(v,x),denied)
     const next=await preview(v,null,standard,t.id)
     const second=await keep(v,next,{origin:t.id})
     const copy=second.turns.find(u=>u.id===second.addedTurn)
     const current=copy.reply.lotReview
     check(D,k+'同一工程 C9 变料号后只计两处，变 960 颗。提示检查装配图和贴装坐标',
        current.net===960&&current.diff.previous===1440&&current.diff.review.includes('贴装坐标')&&same(current.diff.removed,['C9'])&&
        current.stock.gap===null&&!copy.lotStale&&copy.lotOrigin===t.id&&!(await source(v,copy)).record.text.includes('C9'))
     const firmware={...revised,fw:{...revised.fw,target:'TEACH-OTHER'}}
     await apply(firmware,'教学对照 · 构建目标')
     const update=await preview(v,null,standard,copy.id)
     check(D,k+'构建更换保留净数但明确复核目标',update.value.net===960&&update.value.diff.changes.includes('构建目标'))
     const deleted={...firmware,g:{...p.g,parts:p.g.parts.filter(t=>t.ref!=='C8')}}
     await apply(deleted,'教学对照 · 删除图元')
     await refuse(D,k+'删件后禁止按位号猜同名元件',()=>preview(v,null,standard,t.id),denied)
     ;(logs.revisions??=[]).push({db:ctx.kind,first:t.id,second:copy.id,before:t.reply.lotReview.bom,after:current.bom,
       delta:current.diff,net:current.net,approvals:grants(ctx),started:h.runs.length})
   }finally{await apply(p,'还原教学对照')}
   check(D,k+'没有派发、采购、替换原工程或修改计划',!h.runs.length&&!grants(ctx)&&same(db.read(p.id).files,p.files)&&
       same(db.read(p.id).plan,p.plan)&&db.read(p.id).lot===p.lot)
 })
}

async function tools(ctx){
 const h=localHost()
 enableTools(h)
 await serve(ctx,h,async(origin,v)=>{
   const {p,db,apply}=repo(h,v)
   const test=prices(db,p,[terms('C8',{source:'教学渠道-只留本机',unit_fen:745})])
   const k=ctx.kind+' · '
   try{
     await apply(test,'隔离库存与报价')
     let previous
     for(const mode of ['usageSite','usageBoard','stockBoard']){
       await fresh(v,'按层核对 · '+mode)
       const s=await select(v,'C8')
       const text='这种料够用吗？'
       await save(v,text,s.ref,[s])
       const d=await raw(v,text)
       const selection=[{proof:s.proof,mode}]
       const opt={session:d.session,selection}
       await refuse(E,k+'不允许把工具授权当成普通附件 '+mode,()=>work(v,'previewDialog',opt),denied)
       const preview=await work(v,'previewDialog',{...opt,tools:true})
       const r=await send(v,{...d,selection,digest:preview.digest,tools:true,fresh:true})
       const row=await waitFor(()=>h.runs.find(t=>t.job.id===r.attempt&&t.engine.turn))
       const c=h.clients.get(r.attempt)
       assert.deepEqual(row.input,[{type:'text',text}])
       assert.equal(job(ctx,r).tools.calls.length,0)
       const t0=Date.now()
       const first=await c.call(1,'find_objects',{})
       const {handle}=first.objects[0]
       const follow=(id,relation,key=handle)=>c.call(id,'inspect_related',{handle:key,relation})
       const estimate=(id,boardCount=480,extra={})=>c.call(id,'estimate_lot',{handle,boardCount,...extra})
       const usage=await follow(2,'usage')
       const answer=await estimate(3)
       const approved=preview.facts[0]
       const wire=JSON.stringify([row.input,first,usage,answer],(key,value)=>key==='handle'?null:value)
       check(E,k+mode+' 首包只有问题，工具回传与预览逐项对应。无电路、单价、其他库存或渠道私有信息',
        !/5V|3V3|GND|745|9931|教学渠道|line-2|stockPool|filename/.test(wire)&&
        Object.keys(approved).every(key=>same(approved[key],usage[key])&&same(approved[key],answer[key]))&&
        answer.netPieces===(mode==='usageSite'?480:1440)&&!answer.committed&&!answer.ordered)
       if(mode==='usageSite')check(E,k+'未同意整板，连同料数量和其他位置也没有出现',
         !wire.includes('C5,')&&!wire.includes('C9')&&usage.usage.length===1&&!answer.inventory)
       if(mode==='usageBoard')check(E,k+'同料三处仍没有库存、价格、缺口',usage.usage.length===3&&!answer.inventory&&
          !Object.hasOwn(answer,'assemblyGap')&&!wire.includes('1240'))
       if(mode==='stockBoard')check(E,k+'可贴库存权限可算净缺 1240，300 块时缺 700',
         answer.inventory.available===200&&answer.assemblyGap===1240&&(await estimate(4,300)).assemblyGap===700)
       const wrong=await follow(5,'nets')
       const deniedStock=await follow(6,'material')
       const altered=await estimate(7,480,{stock:99})
       check(E,k+mode+' 不能跨范围查网名、预附报价、偷换库存或借上一轮编号',
         wrong.status==='outside_scope'&&deniedStock.status==='outside_scope'&&altered.status==='invalid_input'&&
         (!previous||(await follow(8,'usage',previous)).status==='outside_scope'))
       previous=handle
       const j=job(ctx,r)
       ;(logs.wire??=[]).push({kind:ctx.kind,mode,initial:row.input,approved,answer,turn:j.turn,ms:Date.now()-t0,
          receipts:j.tools.calls.map(t=>[t.name,t.callKey,t.hash,t.output.status])})
       row.finish('回放记录 · 只核对本轮获准条件')
       await c.finished
       await waitFor(()=>job(ctx,r)?.state==='returned')
       const get=(edge,line)=>work(v,'dialogRecord',{...scope(r),request:r.request,index:0,proof:s.proof,
           related:{callKey:j.tools.calls[2].callKey,edge,line}})
       const actual=await get('bom',3)
       check(E,k+mode+' 工具真实读取的 BOM 回到原位置，单点只显示所选字段，终止后不再读',
          actual.value.line===3&&actual.value.original.includes('C5,C8,C9')===(mode!=='usageSite')&&
          !grants(ctx)&&(await estimate(9)).status==='closed')
       if(mode==='stockBoard')assert((await get('quote',2)).value.original.includes('教学渠道'))
       else await refuse(E,k+mode+' 不借用工具记录点报价',()=>get('quote',2),denied)
     }
   }finally{await apply(p,'还原库存对照')}
 })
}

async function screen(ctx,views=[[1280,720],[1440,900],[390,844]]){
 await exercise(ctx,async(h,v,k,origin)=>{
   const {db,p,apply}=repo(h,v)
   await fresh(v,'从单点试算展开')
   await ask(v,'按 480 块板核算 C8 缺料','C8')
   await localPage(origin,async(page,shot)=>{
     const summary=page.locator('.bpEstimate')
     await click(summary,'核对整板同料')
     const form=summary.getByLabel('备料试算')
     await form.getByText('整板同料 · 480 块需要 1,440 颗').waitFor()
     check(F,k+' · 从现有 C8 采购报价主动扩大范围，保持折合板数，未继承未核实库存',
       (await form.getByLabel('本批板数').inputValue())==='480'&&(await form.innerText()).includes('贴片库存待核实'))
     await shot(ctx.kind+'-from-estimate')
   },{viewport:{width:1280,height:720}})
   const stage=prices(db,p,[terms()])
   try{
     await apply(stage,'隔离界面供需对照')
     for(const [width,height] of views){
       await fresh(v,'核算 · '+width)
       const ref=await select(v,'C8')
       await ask(v,'这种料够吗？','C8',[ref])
       await localPage(origin,async(page,shot)=>{
         const label=ctx.kind+'-'+width
         const box=page.getByLabel('对话草稿')
         const draft='回到这里继续查证，不覆盖原稿'
         const form=page.getByLabel('备料试算')
         const field=form.getByLabel('本批板数')
         const result=page.getByLabel('C8 备料核算')
         const see=(obj,t)=>obj.getByText(t,{exact:false}).first().waitFor()
         const keep=()=>click(form,'在对话保留本次核算')
         const cursor=()=>box.evaluate(e=>{e.focus();e.setSelectionRange(1,4,'backward')})
         async function original(name,line,part){
           await cursor()
           await click(result.last(),name)
           const r=page.getByLabel('备料原件')
           await r.waitFor()
           const body=await r.innerText()
           assert(body.includes('第 '+line+' 行')&&body.includes(part))
           if(line===3)await shot(label+'-BOM')
           await click(page,'关闭并返回原句')
           await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
           check(F,k+width+' · '+name+' 直达同版资料，回到原稿和选区',same(await box.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd]),[draft,1,4]))
         }
         page.setDefaultTimeout(8000)
         try{
           await box.fill(draft)
           await click(page,'核对备料')
           await field.fill('1,20')
           await form.getByRole('alert').waitFor()
           check(F,k+width+' · 错误分组不能存为 120 块',await button(form,'在对话保留本次核算').isDisabled())
           await field.fill('１，２００')
           await see(form,'只算 C8 · 1200 块需要 1,200 颗')
           await field.fill('480')
           await see(form,'只算 C8 · 480 块需要 480 颗')
           check(F,k+width+' · 单点不提前显示整板或未确认库存',
              !(await form.innerText()).includes('C9')&&(await form.innerText()).includes('贴片库存待核实'))
           await click(form,'核对整板同料')
           await see(form,'整板同料 · 480 块需要 1,440 颗')
           await form.getByLabel('库存依据').selectOption('assembly')
           await see(form,'净缺 1,240 颗')
           await form.locator('summary').click()
           await form.getByLabel('候选料号').fill('CHANGE-TEST')
           await form.getByLabel('候选封装').fill('C0402')
           await see(form,'未批准替代')
           const rows=await form.getByLabel('替代复核').innerText()
           check(F,k+width+' · 替换时按位置展示 5V 和 3V3、缺失依据和未批准',/5V/.test(rows)&&/3V3/.test(rows)&&rows.includes('容差'))
           await shot(label+'-candidate')
           await keep()
           await result.first().waitFor()
           await shot(label+'-review')
           await original('BOM 第 3 行',3,'C5,C8,C9')
           await original('报价第 2 行',2,'教学记录')
           await click(result.first(),'改条件复算')
           await see(form,'未指定可用来源')
           await form.getByLabel('C8 实装').uncheck()
           await see(form,'需要 960 颗')
           await form.getByLabel('库存依据').selectOption('assume')
           await form.getByLabel('假设可贴库存').fill('200')
           await see(form,'净缺 760 颗')
           await keep()
           await result.nth(1).waitFor()
           await see(result.nth(1),'不再计入')
           await shot(label+'-changed')
           check(F,k+width+' · 旧结果 1440 和试算 960 并存，不挤出屏幕，未下单或外发',
             (await result.nth(0).innerText()).includes('1,440')&&(await result.nth(1).innerText()).includes('净缺 760 颗')&&
             !h.runs.length&&(await box.inputValue())===draft&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
                [...document.querySelectorAll('.bpLotReview')].every(x=>x.scrollWidth<=x.clientWidth+1)))
         }catch(e){console.log((await page.locator('body').innerText()).slice(-680));await shot(label+'-error');throw e}
       },{viewport:{width,height},touch:width===390})
     }
   }finally{await apply(p,'还原界面教学初值')}
 })
}
await suite('0.8.23','0.8.22','lots',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
 await counts(ctx)
 await compare(ctx)
 await tools(ctx)
 await screen(ctx)
 await saved.restore(ctx,prep,(b,r,before,after)=>check(G,ctx.kind+' · 恢复原件与原库摘要一致',b!==r&&
     same(before.key,after.key)&&same(before.totals,after.totals)&&same([...before.objects].sort(),[...after.objects].sort())&&
     same([...before.sessionKeys].sort(),[...after.sessionKeys].sort())&&after.warnings.authorizations===0),{changedInputs:true})
}})
