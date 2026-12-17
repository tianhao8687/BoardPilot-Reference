import{checkedRoute}from'../routing/plan.mjs'
import {jsonHash as hash}from'../agents/facts.mjs'
import {toleranceUM,um}from'./proposal.mjs'
import {check}from'../../core/sources.mjs'
import Papa from'papaparse'
const stable=rows=>rows.map(v=>hash(v)).sort()
const equal=(a,b)=>hash(a)===hash(b)
const keyOf=t=>t.type+'/'+t.id
const changes=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!equal(a[k],b[k]))
function subtract(a,b){
 const seen=new Map()
 for(const row of b){const h=hash(row);seen.set(h,(seen.get(h)||0)+1)}
 return a.filter(row=>{
   const key=hash(row),n=seen.get(key)||0
   if(!n)return true
   seen.set(key,n-1);return false
 })
}
function diff(left,right){
 if(!left||!right)return {known:false,before:left?.length??null,after:right?.length??null,added:null,removed:null}
 const added=subtract(right,left),removed=subtract(left,right)
 return {known:true,before:left.length,after:right.length,added:added.length,removed:removed.length,
    newItems:added.slice(0,60),resolvedItems:removed.slice(0,60),afterHash:hash(stable(right)),beforeHash:hash(stable(left))}
}
function rules(raw){
 if(!raw||!['passed','failed','success','completed'].includes(raw.state)||!Array.isArray(raw.violations)||raw.totalCount!==raw.violations.length||raw.failedItems!==0)return null
 if(raw.violations.some(v=>!v.ruleName&&!v.errorType||!v.position&&!v.obj1&&!v.obj2))return null
 return raw.violations.map(v=>({rule:v.ruleName||null,type:v.errorType||null,layer:(v.layerIds||[]).slice().sort(),
    objects:[[v.obj1,v.obj1Type],[v.obj2,v.obj2Type]].sort(),position:v.position?{x:um(v.position.x),y:um(v.position.y)}:null,severity:v.severity||'unknown'}))
}
function rats(raw){
 if(!Array.isArray(raw?.items)||raw.hasMore!==false||raw.total!==raw.items.length)return null
 return raw.items.map(({globalIndex,...v})=>v)
}
export const rulesDiff=(a,b)=>diff(rules(a),rules(b))
export const ratsDiff=(a,b)=>diff(rats(a),rats(b))
function library(idx){
 const list=[]
 for(const [id,d]of idx.bundle){
    if(id===idx.doc)continue
    const data=[...d.atoms.values()].filter(t=>t.value).map(t=>[keyOf(t),hash(t.value)]).sort()
    list.push([d.docType,id,hash(data)])
 }
 return hash(list.sort())
}
function cleanHead(idx){
 const out=structuredClone(idx.index)
 for(const key of ['updateTime','version'])delete out.profile.pcbs[idx.doc][key]
 return hash(out)
}
function compareDisk(before,after,plan){
 const issues=[],changed=[],fills=[]
 function problem(k){if(issues.length<100)issues.push(k)}
 if(cleanHead(before)!==cleanHead(after))problem('工程索引内容超出目标版本字段')
 const lib=library(after)
 if(library(before)!==lib)problem('内嵌封装、图形或器件库发生变化')
 const left=new Map(before.rows.map(t=>[keyOf(t),t])),right=new Map(after.rows.map(t=>[keyOf(t),t]))
 const allowed=new Map(plan.ops.map(t=>[t.id,t]))
 for(const k of new Set([...left.keys(),...right.keys()])){
   const row=left.get(k),next=right.get(k)
   const a=row?.value,b=next?.value
   if(plan.copper?.planes?.length&&row?.type==='LAYER_FILL'&&next&&a&&b&&!equal(a,b)){
      const key=JSON.parse(row.id)[1],authorized=plan.copper.planes.find(v=>v.key===key)
      const nets=[...new Set((b.fill||[]).map(t=>t.netName))].sort()
      if(!authorized||!equal(nets,authorized.nets)||changes(a,b).some(t=>t!=='fill')||b.fill.some(t=>t.layerId!==key||t.locked))problem(k+' 内电层网络、锁定或授权不匹配')
      fills.push({key:k,before:hash(a),after:hash(b)})
      continue
   }
   if(plan.copper&&(row||next).type==='POURED'&&!equal(a,b)){
      if([a,b].filter(Boolean).some(r=>Object.keys(r).some(key=>key!=='pourFill')||!Array.isArray(r.pourFill))){
         problem(k+' 未识别的派生数据字段')
      }
      fills.push({key:k,before:a?hash(a):null,after:b?hash(b):null})
      continue
   }
   if(!row||!next){problem(k+(row?' 意外删除':' 意外新增'));continue}
   if(equal(a,b))continue
   const track=plan.route&&row.type==='LINE'&&plan.route.actions.find(t=>t.id===row.id)
   if(track){
      const fields=changes(a,b)
      if(track.beforeHash!==hash(a)||!equal(fields.slice().sort(),track.fields.slice().sort())||fields.some(k=>!Number.isFinite(b[k])||Math.abs(b[k]-track.to[k])*25.4>toleranceUM))problem(k+' 超出允许线路变化')
      changed.push({key:k,fields,before:Object.fromEntries(fields.map(f=>[f,a[f]])),after:Object.fromEntries(fields.map(f=>[f,b[f]]))})
      continue
   }
   const owner=row.type==='ATTR'?allowed.get(a.parentId):allowed.get(row.id)
   const direct=owner&&((row.type==='STRING'&&owner.kind==='move_text')||(row.type==='COMPONENT'&&owner.kind==='move_component'))
   const attached=owner?.kind==='move_component'&&row.type==='ATTR'&&a.parentId===b.parentId
   if(!direct&&!attached){problem(k+' 未经批准的图元变化');continue}
   const fields=changes(a,b)
   for(const f of fields){
      if(f==='specialColor'&&direct&&a[f]==null&&b[f]==null)continue
      if(f==='specialColor'&&direct&&owner.color==='#000000'&&a[f]==='#000000'&&b[f]===null&&owner.ancillary.length)continue
      if(attached&&f==='zIndex'&&Number.isSafeInteger(a[f])&&Number.isSafeInteger(b[f])&&owner.ancillary.length)continue
      if(owner.fields.includes(f)&&Number.isFinite(a[f])&&Number.isFinite(b[f])&&Math.abs((b[f]-a[f])*25.4-owner.delta[f])<=toleranceUM)continue
      problem(k+' 变化了非批准字段 '+f)
   }
   changed.push({key:k,fields,before:Object.fromEntries(fields.map(f=>[f,a[f]])),after:Object.fromEntries(fields.map(f=>[f,b[f]]))})
 }
 for(const op of plan.ops){
    const k=(op.kind==='move_text'?'STRING/':'COMPONENT/')+op.id
    const v=right.get(k)?.value
    if(!v||!['x','y'].every(f=>Number.isFinite(v[f])&&Math.abs(v[f]*25.4-op.to[f])<=toleranceUM))problem(k+' 落盘坐标未命中')
 }
 if(plan.copper&&!after.rows.some(t=>t.type==='POURED'&&t.value.pourFill?.length))problem('重算铺铜后未检测到铜形状')
 return {issues,changed,fills,atomCount:[left.size,right.size],library:lib}
}

