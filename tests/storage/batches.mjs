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

import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {zipSync,unzipSync} from 'fflate'
import {boardTable,digest} from '../../server/board-export.mjs'
import {batchProjection} from '../../server/production/batches.mjs'
import {sameBasis} from '../../server/production/batch-files.mjs'
import {compareBatch} from '../../server/production/batch-compare.mjs'
import {previewSelection} from '../../server/agents/attachments.mjs'

const A='26-01',B='26-02',C='26-03',D='26-04',E='26-05',F='26-06',G='26-07',H='26-08'
const saved=retained('0.8.26-G2')
const stale=/SCOPE_DENIED|STALE_BASE|INVALID_INPUT|WRONG_BOARD|VERIFY_FAILED|重复|有误|不一致|位号|文件名/
const historyPrompt='多做一批，上次的资料能沿用吗？'
const csvFile=(name,body)=>({name,base64:Buffer.from(body).toString('base64')})
const bytes=f=>Buffer.from(f.base64,'base64')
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
function example(a){
 const p=a.p,bom=boardTable(a,'bom'),pos=boardTable(a,'position')
 const source={...sameBasis,revision:'A2',variant:'标准版',name:'教学上批',board:p.board,doc:p.g.doc,
    at:p.observation.at,scope:'complete'}
 const pair=(b=bom.text,z=pos.text,extra={})=>({source:{...source,...extra},bom:csvFile('BOM.csv',b),position:csvFile('position.csv',z)})
 const absent=pair(rewrite(bom.text,'J2'),rewrite(pos.text,'J2'))
 const old=pair(undefined,rewrite(pos.text,'J2',{'Mid X':'30.0mm'}))
 const moved=pair(undefined,rewrite(pos.text,'J2',{'Mid X':'30.0mm','Ref X':'30.0mm'}))
 const changed=rewrite(bom.text,'J2',{'Supplier Part':'C987654'})
 const corrected=pair(changed)
 const two=pair(changed,rewrite(pos.text,'J2',{'Mid X':'30.0mm'}))
 const asIs=pair()
 return {bom:bom.text,position:pos.text,pair,asIs,absent,old,moved,two,corrected}
}
async function issue(v,dnp=['J2']){
 const act=(op,b={})=>v.call('population',{op,v:1,requestId:randomUUID(),...b})
 const cp=await act('capture',{mode:'archive',confirm:true})
 const opt={name:'教学上批选装',note:'仅用于测试历史装配对照',dnp,receipt:cp.capture.id}
 const x=await act('preview',opt)
 const out=await act('export',{...opt,digest:x.plan.digest,confirm:true})
 const {name,base64}=await act('download',{job:out.job.id})
 return {archive:{name,base64}}
}
function spec(v,s,scope,input){
 return {thread:v.group.thread.id,stamp:v.group.stamp,source:v.group.source,scope,
    ...s.type==='anchor'?{citation:s}:{origin:s.id,expected:s.batchProof},...input?{input}:{}}
}
const preview=(v,d)=>v.call('thread',{op:'previewBatch',...d})
const keep=async(v,d,stamp)=>{
 const proof=stamp||(await preview(v,d)).proof
 const reply=await v.call('thread',{op:'keepBatch',...d,confirm:true,proof})
 return reply.turns.find(x=>x.id===reply.addedTurn)
}
const reopen=(v,t,field,ref='J2')=>v.call('inspectReference',{...data(v),kind:'batch',revision:v.p.rev,
   variant:v.p.variant,turn:t.id,expected:t.batchProof,field,ref})
const pack=(v,t,extra={})=>v.call('thread',{op:'exportBatch',thread:v.group.thread.id,
   turn:t.id,proof:t.batchProof,stamp:v.group.stamp,confirm:true,...extra})
const one=q=>q.rows[0]
const snap=t=>t.reply.batch
const project=(x)=>({state:x.state,ref:x.ref,first:x.rows[0],files:x.files,affected:x.affected,pending:x.pending,
  count:x.count,limits:x.limits,ordered:x.orderPlaced})
