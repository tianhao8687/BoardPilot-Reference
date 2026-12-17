import{check}from'../../core/sources.mjs'
import{body,assertLatest,findAttempt,findItem,findReq,event,publicError}from'./ledger.mjs'
import{jsonHash}from'./facts.mjs'
import{now}from'../store.mjs'

const task=['item','attempt','epoch']
const mapped=['raw','entry','read','scope','ref','lot']
const ops={
 reviewQuestion:['previous','base','materials'],commitQuestion:['previous','base','materials','ticket','confirm'],
 reviewInputs:['previous','base','materials'],commitInputs:['previous','base','materials','ticket','confirm'],
 exportWorkflow:['request','confirm'],describeWorkflow:['raw'],mapWorkflow:mapped,newWorkflow:[...mapped,'ticket','rebind','confirm'],
 revise:['previous','base','change','lot','version','confirm'],wbAuth:['step','channel','confirm','flow','pin','alias'],wbDecision:[...task,'action','handle','confirm'],
 lockCodex:['confirm','alias'],permissions:[],permissionProbe:['consent','alias','confirm'],permissionDecision:['id','ticket','digest','confirm','decision'],
 report:['request'],list:['lastSeq','limit','anchor'],inbox:['offset','search','filter'],inputs:[],probe:[],source:['attempt','net','line','pointer'],
 plan:['scope','version','provider','planners'],start:[...task,'pause','alias','consent','digest','resume','lowRisk'],
 handoff:[...task,'provider','reason','confirm'],human:[...task,'confirm','note','hash'],budget:[...task,'budget','confirm'],
 adopt:[...task,'proof'],steer:[...task,'expectedTurn','note','confirm'],reconcile:task,pause:task,continue:task,withdraw:task,interrupt:task,
 attach:[...task,'remote','digest','alias','confirm'],history:['attempt'],transfer:['item','transfer'],archived:['request'],
}
export function command(db,key,d){
 const common=['v','op','thread','requestId']
 check(typeof d?.op==='string'&&Object.hasOwn(ops,d.op)&&Object.keys(d).every(n=>common.includes(n)||ops[d.op].includes(n)),'SCOPE_DENIED · 不允许未声明字段、自授权、跨项目读取、脚本或直接写板')
 if(d.scope!=null)check(typeof d.scope==='object'&&!Array.isArray(d.scope)&&Object.keys(d.scope).every(n=>['nets','controller','parts','channel'].includes(n)),'SCOPE_DENIED · 只接收选定范围的参数')
 if(d.item||d.attempt||d.thread){
   check(typeof d.thread==='string'&&db.one('SELECT id FROM bp_threads WHERE project=? AND id=?',key,d.thread),'SCOPE_DENIED · 需要绑定同一工程的对话')
   let req
   if(d.item)req=findReq(db,key,findItem(db,key,d.item).request)
   if(d.attempt){
     const a=findAttempt(db,key,d.attempt)
     check(!d.item||a.requirement===d.item,'SCOPE_DENIED · 任务和运行的归属不一致')
     req=findReq(db,key,a.request)
   }
   if(req)check(d.thread===req.thread,'SCOPE_DENIED · 任务不属于这段对话')
   if(req&&['start','budget','attach','adopt','steer','handoff','human','continue','wbDecision'].includes(d.op))assertLatest(db,key,req.id)
 }
}
export function logRefusal(db,p,d,e){
 const reason=publicError(e).split(' · ')[0]
 const code=/^[A-Z_]{3,30}$/.test(reason)?reason:'INVALID_REQUEST'
 const op=Object.hasOwn(ops,d?.op)?d.op:'unknown'
 const audit={op,code,at:now(),payloadHash:jsonHash(op==='wbAuth'?{op,code}:d)}
 db.audit(p.id,'work-denied',code+' · '+op,audit.payloadHash)
 if(typeof d?.item==='string'){
    const row=db.one('SELECT r.id AS id FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.id=? AND r.project=? AND r.thread=?',d.item,p.id,String(d.thread||''))
    if(row)event(db,p.id,row.id,null,'action.refused',audit)
 }
}
// This capability is internal. A transport can obtain only its own reviewed excerpt.
// It cannot request a document, arbitrary path, execute a command or access the HTTP session.
export function scopedRead(db,job,query){
 const reject=()=>{
   event(db,job.project,job.request,job.id,'tool.denied',{scope:job.contextHash,payloadHash:jsonHash(query)})
   throw Error('SCOPE_DENIED · 不在本轮只读授权内')
 }
 const current=findAttempt(db,job.project,job.id)
 const valid=!!db.one('SELECT id FROM bp_grants WHERE attempt=? AND project=? AND withdrawn IS NULL AND until>? AND hash=?',job.id,job.project,now(),job.contextHash||job.input)
 const req=findReq(db,current.project,current.request)
 if(!valid||!current.accept||!['sending','running'].includes(current.state)||current.epoch!==job.epoch||!current.contextHash||current.contextHash!==jsonHash(current.context))return reject()
 if(query?.op!=='context'||query.project!==current.project||query.attempt!==current.id||query.digest!==current.contextHash||Object.keys(query).length!==4)return reject()
 event(db,req.project,req.id,job.id,'scope.materialized',{hash:current.contextHash,epoch:current.epoch})
 return structuredClone(current.context)
}
