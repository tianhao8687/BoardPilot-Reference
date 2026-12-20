// Re-resolve both local results and confirmed public comparisons.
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
import {localResults} from './local-results.mjs'
import {queryOrigin,checkedQuery,rehearsal} from './selection-policy.mjs'
import {resolveSelection} from './attachments.mjs'

// Main-dialog tool results come only from a verifiable dependent chain.
// Never harvest the assistant's prose, a draft, a private branch or an
// unconfirmed tool listing. The original grant does not transfer.
function solo(db,p,thread,rows,refs,add,requested,available,unavailable){
 const seen=new Set()
 for(const {j,own,seq,purpose} of rows.slice().reverse()){
   const source=j.sources?.[0]
   if(!own||!['main','tool'].includes(purpose)||j.branch||j.side||j.sources?.length!==1||
      !j.tools||source.mode!=='routeBoth'||source.ref.type!=='anchor')continue
   const ref=source.ref
   if(refs.some(x=>x.type==='anchor')&&!refs.some(x=>x.type==='anchor'&&x.docId===ref.docId&&x.objectId===ref.objectId))continue
   const group='query.'+hash([thread,ref.docId,ref.objectId,j.provider])
   if(seen.has(group))continue
   seen.add(group)
   try{
     const {fact}=resolveSelection(db,p,thread,ref,source.mode)
     const verify=checkedQuery(j,fact)
     check(queryOrigin(j)&&verify.complete&&verify.pins?.length&&
       (rehearsal(j.dialog.host)||hash(verify)===hash(j.checkedQuery)),wrong)
     const mode=requested.get(group)||'both'
     check(['net','line','both'].includes(mode),denied)
     const seal=hash([j.id,j.turn,j.receiveHash,verify,mode,ref.proof])
     const report={group,mode,proof:ref.proof,route:true,source:'tool'}
     const result={route:{...fact,ref:ref.ref},state:verify.pins.every(x=>x.match)?'match':'conflict'}
     const board=fact.paths.flatMap(x=>[x.from,x.to,x.net,x.port]),firmware=fact.definitions.map(x=>x.pin)
     const key=add(['query',group,seal],seq,'只读查询结果','版本 '+p.rev+' · 快照。'+routeText(result,mode),
       1,false,{report,removed:mode==='net'?firmware:mode==='line'?board:[],privateValues:[...board,...firmware]})
     check(key,denied)
     requested.delete(group)
     available.push({key,group,mode,seal,route:true})
   }catch{unavailable.push(hash(['query',group,j.id]))}
 }
}

export function transferResults(db,p,thread,sequence,add,reports=[],fields=[],refs=[],rows=[]){
 check(Array.isArray(reports)&&reports.length<=128&&new Set(reports.map(s=>s?.group)).size===reports.length,denied)
 const requested=new Map()
 for(const r of reports){
   check(typeof r?.group==='string'&&Object.keys(r).length===2&&(r.group.startsWith('local.')?['net','line','both','usage','position','bom']:['net','line','both']).includes(r.mode),denied)
   requested.set(r.group,r.mode)
 }
 const ids=identities(db),available=[],unavailable=[]
 localResults(db,p,thread,refs,sequence,add,requested,available,unavailable)
 solo(db,p,thread,rows,refs,add,requested,available,unavailable)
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
       check(r.seq===p.seq&&snapshot(p).id===r.baseline.id&&
         r.group.basis===workEpoch(db,p.id)&&jobs.every(j=>queryOrigin(j)&&j.sources.length===1&&
         j.sources[0].ref.proof===cur.proof&&hash(resolveSelection(db,p,thread,cur,j.branch.field).fact)===j.partProof.fact),wrong)
       const mode=requested.get(r.id)||'both'
       const seal=hash([cur.proof,receipt.key,mode])
       const report={group:r.id,mode,proof:cur.proof,route:true}
       const route=receipt.route
       const board=route.paths.flatMap(t=>[t.from,t.to,t.net,t.port]),firmware=route.definitions.map(x=>x.pin)
       const key=add(['joint',r.id,seal],sequence,'协作核对结果','版本 '+p.rev+'。'+routeText(receipt,mode),1,false,
         {report,removed:mode==='net'?firmware:mode==='line'?board:[]})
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
     const key=add(['joint',r.id,seal],sequence,'协作核对结果',parts.join('。'),1,false,
        {report,removed:mode==='line'?[c.pad,c.net,c.board]:mode==='net'?[c.firmware]:[]})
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
