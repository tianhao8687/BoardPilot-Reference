import{check}from'../../core/sources.mjs'
import{body,assertLatest,findAttempt,findItem,findReq,event,publicError}from'./ledger.mjs'
import{jsonHash}from'./facts.mjs'
import{now}from'../store.mjs'

const task=['item','attempt','epoch']
const mapped=['raw','entry','read','scope','ref','lot']
const room=['group','key','origin']
const side=[...room,'kind','text','receivers','version','attach','previous','sentence','line','question']
const approval=['consent','digest','expires']
const quote=[...room,'runId','sentence']
const ops={
 sideView:room,saveSide:[...room,'text','version'],previewSide:side,confirmSide:[...side,...approval,'count'],
 sideAction:[...room,'line','question','action','runId','confirm'],previewShare:quote,shareSentence:[...quote,...approval],
 withdrawShare:['line','confirm'],evidenceRecord:['group','digest','proof','field','review'],
 reviewEvidence:['group','digest','proof','fields','confirm'],
 connectCodex:['enable','consent'],connectClaude:['consent'],probeTools:[],dialogReceipt:['command'],sendDialog:['provider','version','session','alias','previous','consent','fresh','text','selection','digest','tools','separate'],
 previewGroup:['kind','parts','from','group','key'],
 confirmGroup:['kind','parts','from','group','key','digest','consent','share','count','expires','version','text'],
 groupAction:['group','action','stamp','key','runId','confirm'],
 previewHandoff:['provider','selected','fields','blank','excluded','preferred','reports'],
 confirmHandoff:['provider','selected','fields','blank','excluded','preferred','reports','expires','digest','consent','text','version'],
 markHistory:[...task,'mark','revision','confirm'],
 followDialog:[...task,'version','session','text','mode','turn','instance','consent'],
 changeFollow:[...task,'entry','revision','change','text','consent','session','fresh'],
 answerDialog:[...task,'instance','turn','token','choice','answers','consent'],
 previewDialog:['session','selection','tools','provider'],dialogRecord:['request',...task,'index','proof','related'],
 previewPin:['ref','provider'],runPin:['ref','provider','alias','ticket','digest','epoch','confirm','consent'],
 pinRecord:['request',...task],
 continueEstimate:['turn','confirm'],planTrial:['origin','proof','quantity','token','confirm'],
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
 if(['reviewInputs','commitInputs','revise','exportWorkflow'].includes(d.op)){
   const id=d.op==='exportWorkflow'?d.request:d.previous
   const source=findReq(db,key,id)
   check(!source.dialog&&!source.group&&!source.shared,'SCOPE_DENIED · 普通回答不能授权其他任务。')
   check(!source.pinReview,'SCOPE_DENIED · 单脚复核不能借用旧授权或转成另一范围。')
 }
 if(d.item||d.attempt||d.thread){
   check(typeof d.thread==='string'&&db.data.threads.inProject(key,d.thread),'SCOPE_DENIED · 需要绑定同一工程的对话')
   let req
   if(d.item)req=findReq(db,key,findItem(db,key,d.item).request)
   if(d.attempt){
     const a=findAttempt(db,key,d.attempt)
     check(!d.item||a.requirement===d.item,'SCOPE_DENIED · 任务和运行的归属不一致')
     req=findReq(db,key,a.request)
   }
   check(!req?.side,'SCOPE_DENIED · 私聊仅能在原协作者记录中打开。')
   if(req?.branch)check(['history','dialogRecord'].includes(d.op),'SCOPE_DENIED · 请从协作记录操作此项。')
   if(req?.dialog)check(['history','dialogRecord','markHistory','followDialog','changeFollow','answerDialog','interrupt','withdraw','reconcile'].includes(d.op),
     'SCOPE_DENIED · 对话只有查看、停止与核对权限。')
   if(req?.pinReview)check(['history','pinRecord','interrupt','withdraw','reconcile'].includes(d.op),
     'SCOPE_DENIED · 单脚复核只可查询、停止或对账。再次执行请从焊盘重新授权。')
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
    const row=db.data.requests.forItem(d.item,p.id,String(d.thread||''))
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
 const valid=!!db.data.grants.valid(job.id,job.project,now(),job.contextHash||job.input)
 const req=findReq(db,current.project,current.request)
 if(!valid||!current.accept||!['sending','running'].includes(current.state)||current.epoch!==job.epoch||!current.contextHash||current.contextHash!==jsonHash(current.context))return reject()
 if(query?.op!=='context'||query.project!==current.project||query.attempt!==current.id||query.digest!==current.contextHash||Object.keys(query).length!==4)return reject()
 event(db,req.project,req.id,job.id,'scope.materialized',{hash:current.contextHash,epoch:current.epoch})
 return structuredClone(current.context)
}
