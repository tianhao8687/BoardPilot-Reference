import {compareSilk,compareDetail,checkReplay,checkSelection,visibleCandidate} from './candidates.mjs'
import {bindTargets,availableTarget,claimTarget,verifyTarget,closeTarget,mismatch} from './target.mjs'
import{silkCatalog,silkPreview,relativeSilk,checkedSilk,workEpoch,advanceEpoch}from'./silk.mjs'
import{inspectFills}from'../routing/fill.mjs'
import{routeCatalog}from'../routing/catalog.mjs'
import{planRoutes,reverseRoutes,verifyTracks}from'../routing/plan.mjs'
import{join,resolve,dirname}from'node:path'
import{mkdirSync,existsSync,writeFileSync,readFileSync,unlinkSync,lstatSync,realpathSync}from'node:fs'
import{setTimeout as wait}from'node:timers/promises'
import{check}from'../../core/sources.mjs'
import{now,id}from'../store.mjs'
import{jsonHash,snapshot}from'../agents/facts.mjs'
import{body,publicError,unique}from'../agents/ledger.mjs'
import{normalizeEntry,readTree,stableTree,manifest,copyTree,inspectTree,inspectBoardSnapshot,bindTree}from'./tree.mjs'
import{objects,buildPlan,checkedFields,invert}from'./proposal.mjs'
import{nativeProbe,aliveAt,useCopy,assertOwner}from'./bridge.mjs'
import{requireCurrent,verifyCopy}from'./compare.mjs'

