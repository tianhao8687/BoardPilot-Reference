// A route comparison joins independently read fields. Never accept free
// text, a label, or an unopened tool capability as a proof of either side.
import {check} from '../../core/sources.mjs'
import {jsonHash as hash} from './facts.mjs'
import {queryOrigin} from './selection-policy.mjs'
import {routeModes} from '../routes.mjs'

const wrong='VERIFY_FAILED · 需要本轮查到的同一线路和同一固件分支。'
const equal=(a,b)=>hash(a)===hash(b)
export function routeProof(j,ref,mode,fact,call){
 const o=call?.output
 check(ref.type==='anchor'&&routeModes.includes(mode)&&mode!=='routeBoth'&&
   queryOrigin(j)&&j.branch.via==='query'&&
   call?.name==='inspect_related'&&(!j.dialog.readSelection||call.relation===(mode==='routeBoard'?'path':'definition')&&
     j.tools.calls.some(t=>t.name==='find_objects'&&t.turn===j.turn&&t.callKey===call.via&&t.hash===hash(t.output)&&
       t.output.objects?.some(x=>x.label===ref.ref&&x.fields===mode&&x.handle===j.tools.handles[0])&&
       call.input===hash(['inspect_related',{handle:j.tools.handles[0],relation:call.relation}])))&&o.status==='ok'&&o.sourceId==='source-1'&&
   Object.entries(fact).every(([k,x])=>equal(x,o[k]))&&
   (mode==='routeBoard'?o.paths&&!o.definitions:o.definitions&&!o.paths),wrong)
 return {route:fact,link:hash([j.project,j.baseline,j.thread,ref.proof,fact.component,fact.controller,fact.basis])}
}
export function joinRoutes(g,jobs,key){
 const left=jobs.find(j=>j.branch.field==='routeBoard')
 const right=jobs.find(j=>j.branch.field==='routeConfig')
 if(g.kind!=='check'||jobs.length!==2||!left||!right||left.provider===right.provider||
    jobs.some(j=>j.branch.plan!==g.plan||j.sources?.length!==1||j.sources[0].ref.proof!==g.proof||
       !equal(j.sources[0].ref,left.sources[0].ref)||j.sources[0].mode!==j.branch.field||
       j.branch.group!==left.branch.group||j.thread!==left.thread||j.project!==left.project||j.baseline!==left.baseline||
       j.partProof.object!==g.proof||j.partProof.link!==left.partProof.link||
       j.partProof.field!==j.branch.field||!j.partProof.route||j.partProof.fact!==hash(j.partProof.route)||
       j.tools?.calls.length!==j.partProof.calls||j.tools?.calls.some(c=>c.turn!==j.turn||c.hash!==hash(c.output))||
       !j.tools?.calls.some(c=>c.callKey===j.partProof.call&&c.proof===g.proof&&c.turn===j.turn&&c.name==='inspect_related'&&
           c.output.status==='ok'&&c.hash===hash(c.output)&&c.factHash===j.partProof.fact&&
           Object.entries(j.partProof.route).every(([k,x])=>equal(x,c.output[k])))))return null
 const {controller,component,paths}=left.partProof.route
 const {branch,definitions,...other}=right.partProof.route
 if(controller!==other.controller||component!==other.component||branch!=='BP_'+controller||
    paths?.length!==2||definitions?.length!==2||!['SCL','SDA'].every(s=>
      paths.filter(t=>t.signal===s).length===1&&definitions.filter(t=>t.signal===s).length===1))return null
 const checked=paths.map(p=>{
   const def=definitions.find(x=>x.signal===p.signal)
   return {...def,match:def.pin===p.port}
 })
 return {key,state:checked.every(t=>t.match)?'match':'conflict',
   route:{ref:component,controller,branch,paths,definitions:checked}}
}
export function routeText(v,mode){
 const {route:t}=v
 const parts=[t.ref+' · '+t.controller+' 默认引脚']
 if(mode!=='line')for(const x of t.paths)
   parts.push(x.from+' → '+x.net+' → '+x.to+' · '+x.port+'（PCB 第 '+x.fromLine+'、'+x.line+' 行）')
 if(mode!=='net')for(const x of t.definitions)
   parts.push(t.branch+' / '+x.signal+' · '+x.file+' 第 '+x.line+' 行 · '+x.pin)
 if(mode==='both')parts.push(v.state==='match'?'这组定义与板端相符':'这组定义与板端不符')
 parts.push('待查 · 实际构建和设备烧录记录')
 return parts.join('。')
}
