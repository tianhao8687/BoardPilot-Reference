import {id,now}from'../store.mjs'
import {check}from'../../core/sources.mjs'
import {jsonHash}from'./facts.mjs'

export function install(db){
 db.transaction(()=>{
   db.db.exec(
     'CREATE TABLE IF NOT EXISTS bp_versions(version INTEGER PRIMARY KEY,at TEXT,snapshot TEXT);'+
     'CREATE TABLE IF NOT EXISTS bp_requests(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),thread TEXT REFERENCES bp_threads(id),baseline TEXT,at TEXT,body TEXT NOT NULL);'+
     'CREATE INDEX IF NOT EXISTS bp_request_inbox ON bp_requests(project,thread);'+
     "CREATE INDEX IF NOT EXISTS bp_request_successor ON bp_requests(project,json_extract(body,'$.revision.parent'));"+
     "CREATE INDEX IF NOT EXISTS bp_request_child ON bp_requests(project,json_extract(body,'$.nativeOrder.previous'));"+
     'CREATE TABLE IF NOT EXISTS bp_requirements(id TEXT PRIMARY KEY,request TEXT NOT NULL REFERENCES bp_requests(id),role TEXT,provider TEXT,epoch INTEGER,state TEXT,input TEXT,body TEXT,UNIQUE(request,role,provider));'+
     'CREATE TABLE IF NOT EXISTS bp_attempts(id TEXT PRIMARY KEY,requirement TEXT REFERENCES bp_requirements(id),epoch INTEGER,provider TEXT,state TEXT,remote TEXT,turn TEXT,account TEXT,input TEXT,body TEXT,UNIQUE(requirement,epoch));'+
     "CREATE UNIQUE INDEX IF NOT EXISTS bp_running_remote ON bp_attempts(provider,remote) WHERE remote IS NOT NULL AND state IN ('running','sending','stopping','unknown');"+
     'CREATE TABLE IF NOT EXISTS bp_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,project TEXT,request TEXT,attempt TEXT,at TEXT,kind TEXT,eventKey TEXT,body TEXT,UNIQUE(attempt,eventKey));'+
     'CREATE TABLE IF NOT EXISTS bp_commands(id TEXT PRIMARY KEY,project TEXT,op TEXT,hash TEXT,created TEXT,body TEXT);'+
     'CREATE TABLE IF NOT EXISTS bp_outbox(attempt TEXT PRIMARY KEY REFERENCES bp_attempts(id),status TEXT NOT NULL,at TEXT);'+
     'CREATE TABLE IF NOT EXISTS bp_grants(id TEXT PRIMARY KEY,project TEXT,attempt TEXT,hash TEXT,until TEXT,withdrawn TEXT);'+
     'CREATE TABLE IF NOT EXISTS bp_provider(provider TEXT PRIMARY KEY,at TEXT,body TEXT);'
   )
   if(!db.one('SELECT * FROM bp_versions WHERE version=6')){
     const before=db.list()
     for(const row of before){
       const p=db.read(row.id)
       if(p.pending?.state==='approved'){
         p.history.unshift({...p.pending,state:'obsolete',why:'版本迁移，历史批准不授予新版写入权',retired:now()})
         p.pending={...p.pending,id:id(),state:'pending',approval:null,epoch:(p.pending.epoch||0)+1}
         db.save(p,'upgrade','撤销历史写入权，请在新版本重新核对。')
       }
     }
     db.sql('INSERT INTO bp_versions VALUES(?,?,?)',6,now(),jsonHash(before))
     db.db.exec('PRAGMA user_version=6')
   }
 })
}
export const publicError=(e,max=340)=>String(e?.message||e).replace(/(?:Bearer\s+\S+|(?:api[_-]?key|(?:access|refresh)[_-]?token|client_secret|password)\s*[:=]\s*[^\s,，]{1,}|(?:sk-|gh[pousr]_)[a-z0-9_-]{8,}|\b[\w.+-]+@[\w.-]+\.\w+|(?:[a-z]:\\|\/Users\/)[^\n]+)/ig,'（已移除）').slice(0,max)
export function event(db,project,request,attempt,kind,data={},key=null){
 const body=JSON.stringify(data)
 check(body.length<200000,'返回内容超出限定范围')
 db.sql('INSERT OR IGNORE INTO bp_events(project,request,attempt,at,kind,eventKey,body) VALUES(?,?,?,?,?,?,?)',project,request,attempt||null,now(),kind,key,body)
}
export const body=r=>r&&JSON.parse(r.body)
export function successor(db,project,request){
 return db.one("SELECT id FROM bp_requests WHERE project=? AND json_extract(body,'$.revision.parent')=?",project,request)?.id
}
export function assertLatest(db,project,request){
 check(!successor(db,project,request),'STALE_ATTEMPT · 该委托已接续，历史记录只允许停止、查阅或对账。请打开最新版本。')
}
export function findReq(db,project,request){
 return body(check(db.one('SELECT body FROM bp_requests WHERE id=? AND project=?',request,project),'SCOPE_DENIED · 未找到本项目的委托'))
}
export function findItem(db,project,i){
 const a=db.one('SELECT q.body FROM bp_requirements q JOIN bp_requests r ON q.request=r.id WHERE q.id=? AND r.project=?',i,project)
 return body(check(a,'SCOPE_DENIED · 任务不属于本工程'))
}
export function findAttempt(db,project,a){
 const v=db.one('SELECT a.body FROM bp_attempts a JOIN bp_requirements q ON a.requirement=q.id JOIN bp_requests r ON q.request=r.id WHERE r.project=? AND a.id=?',project,a)
 return body(check(v,'SCOPE_DENIED · 运行不属于当前工程'))
}
export function storeItem(db,v){
 db.sql('INSERT INTO bp_requirements VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET epoch=excluded.epoch,state=excluded.state,provider=excluded.provider,input=excluded.input,body=excluded.body',
   v.id,v.request,v.role,v.provider,v.epoch,v.state,v.input,JSON.stringify(v))
}
export function storeAttempt(db,v){
 db.sql('INSERT INTO bp_attempts VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,remote=excluded.remote,turn=excluded.turn,account=excluded.account,body=excluded.body',
   v.id,v.requirement,v.epoch,v.provider,v.state,v.remote||null,v.turn||null,v.account||null,v.input,JSON.stringify(v))
}
export function unique(db,project,seq,d,fn){
 check(typeof d.requestId==='string'&&/^[a-z0-9_.-]{9,100}$/i.test(d.requestId),'请提供唯一请求编号')
 const hash=jsonHash([project,d])
 return db.transaction(()=>{
   const r=db.one('SELECT * FROM bp_commands WHERE id=?',d.requestId)
   if(r){
     check(r.hash===hash&&r.project===project,'STALE_ATTEMPT · 同一请求编号不能换参数')
     check(!body(r).retiredOnRestore,'STALE_ATTEMPT · 历史请求已随备份停用，不得恢复旧许可')
     return {...body(r),replay:true}
   }
   const p=db.read(project)
   check(p.seq===seq,'STALE_BASE · 工程已变化，请刷新后核对')
   const result=fn(p)
   db.sql('INSERT INTO bp_commands VALUES(?,?,?,?,?,?)',d.requestId,project,d.op,hash,now(),JSON.stringify(result))
   return result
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
