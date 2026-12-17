// Read-only role templates. Never serialize the original prompt, a path, a thread,
// free-form labels, result data or an authorization. A checksum detects damage, not authorship.
import {check} from '../../core/sources.mjs'
import {requirements} from '../../core/request.mjs'
import {jsonHash,snapshot} from './facts.mjs'
import {checkedFields} from '../native/proposal.mjs'
import {readTree,bindTree} from '../native/tree.mjs'
import {body,findReq,storeItem,event,acyclic} from './ledger.mjs'
import {now,id} from '../store.mjs'

const supported={signal:'codex',datasheet:'workbuddy',procurement:'local'}
const version='boardpilot.delegate.1'
const fixed='preview-only'
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const quantity=n=>Number.isSafeInteger(n)&&n>=1&&n<=1000000
const refOK=x=>typeof x==='string'&&/^[A-Z]{1,7}[0-9]{1,7}$/.test(x)
const identity=p=>jsonHash([p.board,p.g?.doc,p.files.geometry?.hash,p.rev,p.variant])
function inputs(p,scope,plan,role){
 if(role==='datasheet')return [scope.channel,scope.parts]
 if(role==='signal')return [scope.controller,scope.nets.slice().sort(),p.fw?.target,p.files.fw?.hash,p.files.sch?.hash,p.files.geometry?.hash]
 return [plan.supply?.targets,p.files.parts?.hash,p.assembly,p.omitted,p.dnp]
}
function read(raw){
 check(typeof raw==='string'&&Buffer.byteLength(raw)<=6000,'INVALID_WORKFLOW · 委托模板不超过 6 KB')
 let data
 try{data=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('INVALID_WORKFLOW · 文件不是完整 JSON')}
 checkedFields(data,['flow','digest'])
 const {flow}=data
 checkedFields(flow,['version','mode','board','steps'])
 check(flow.version===version&&flow.mode===fixed&&digest(flow.board)&&digest(data.digest)&&data.digest===jsonHash(flow),'VERIFY_FAILED · 仅接受只读委托，版本或内容摘要不符。旧工具工作流请从工程工具恢复')
 check(Array.isArray(flow.steps)&&flow.steps.length>0&&flow.steps.length<=3,'INVALID_WORKFLOW · 仅支持 1 至 3 项委托步骤')
 const used=new Set()
 for(const t of flow.steps){
   checkedFields(t,['role','provider','input','lot'])
   check(typeof t.role==='string'&&Object.hasOwn(supported,t.role)&&t.provider===supported[t.role]&&!used.has(t.role)&&digest(t.input),'INVALID_WORKFLOW · 模板含未知、重复或未授权执行者')
   check(t.role==='procurement'?quantity(t.lot):t.lot===null,'INVALID_WORKFLOW · 原批量须为正整数')
   used.add(t.role)
 }
 return data
}
export function portableExport(db,p,d,stateKey){
 const q=findReq(db,p.id,d.request)
 check(q.thread===d.thread&&d.confirm===true,'SCOPE_DENIED · 仅允许导出同一对话中明确选择的只读步骤')
 const r=q.plan
 check(p.g?.doc&&p.index?.doc===p.g.doc&&p.files.geometry?.hash,'MISSING_INPUT · 请选择已导入文件夹化 PCB 的工程')
 check(!q.nativeOrder&&!q.revision?.order&&!r.excluded.length&&!r.unknown.length&&r.constraints.every(c=>c.key==='preview')&&!q.refs.length,'SCOPE_DENIED · 含原生变更、额外限制、人工引用或未分配原话，不能丢弃上下文。请单独建立只读委托')
 const items=db.all('SELECT body FROM bp_requirements WHERE request=? ORDER BY rowid',q.id).map(body)
 check(items.length===r.requirements.length&&items.length>0&&items.length<=3,'SCOPE_DENIED · 仅支持引脚、公开手册和单料单批估算')
 const steps=items.map(t=>{
    check(t.provider===supported[t.role]&&!t.native&&!t.transfers?.length&&t.input===stateKey(db,p,t,q),'SCOPE_DENIED · 仅支持当前版本且未转交的 Codex 引脚、WorkBuddy 手册和本机单料估算，不会遗漏其他任务')
    let lot=null
    if(t.role==='procurement'){
       const s=r.supply
       check(s&&!s.error&&s.targets?.length===1&&s.rows?.length===1&&refOK(s.rows[0].ref)&&quantity(s.rows[0].lot),'MISSING_INPUT · 只允许一批一个位号，需先核对装配数量和报价')
       lot=s.rows[0].lot
    }
    return {role:t.role,provider:t.provider,input:jsonHash(inputs(p,q.scope,r,t.role)),lot}
 })
 const flow={version,mode:fixed,board:identity(p),steps}
 const data={flow,digest:jsonHash(flow)}
 read(JSON.stringify(data))
 return {template:data}
}
export function describePortable(p,d){
 const data=read(d.raw)
 return {digest:data.digest,steps:data.flow.steps.map(({role,provider,lot})=>({role,provider,lot})),sameBoard:identity(p)===data.flow.board,
    targets:[...new Set(p.parts.map(t=>t.ref).filter(refOK))].sort(),nets:[...new Set(p.pcb.filter(t=>/SDA|SCL/i.test(t.name)).map(t=>t.name))].sort(),
    binding:{project:p.id,board:p.board,doc:p.g?.doc,geometry:p.files.geometry?.hash,firmware:p.fw?.target||null}}
}
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v.role===b[i].role&&v.provider===b[i].provider)
function planText(steps,ref,lot){
 const words={procurement:'按 '+lot+' 套查 '+ref+' 库存。',signal:'请 Codex 核对固件引脚。',datasheet:'请 WorkBuddy 查器件手册。'}
 return '只预览。'+steps.map(t=>words[t.role]).join('')
}
export function availability(list,provider,channel){
 if(provider==='local')return {status:'local'}
 const v=list.find(t=>t.provider===(provider==='codex'?'codex':'workbuddy-'+channel))
 const status=provider==='codex'&&process.env.BOARDPILOT_OFFLINE==='1'?'offline':!v?'unchecked':v.status==='ready'&&provider==='codex'&&Date.now()-Date.parse(v.at)>=30*60000?'expired':v.status
 const detail={offline:'连接已禁用或断开',missing:'本机尚未安装',unchecked:'尚未检测本机连接',forbidden:'账号权限不足',auth:'尚未登录或授权',expired:'连接检测已过期'}
 return {status,note:status==='ready'?'仍须逐项确认外发内容':(detail[status]||'服务不可用')+'，恢复后重新检测并授权',stamp:jsonHash([status,v?.alias,v?.at])}
}
export function mapPortable(db,p,d,deps,save=false){
 const data=read(d.raw)
 const {steps}=data.flow
 const needed=role=>steps.some(t=>t.role===role)
 check(d.read===true&&typeof d.entry==='string'&&d.entry,'SCOPE_DENIED · 需用户明确选择并同意只读核对本机工程路径')
 const thread=db.one('SELECT id,version FROM bp_threads WHERE id=? AND project=? AND archived=0',d.thread,p.id)
 check(thread&&!db.option('desktop-drift:'+p.id,null),'STALE_BASE · 请恢复目标对话并核对现场改动')
 const tree=readTree(d.entry)
 const idx=bindTree(tree,p)
 const scope=deps.scope(p,d.scope)
 const ref=d.ref,lot=d.lot
 if(needed('procurement')){
    check(refOK(ref)&&p.parts.some(t=>t.ref===ref)&&quantity(lot),'MISSING_INPUT · 请重新选择位号、报价和正整数批量')
 }else check(ref===null&&lot===null,'SCOPE_DENIED · 不在采购范围')
 if(needed('signal')){
    check(scope.nets.length===2&&['SCL','SDA'].every(key=>scope.nets.filter(n=>n.toUpperCase().includes(key)).length===1),'MISSING_INPUT · 请在本板重新指定一对 SDA、SCL 网络')
 }else check(!scope.nets.length&&!scope.controller,'SCOPE_DENIED · 不在引脚范围')
 check(needed('datasheet')?scope.parts.length>0:!scope.parts.length,'MISSING_INPUT · 手册步骤需要重新选定公开完整料号')
 const plan=requirements(p,planText(steps,ref,lot),[],null)
 check(plan.preview&&!plan.unknown.length&&same(steps,plan.requirements),'VERIFY_FAILED · 重绑后步骤不一致，请检查数量与选项')
 if(needed('procurement'))check(plan.supply?.rows?.length===1&&plan.supply.rows[0].lot===lot&&plan.supply.rows[0].ref===ref,'MISSING_INPUT · '+(plan.supply?.error||'重算物料不一致'))
 acyclic(plan.requirements)
 const baseline=snapshot(p),rid=id(),at=now()
 const req={id:rid,project:p.id,thread:d.thread,plan,scope,baseline,at,refs:[],seq:p.seq,selected:null}
 const items=plan.requirements.map(row=>deps.init(row,req))
 const mapped=items.map((item,i)=>{
    const {role,provider}=item
    const service=availability(deps.services,provider,scope.channel)
    const unavailable=!['local','ready'].includes(service.status)
    const reason=item.state==='blocked'?item.reason:unavailable?service.note:''
    const basis=jsonHash(inputs(p,scope,plan,role))
    return {role,provider,changed:steps[i].input!==basis||role==='procurement'&&steps[i].lot!==lot,
       blocked:!!reason,reason,service,source:steps[i].input,basis}
 })
 const count=db.one('SELECT count(*) n FROM bp_requests WHERE project=? AND thread=?',p.id,d.thread).n
 const view={digest:data.digest,board:p.board,doc:idx.doc,index:tree.index,hash:tree.hash,files:tree.files.length,sameBoard:data.flow.board===identity(p),
    changed:data.flow.board!==identity(p)||mapped.some(t=>t.changed),scope,ref,lot,steps:mapped,source:plan.source}
 const ticket=jsonHash([view,thread,count,tree.pathKey,p.id,p.seq,baseline.id])
 if(!save)return {view,ticket}
 check(ticket===d.ticket&&d.confirm===true,'STALE_BASE · 路径、输入、宿主或对话已经改变，请重新核对')
 check(!view.changed||d.rebind===true,'SCOPE_DENIED · 与原基准不同，需明确同意在新输入上重新计算')
 req.workflow={digest:data.digest,mode:fixed,changed:view.changed,sameBoard:view.sameBoard,tree:tree.hash,pathKey:tree.pathKey,steps:mapped,externalCalls:0,inheritedApprovals:0}
 db.sql('INSERT INTO bp_requests VALUES(?,?,?,?,?,?)',rid,p.id,d.thread,baseline.id,at,JSON.stringify(req))
 for(const row of items)storeItem(db,row)
 event(db,p.id,rid,null,'workflow.bound',{digest:data.digest,baseline:baseline.id,count:items.length,changed:view.changed,attempts:0,grants:0})
 return {request:rid,thread:d.thread,externalCalls:0,grants:0}
}
