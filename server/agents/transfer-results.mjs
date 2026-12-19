// Only the local comparison of confirmed public work enters the picker.
// Never forward raw joint attempts, unsolicited prose, private messages,
// or the other field's name/value/derived conclusion in a single-field view.
import {check} from '../../core/sources.mjs'
import {body} from './ledger.mjs'
import {canSeeJob,identities} from './account-view.mjs'
import {jsonHash as hash} from './facts.mjs'
import {branches,reduction,wrong,denied} from './branch-guard.mjs'
import {routeText} from './route-receipt.mjs'
import {snapshot} from './facts.mjs'
import {workEpoch} from '../native/silk.mjs'
import {assess} from './evidence.mjs'
import {resolveSelection} from './attachments.mjs'

export function transferResults(db,p,thread,sequence,add,reports=[],fields=[]){
 check(Array.isArray(reports)&&reports.length<=128&&new Set(reports.map(s=>s?.group)).size===reports.length,denied)
 const requested=new Map()
 for(const r of reports){
   check(typeof r?.group==='string'&&Object.keys(r).length===2&&['net','line','both'].includes(r.mode),denied)
   requested.set(r.group,r.mode)
 }
 const ids=identities(db),available=[],unavailable=[]
 // Only parents of public comparisons. Even a branch with a forged title
 // cannot become a result. The two independent receipts are verified again.
 const parents=db.data.requests.checks(p.id,thread).map(body)
 for(const r of parents){
   if(r.project!==p.id||r.thread!==thread||r.side||r.branch||r.group?.kind!=='check')continue
   let access=false
   try{
     const {jobs}=branches(db,r)
     if(!jobs.every(j=>canSeeJob(j,ids)))continue
     access=true
     const receipt=reduction(r,jobs)
     check(receipt&&!jobs.some(j=>j.recoveredAt||j.side||j.historyMark==='withdrawn')&&
       jobs.every(j=>j.branch.group===r.id&&j.dialog.target.lane===r.id+'.'+j.branch.key&&j.dialog.target.purpose==='joint'),wrong)
     if(receipt.route){
       const cur=jobs[0].sources[0].ref
       check(process.env.BOARDPILOT_OFFLINE==='1'&&r.seq===p.seq&&snapshot(p).id===r.baseline.id&&
         r.group.basis===workEpoch(db,p.id)&&jobs.every(j=>j.dialog.host==='replay'&&j.sources.length===1&&
         j.sources[0].ref.proof===cur.proof&&hash(resolveSelection(db,p,thread,cur,j.branch.field).fact)===j.partProof.fact),wrong)
       const mode=requested.get(r.id)||'both'
       const seal=hash([cur.proof,receipt.key,mode])
       const report={group:r.id,mode,proof:cur.proof,route:true}
       const key=add(['joint',r.id,seal],sequence,'协作核对结果','版本 '+p.rev+'。'+routeText(receipt,mode),1,false,{report})
       check(key,denied)
       requested.delete(r.id)
       available.push({key,group:r.id,mode,seal,route:true})
       continue
     }
     const result=assess(db,p,r,jobs,{transfer:true})
     const view=result?.view,cur=result?.value?.citation
     check(cur?.type==='pin'&&view?.comparison&&['conflict','match'].includes(view.state)&&
       view.fields.includes('net')&&view.fields.includes('line')&&!view.needs.length&&view.proof===cur.proof,wrong)
     const limited=fields.find(x=>x.proof===cur.proof)?.mode
     const mode= requested.get(r.id)||limited||'both'
     check(!limited||limited==='both'||limited===mode,denied)
     const {fact}=resolveSelection(db,p,thread,cur,mode)
     const c=view.comparison
     const parts=['版本 '+p.rev]
     if(mode!=='line'){
       check(fact.pad===c.pad&&fact.net===c.net&&fact.port===c.board,wrong)
       parts.push('板端 '+fact.pad+' · '+fact.net+' · '+fact.port+'（PCB 焊盘与网表）')
     }
     if(mode!=='net'){
       const f=fact.firmware
       check(f&&f.line===c.line&&f.text.trim().split(/\s+/).at(-1)===c.firmware,wrong)
       parts.push('固件 '+f.file+' 第 '+f.line+' 行 · '+f.text.trim().split(/\s+/).slice(1).join(' = '))
     }
     if(mode==='both'){
       parts.push(c.state==='conflict'?'两份资料不一致':'本项两份资料一致')
       parts.push('待查 · 样机采用的构建目标与实际烧录版本')
     }
     const seal=hash([view.id,cur.proof,receipt.key,view.at,mode,hash(fact)])
     const report={group:r.id,mode,proof:cur.proof,limit:limited||null}
     const key=add(['joint',r.id,seal],sequence,'协作核对结果',parts.join('。'),1,false,{report})
     check(key,denied)
     requested.delete(r.id)
     available.push({key,group:r.id,mode,seal})
   }catch{
     if(access)unavailable.push(hash(['stale',r.id]))
   }
 }
 check(requested.size===0,wrong)
 return {available,unavailable}
}