async function baseline(ctx){
 await exercise(ctx,async(h,v,k)=>{
    const {p,anchor}=repo(h,v)
    await fresh(v,'只核对当前位置')
    const a=anchor(p,'J2')
    const r=await select(v,'J2')
    const input=example(a)
    const {absent,old,asIs,bom,position,pair}=input
    const open=(i,scope='site')=>compareBatch(a,scope,i).report
    const missing=open(absent)
    check(A,k+'旧 BOM 和坐标都没列 J2，本批从原表提取物料第 8 行和坐标第 18 行',
      one(missing).changes[0].key==='add'&&same(one(missing).lines,{bom:8,position:18,oldBom:null,oldPosition:null,skipped:null})&&
      one(missing).was===null&&one(missing).notes.some(t=>t.includes('工厂'))&&missing.files.includes('BOM')&&
      missing.files.includes('坐标表')&&missing.files.includes('钢网复核')&&missing.limits.bare.includes('单独')&&
      !missing.production&&!missing.orderPlaced&&missing.affected.length===1)
    const answer=await keep(v,spec(v,r,'site',absent))
    const bom8=await reopen(v,answer,'bom'),xy18=await reopen(v,answer,'position')
    check(A,k+'物料和坐标一次回到确切原行，旧缺行不落到相邻位置',
      bom8.record.line===8&&bom8.record.text===bom.split('\n')[7]&&xy18.record.line===18&&xy18.record.text===position.split('\n')[17])
    await refuse(A,k+'历史缺行不能猜同号',()=>reopen(v,answer,'oldBom'),stale)
    for(const v of [pair(rewrite(bom,'J2')),pair(undefined,rewrite(position,'J2')),
        {...absent,source:{...absent.source,scope:'partial'}},{...asIs,bom:null},{...asIs,position:null}]){
       const result=open(v)
       check(A,k+'只缺一表、残缺范围或只有一份资料，待补而不认定新增',
          one(result).notes.length&&!one(result).changes.length&&result.state==='pending')
    }
    const extraBom=bom+'\n17\t1\tLED\tDS99\t0603\tLED\tLED\t实验\tC998\tLCSC'
    const extraPos=position+'\n'+position.split('\n')[17].replace('"J2"','"DS99"')
    const removed=open(pair(extraBom,extraPos),'board')
    check(A,k+'旧表多出的位号只标为本批未列，不把它塞入当前 PCB',
       same(removed.affected,['DS99'])&&removed.rows.find(t=>t.ref==='DS99').changes[0].key==='remove'&&!p.g.parts.find(t=>t.ref==='DS99'))
    const panel=open({...absent,source:{...absent.source,frame:'panel'}})
    const marked=pair(bom.split('\n').map((s,i)=>s+'\t'+(i?i===7?'DNP':'yes':'fitted')).join('\n'))
    const conflict=open(marked)
    check(A,k+'拼板缺行或两表互相矛盾时不能自动判定增减或历史实装',
       panel.state==='pending'&&!one(panel).changes.length&&conflict.state==='pending'&&
       !one(conflict).changes.length&&one(conflict).was===null)
    const moved=open(old),offset=one(moved).changes[0]
    check(B,k+'同基准中心 X 从 30.0 到 30.8，差 +0.8 mm。元件原点未变，须核对吸取偏置',
      same(offset,{key:'mx',field:'吸取中心 X',from:30,to:30.8,delta:0.8,unit:'mm'})&&
      one(moved).changes.length===1&&one(moved).notes.some(s=>s.includes('偏置'))&&same(moved.files,['坐标表']))
    const moveBoth=open(input.moved)
    check(B,k+'中心与原点都移动时分开列出两项差异，不合并为 1.6 mm',
      same(one(moveBoth).changes.map(x=>[x.key,x.delta]),[['mx',0.8],['x',0.8]]))
    const unknown=[]
    for(const [field,value] of [['origin','other'],['frame','panel'],['view','mirrored'],['unit','mil'],
       ['angle','unknown'],['point','reference'],['point','suction'],['name',''],['at',''],['at','2023-02-29T00:00:00Z'],['board','']]){
      const result=open({...old,source:{...old.source,[field]:value}})
      unknown.push([field,value,result.state,one(result).notes])
      check(B,k+field+' / '+(value||'缺失')+' 不可比较，不给数值差异',result.state==='pending'&&
        !one(result).changes.some(x=>x.unit)&&one(result).notes.length&&!result.production)
    }
    for(const [field,value] of [['Mid X','30mil'],['Ref X','30.0'],['Rotation','?'],['Layer','B'],['Layer','?'],['SMD','']]){
      const result=open(pair(undefined,rewrite(position,'J2',{'Mid X':'30mm',[field]:value})))
      check(B,k+'原表 '+field+' / '+value+' 信息不足或面别不同，不输出位移',
        one(result).notes.length&&!one(result).changes.some(x=>x.unit)&&!result.files.includes('BOM'))
    }
    const declared=position.split('\n').map((s,i)=>s+'\t'+(i?'Yes':'Mirror')).join('\n')
    const mirror=open(pair(undefined,rewrite(declared,'J2',{'Mid X':'30.0mm'})))
    check(B,k+'声明不能掩盖表内镜像标记',mirror.state==='pending'&&one(mirror).notes.some(t=>t.includes('镜像')))
    const unsure=compareBatch(a,'site',{...old,source:{...old.source,angle:'unknown'}})
    check(B,k+'基准不明时工具候选不提供可误算的坐标，条件明确时附元件原点和中心',
       !('mx' in unsure.selectedRows.current)&&!('x' in unsure.selectedRows.prior)&&
       compareBatch(a,'site',old).selectedRows.prior.x===30.8&&moved.follow.some(t=>t.includes('制板文件')))
    const angle=open(pair(undefined,rewrite(position,'J2',{Rotation:'-270'})))
    const rotated=open(pair(undefined,rewrite(position,'J2',{Rotation:'180'})))
    check(B,k+'同旋转定义归一化整圈。实际转角变化单列',angle.state==='local'&&one(rotated).changes[0].key==='angle')
    const solo=open(asIs),all=open(asIs,'board')
    check(C,k+'仅 J2 已查字段一致，仍有局部范围提示，无整批结论',
      solo.state==='local'&&!solo.count&&solo.rows.length===1&&solo.follow[0].includes('尚未检查')&&!solo.production)
    check(C,k+'整板核对 30 位置、16 行、27 个纯贴片标记，H1、H2、J1 仅请工艺确认',
      all.count.positions===30&&all.count.lines===16&&all.count.smd===27&&all.count.fitted===30&&
      all.rows.length===30&&same(all.pending.sort(),['H1','H2','J1'])&&same(all.count.manual.sort(),['H1','H2','J1'])&&
      !all.affected.length&&all.state==='pending'&&all.rows.every(t=>t.fitted))
    const elsewhere=pair(undefined,rewrite(position,'C8',{'Mid Y':'5.125mm'}))
    check(C,k+'只查 J2 不能排除 C8 有变化，扩至整板才发现另一处偏差',
      open(elsewhere).state==='local'&&same(open(elsewhere,'board').affected,['C8']))
    const altered=structuredClone(p)
    altered.omitted=['J2']
    const variant=compareBatch(anchor(altered,'J2'),'board',asIs).report
    check(C,k+'本批 J2 改为选配不装，不篡改贴片标记总数',
      one(variant).fitted===false&&one(variant).changes[0].key==='fitted'&&
      variant.count.smd===27&&variant.count.fitted===29&&same(variant.count.notFitted,['J2'])&&variant.files.includes('钢网复核'))
    const another=compareBatch(anchor(p,'C8'),'site',pair(undefined,rewrite(position,'C8',{'Mid Y':'5.125mm'}))).report
    check(C,k+'换 C8 及 Y 值仍按原数据推导，整行数量不拿来替代位号',
      one(another).changes[0].key==='my'&&one(another).changes[0].delta===-.98&&one(another).lines.bom===3)
    ;(logs.comparisons??=[]).push({db:ctx.kind,missing:project(missing),shift:project(moved),unknown,
       same:project(solo),whole:project(all),variant:project(variant),other:project(another)})
 })
}