import{checkLinked,newOrder,syncOrder,signature}from'./orders.mjs'
import{RevisionReader}from'./refresh.mjs'
import{sheetCatalog,sheetPlan,reverseSheet,padPlan,checkLive}from'./electrical.mjs'
import{readSheet,writeSheet,writePCBNetlist}from'./schematic.mjs'
import{verifyElectrical}from'./sheet-compare.mjs'
const active=new Set(['staging','applying','saving','reopening','verifying'])
const bounded=(s,n)=>typeof s==='string'&&s.length<n
const save=(db,j)=>{
 j.updated=now()
 syncOrder(db,j)
 db.data.native.save(j)
}
function fetchJob(db,key,jid){
 const v=db.data.native.plan(key,jid)
 return body(check(v,'SCOPE_DENIED · 此提案不在当前工程'))
}
function mark(db,j,kind,data={}){
 db.data.native.record(j.id,now(),kind,data)
}
function publicJob(j,details=false){
 const {entry,secret,witness,copy,material,grant,receipt,plan,tree,...info}=j
 return {...info,tree:details?tree:{index:tree.index,hash:tree.hash,pathKey:tree.pathKey,bytes:tree.bytes,count:tree.files.length},plan,
   copy:['review','split'].includes(j.state)?copy:null,receipt:details?receipt:receipt&&{status:receipt.status,reason:receipt.reason,drc:receipt.drc,rats:receipt.rats,issues:receipt.issues,production:false,poses:receipt.poses},
   allowed:grant?{id:grant.id,at:grant.at,expires:grant.expires,used:grant.used,withdrawn:grant.withdrawn}:null}
}
function lockFolder(){
 const dir=resolve('lab','native-locks')
 mkdirSync(dir,{recursive:true})
 check(!lstatSync(dir).isSymbolicLink()&&realpathSync.native(dir).toLowerCase()===dir.toLowerCase(),'独占目录不是本机真实路径')
 return dir
}
function lockName(j){return join(lockFolder(),j.tree.pathKey+'.lease')}
function assertLease(db,j){
 const lease=db.data.native.lease(j.tree.pathKey)
 check(lease?.job===j.id&&lease.generation===j.generation&&lease.secret===j.secret&&readFileSync(lockName(j),'utf8')===j.secret,'LEASE_LOST · 写入者或租约代次变化，已冻结')
 return lease
}
function lock(db,j){
 const prev=db.data.native.lease(j.tree.pathKey)
 check(!prev?.job,'LEASE_BUSY · 此源目录已有任务，超时也须先对账')
 j.generation=(prev?.generation||0)+1
 j.secret=id()
 try{writeFileSync(lockName(j),j.secret,{flag:'wx',flush:true})}catch{throw Error('LEASE_BUSY · 另一个工作台使用该目录或前次未对账')}
 try{
  db.data.native.acquire(j.tree.pathKey,j.id,j.generation,j.secret,new Date(Date.now()+300000).toISOString())
 }catch(e){unlinkSync(lockName(j));throw e}
}
function release(db,j){
 assertLease(db,j)
 db.data.native.release(j.tree.pathKey,j.id,j.generation)
 unlinkSync(lockName(j))
}
function strictCopyRoot(db,j){
 const root=resolve(db.root,'native-copies')
 mkdirSync(root,{recursive:true})
 check(!lstatSync(root).isSymbolicLink()&&realpathSync.native(root).toLowerCase()===root.toLowerCase(),'副本目录不安全')
 check(/^[a-f0-9-]{36}$/.test(j.copyId),'无效副本标识')
 return join(root,j.copyId)
}
function backed(db,tree){
 for(const f of tree.files)check(db.put(tree.data.get(f.name))===f.hash,'基线快照失败')
 return manifest(tree)
}
function restored(db,j){return {...j.tree,data:new Map(j.tree.files.map(f=>[f.name,db.get(f.hash)]))}}
function indexOf(tree,p,previous){
 if(!previous)return bindTree(tree,p)
 const index=inspectTree(tree,{board:p.board,doc:p.g.doc})
 check(index.doc===p.index.doc&&p.index.board===p.board,'WRONG_BOARD · 正在查看另一块板卡')
 return index
}
function install(db){
 db.data.schema.installNative()
 db.transaction(()=>{
   for(const v of db.data.native.interrupted()){
      const j=body(v)
      if(j.state==='approved'){j.state='revoked';j.grant.withdrawn=now();j.reason='工作台重开，未消费批准已撤销'}
      else {j.state='uncertain';j.reason='工作台中断。请核对原副本，未重复派发'}
      save(db,j);mark(db,j,'restart',{state:j.state})
   }
 })
}
const logs=(db,j)=>db.data.native.history(j.id).map(row=>({...row,body:body(row)}))
export class NativeJobs{
 constructor(db,desktop,flags={}){
    this.db=db;this.desktop=desktop;this.sources=new Map();this.running=new Map()
    this.checkpoint=flags.checkpoint||(()=>{})
    this.clock=flags.clock||Date.now
    this.editor=flags.editor||useCopy
    // The public launcher provides neither of these host capabilities.
    // A directory token alone must never enable a dialog proposal.
    this.silkHost=flags.silkHost&&flags.editor?flags.silkHost:null
    this.probe=this.silkHost?.probe||nativeProbe
    this.alive=this.silkHost?.aliveAt||aliveAt
    install(db)
    this.revisions=new RevisionReader(this)
 }
 async close(){await Promise.allSettled(this.running.values())}
 history(key){
   const db=this.db
   const rows=db.data.native.recent(key)
   const p=db.read(key)
   return {jobs:rows.map(body).filter(j=>visibleCandidate(db,p,j)).map(j=>publicJob(j)),head:db.data.native.currentRevision(key)||null,drift:db.option('desktop-drift:'+key,null)}
 }
 guard(p,sig){
   check(!this.db.option('desktop-drift:'+p.id,null),'STALE_BASE · 专业版现场曾发生变化，断开不能清除。请导入已保存的新版本')
   check(!this.desktop?.summary(p.id)?.drift,'STALE_BASE · 请先同步专业版现场')
   if(sig)check(p.seq===sig.seq&&snapshot(p).id===sig.base,'STALE_BASE · 工作台基线已改变，请重新建立提案')
   if(sig?.scope?.silk){
     const {epoch,thread}=sig.scope.silk
     check(epoch===workEpoch(this.db,p.id)&&!this.db.data.native.currentRevision(p.id),'STALE_BASE · 已切换工作基准，请重新提案。')
     if(!sig.scope.previewOnly){
       check(this.silkHost&&this.db.option('current')===p.id&&this.db.option('thread:'+p.id)===thread,'SCOPE_DENIED · 请在已核验的环境返回原对话。')
       const preview=fetchJob(this.db,p.id,sig.scope.preview)
       check(preview.state==='proposed'&&preview.digest===sig.scope.previewDigest&&signature(preview)===preview.digest,'SCOPE_DENIED · 原预览已撤销或变更。')
       check(visibleCandidate(this.db,p,preview),'SCOPE_DENIED · 请核对原提案的账号。')
       if(sig.scope.choice||preview.scope.silk.origin?.comparison)checkSelection(this.db,p,preview,sig.scope.choice,sig.scope.selection)
     }
   }
   if(sig?.scope?.linked)checkLinked(this.db,p,sig)
 }
 async inspect(p,d){
   checkedFields(d,['op','v','entry','previous','confirm','saved','scope','requestId'])
   check(d.confirm===true&&d.saved===true,'SCOPE_DENIED · 需确认仅在本机读取完整目录，已保存、关闭并允许另建副本')
   const db=this.db
   this.guard(p)
   let entry,previous
   if(d.previous){
     previous=fetchJob(db,p.id,d.previous)
     check(['review','split'].includes(previous.state)&&previous.copy&&!d.entry,'副本未通过核验，不能作为下一版来源')
     entry=normalizeEntry(previous.copy)
   }else entry=normalizeEntry(d.entry)
   const probe=await this.probe()
   check(probe.status==='ready','READ_ONLY · '+probe.message)
   check(!(await this.alive(entry)).length,'DIRTY_UNKNOWN · 源工程仍在编辑器。请自行保存并关闭，再建立完整基线。')
   const tree=await stableTree(entry)
   const idx=indexOf(tree,p,previous)
   check(db.read(p.id).seq===p.seq,'STALE_BASE · 工程已改变，请重新读取')
   const selected=new Set(p.index.files.map(f=>f.hash))
   const named=objects(idx)
   const token=id(),at=now()
   const s={id:token,project:p.id,seq:p.seq,base:snapshot(p).id,entry,hash:tree.hash,pathKey:tree.pathKey,previous:previous?.id,version:probe.version,expires:this.clock()+600000}
   this.sources.set(token,s)
   while(this.sources.size>32)this.sources.delete(this.sources.keys().next().value)
   db.audit(p.id,'native-inspect','完整目录 '+tree.index+' · '+tree.files.length+' 份文件，仅在本机核对',tree.hash)
   return {token,at,probe,source:manifest(tree),doc:idx.doc,board:idx.board,objects:named,electricalOnly:previous?.state==='split',schematic:sheetCatalog(tree,idx),
     viewer:p.index.files.length,preserved:tree.files.filter(v=>!selected.has(v.hash)).map(v=>v.name),manual:!!previous&&previous.receipt?.files.result!==tree.hash,
     types:idx.types,previous:s.previous,expires:s.expires}
 }
 async preview(key,seq,d){
   const db=this.db
   checkedFields(d,['v','op','token','ops','requestId','previewOnly','linked','inverse','repour','schematic','synchronize','routing','silkPreview'])
   const s=this.sources.get(d.token)
   check(s?.project===key&&s.expires>=this.clock(),'SCOPE_DENIED · 目录授权已过期或与项目不符')
   const tree=await stableTree(s.entry)
   check(tree.hash===s.hash&&tree.pathKey===s.pathKey,'STALE_BASE · 目录已变化，请重新读取')
   const p=db.read(key)
   this.guard(p,s)
   const idx=indexOf(tree,p,s.previous)
   let actions=d.ops,reverse,alternative,routePlan
   check([d.ops,d.inverse,d.schematic,d.synchronize,d.routing,d.silkPreview].filter(Boolean).length===1,'SCOPE_DENIED · 每次只允许一种动作范围')
   const previous=s.previous&&fetchJob(db,key,s.previous)
   if(previous?.state==='split')check((d.inverse||d.synchronize||d.schematic)&&tree.hash===previous.receipt.files.result,'SCOPE_DENIED · 未同步的版本只能处理图纸或另批同步。请先核对手改')
   if(d.routing){
     check(!previous||previous.state==='review'&&previous.receipt.files.result===tree.hash,'STALE_BASE · 选择完整核验版本再建线路提案')
     routePlan=planRoutes(idx,tree.files.find(t=>t.name===idx.name).hash,d.routing)
   }
   if(d.schematic)alternative=sheetPlan(tree,idx,d.schematic)
   if(d.synchronize){
     check(previous&&d.synchronize===previous.id,'SCOPE_DENIED · 仅可同步选定的上一步')
     alternative=padPlan(tree,idx,previous)
   }
   if(d.inverse){
     checkedFields(d.inverse,['job','ids'])
     check(d.inverse.job===s.previous&&!d.ops,'只可在已核验副本上另建反向提案')
     const prev=fetchJob(db,key,s.previous)
     if(prev.plan.mode==='route')routePlan=reverseRoutes(idx,tree,prev,d.inverse.ids)
     else if(prev.plan.mode==='schematic')alternative=reverseSheet(tree,idx,prev,d.inverse.ids)
     else if(prev.plan.mode==='pads'){
        check(d.inverse.ids?.length===2&&prev.plan.targets.every(t=>d.inverse.ids.includes(t.id)),'SCOPE_DENIED · 焊盘必须成对撤回')
        alternative=padPlan(tree,idx,prev,true)
     }else{
     const allow=prev.plan.ops.filter(t=>d.inverse.ids?.includes(t.id))
     check(allow.length&&allow.length===d.inverse.ids.length,'请精确选择需要反向比较的对象')
     actions=invert({...prev.plan,ops:allow},idx);reverse=prev.id
     }
   }
   let previewOnly=!!d.previewOnly
   if(d.linked){
     const req=body(check(db.data.requests.linked(key,d.linked),'SCOPE_DENIED · 委托不属于本工程'))
     check(req.baseline.id===s.base,'STALE_BASE · 委托基线已变化')
     previewOnly=previewOnly||req.plan.preview||req.plan.constraints.some(t=>t.key==='board')
   }
   if(alternative){
     const all=[...(previous?.plan.tracked||previous?.plan.updates?.filter(t=>t.kind==='value')||[]),...alternative.updates.filter(t=>t.kind==='value')]
     alternative.tracked=[...new Map(all.map(({uid,ref})=>[uid,{uid,ref}])).values()]
   }
   if(alternative)check(!d.repour&&!d.linked,'SCOPE_DENIED · 电气修改需要独立提案与批准')
   if(routePlan)check(!d.linked&&!d.repour,'SCOPE_DENIED · 线路必须独立确认，自动附带相应铺铜重算')
   let silkScope
   if(d.silkPreview){
     check(this.silkHost&&!s.previous&&!d.repour&&!d.linked&&!previewOnly,'SCOPE_DENIED · 此环境只支持预览，未生成副本。')
     checkedFields(d.silkPreview,['job','digest','anchor','comparisonDigest'])
     const preview=fetchJob(db,key,d.silkPreview.job)
     check(preview.state==='proposed'&&preview.scope.previewOnly&&preview.scope.silk&&preview.digest===d.silkPreview.digest&&signature(preview)===preview.digest,'SCOPE_DENIED · 须核对本次预览。')
     this.guard(p,preview)
     const silk=preview.scope.silk
     checkedSilk(db,p,silk.ref,silk.thread)
     alternative=relativeSilk(idx,silk.ref,silk.move)
     check(jsonHash({...alternative,target:preview.plan.target})===jsonHash(preview.plan),'STALE_BASE · 目录与原预览不符。')
     check(visibleCandidate(db,p,preview),'SCOPE_DENIED · 请核对原提案的账号。')
     const choice=checkSelection(db,p,preview,d.silkPreview)
     silkScope={silk,preview:preview.id,previewDigest:preview.digest,...choice?{choice}:{}}
   }
   const plan=routePlan||alternative||buildPlan(idx,actions,{inverseOf:reverse,repour:d.repour})
   if(d.linked)checkLinked(db,p,{scope:{linked:d.linked},plan,tree,sourceJob:s.previous})
   const evidence=backed(db,tree)
   return unique(db,key,seq,d,cur=>{
     this.guard(cur,s)
     const j={id:id(),project:key,seq,base:s.base,tree:evidence,version:s.version,entry:s.entry,
       plan,created:now(),state:'proposed',copyId:id(),scope:{previewOnly,linked:d.linked||null,...silkScope},sourceJob:s.previous}
     bindTargets(db,cur,j)
     if(j.scope.choice){this.guard(cur,j);availableTarget(db,cur,j)}
     j.digest=signature(j)
     save(db,j);mark(db,j,'preview',{digest:j.digest,source:tree.hash,scope:j.scope})
     return {proposal:j.id,digest:j.digest}
   })
 }
 async handle(key,seq,d){
   check(d.v===1&&typeof d.op==='string','不支持的副本协议')
   const db=this.db,p=db.read(key)
   if(d.op==='history')return this.history(key)
   if(d.op==='silkCompare'){
     const result=unique(db,key,seq,d,cur=>{this.guard(cur);return compareSilk(db,cur,d)})
     if(result.replay){
       const {replay,...receipt}=result
       checkReplay(db,p,receipt)
     }
     return result
   }
   if(d.op==='silkComparison'){
     check(seq===p.seq,'STALE_BASE · 请刷新当前板卡。')
     return compareDetail(db,p,d,!!this.silkHost&&!this.desktop?.summary(key)?.drift)
   }
   if(d.op==='silkCatalog'){
     checkedFields(d,['op','v','thread','requestId'])
     this.guard(p)
     check(seq===p.seq,'STALE_BASE · 工程已变化。')
     return {objects:silkCatalog(db,p,d.thread),previewOnly:!this.silkHost}
   }
   if(d.op==='silkPreview'){
     checkedFields(d,['op','v','thread','ref','move','requestId'])
     return unique(db,key,seq,d,cur=>{
       this.guard(cur)
       const j=silkPreview(db,cur,d.thread,d.ref,d.move)
       return {proposal:j.id,digest:j.digest}
     })
   }
   if(d.op==='silkSource'){
     checkedFields(d,['op','v','job','digest','confirm','requestId'])
     return unique(db,key,seq,d,cur=>{
       const j=fetchJob(db,key,d.job),head=db.data.native.currentRevision(key)
       check(j.scope.silk&&d.confirm===true&&j.state==='review'&&head?.job===j.id&&j.digest===d.digest&&
         j.digest===signature(j)&&head.hash===j.receipt?.files.result&&j.receipt.reopened&&db.option('thread:'+key)===j.scope.silk.thread&&
         db.option('current')===key&&!db.data.native.activeJob(key),'SCOPE_DENIED · 只能从已核验的当前副本回到原件。')
       this.guard(cur,{seq:j.seq,base:j.base})
       const src=readTree(j.entry),dest=readTree(j.copy)
       check(src.hash===j.tree.hash&&src.pathKey===j.tree.pathKey&&dest.hash===head.hash&&dest.pathKey===j.material.key,'STALE_BASE · 原件或副本已变更，请人工核对。')
       bindTree(src,cur)
       db.data.native.removeHead(key)
       advanceEpoch(db,key)
       mark(db,j,'source.selected',{source:src.hash,retained:dest.hash})
       db.audit(key,'native-source','返回原工作基准，保留已生成副本',j.digest)
       return {original:src.hash,retained:dest.hash}
     })
   }
   if(['routeSketch','routeCatalog'].includes(d.op)){
      checkedFields(d,['op','v','requestId',...(d.op==='routeSketch'?['routing']:[])])
      check(p.seq===seq&&!this.history(key).drift,'STALE_BASE · 工程已变化，请先刷新资料')
      const geometry=p.files.geometry?.hash
      check(geometry,'MISSING_INPUT · 先导入含 PCB 图元的原始工程')
      const idx=inspectBoardSnapshot(p,db.get(geometry))
      if(d.op==='routeCatalog')return {catalog:routeCatalog(idx,geometry)}
      check(d.routing&&JSON.stringify(d.routing).length<=160000,'INVALID_ROUTE · 结构与走线输入过大或缺失')
      return {previewOnly:true,plan:planRoutes(idx,geometry,d.routing)}
   }
   if(['observe','acceptRevision','takeover'].includes(d.op))return this.revisions.handle(p,seq,d)
   if(d.op==='probe'){
      checkedFields(d,['op','v','requestId'])
      const v=await nativeProbe()
      if(this.closed)return v
      const binding=this.desktop?.summary(key)
      const windowAccess=binding?'readonly':null
      this.db.audit(key,'eda-probe',[v.status,v.version,windowAccess,v.message].filter(Boolean).join(' · '))
      return {...v,windowAccess}
   }
   if(d.op==='routeFill'){
      checkedFields(d,['op','v','job','confirm','requestId'])
      const j=fetchJob(db,key,d.job)
      check(p.seq===seq&&j.state==='review'&&j.plan.route&&d.confirm===true,'SCOPE_DENIED · 只读复核须指定已通过核验的走线副本')
      const a=readTree(j.entry),b=readTree(j.copy)
      check(a.hash===j.tree.hash&&a.pathKey===(j.recovery?.sourcePathKey||j.tree.pathKey)&&b.hash===j.receipt.files.result&&b.pathKey===(j.recovery?.copyPathKey||j.receipt.result.pathKey),'STALE_BASE · 原件或副本已改变，历史结果不可当作当前图形')
      return {fills:inspectFills(inspectTree(a,j.plan),inspectTree(b,j.plan),j.plan),source:a.hash,target:b.hash}
   }
   if(d.op==='detail'){
     const j=fetchJob(db,key,d.job)
     check(visibleCandidate(db,p,j),'SCOPE_DENIED · 请回原账号与对话核对。')
     return {job:{...publicJob(j,true),textPreviewOnly:!this.silkHost&&j.plan.ops?.some(a=>a.kind==='move_text')},events:logs(db,j)}
   }
   if(d.op==='inspect'){check(p.seq===seq,'STALE_BASE · 工程序号变化');return this.inspect(p,d)}
   if(d.op==='preview')return this.preview(key,seq,d)
   if(d.op==='reissue'){
      checkedFields(d,['v','op','job','digest','requestId','confirm'])
      return unique(db,key,seq,d,cur=>{
         const old=fetchJob(db,key,d.job)
         check(d.confirm===true&&old.scope.previewOnly&&old.scope.linked&&old.state==='proposed'&&old.digest===d.digest&&signature(old)===d.digest,'SCOPE_DENIED · 仅能从本项目已绑定的预览另立委托')
         this.guard(cur,old)
         check(this.silkHost||!old.plan.ops.some(x=>x.kind==='move_text'),'SCOPE_DENIED · 当前位置仅支持丝印预览。')
         availableTarget(db,cur,old)
         const tree=readTree(old.entry)
         check(tree.pathKey===old.tree.pathKey&&tree.hash===old.tree.hash,'STALE_BASE · 来源或依赖已变化')
         const j={id:id(),project:key,seq,base:old.base,tree:old.tree,version:old.version,entry:old.entry,plan:old.plan,
            created:now(),state:'proposed',copyId:id(),scope:{previewOnly:false,linked:old.scope.linked,preview:old.id},sourceJob:old.sourceJob}
         bindTargets(db,cur,j)
         j.scope.order=newOrder(db,cur,old,j)
         j.digest=signature(j)
         save(db,j);mark(db,j,'scope.fixed',{preview:old.id,digest:j.digest,scope:j.scope})
         return {proposal:j.id,digest:j.digest,request:j.scope.order}
      })
   }
   if(d.op==='reconcile')return this.reconcile(p,d)
   checkedFields(d,['v','op','job','digest','approval','requestId','confirm','acceptAncillary'])
   let run=null
   const res=unique(db,key,seq,d,cur=>{
      const j=fetchJob(db,key,d.job)
      check(j.digest===d.digest&&j.digest===signature(j),'STALE_BASE · 提案或操作摘要已改变')
      check(visibleCandidate(db,cur,j),'SCOPE_DENIED · 请回原账号与对话核对。')
      if(d.op==='revoke'){
        check(['proposed','approved'].includes(j.state)||active.has(j.state),'审批已失效或操作已结束')
        if(j.grant)j.grant.withdrawn=now()
        if(!active.has(j.state))j.state='revoked'
        else j.stop=true
        save(db,j);mark(db,j,'withdrawn',{stop:!!j.stop})
        return {state:j.state,stop:j.stop}
      }
      check(!db.data.sessions.switching(key),'SCOPE_DENIED · 正在核对交接。请等接收状态明确后再批准写入。')
      this.guard(cur,j)
      if(j.scope.order)check(!cur.observation?.conflict?.length&&!cur.observation?.properties?.length,'MISSING_INPUT · 当前工作版本仍有网表差异，不批准几何副本')
      check(!j.scope.previewOnly,'SCOPE_DENIED · 仅预览的提案不能转成写入许可')
      if(j.plan.ops?.some(action=>action.kind==='move_text')){
        check(this.silkHost,'SCOPE_DENIED · 当前环境只能预览丝印，不能从其他入口执行。')
        check(j.entry&&j.scope.selection,'SCOPE_DENIED · 此记录需重新核对原件和实施人。')
        const tree=readTree(j.entry)
        if(tree.hash!==j.tree.hash||tree.pathKey!==j.tree.pathKey)throw Error('STALE_BASE · '+mismatch(tree,j,inspectTree)+'，请重新预览。')
      }
      if(j.scope.silk){
        const src=readTree(j.entry)
        const {ref,move}=j.scope.silk
        check(jsonHash(relativeSilk(bindTree(src,cur),ref,move))===jsonHash(j.plan),'STALE_BASE · 文字或位移已变化。')
      }
      if(d.op==='approve'){
        check(j.state==='proposed'&&d.confirm===true&&(!j.plan.requiresAncillary||d.acceptAncillary===true),'SCOPE_DENIED · 须确认完整动作组和附属变化，批准不能复用')
        availableTarget(db,cur,j)
        j.grant={id:id(),digest:d.digest,at:now(),expires:new Date(this.clock()+300000).toISOString(),used:null,withdrawn:null,ancillary:!!d.acceptAncillary}
        j.state='approved';save(db,j);mark(db,j,'approved',j.grant)
        return {approval:j.grant.id,expires:j.grant.expires}
      }
      check(!j.replacedBy,'LEASE_BUSY · 此批准已被同一图元的执行命令取代。')
      check(d.op==='execute'&&d.confirm===true,'SCOPE_DENIED · 不允许直接修改或调用脚本')
      check(j.state==='approved'&&j.grant.id===d.approval&&j.grant.digest===j.digest&&(!j.plan.requiresAncillary||j.grant.ancillary)&&!j.grant.used&&!j.grant.withdrawn&&Date.parse(j.grant.expires)>this.clock(),'SCOPE_DENIED · 批准已消费、撤回、过期或不属于当前提案')
      claimTarget(db,cur,j)
      if(j.claimId)for(const row of db.data.native.interrupted()){
        const other=body(row)
        if(other.state!=='approved'||other.project!==key||other.id===j.id||
           !other.scope.selection?.keys.some(k=>j.scope.selection.keys.includes(k)))continue
        other.grant.withdrawn=now();other.state='revoked';other.replacedBy=j.id
        other.reason='同一图元已有执行命令，本次批准已失效。'
        save(db,other);mark(db,other,'choice.displaced',{winner:j.id})
      }
      lock(db,j)
      j.grant.used=now();j.state='staging'
      save(db,j);mark(db,j,'lease.acquired',{generation:j.generation,approval:j.grant.id,copy:j.copyId})
      run=j
      return {job:j.id,state:j.state,generation:j.generation}
   })
   if(run)this.schedule(run,false)
   return res
 }

