import {conflictAction} from './disputes.mjs'
import {jsonHash} from './facts.mjs'

const titles={codex:'Codex',workbuddy:'WorkBuddy'}
const short=x=>String(x||'').slice(0,10)
function append(map,key,v){
 if(!map.has(key))map.set(key,[])
 map.get(key).push(v)
}
// Derived on demand. A new turn, decision or EDA receipt need not bump projects.seq.
// No host identifiers, messages, input excerpts, private paths or approvals enter this view.
export function attention(db,projects){
 const entries=new Map(),byId=new Map(projects.map(q=>[q.id,q]))
 const tables=new Set(db.all("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('bp_requests','bp_attempts','bp_native_plans','bp_threads','bp_requirements')").map(t=>t.name))
 if(['bp_requests','bp_attempts','bp_requirements','bp_threads'].every(t=>tables.has(t))){
   const ids=db.all("SELECT DISTINCT r.project FROM bp_requests r JOIN bp_requirements q ON q.request=r.id WHERE q.role='signal' AND q.provider='codex' AND q.state='verified'")
   for(const {project}of ids){
     const q=byId.get(project)
     if(!q)continue
     const {items}=conflictAction(db,q.id,q.seq,{v:1,op:'list'})
     for(const v of items){
        if(v.recent?.choice==='pcb')continue
        const pins=v.pins.filter(k=>k.state==='conflict')
        const nets=(pins.length?pins:v.pins).map(k=>k.net).join(' / ').slice(0,82)
        const parked=v.recent?.choice==='hold'
        append(entries,q.id,{
          kind:'pinConflict',basis:[v.request,v.fingerprint],revision:v.recent?.id||null,
          tier:parked?2:1,rank:1,label:parked?'引脚已暂缓':'引脚冲突',
          title:nets+' · '+(pins.length?pins.length+' 处引脚冲突':'需核对手册依据'),
          detail:parked?'已暂缓，原依据仍保留':v.repair?'可预览固件候选，未写入':'需补齐同版证据后再决定',
          source:'委托 '+short(v.request)+' · 静态核对 '+short(v.receipt.proof),
          facts:v.pins.slice(0,10).map(k=>[k.net, 'PCB '+(k.boardPin||'未知')+' / '+k.source+' L'+k.line+' '+(k.firmwarePin||'未知')]),
          impact:pins.map(k=>k.net+' 的板端与固件声明不一致').concat(v.external?['另有手册意见需要核对原页']:[]),
          next:v.repair?'对照板端、配置与手册，选择暂缓或只留固件候选。':'请先核对当前板、目标配置和网表回执，再决定以哪一端为准。',
          keep:'不自动写入 PCB、修改固件、编译或烧录。',
          action:'打开引脚证据',target:{page:'decisions',conflict:v.digest}
        })
     }
   }
   const unknown=db.all("SELECT a.id,a.provider,a.epoch,q.id AS item,q.role,json_extract(q.body,'$.title') AS title,r.project,r.thread,r.id AS request,b.archived FROM bp_attempts a JOIN bp_requirements q ON q.id=a.requirement JOIN bp_requests r ON r.id=q.request JOIN bp_threads b ON b.id=r.thread AND b.project=r.project WHERE a.provider IN ('codex','workbuddy') AND a.state='unknown' AND a.epoch=q.epoch")
   for(const v of unknown){
     const title=titles[v.provider]
     append(entries,v.project,{
       kind:'hostUnknown',basis:[v.id,v.epoch],revision:v.archived,tier:0,rank:1,label:'外部状态未知',
       title:title+' · '+v.title+' 需对账',detail:'第 '+v.epoch+' 轮没有确定的结束回执',
       source:'本机运行 '+short(v.id),facts:[['执行者',title],['委托',short(v.request)],['运行轮次',String(v.epoch)]],
       impact:['可能已经外发，不能再次派发同一轮。'],
       next:v.archived?'原对话已归档，请在项目委托恢复后核对。':'回原对话核对宿主历史。若仍无明确终态，保留未知。',
       keep:'此入口不代替授权，不提交新任务。',action:v.archived?'打开项目委托':'回到未知任务',
       target:{page:'decisions',work:{thread:v.thread,request:v.request,item:v.item,archived:!!v.archived}}
     })
   }
 }
 if(tables.has('bp_native_plans')){
   const rows=db.all("SELECT a.project,a.id,a.state,a.updated,json_extract(a.body,'$.seq') AS seq,json_extract(a.body,'$.scope.order') AS request,json_extract(a.body,'$.digest') AS digest,json_extract(a.body,'$.grant.expires') AS expires FROM bp_native_plans a WHERE a.state IN ('uncertain','split','approved') OR (a.state='proposed' AND json_extract(a.body,'$.scope.order') IS NOT NULL)")
   for(const v of rows){
     const q=byId.get(v.project)
     if(!q)continue
     const split=v.state==='split',unknown=v.state==='uncertain',approved=v.state==='approved'
     if(!unknown&&v.seq!==q.seq)continue
     if(split&&db.one("SELECT 1 FROM bp_native_plans WHERE project=? AND json_extract(body,'$.sourceJob')=? AND state IN ('review','split')",v.project,v.id))continue
     const expired=approved&&!(Date.parse(v.expires)>Date.now())
     const label=unknown?'写入待核':split?'图板未同步':expired?'批准已过期':approved?'尚未执行':'待核对副本'
     const action=unknown?'打开原任务只读对账':split?'查看图纸与板端差异':expired?'检查旧批准':'核对变更范围'
     let thread
     if(v.request&&tables.has('bp_requests')){
        thread=db.one('SELECT thread FROM bp_requests WHERE project=? AND id=?',v.project,v.request)?.thread
     }
     append(entries,v.project,{
       kind:'nativeReview',basis:[v.id,v.digest],revision:[v.state,expired,v.updated],tier:unknown||split?0:1,rank:unknown?0:2,
       label,title:'嘉立创副本 · '+label,
       detail:unknown?'编辑器的实际保存状态尚未确认':split?'原理图和 PCB 端点尚未一致':expired?'不能再用旧批准执行':approved?'核对工程和批准期限后再决定是否执行':'只改原预览指定的动作组',
       source:'任务 '+short(v.id)+' · 变更 '+short(v.digest),
       facts:[['执行单',short(v.id)],['范围摘要',short(v.digest)],['状态',label]],
       impact:[unknown?'重复执行可能造成二次修改。':split?'禁止联合交付此版。':'还没有新的签收结果。'],
       next:action+'。请以重开后的实际结果为准。',keep:'打开只定位到此任务，不调用编辑器或执行审批。',action,
       target:{page:'decisions',work:{job:v.id,...(thread?{thread,request:v.request}:{})}}
     })
   }
 }
 return entries
}
export function rowKey(project,kind,basis){return jsonHash([project,kind,basis])}