function csv(file){
 if(!file?.length)return null
 const buf=Buffer.from(file)
 const text=buf.toString(buf[0]===0xff&&buf[1]===0xfe?'utf16le':'utf8').replace(/^\uFEFF/,'')
 const m=Papa.parse(text,{delimiter:text.includes('\t')?'\t':',',skipEmptyLines:'greedy'})
 if(m.errors.length||!m.data.length)return null
 const [header,...rows]=m.data
 if(!rows.length||rows.some(r=>r.length!==header.length))return null
 return {header,rows}
}
const rx=/^(?:Mid|Ref|Pad) ([XY])$/i
const number=v=>typeof v==='string'&&/^-?\d+(?:\.\d+)?\s*mm$/i.test(v)?Number.parseFloat(v)*1000:null
function positionCheck(a,b,plan){
 const left=csv(a),right=csv(b)
 const changed=[],problems=[]
 if(!left||!right||!equal(left.header,right.header))return {known:false}
 const idx=left.header.findIndex(k=>k==='Designator'||k==='位号')
 if(idx<0||left.header.filter(k=>rx.test(k)).length<2)return {known:false}
 const targets=plan.ops.filter(t=>t.kind==='move_component')
 const rightRows=new Map(right.rows.map(r=>[r[idx],r]))
 if(rightRows.size!==right.rows.length||left.rows.length!==right.rows.length||new Set(left.rows.map(r=>r[idx])).size!==left.rows.length)return {known:false}
 for(const old of left.rows){
    const name=old[idx],next=rightRows.get(name),owner=targets.find(op=>op.name===name)
    if(!next){problems.push(name+' 丢失');continue}
    if(!owner){if(!equal(old,next))problems.push(name+' 非目标贴装数据变化');continue}
    const fields=[]
    for(const [i,key]of left.header.entries()){
       const axis=key.match(rx)?.[1].toLowerCase()
       if(!axis){
         if(old[i]!==next[i])problems.push(name+' 贴装属性变更 '+key)
         continue
       }
       const delta=owner.delta[axis]
       const v=number(old[i]),u=number(next[i])
       if(v==null||u==null){
         if(old[i]!==next[i]||key.startsWith('Ref'))problems.push(name+' 缺少 '+key)
       }else if(Math.abs(u-v-delta)>1.01)problems.push(name+' 坐标表不符 '+key)
       else if(delta)fields.push({key,before:old[i],after:next[i]})
    }
    if(!fields.length)problems.push(name+' 未检测到贴装坐标变化')
    changed.push({name,fields})
 }
 return {known:true,count:left.rows.length,changed,problems,excluded:targets.filter(t=>!rightRows.has(t.name)).map(t=>t.name)}
}
function checkCanvas(data,plan,after){
 const issues=[],poses=[]
 for(const op of plan.ops){
    const comp=op.kind==='move_component'
    const list=comp?data.parts:data.texts
    const items=list.filter(t=>t.id===op.id)
    const v=items[0]
    if(items.length!==1||v.locked!==false||v.layer!==(comp?1:3)||(comp?v.ref:v.text)!==op.name||
      comp&&(v.uid||null)!==(op.from.uid||null)||Math.abs(Math.sin((v.angle-op.from.angle)*Math.PI/360))>1e-6){
      issues.push(op.name+' 原生身份、朝向或状态不匹配');continue
    }
    const at=after?op.to:op.at
    const xy={x:um(v.x),y:um(v.y)}
    const err=Math.max(...['x','y'].map(k=>Math.abs(at[k]-v[k]*25.4)))
    if(!(err<=toleranceUM))issues.push(op.name+' 原生位置超出容差')
    poses.push({id:v.id,name:op.name,expected:at,actual:xy,mil:{x:v.x,y:v.y},angle:v.angle,errUM:Math.round(err*10000)/10000})
 }
 return {poses,issues}
}
export function requireCurrent(data,plan,index){
 const r=checkCanvas(data,plan,false)
 check(!r.issues.length,'STALE_BASE · '+r.issues.join('；'))
 check(data.parts.length===index.components.length&&data.texts.length===index.rows.filter(v=>v.type==='STRING').length,'STALE_BASE · 原生器件或文字总数不符')
 check(data.nets?.components&&data.bom?.length&&data.position?.length,'MISSING_INPUT · 原生网表、BOM 或贴装坐标未取得')
 return r
}

