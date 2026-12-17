import {rulesDiff,ratsDiff} from './compare.mjs'
import {readIndex} from './tree.mjs'
import {jsonHash as hash} from '../agents/facts.mjs'
import {ends,difference} from './electrical.mjs'
import {check} from '../../core/sources.mjs'

function norm(index,plan){
 const o=structuredClone(index)
 const keys=plan.mode==='pads'?[['pcbs',plan.doc]]:[['sheets',plan.page],['schematics',plan.parent]]
 for(const [kind,id]of keys){
    const item=o.profile[kind][id]
    delete item.version
    delete item.updateTime
 }
 return o
}
function compareFolder(source,result,plan){
 const a=readIndex(source),b=readIndex(result)
 const issues=[],changed=[]
 const reject=why=>{if(issues.length<50)issues.push(why)}
 const keep=tree=>tree.files.filter(t=>![tree.index,plan.target].includes(t.name))
 if(hash(source.dirs)!==hash(result.dirs)||hash(keep(source))!==hash(keep(result)))reject('目标文件以外的工程目录发生变化')
 if(hash(norm(a.index,plan))!==hash(norm(b.index,plan)))reject('工程索引出现非目标变化')
 const sheet=plan.mode==='schematic'
 const id=sheet?plan.page:plan.doc
 const left=a.docs.get(plan.target),right=b.docs.get(plan.target)
 check(left?.has(id)&&right?.has(id),'WRONG_PAGE · 未找到目标文件或页面')
 const approved=sheet?plan.updates.map(t=>({type:'ATTR',id:t.attr||t.id,field:'value',from:t.from,to:t.to,order:true,wire:t.kind==='wire'})):
 plan.targets.map((t,i)=>({type:'PAD_NET',id:t.id,field:'padNet',from:t.net,to:plan.edits[i].to}))
 const expected=new Map(approved.map(t=>[t.type+'#'+t.id,t]))
 for(const k of new Set([...left.keys(),...right.keys()])){
    const f=left.get(k),t=right.get(k)
    if(!f||!t||f.docType!==t.docType){reject('文档增加、移除或变更类型 '+k);continue}
    for(const key of new Set([...f.atoms.keys(),...t.atoms.keys()])){
       const old=f.atoms.get(key)?.value,next=t.atoms.get(key)?.value
       if((!old&&!next)||hash(old)===hash(next))continue
       const effect=k===id&&plan.effects?.find(t=>t.type+'#'+t.id===key&&hash(old)===t.before&&!next)
       if(effect){changed.push({key,fields:['按批准范围移除派生项'],effect});continue}
       const op=k===id&&expected.get(key)
       const fields=[...new Set([...Object.keys(old||{}),...Object.keys(next||{})])].filter(f=>hash(old?.[f])!==hash(next?.[f]))
       if(!op||!old||!next||old[op.field]!==op.from||next[op.field]!==op.to||
         fields.some(f=>f!==op.field&&
            !(op.order&&f==='zIndex'&&Number.isSafeInteger(old[f])&&Number.isSafeInteger(next[f]))&&
            !(op.wire&&f==='groupId'&&old[f]===''&&!Object.hasOwn(next,'groupId')))){
           reject(key+' 出现未授权差异 '+fields.join('、'))
       }else{
          expected.delete(key)
          changed.push({key,fields,before:op.from,after:op.to,ancillary:fields.filter(k=>k!==op.field).map(k=>({field:k,before:old[k],after:Object.hasOwn(next,k)?next[k]:null,removed:!Object.hasOwn(next,k)}))})
       }
    }
 }
 for(const key of expected.keys())reject(key+' 未按预期落盘')
 return {issues,changed,untouched:keep(source).length}
}
const same=(a,b)=>hash(a)===hash(b)
const sort=arr=>arr.map(hash).sort()
function mapped(net,edits,updates){
 const data=structuredClone(net.components)
 for(const t of edits){
   const a=data[t.uid],pins=Object.values(a?.pinInfoMap||{}).filter(p=>p.number===t.pin)
   check(a?.props.Designator===t.ref&&pins.length===1&&pins[0].net===t.from,'STALE_BASE · 网表位置发生变化')
   pins[0].net=t.to
 }
 for(const t of updates.filter(t=>t.kind==='value')){
   const a=data[t.uid]
   check(a?.props.Designator===t.ref&&a.props.Value===t.from,'STALE_BASE · 属性来源不匹配')
   a.props.Value=t.to
 }
 return data
}
export function verifyElectrical({source,result,plan,pre,post}){
 const sheet=plan.mode==='schematic'
 const disk=compareFolder(source,result,plan)
 const issues=[...disk.issues],unknown=[]
 const match=(name,a,b)=>{if(!same(a,b))issues.push(name+' 出现计划外差异')}
 const a=JSON.parse(pre.sheet.netlist),b=JSON.parse(post.sheet.netlist)
 const s1=ends(a),s2=ends(b),p1=ends(pre.nets),p2=ends(post.nets)
 const prior=difference(p1,s1),remaining=difference(p2,s2)
 const schChanges=difference(s1,s2),pcbChanges=difference(p1,p2)
 match('原理图网表',mapped(a,sheet?plan.edits:[],plan.updates),b.components)
 match('PCB 网表',mapped(pre.nets,sheet?[]:plan.edits,[]),post.nets.components)
 match('图纸标识及一致性状态',[plan.page,true],[post.sheet.page,post.sheet.consistent])
 match('图纸器件',sort(pre.sheet.components),sort(post.sheet.components))
 match('图纸引线',sort(pre.sheet.wires.map(t=>{
    const u=plan.updates.find(u=>u.kind==='wire'&&u.id===t.id)
    return u?{...t,net:u.to}:t
 })),sort(post.sheet.wires))
 match('原理图属性',sort(pre.sheet.attrs.map(t=>{
    const u=plan.updates.find(u=>(u.attr||u.id)===t.id)
    return u?{...t,value:u.to}:t
 })),sort(post.sheet.attrs))
 for(const k of ['parts','holes','texts'])match(k,sort(pre[k]),sort(post[k]))
 for(const k of ['bom','position'])match(k,pre[k],post[k])
 const tracked=plan.tracked||plan.updates.filter(t=>t.kind==='value').map(({uid,ref})=>({uid,ref}))
 const properties=tracked.map(({uid,ref})=>({uid,ref,field:'Value',from:post.nets.components[uid]?.props?.Value??null,to:b.components[uid]?.props?.Value??null})).filter(t=>t.from!==t.to||t.from===null)
 const conflict=remaining.filter(t=>t.from||t.to)
 const drc=rulesDiff(pre.drc,post.drc),rats=ratsDiff(pre.rats,post.rats)
 // Import Changes blocks release. Keep the issue in the count and report its specific cause.
 const importError=!!(drc.known&&drc.added===1&&drc.newItems.length===1&&drc.newItems[0].rule==='Import Changes'&&drc.newItems[0].type==='Netlist Error'&&
   (conflict.length||properties.length)&&drc.newItems[0].objects.some(t=>t[1]==='Schematic Netlist')&&drc.newItems[0].objects.some(t=>t[1]==='PCB Netlist'))
 if(importError)unknown.push('专业版新增 Import Changes 网表错误。当前图纸与 PCB 不一致，禁止交付。')
 for(const [k,d]of [['DRC',drc],['飞线',rats]]){
    if(!d.known)issues.push(k+' 未返回完整结果')
    else if(d.added&&!(k==='DRC'&&importError))issues.push('新增或变化的 '+k+' 问题 '+d.added+' 项')
 }
 const unmatched=remaining.filter(t=>!t.from&&!t.to)
 if(unmatched.length)unknown.push('两侧存在 '+unmatched.length+' 处未接焊盘或无引脚符号，仍须人工辨认')
 if(plan.updates.some(t=>t.kind==='value'))unknown.push('本次只改图纸的 Value 属性，请复核 BOM、实装与器件规格')
 const status=issues.length?'quarantine':conflict.length||properties.length?'split':'review'
 const reason=issues.length?'出现非预期差异或新增物理问题，已隔离，禁止交付。':conflict.length||properties.length?'图纸和 PCB 未同步，禁止发布。请核对差异，另行批准同步或反向变更。':'已重开核对指定变更。仅保留为评审副本，禁止直接生产。'
 const electrical={prior,remaining,schChanges,pcbChanges,conflict,properties,importError,unmatched,source:{sch:hash(s1),pcb:hash(p1)},result:{sch:hash(s2),pcb:hash(p2)}}
 return {status,reason,issues,unknown,disk,drc,rats,production:false,electrical,poses:[],xy:{known:true,changed:[]},
    files:{source:source.hash,result:result.hash,unchanged:disk.untouched},
    fingerprints:{bom:[hash(pre.bom),hash(post.bom)],position:[hash(pre.position),hash(post.position)]},
    counts:{components:post.parts.length,texts:post.texts.length,holes:post.holes.length}}
}
