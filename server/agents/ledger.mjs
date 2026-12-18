import {afterSuccess} from '../storage/transaction.mjs'
import {id,now}from'../store.mjs'
import {check}from'../../core/sources.mjs'
import {jsonHash}from'./facts.mjs'

export function install(db){
 db.transaction(()=>{
   db.data.schema.installLedger()
   if(!db.data.schema.currentLedger()){
     const before=db.list()
     for(const row of before){
       const p=db.read(row.id)
       if(p.pending?.state==='approved'){
         p.history.unshift({...p.pending,state:'obsolete',why:'版本迁移，历史批准不授予新版写入权',retired:now()})
         p.pending={...p.pending,id:id(),state:'pending',approval:null,epoch:(p.pending.epoch||0)+1}
         db.save(p,'upgrade','撤销历史写入权，请在新版本重新核对。')
       }
     }
     db.data.schema.recordVersion(6,now(),jsonHash(before))
     db.data.schema.markCurrent()
   }
 })
}
export const publicError=(e,max=340)=>String(e?.message||e).replace(/(?:Bearer\s+\S+|(?:api[_-]?key|(?:access|refresh)[_-]?token|client_secret|password)\s*[:=]\s*[^\s,，]{1,}|(?:sk-|gh[pousr]_)[a-z0-9_-]{8,}|\b[\w.+-]+@[\w.-]+\.\w+|(?:[a-z]:\\|\/Users\/)[^\n]+)/ig,'（已移除）').slice(0,max)
export function event(db,project,request,attempt,kind,data={},key=null){
 const body=JSON.stringify(data)
 check(body.length<200000,'返回内容超出限定范围')
 db.data.events.recordOnce(project,request,attempt||null,now(),kind,key,body)
}
export const body=r=>r&&JSON.parse(r.body)
export function successor(db,project,request){
 return db.data.requests.successor(project,request)?.id
}
export function assertLatest(db,project,request){
 check(!successor(db,project,request),'STALE_ATTEMPT · 该委托已接续，历史记录只允许停止、查阅或对账。请打开最新版本。')
}
export function findReq(db,project,request){
 return body(check(db.data.requests.byProject(request,project),'SCOPE_DENIED · 未找到本项目的委托'))
}
export function findItem(db,project,i){
 const a=db.data.requirements.inProject(i,project)
 return body(check(a,'SCOPE_DENIED · 任务不属于本工程'))
}
export function findAttempt(db,project,a){
 const v=db.data.attempts.inProject(project,a)
 return body(check(v,'SCOPE_DENIED · 运行不属于当前工程'))
}
export function storeItem(db,v){
 db.data.requirements.save(v)
}
export function storeAttempt(db,v){
 db.data.attempts.save(v)
}
export function unique(db,project,seq,d,fn){
 check(typeof d.requestId==='string'&&/^[a-z0-9_.-]{9,100}$/i.test(d.requestId),'请提供唯一请求编号')
 const hash=jsonHash([project,d])
 return db.transaction(()=>{
   const r=db.data.commands.record(d.requestId)
   if(r){
     check(r.hash===hash&&r.project===project,'STALE_ATTEMPT · 同一请求编号不能换参数')
     check(!body(r).retiredOnRestore,'STALE_ATTEMPT · 历史请求已随备份停用，不得恢复旧许可')
     return {...body(r),replay:true}
   }
   const p=db.read(project)
   check(p.seq===seq,'STALE_BASE · 工程已变化，请刷新后核对')
   return afterSuccess(fn(p),result=>{
     db.data.commands.complete(d.requestId,project,d.op,hash,now(),result)
     return result
   })
 })
}
export function acyclic(rows){
 const keys=new Map(rows.map(i=>[i.key,i.dependencies||[]]))
 check(keys.size===rows.length,'同一委托目标重复')
 function visit(k,stack){
   check(keys.has(k),'存在未定义的前置任务')
   check(!stack.has(k),'任务不能循环依赖')
   for(const t of keys.get(k))visit(t,new Set([...stack,k]))
 }
 for(const k of keys.keys())visit(k,new Set())
}