export function verifyCopy({before,after,base,tree,plan,pre,post}){
 const disk=compareDisk(before,after,plan)
 const canvas=checkCanvas(post,plan,true)
 const issues=[...disk.issues,...canvas.issues],unknown=[]
 const unchanged=(label,left,right)=>{if(!equal(left,right))issues.push(label+' 发生计划外变化')}
 const outside=(t)=>t.files.filter(f=>f.name!==plan.target&&f.name!==t.index)
 unchanged('目录结构',base.dirs,tree.dirs)
 unchanged('未批准的文件',outside(base),outside(tree))
 const affected=new Set(plan.ops.map(t=>t.id))
 for(const key of ['parts','texts','holes']){
    const norm=arr=>stable(arr.filter(v=>!affected.has(v.id)||key==='holes'))
    unchanged(key,norm(pre[key]),norm(post[key]))
    if(pre[key].length!==post[key].length)issues.push(key+' 数量不同')
 }
 const drc=rulesDiff(pre.drc,post.drc),rats=ratsDiff(pre.rats,post.rats)
 if(!drc.known)unknown.push('DRC 未返回完整规则详情')
 else if(drc.added)issues.push('新增或变化的 DRC 问题 '+drc.added+' 项')
 if(!rats.known)unknown.push('飞线结果缺失或被截断')
 else if(rats.added)issues.push('新增或变化的飞线 '+rats.added+' 条')
 if(!pre.nets?.components||!post.nets?.components)issues.push('缺原生电气网表')
 else unchanged('原生 PCB 网表',pre.nets.components,post.nets.components)
 const bom1=csv(pre.bom),bom2=csv(post.bom)
 if(!bom1||!bom2)issues.push('未能解析 BOM')
 else unchanged('物料信息',stable(bom1.rows),stable(bom2.rows))
 const xy=positionCheck(pre.position,post.position,plan)
 if(xy.known){issues.push(...xy.problems);if(xy.excluded.length)unknown.push('部分器件无贴装行，请人工核对')}
 else issues.push('未能复核贴装表')
 let route
 if(plan.route){
   if(unknown.length||drc.after!==0||rats.after!==0||post.drc?.state!=='passed')issues.push('局部改线须取得完整无违规且无飞线的原生结果')
   if(disk.changed.length!==plan.route.actions.length)issues.push('计划内线段变化数量不一致')
   try{
     route=checkedRoute(before,after,plan,pre,post)
     if(route.fills.report.some(t=>!t.known))issues.push('铺铜图形无法完整核对，请人工复核')
   }catch(e){issues.push(e.message.slice(0,300))}
 }
 const status=issues.length?'quarantine':'review'
 return {status,...(route?{route}:{}),production:false,unit:'µm',toleranceUM,issues,unknown,disk,poses:canvas.poses,drc,rats,xy,
   files:{source:base.hash,result:tree.hash,unchanged:outside(base).length},
   fingerprints:{bom:[hash(bom1),hash(bom2)],pcbNets:[hash(pre.nets?.components),hash(post.nets?.components)],holes:[hash(stable(pre.holes)),hash(stable(post.holes))]},
   counts:{components:post.parts.length,texts:post.texts.length,holes:post.holes.length},
   reason:issues.length?'计划外差异或不完整结果，隔离保存。':route?.restored?'已恢复原走线，投影冲突重新出现。仅用于核对历史。':route?'已重开测量局部走线。未验证装壳、信号完整性或投产条件。':'重开后几何变更符合授权，保留为评审副本。未获得生产许可。'}
}
