// Shared upgrade contract. Use a signed previous application and a fresh
// copy of the backed-up library. No editor or external provider is used.
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {check,refuse,logs,folder,running,version} from '../updates/helpers.mjs'
import {fresh,save,records} from './scenarios.mjs'
import {grants,outbox,select} from './gates.mjs'
import {current,transition,engineAt} from './workbench.mjs'
import {inventory,assertPreserved} from '../../server/updates/safety.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'
import {jsonHash} from '../../server/agents/facts.mjs'
import {binding} from '../../server/updates/library.mjs'

export function retained(F){
  const rootOf=(v,pointer)=>({project:v.p.id,board:v.p.board,doc:v.p.g?.doc??null,revision:v.p.rev,
    variant:v.p.variant,thread:v.group.thread.id,stamp:v.group.stamp,...pointer})
  const examine=(v,pointer,pick=false)=>v.call('inspectReference',{...rootOf(v,pointer),...pick?{pick:true}:{}})
  const copy=(v,op,fields)=>v.call('copy',{op,v:1,requestId:randomUUID(),...fields})
  async function before(v,ctx){
   const thread=await fresh(v,'上一版只读提案')
   const draft='请核对这个位移，暂时不要写入。'
   await save(v,draft)
   const {objects}=await copy(v,'silkCatalog',{thread})
   const ref=objects.find(o=>o.citation.ref==='BUS2').citation
   const {proposal}=await copy(v,'silkPreview',{thread,ref,move:{dx:1,dy:0,unit:'mm'}})
   const {job}=await copy(v,'detail',{job:proposal})
   check(F,ctx.kind+' · 上版保留 BUS2 只读预览和独立草稿',job.scope.previewOnly&&job.state==='proposed')
   return {thread,draft,proposal,digest:job.digest,tree:job.tree.hash}
  }
  async function previewRecord(v,s,label,workingCopy=null){
   const original=v.group.thread.id
   await select(v,s.thread)
   const {job}=await copy(v,'detail',{job:s.proposal})
   check(F,label+' · 引用同一份丝印，草稿和树摘要不变，旧预览无写入权',job.state==='revoked'&&job.digest===s.digest&&
     job.tree.hash===s.tree&&job.scope.previewOnly&&!job.grant&&!job.copy&&v.group.thread.ui.draft===s.draft)
   const approve=()=>copy(v,'approve',{job:s.proposal,digest:s.digest,confirm:true})
   if(workingCopy?.changedInputs===true){
     // A teaching input changed, then its bytes were restored. The project
     // revision must still advance. Require this specific rejection before
     // checking that no new grant or copy exists.
     check(F,label+' · 资料变体已推进工程序号',Number.isInteger(job.seq)&&v.p.seq>job.seq)
     await refuse(F,label+' · 旧预览被工程版本拦截',approve,/STALE_BASE · 工作台基线已改变，请重新建立提案/)
     const after=(await copy(v,'detail',{job:s.proposal})).job
     check(F,label+' · 序号变化未生成新许可或副本',after.state==='revoked'&&!after.grant&&!after.copy&&
       after.scope.previewOnly&&after.digest===s.digest&&after.tree.hash===s.tree)
   }else if(workingCopy){
     // After a verified copy replaces the original baseline, the stricter
     // revision check fires first. Require that exact head and rejection.
     const head=(await copy(v,'history')).head
     check(F,label+' · 仍为最后一次核验的副本，保留作业和文件摘要',
       head?.job===workingCopy.job&&head.hash===workingCopy.hash)
     await refuse(F,label+' · 原件已切换基准，旧预览不能签发',approve,/STALE_BASE · 已切换工作基准，请重新提案。/)
     const after=(await copy(v,'detail',{job:s.proposal})).job
     check(F,label+' · 旧预览没有新授权或新副本',after.state==='revoked'&&!after.grant&&!after.copy&&after.digest===s.digest)
   }else await refuse(F,label+' · 没有沿用旧版授权',approve,/仅预览|SCOPE_DENIED|许可/)
   await select(v,original)
  }
  async function restore(ctx,{earlier:s,g},inspectRestore=null,workingCopy=null){
   const {kind,pg}=ctx,profile=join(folder,'prior-restored-'+kind),root=join(profile,'data-v06')
   let backup,attempts
   await ctx.latest(async(origin,v)=>{
     attempts=ctx.rows('bp_attempts').length
     await previewRecord(v,s,kind+' · 重开',workingCopy)
     backup=(await transition(origin,'backup')).plan.backup
   })
   const b=inventory(join(backup,'v06'))
   await restoreExport(backup,root)
   const after=inventory(root)
   assertPreserved(b,after)
   if(inspectRestore)await inspectRestore(join(backup,'v06'),root,b,after)
   await running({profile},async origin=>{
     const dbname='prior_restored'
     const v=pg?await transition(origin,'postgres',pg.create(dbname)):await current(origin)
     await previewRecord(v,s,kind+' · 恢复',workingCopy)
     await select(v,g.thread)
     const rows=records(root,pg,dbname,'bp_attempts')
     const t=v.group.thread,price=v.group.turns.find(x=>x.id===g.turn)?.reply.purchase.rows[0]
     const pin=await examine(v,{...g.ref.pointer,expected:g.ref.proof})
     const q=await examine(v,{kind:'price',turn:g.turn,key:price.ref,record:price.rows[0].line,hash:price.file,part:price.rows[0].part,lot:price.lot})
     const state={kind,pg,root,dbname}
     check(F,kind+' · 还原到隔离新库，旧消息、引脚与原行不变。无自动补发',v.state.runtime.version===version&&
       v.state.storage.kind===kind&&binding(profile).path!==binding(ctx.profile).path&&
       (!pg||engineAt(profile).target.database===dbname)&&t.ui.refs[0].proof===g.ref.proof&&pin.citation.number==='43'&&
       pin.line===5&&q.line===2&&q.gap===160&&t.ui.draft===g.draft&&rows.length===attempts&&!grants(state)&&!outbox(state))
     ;(logs.restored??=[]).push({kind,before:b.key,restored:after.key,attempts,grant:grants(state),queued:outbox(state),draft:jsonHash(t.ui.draft),tree:s.tree})
   })
  }
  return {before,upgraded:(v,ctx,s)=>previewRecord(v,s,ctx.kind+' · 自动升级'),restore}
}