function unpackReview(file){
 assert.equal(digest(bytes(file)),file.sha256)
 const packed=unzipSync(bytes(file))
 const body=k=>Buffer.from(packed[k]).toString('utf8')
 const m=JSON.parse(body('manifest.json'))
 assert.deepEqual(Object.keys(packed).sort(),['manifest.json','review.json','本批变化清单.txt'])
 assert.equal(m.schema,'boardpilot.assembly-changes.1')
 for(const [key,info]of Object.entries(m.files)){
   assert.equal(digest(packed[key]),info.sha256)
   assert.equal(packed[key].length,info.bytes)
 }
 return {m,txt:body('本批变化清单.txt'),doc:JSON.parse(body('review.json'))}
}
async function changes(ctx){
 await exercise(ctx,async(h,v,k)=>{
   const {db,p,anchor,apply}=repo(h,v)
   await fresh(v,'跨批次核对')
   const r=await select(v,'J2')
   const a=anchor(p,'J2'),{two,asIs,corrected,old,bom,pair,position}=example(a)
   const oldPack=await issue(v)
   const previewPack=spec(v,r,'board',oldPack)
   const before=await preview(v,previewPack)
   const x=one(before.value)
   check(D,k+'工作台实际导出的装配评审包 · 29 个实装位置和 J2 明确不装，不把两表没有列出当作工厂事实',
     before.value.prior.hash===digest(bytes(oldPack.archive))&&before.value.tables.oldPosition.entries===29&&
     x.was===false&&x.fitted&&x.lines.skipped===2&&x.changes[0].key==='fitted'&&
     before.value.files.includes('钢网复核')&&before.value.limits.bare.includes('不能判定')&&before.value.limits.assembly.includes('仅供评审'))
   const kept=await keep(v,previewPack,before.proof)
   const skip=await reopen(v,kept,'skipped')
   check(D,k+'追到 DNP.csv 原行，不用名称猜历史来源',skip.record.text.includes('J2')&&skip.record.file==='DNP.csv'&&skip.record.line===2)
   const corrupt=fn=>{
     const f=unzipSync(bytes(oldPack.archive))
     fn(f)
     return {archive:csvFile(oldPack.archive.name,zipSync(f))}
   }
   const wrongBoard=corrupt(f=>{
     const m=JSON.parse(Buffer.from(f['manifest.json']))
     f['manifest.json']=Buffer.from(JSON.stringify({...m,board:'different'}))
   })
   const wrongRow=bom.split('\n').map((s,i)=>s+'\t'+(i?'wrong':'Board')).join('\n')
   const invalid=[
      ['同名异板 ZIP',wrongBoard],['错误板号声明',{...asIs,source:{...asIs.source,board:'other'}}],
      ['同名异图页',{...asIs,source:{...asIs.source,doc:'other'}}],['同名但表内板号冲突',pair(wrongRow)],
      ['列名大小写不同的板号冲突',pair(wrongRow.replace('Board','board_ID'))],
      ['未能识别的 DNP 列',pair(wrongRow.replace('Board','DNP'))],
      ['两表位号大小写冲突',pair(undefined,rewrite(position,'J2',{Designator:'j2'}))],
      ['移除证据文件',corrupt(f=>delete f['evidence.json'])],
      ['修改坐标原行',corrupt(f=>f['position.csv'][25]^=1)],
      ['同名大小写冲突',corrupt(f=>f['bom.csv']=f['BOM.csv'])],
      ['截断包',{archive:csvFile('评审包.zip',bytes(oldPack.archive).subarray(0,100))}],
      ['额外路径',corrupt(f=>f['outside/second/file']=Buffer.from('duplicate'))],
      ['额外下单字段',{...asIs,submitOrder:true}],
      ['重名坐标',pair(undefined,position+'\n'+position.split('\n')[17])],
      ['重复物料',pair(bom+'\n'+bom.split('\n')[7])],
      ['表内重复列',pair(bom.replace('Comment','Designator'))],
      ['BOM 错误数量',pair(rewrite(bom,'J2',{Quantity:'2'}))],
      ['伪造路径',{...asIs,position:{...asIs.position,name:'../position.csv'}}],
      ['错误的坐标表',pair(undefined,bom)]]
   for(const [label,files]of invalid)await refuse(D,k+label+' 被拦截',()=>preview(v,spec(v,r,'site',files)),stale)
   await refuse(D,k+'预览摘要不能批准不同资料',()=>keep(v,spec(v,r,'site',two),before.proof),stale)
   const zip=await pack(v,kept)
   const {doc,txt,m}=unpackReview(zip)
   check(D,k+'变化清单含受影响位号、确切行号、重出文件及工艺待办，未附生产文件或提交订单',
     m.proof===kept.batchProof&&txt.includes(doc.prior.gerber)&&txt.includes(doc.current.pcb)&&doc.prior.gerber!==doc.prior.reviewGerber&&!m.production&&!m.orderPlaced&&txt.includes('BOM')&&txt.includes('第 8 行')&&txt.includes('第 18 行')&&
     txt.includes('钢网')&&txt.includes('裸板单独')&&txt.includes('H1')&&same(doc.affected,['J2'])&&doc.rows.length===30&&
     !doc.production&&!doc.orderPlaced&&!zip.production&&!zip.orderPlaced&&!h.runs.length)
   await refuse(D,k+'未确认导出拒绝',()=>pack(v,kept,{confirm:false}),stale)
   await refuse(D,k+'不同的清单不能复用摘要',()=>pack(v,kept,{proof:'other'}),stale)
   assert.equal((await pack(v,kept)).sha256,zip.sha256)
   const concurrent=spec(v,r,'site',old),pending=await preview(v,concurrent)
   const both=spec(v,r,'site',two),first=await keep(v,both)
   await refuse(E,k+'另一个对照已落库，晚到的确认需要重查',()=>keep(v,concurrent,pending.proof),stale)
   const duplicate=await keep(v,both)
   check(E,k+'重复确认只保留一份记录，首次差异含料号和中心位置',
     duplicate.id===first.id&&same(one(snap(first)).changes.map(x=>x.key),['supplier','mx']))
   const fixed=await keep(v,spec(v,first,'site',corrected))
   const q=snap(fixed)
   const row=one(q)
   check(E,k+'坐标已修正，只消除已核实的中心 X，料号差异、钢网、制板与实机工艺仍待核',
     q.diff.cleared.length===1&&q.diff.cleared[0].key==='mx'&&q.diff.open===1&&!q.diff.unverified&&
     same(row.changes.map(t=>t.key),['supplier'])&&same(q.files,['BOM'])&&fixed.amendment&&
     q.limits.bare&&q.limits.assembly.includes('钢网')&&!q.production)
   const missing=await keep(v,spec(v,first,'site',{...corrected,position:null}))
   check(E,k+'修订稿缺坐标文件，不能把未知算作已修正',!snap(missing).diff.cleared.length&&snap(missing).diff.unverified===1)
   const again=await keep(v,spec(v,missing,'site',{...corrected,source:{...corrected.source,angle:'unknown'}}))
   const final=await keep(v,spec(v,again,'site',corrected))
   check(E,k+'连续两次缺证据，仍能看到 J2 吸取中心 X，直至资料可比才消除',
     same(snap(again).diff.outstanding,[{ref:'J2',field:'吸取中心 X'}])&&
     snap(again).diff.unverified===1&&snap(again).diff.open===1&&
     snap(final).diff.cleared[0].key==='mx'&&!snap(final).diff.unverified&&snap(final).diff.open===1)
   const orig=await reopen(v,first,'oldPosition')
   const revised=await reopen(v,fixed,'oldPosition')
   const historic=unpackReview(await pack(v,first))
   const correction=unpackReview(await pack(v,fixed))
   check(E,k+'历史原行仍为 30.0，修订稿另存为 30.8，旧清单标明历史，保留未核项',
     orig.archive&&orig.record.text.includes('30.0mm')&&revised.record.text.includes('30.8mm')&&
     orig.record.hash!==revised.record.hash&&historic.m.historic&&historic.txt.includes('+0.8 mm')&&
     correction.txt.includes('已复核消除')&&correction.doc.diff.open.length===1)
   ;(logs.packages??=[]).push({db:ctx.kind,historySource:before.value.prior.hash,
      verified:zip.sha256,manifest:m,summary:project(doc),prior:historic.m,
      previousLine:orig.record.line,after:correction.doc.diff,blocked:invalid.map(x=>x[0]),sent:h.runs.length})
   ctx.retainedBatch={blob:fixed.batchBlob,proof:fixed.batchProof,prior:first.batchBlob,origin:first.id}
   try{
     await save(v,'请别动我的草稿')
     const altered=structuredClone(p)
     altered.omitted=['J2']
     await apply(altered,'本批改为选配 · 历史仍可看')
     await refuse(E,k+'当前板的新选择不能冒充旧对照',()=>preview(v,both),stale)
     const q=await keep(v,spec(v,kept,'board'))
     check(E,k+'对原装配包按本版重新读取，J2 两批都不装，保留原件、旧判断及草稿',
       one(snap(q)).was===false&&one(snap(q)).fitted===false&&!one(snap(q)).changes.length&&
       snap(q).count.fitted===29&&(await read(v)).thread.ui.draft==='请别动我的草稿'&&one(snap(kept)).fitted)
     const oldref=await reopen(v,first,'bom')
     check(E,k+'换版仍可查看历史物料原行，明确标注历史',oldref.archive&&oldref.record.line===8)
     await fresh(v,'另一条对话')
     await refuse(E,k+'不从另一会话借原件',()=>reopen(v,first,'bom'),stale)
     await refuse(E,k+'不从另一会话导出清单',()=>pack(v,kept),stale)
     await refuse(E,k+'不从其他会话追溯上批资料',()=>preview(v,spec(v,first,'board')),stale)
   }finally{await apply(p,'恢复装配范围')}
 })
}