 schedule(j,recover){
   const promise=this.process(j,recover).catch(e=>{
      const current=fetchJob(this.db,j.project,j.id)
      if(active.has(current.state)&&current.reconciliation===j.reconciliation&&this.db.data.native.leaseForJob(j.id)){
        j.state='uncertain';j.reason='对账未完成 · '+publicError(e)
        save(this.db,j);mark(this.db,j,'uncertain',{reason:j.reason})
      }
   }).finally(()=>this.running.delete(j.id))
   this.running.set(j.id,promise)
 }
 async reconcile(p,d){
   checkedFields(d,['op','v','job','digest','confirm','requestId'])
   const j=fetchJob(this.db,p.id,d.job)
   check(j.state==='uncertain'&&!this.running.has(j.id)&&d.confirm===true&&d.digest===j.digest&&signature(j)===j.digest,'SCOPE_DENIED · 仅允许复查当前不确定任务')
   assertLease(this.db,j)
   check(!j.copy||!(await this.alive(j.copy)).length,'SESSION_BUSY · 副本仍在编辑器中，请先核实远端已结束，不能重放写入')
   this.db.transaction(()=>{
     const latest=fetchJob(this.db,p.id,j.id)
     check(latest.state==='uncertain'&&!this.running.has(j.id),'已有对账正在进行')
     j.reconciliation=id();j.state='verifying';save(this.db,j);mark(this.db,j,'reconcile.started')
   })
   this.schedule(j,true)
   return {state:j.state}
 }
 async process(j,recover){
   const db=this.db
   const audit=(op,info={})=>mark(db,j,op,info)
   const verifyLease=(writing=false)=>{
     const v=assertLease(db,j)
     if(writing)check(Date.parse(v.expires)>this.clock()&&Date.parse(j.grant.expires)>this.clock(),'LEASE_EXPIRED · 等待核对')
     const live=fetchJob(db,j.project,j.id)
     check(active.has(live.state)&&live.reconciliation===j.reconciliation&&!live.stop&&!live.grant?.withdrawn&&live.digest===j.digest&&live.grant?.digest===signature(j),'SCOPE_DENIED · 本轮授权已撤销或发生变化')
     const p=db.read(j.project)
     this.guard(p,j)
     verifyTarget(db,p,j)
   }
   const step=(state,detail={})=>{verifyLease();j.state=state;save(db,j);audit(state,detail)}
   function settle(state,reason,free=true){
     db.transaction(()=>{
       const cur=fetchJob(db,j.project,j.id)
       if(!active.has(cur.state)||cur.generation!==j.generation||cur.reconciliation!==j.reconciliation)return
       if(cur.stop){j.stop=true;j.grant=cur.grant}
       j.state=state;j.reason=reason;j.finished=now()
       if(free){closeTarget(db,j);release(db,j)}
       if(state==='review'){
         db.data.native.saveHead(j.project,j.id,j.receipt.files.result)
         advanceEpoch(db,j.project)
       }
       save(db,j);mark(db,j,'finish',{state,reason,generation:j.generation})
       db.audit(j.project,'native-copy',reason,j.digest)
     })
   }
   let source,pre,attempted=false
   const entryState=async()=>{
      check(!(await this.alive(j.entry)).length,'DIRTY_UNKNOWN · 源工程处于打开状态，请先核对')
      const c=await stableTree(j.entry)
      check(c.hash===j.tree.hash&&c.pathKey===j.tree.pathKey,'STALE_BASE · 源工程或依赖已改变，原批准不再有效')
      return c
   }
   try{
     const probe=await this.probe()
     check(probe.status==='ready'&&probe.version===j.version,'READ_ONLY · 客户端版本或模式改变')
     if(j.plan.route)check(probe.docs?.some(t=>t.name==='PCB_PrimitiveLine'&&t.ok),'READ_ONLY · 当前专业版缺少直线修改接口')
     const base=strictCopyRoot(db,j)
     const copy=join(base,j.tree.index)
     const args={entry:copy,board:j.plan.board,doc:j.plan.doc}
     if(!recover){
       source=await entryState()
       verifyLease(true)
       const p=db.read(j.project)
       const idx=indexOf(source,p,j.sourceJob)
       const isolated=copyTree(source,base)
       j.copy=isolated.entry
       check(j.copy===copy,'SCOPE_DENIED · 副本目录不一致')
       j.material={initial:isolated.hash,key:isolated.pathKey}
       step('applying',{base:source.hash,hash:isolated.hash,sourcePath:source.pathKey,copyPath:isolated.pathKey})
       await this.checkpoint('before-open',j)
       await this.editor(args,audit,async native=>{
          pre=await native.inspect(!!j.plan.route)
          if(j.plan.route){
             const matched=verifyTracks(idx,pre.tracks)
             check(pre.drc?.state==='passed'&&pre.drc.totalCount===0&&pre.drc.failedItems===0&&pre.drc.violations?.length===0&&pre.rats?.total===0&&!pre.rats.hasMore&&pre.rats.items?.length===0,'DRC_BLOCK · 局部调整只处理已核对且无违规、无飞线的工程')
             audit('route.preflight',matched)
          }
          const observed=requireCurrent(pre,j.plan,idx)
          if(j.plan.page){
             pre.sheet=await readSheet(native,copy,j.plan.page,audit)
             const witness=checkLive(pre,pre.sheet,j.plan)
             audit('endpoints.checked',witness)
             if(j.plan.mode==='pads')await native.focusPCB()
          }
          j.witness=db.put(Buffer.from(JSON.stringify(pre)))
          verifyLease(true);save(db,j);audit('baseline',{poses:observed.poses,hash:j.witness})
          await this.checkpoint('before-send',j)
          if(j.plan.page){
             await entryState()
             verifyLease(true)
             check(Date.parse(j.grant.expires)>this.clock(),'SCOPE_DENIED · 许可过期')
             audit('electrical.intent',{page:j.plan.page,edits:j.plan.edits,changes:j.plan.updates,mode:j.plan.mode})
             attempted=true
             if(j.plan.mode==='schematic'){
                step('saving')
                const result=await writeSheet(native,copy,j.plan.page,j.plan.updates,audit)
                check(result.saved&&result.consistent,'SAVE_UNKNOWN · 未确认图纸已保存')
                await this.checkpoint('before-save-receipt',j,result)
                audit('saved',result)
             }else{
                const result=await writePCBNetlist(native,copy,j.plan.edits,audit)
                check(result.changed&&result.read.length===j.plan.edits.length&&result.read.every((r,i)=>r.net===j.plan.edits[i].to),'VERIFY_FAILED · 焊盘逐项回读与方案不同')
                audit('pads.checked',result)
             }
          }
          for(const track of j.plan.route?.actions||[]){
             await entryState()
             verifyLease(true)
             check(Date.parse(j.grant.expires)>this.clock(),'SCOPE_DENIED · 线路许可过期')
             audit('route.intent',{id:track.id,net:track.name,layer:track.layer,at:track.at,to:track.to,fields:track.fields})
             attempted=true
             const result=await native.route(track)
             audit('route.modified',result)
             await this.checkpoint('after-object',j,result)
          }
          for(const action of j.plan.ops){
             await entryState()
             verifyLease(true)
             check(Date.parse(j.grant.expires)>this.clock(),'SCOPE_DENIED · 许可过期')
             audit('intent',{id:action.id,kind:action.kind,from:action.at,to:action.to,fields:action.fields})
             attempted=true
             const receipt=await native.apply(action)
             await this.checkpoint('after-modify',j,receipt)
             audit('modified',receipt)
             await this.checkpoint('after-object',j,receipt)
          }
          verifyLease(true)
          if(j.plan.copper){
             await entryState();verifyLease(true)
             audit('repour.intent',{layers:j.plan.copper.layers})
             const result=await native.repour(j.plan.copper.layers)
             check(result?.ok,'REPOUR_UNKNOWN · 未能确认外层铺铜重算')
             audit('repoured',result)
          }
          if(j.plan.mode!=='schematic'){
          if(j.claimId){await entryState();verifyLease(true)}
          step('saving');audit('save.intent',{doc:j.plan.doc})
          const receipt=await native.save()
          await this.checkpoint('before-save-receipt',j,receipt)
          check(receipt.saved===true&&receipt.doc===j.plan.doc,'SAVE_UNKNOWN · 没有收到成功保存回执')
          audit('saved',receipt)
          }
          for(let i=0;i<45;i++){
            await wait(160)
            if(readTree(copy).hash!==isolated.hash)break
          }
          const disk=await stableTree(copy,430)
          check(disk.hash!==isolated.hash,'SAVE_UNKNOWN · 没有观察到文件变化')
          audit('flushed',{hash:disk.hash})
       })
       await this.checkpoint('after-save',j)
     }else{
       verifyLease()
       if(!j.copy||j.copy!==copy||!j.witness||!existsSync(copy)){
          settle('quarantine','未完成派发或缺少改前见证，本次保留隔离记录，不会补发。');return
       }
       source=restored(db,j)
       pre=JSON.parse(db.get(j.witness))
       check(!(await this.alive(copy)).length,'SESSION_BUSY · 现场任务终态未知')
       audit('reconcile.readonly',{witness:j.witness})
     }
     step('reopening',{recover})
     const tree=await stableTree(copy,400)
     check(tree.pathKey===j.material.key,'SCOPE_DENIED · 副本路径已改变')
     if(recover&&tree.hash===source.hash){settle('quarantine','没有观察到持久化修改，本次隔离，重新执行须重新批准。');return}
     const after=inspectTree(tree,args),before=inspectTree(source,args)
     const post=await this.editor(args,audit,async native=>{
        const result=await native.inspect(!!j.plan.route)
        if(j.plan.page)result.sheet=await readSheet(native,copy,j.plan.page,audit)
        return result
     })
     step('verifying')
     const final=await stableTree(copy)
     check(final.hash===tree.hash&&final.pathKey===tree.pathKey,'副本重开时内容发生变化')
     if(j.plan.page){
        j.receipt=verifyElectrical({source,result:final,plan:j.plan,pre,post})
        j.receipt.raw={before:j.witness,after:db.put(Buffer.from(JSON.stringify(post)))}
     }else j.receipt=verifyCopy({before,after,base:j.tree,tree:final,plan:j.plan,pre,post})
     if(j.plan.route||j.claimId)j.receipt.raw={before:j.witness,after:db.put(Buffer.from(JSON.stringify(post)))}
     if(j.scope.silk&&j.receipt.unknown?.length){
        j.receipt.status='quarantine'
        j.receipt.reason='重开后的检查范围不完整，保留隔离副本。'
     }
     j.receipt.reopened=now()
     j.receipt.result=manifest(final)
     j.receipt.recovered=recover
     audit('compared',{status:j.receipt.status,drc:j.receipt.drc.added,issues:j.receipt.issues,hash:final.hash})
     await this.checkpoint('before-publish',j)
     const sourceAfter=await entryState()
     if(j.claimId){
       j.receipt.original={before:j.tree.hash,after:sourceAfter.hash}
       audit('original.checked',j.receipt.original)
     }
     verifyLease()
     check(readTree(copy).hash===final.hash,'STALE_BASE · 交付前副本发生变化')
     settle(j.receipt.status,j.receipt.reason)
   }catch(e){
     const reason=publicError(e)
     const unknown=/REQUEST_TIMEOUT|TIMEOUT|SAVE_UNKNOWN|LEASE_LOST|LEASE_EXPIRED|超时|结果未知|UNCERTAIN|SESSION_BUSY/i.test(e.message)
     const stale=/STALE_BASE|DIRTY_UNKNOWN/.test(reason)
     if((j.claimId||j.scope.silk)&&j.state==='reopening'||unknown||recover&&/READ_ONLY/.test(reason)){
        settle('uncertain','冻结副本，等待对账。'+reason,false)
     }else settle(stale?'stale':attempted||j.copy?'quarantine':'blocked',reason)
   }
 }
}
