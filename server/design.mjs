// Reopen editable requirements in a fresh project. Derived statuses, approvals,
// attachments, IDs and scripts from a draft are intentionally never imported.
import{makeProject}from'./project.mjs'
import{normalizeBudget}from'../core/budget.mjs'
import{check,clean,number}from'../core/sources.mjs'
import{sha}from'./eda.mjs'
import{now}from'./store.mjs'
export function fromDraft(db,key,seq,d){
 check(d.confirm===true&&typeof d.draft==='string'&&Buffer.byteLength(d.draft)<=1800000,'请确认新建工程并选用 1.8 MB 内的 design.json')
 let x
 try{x=JSON.parse(d.draft.replace(/^\uFEFF/,''))}catch{throw Error('草案文件不是有效的 JSON')}
 check(x?.format==='boardpilot.design.1'&&Array.isArray(x.requirements)&&typeof x.brief==='string'&&x.brief.length<=180000,'仅支持 BoardPilot 可编辑方案草案')
 const p=makeProject(db,{name:d.name,board:d.board,rev:d.rev,variant:d.variant,text:x.brief})
 check(x.requirements.length===p.reqs.length,'原文与逐项需求条数不同，请核对来源')
 for(const [i,r] of p.reqs.entries()){
    const v=x.requirements[i]
    check(v&&r.source===v.source&&r.line===v.line&&['未知','偏好','硬约束','目标'].includes(v.kind),'需求来源或分类不可核实 · '+(i+1))
    Object.assign(r,{kind:v.kind,text:clean(v.text,'需求',700),verify:clean(v.verify,'核对方法',500)})
 }
 check(Array.isArray(x.modules)&&x.modules.length<=40&&Array.isArray(x.interfaces)&&x.interfaces.length<=150,'模块或接口清单不完整')
 p.plan.modules=x.modules.map(t=>({name:clean(t.name,'模块'),domain:String(t.domain||'').slice(0,60),level:String(t.level||'').slice(0,60),license:false}))
 p.plan.interfaces=x.interfaces.map(t=>clean(t,'接口',350))
 p.plan.notes=String(x.notes||'').slice(0,8000)
 for(const k of ['capacity','current'])if(x.singleRail?.[k]!=null)p.plan[k]=number(x.singleRail[k],k,0.00001)
 if(x.budget){
    p.plan.budget=normalizeBudget(x.budget)
    for(const option of p.plan.budget.options)for(const row of option.loads)row.authorized=false
    p.budgetBasis=null
 }
 p.resumed={at:now(),draft:sha(Buffer.from(d.draft)),referencesOnly:true}
 p.family=p.id
 db.transaction(()=>{
    check(db.read(key).seq===seq,'基线变动，请刷新后确认')
    db.save(p,'design.new','已从方案草案另建工程，预算、授权和实物结论需重新核对')
    db.set('current',p.id)
    db.set('nav:'+p.id,{page:'plan'})
 })
 return p.id
}