async function tools(ctx){
 const h=localHost()
 enableTools(h)
 await serve(ctx,h,async(origin,v)=>{
   const {db,p,anchor}=repo(h,v)
   const k=ctx.kind+' · '
   let last=null
   for(const [size,mode] of [['site','batchSite'],['board','batchSite'],['board','batchBoard']]){
     const label=k+size+' / '+mode+' · '
     await fresh(v,'装配边界 '+mode)
     const a=anchor(p,'J2')
     const {two,corrected}=example(a)
     const ss={...two,source:{...two.source,name:'PRIVATE-SOURCE-79'}}
     const r=await select(v,'J2')
     const kept=await keep(v,spec(v,r,size,ss))
     const ref=kept.refs[0]
     const text=historyPrompt
     await save(v,text,'J2',[ref])
     const d=await raw(v,text),selection=[{proof:ref.proof,mode}]
     const opt={session:d.session,selection}
     const grant={...opt,tools:true}
     await refuse(F,label+'禁止用普通附件绕过工具许可',()=>work(v,'previewDialog',opt),denied)
     if(size==='site')await refuse(F,label+'单点尚未查整板，不能取得整批范围',
        ()=>work(v,'previewDialog',{...grant,selection:[{proof:ref.proof,mode:'batchBoard'}]}),stale)
     assert.throws(()=>previewSelection(db,p,{...grant,thread:v.group.thread.id},
        {ready:true,session:d.session,version:'unverified'}),denied)
     const approved=await work(v,'previewDialog',grant)
     const target=await send(v,{...d,...grant,digest:approved.digest,fresh:true})
     const peer=await waitFor(()=>h.runs.find(row=>row.job.id===target.attempt&&row.engine.turn))
     const rpc=h.clients.get(target.attempt)
     check(F,label+'用户原话首包，没有数量、板上关系、位号答案或预附表格',
        same(peer.input,[{type:'text',text}])&&job(ctx,target).tools.calls.length===0&&!job(ctx,target).context.facts)
     const t0=Date.now()
     const found=await rpc.call(1,'find_objects',{})
     const handle=found.objects[0].handle
     const query=(id,relation,h=handle)=>rpc.call(id,'inspect_related',{handle:h,relation})
     const out=await query(2,'history'),snap=await query(3,'assembly')
     const before=await query(4,'history',snap.next)
     const no=await Promise.all([query(5,'nets'),query(6,'path'),query(7,'usage'),query(8,'history',last||'invalid'),
       rpc.call(9,'inspect_related',{handle,relation:'history',board:true})])
     const received=JSON.parse(JSON.stringify([found,snap,before],(k,x)=>['handle','next'].includes(k)?null:x))
     const actual={component:snap.component,assemblyCheck:snap.assemblyCheck,priorCheck:before.priorCheck}
     check(F,label+'按上次返回的新编号读对照，实收逐字段匹配预览，隐藏文件名和自定义备注',
       found.objects.length===1&&found.objects[0].label==='J2'&&before.status==='ok'&&snap.status==='ok'&&
       same(approved.facts,[actual])&&!/PRIVATE-SOURCE|\.csv|Datasheet|board\.h|SDA1|\/\//.test(JSON.stringify(received))&&
       !snap.priorCheck&&actual.priorCheck.results[0].movement[0].delta===.8&&!before.priorCheck.orderPlaced)
     check(F,label+'不能直接读历史、查价、查电路、添加整板参数或跨轮',
       [out,...no].every(t=>t.status==='outside_scope'&&!t.sourceId&&!t.assemblyCheck&&!t.priorCheck))
     if(mode==='batchBoard')check(F,label+'另行核准整板后可以查全板的 30 个位置和 3 个非纯贴片标记',
        actual.assemblyCheck.count.positions===30&&actual.priorCheck.results.length===30&&actual.assemblyCheck.count.manual.length===3)
     else check(F,label+'不论底层记录范围，单点不出现整板汇总、邻件或工艺位号',
        !actual.assemblyCheck.count&&actual.priorCheck.results.length===1&&
        !/H1|H2|"J1"|"C8"|positions|notFitted/.test(JSON.stringify(received)))
     const j=job(ctx,target)
     ;(logs.batchWire??=[]).push({kind:ctx.kind,size,mode,initial:peer.input,approved:approved.facts,received,turn:j.turn,
       ms:Date.now()-t0,receipts:j.tools.calls.map(t=>[t.name,t.callKey,t.hash,t.output.status])})
     last=snap.next
     peer.finish('本机协议回放')
     await rpc.finished
     await waitFor(()=>job(ctx,target)?.state==='returned')
     const get=(index,edge,line)=>work(v,'dialogRecord',{...scope(target),request:target.request,index:0,proof:ref.proof,
       related:{callKey:j.tools.calls[index].callKey,edge:'batch-'+edge,line}})
     const bom=await get(2,'bom',8),old=await get(3,'oldPosition',18)
     check(F,label+'只从读过的当批、历史回执直达对应原行，收尾无授权',
       bom.value.original.includes('C160404')&&old.value.original.includes('30.0mm')&&!grants(ctx)&&
       (await query(10,'history',last)).status==='closed')
     await refuse(F,label+'不可混用原件凭据',()=>get(2,'oldBom',8),stale)
     await refuse(F,label+'不可调取未读的其他位号',()=>get(3,'oldPosition',17),stale)
     await keep(v,spec(v,kept,size,corrected))
     await refuse(F,label+'修订稿保存后旧工具回执不能指到新资料',()=>get(3,'oldPosition',18),stale)
     assert.throws(()=>batchProjection(anchorSource(db,p,ref.thread,ref),mode),stale)
   }
 })
}

