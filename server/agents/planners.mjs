import {runPlanner}from'../planner-client.mjs'
import {hasModel,planner,availablePlanners}from'../model.mjs'
import {coverage}from'../../core/request.mjs'
import {check}from'../../core/sources.mjs'
import {findReq,findItem,body}from'./ledger.mjs'
import {jsonHash}from'./facts.mjs'
export const localModels=()=>availablePlanners().map(({id,name,installed})=>({id,name,installed}))
export const isPlanner=v=>v.role==='model'&&['qwen','phi'].includes(v.provider)
export function includePlanners(spec,keys=[]){
 check(Array.isArray(keys)&&keys.length<=2&&new Set(keys).size===keys.length,'SCOPE_DENIED · 仅能选择指定的本机规划器')
 if(keys.length)check(spec.source.length<=500,'本地拆分限 500 字，请精简原话或取消本机模型')
 const prior=[]
 for(const key of keys){
    const v=planner(key)
    const installed=hasModel(key)
    spec.requirements.push({key:'model|'+key,role:'model',provider:key,title:prior.length?'复核拆分':'拆分原话',
       dependencies:prior.slice(),constraints:spec.constraints.map(c=>c.key),spans:[{start:0,end:spec.source.length,text:spec.source}],
       required:false,state:installed?'planned':'blocked',reason:installed?null:'UNSUPPORTED_PROVIDER · 本机尚未安装该模型。'})
    prior.push('model|'+key)
 }
}
export function plannerInput(db,r,t,p){
 const input={text:r.plan.source,params:{model:t.provider,targets:{layout:p.g?.ref,procurement:p.ref}}}
 if(t.dependencies.length){
   const row=db.all('SELECT body FROM bp_requirements WHERE request=?',r.id).map(body).find(a=>a.key===t.dependencies[0])
   check(isPlanner(row)&&row?.state==='verified'&&row.result?.observed?.model===row.provider,'MISSING_INPUT · 请先完成前一项本机拆分')
   input.params.prior={origin:row.provider,plan:row.result.observed.parsed}
 }
 return input
}
export function plannerEngine(db,j,c){
 let cancelled=false,stop
 return {
    async start(){
       const t=findItem(db,j.project,j.requirement)
       const r=findReq(db,j.project,j.request)
       const v=planner(t.provider)
       const input=plannerInput(db,r,t,db.read(j.project))
       check(jsonHash(input)===j.plannerDigest,'STALE_BASE · 前一项规划结果已改变')
       c.audit('turn.sending',{marker:j.id,input:j.plannerDigest})
       c.bind({turn:j.id,model:v.name,hostVersion:'本机 MCP'})
       c.audit('planner.start',{actor:t.provider,expected:v.expected,input:j.plannerDigest,prior:input.params.prior?.origin})
       stop=runPlanner(input,(result,error)=>{
         if(cancelled)return
         if(error||!result){c.end('failed','',error||'本地规划器没有返回拆分');return}
         c.end('returned',result)
       })
    },
    close(){cancelled=true;stop?.()},
    interrupt(){
       cancelled=true;stop?.()
       c.audit('planner.stop',{actor:j.provider,turn:j.id})
       c.end('interrupted','','本地规划已中止，保留原话。再次运行需要单独授权。')
    }
 }
}
export function validatePlanner(job,r,result){
 const v=planner(job.provider)
 check(result?.observed?.model===v.id&&result.observed.digest===v.expected&&result.transport?.writes===0&&Array.isArray(result.steps)&&result.transport.tool==='boardpilot_plan_'+v.id,'VERIFY_FAILED · 缺少可验证的本地模型回执')
 const coverageRows=coverage(r.plan,result.steps).filter(x=>x.role!=='model')
 const gaps=coverageRows.filter(s=>!s.present)
 return {...result,coverage:coverageRows,notice:gaps.length?'模型漏掉 '+gaps.map(t=>t.title).join('、')+'。保留原任务，逐项处理。':'规划回执已核实。工程结果仍须逐项核对。'}
}