async function screen(ctx,views=[[1280,720],[1440,900],[390,844]]){
 await exercise(ctx,async(h,v,k,origin)=>{
   const {db,p,anchor}=repo(h,v)
   const draft='先确认上批贴装工艺，再核钢网和制板版次'
   for(const [width,height] of views){
     const label=ctx.kind+'-'+width
     await fresh(v,'改版和装配 · '+width)
     const ex=example(anchor(p,'J2'))
     const zip=await issue(v)
     await ask(v,historyPrompt,'J2',[await select(v,'J2')])
     await localPage(origin,async(page,shot)=>{
       const box=page.getByLabel('对话草稿')
       const form=page.getByLabel('装配对照资料')
       const result=page.getByLabel('J2 装配对照')
       const file=f=>({name:f.name,mimeType:f===zip.archive?'application/zip':'text/plain',buffer:bytes(f)})
       const send=async(input,n)=>{
         if(input.archive){
           await click(form,'已有装配评审包？选 ZIP')
           await form.getByLabel('装配评审包 ZIP').setInputFiles(file(input.archive))
         }else{
           await form.getByLabel('物料表 BOM').setInputFiles(file(input.bom))
           await form.getByLabel('坐标表').setInputFiles(file(input.position))
           await form.getByLabel('来源与版次').fill(n===1?'首批 A2':'上批修订 A3')
           await form.getByLabel('装配版本').fill('标准版')
           for(const opt of await form.getByRole('checkbox').all())await opt.check()
         }
         await click(form,'预览变化')
         await button(form,'保留本次对照').waitFor()
         const preview=await form.innerText()
         if(n===1){
           await shot(label+'-preview')
           check(G,k+width+' · 选两份表，预览显示 +0.8 mm 和料号，不自动保留或外发',
             !await result.count()&&preview.includes('+0.8 mm')&&preview.includes('C987654')&&!h.runs.length)
         }
         await click(form,'保留本次对照')
         await result.nth(n-1).waitFor()
         await form.waitFor({state:'hidden'})
         return result.nth(n-1).innerText()
       }
       const verify=async(el,name,line,expected,tag)=>{
         await box.evaluate(e=>{e.focus();e.setSelectionRange(1,7,'backward')})
         await click(el,name)
         const panel=page.getByLabel('装配对照原件')
         await panel.waitFor()
         const match=(await panel.innerText()).includes('第 '+line+' 行')&&
            (await panel.locator('pre').first().textContent())===expected
         if(tag)await shot(label+'-'+tag)
         await click(page,'关闭并返回原句')
         await page.waitForFunction(()=>document.activeElement?.tagName==='TEXTAREA')
         check(G,k+width+' · '+name+' 一次直达，返回原稿与原选区',
           match&&same(await box.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,e.selectionDirection]),[draft,1,7,'backward']))
       }
       page.setDefaultTimeout(8500)
       try{
         await box.fill(draft)
         await click(page,'对照上批装配')
         const site=await send(ex.two,1)
         check(G,k+width+' · 留在同一对话，标明本次版本、单点和其余待核',
           site.includes('只核对 J2')&&site.includes('裸板')&&site.includes(p.rev)&&site.includes('吸取中心 X'))
         await verify(result.first(),'本批 BOM 第 8 行',8,ex.bom.split('\n')[7],'bom')
         await verify(result.first(),'本批坐标 第 18 行',18,ex.position.split('\n')[17],'xy')
         await verify(result.first(),'对照坐标 第 18 行',18,bytes(ex.two.position).toString().split('\n')[17],'prior')
         await click(result.first(),'继续查整板')
         const whole=await result.nth(1).innerText()
         await shot(label+'-board')
         check(G,k+width+' · 整板实装、三处工艺和本次差异',
           ['30 个位置','BOM 16 行','27 处纯贴片','H1','H2','J1','另核工艺','+0.8 mm'].every(x=>whole.includes(x)))
         const [download]=await Promise.all([page.waitForEvent('download'),click(result.nth(1),'下载本批变化清单')])
         const files=unzipSync(readFileSync(await download.path()))
         const r=JSON.parse(Buffer.from(files['review.json']))
         check(G,k+width+' · 下载的本批变化清单可打开，未带生产文件或订单',
           r.rows[0].changes.length===2&&r.rows.length===30&&r.orderPlaced===false&&
           Object.keys(files).length===3&&!!files['本批变化清单.txt']&&!!files['manifest.json'])
         await click(result.nth(1),'复核修订稿')
         const now=await send(ex.corrected,3)
         await shot(label+'-corrected')
         check(G,k+width+' · 复核修订稿只消除吸取中心 X，旧表仍可访问',
           now.includes('已复核消除')&&now.includes('J2 吸取中心 X')&&now.includes('仍有 1 项差异')&&
           now.includes('供应商料号')&&(await result.nth(1).innerText()).includes('历史记录'))
         await verify(result.nth(1),'对照坐标 第 18 行',18,bytes(ex.two.position).toString().split('\n')[17],'history')
         await click(result.nth(2),'复核修订稿')
         const prior=await send(zip,4)
         await shot(label+'-archive')
         check(G,k+width+' · 本地评审包明确列出不装，有不装原件和钢网待核',
           prior.includes('不装清单')&&prior.includes('钢网')&&prior.includes('不装 → 列入'))
         check(G,k+width+' · 没有横向溢出、写板或自动发送',
           !h.runs.length&&db.read(p.id).files.geometry.hash===p.files.geometry.hash&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
             [...document.querySelectorAll('.bpBatchReview,.bpBatchItem,.bpBatchBody')].every(x=>x.scrollWidth<=x.clientWidth+1)))
       }catch(e){console.log((await page.locator('body').innerText()).slice(-1250));await shot(label+'-error');throw e}
     },{viewport:{width,height},touch:width===390})
   }
 })
}
await suite('0.8.25','0.8.24','batches',{before:saved.before,upgraded:saved.upgraded,run:async(ctx,prep)=>{
 await baseline(ctx)
 await changes(ctx)
 await tools(ctx)
 await screen(ctx)
 await saved.restore(ctx,prep,(b,r,before,after)=>{
   const {blob,proof,prior,origin}=ctx.retainedBatch
   const data=readFileSync(join(r,'objects',blob))
   const record=JSON.parse(data)
   const earlier=readFileSync(join(r,'objects',prior))
   check(H,ctx.kind+' · 还原后修订稿来源和两次对照仍在，未消除的料号差异可复查',
     blob===digest(data)&&record.proof===proof&&record.origin===origin&&digest(earlier)===prior&&
     JSON.parse(earlier).documents.oldPosition[17].includes('30.0mm')&&record.report.diff.open[0].key==='supplier'&&
     record.documents.oldPosition[17].includes('30.8mm'))
   check(H,ctx.kind+' · 恢复原件与原库摘要一致',b!==r&&
     same(before.key,after.key)&&same(before.totals,after.totals)&&same([...before.objects].sort(),[...after.objects].sort())&&
     same([...before.sessionKeys].sort(),[...after.sessionKeys].sort())&&after.warnings.authorizations===0)
 },{changedInputs:true})
}})
