import {check} from '../../core/sources.mjs'
import {jsonHash as hash} from '../agents/facts.mjs'
import {readIndex} from './tree.mjs'
import {checkedFields} from './proposal.mjs'

// Compare endpoint identity, including disconnected pads. Never equate two nets by their label alone.
export function ends(netlist) {
 const net=typeof netlist==='string'?JSON.parse(netlist):netlist
 const rows=[],names=new Set(),seen=new Set()
 check(net?.components&&Object.keys(net.components).length,'MISSING_INPUT · 未取得原生器件表')
 for(const [uid,t] of Object.entries(net.components)){
   const ref=t.props?.Designator
   check(typeof ref==='string'&&ref&&uid===t.props['Unique ID']&&!names.has(ref)&&t.pinInfoMap&&typeof t.pinInfoMap==='object','AMBIGUOUS_TARGET · 位号或唯一 ID 无法对应')
   names.add(ref)
   for(const pad of Object.values(t.pinInfoMap)){
     const pin=String(pad.number??'')
     const key=JSON.stringify([uid,ref,pin])
     check(pin&&!seen.has(key)&&typeof pad.net==='string','AMBIGUOUS_TARGET · 引脚重复或网络未给出')
     rows.push({key,uid,ref,pin,net:pad.net})
     seen.add(key)
   }
 }
 check(rows.length>0,'MISSING_INPUT · 原生网表没有端点')
 return rows.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
}
export function difference(a,b){
 const table=rows=>new Map(rows.map(t=>[t.key,t]))
 const x=table(a),y=table(b),out=[]
 for(const k of new Set([...x.keys(),...y.keys()])){
   const f=x.get(k),t=y.get(k)
   if(f?.net===t?.net)continue
   const {uid,ref,pin}=f||t
   out.push({uid,ref,pin,from:f?.net??null,to:t?.net??null})
 }
 return out
}
function groupById(rows){
 const map=new Map()
 for(const r of rows){
   const id=r.value?.parentId||r.value?.lineGroup
   if(!id)continue
   if(!map.has(id))map.set(id,[])
   map.get(id).push(r)
 }
 return map
}
export function sheetCatalog(tree,index){
 const src=readIndex(tree),p=src.index.profile,pages=[],pads=[]
 const named=new Map(index.components.map(r=>[r.id,r]))
 const attr=groupById(index.rows)
 for(const r of index.rows){
   if(r.type!=='PAD_NET'||!r.value.padNet)continue
   const [,id,pin,pad]=JSON.parse(r.id)
   const comp=named.get(id),uid=comp?.value.attrs?.['Unique ID']||attr.get(id)?.find(t=>t.value.key==='Unique ID')?.value.value
   if(!uid||!comp||!index.names.has(id)||comp.value.locked!==false||r.value.locked)continue
   pads.push({uid,ref:index.names.get(id),component:id,pad,pin:String(pin),net:r.value.padNet,id:r.id})
 }
 for(const [id,meta] of Object.entries(p.sheets||{})){
   const parent=meta.schematic_uuid
   if(p.schematics?.[parent]?.board!==index.board)continue
   const {doc,name}=src.selected.get(id)
   const rows=[...doc.atoms.values()].filter(t=>t.value)
   if(rows.find(t=>t.type==='META')?.value.schematic!==parent)continue
   const grouped=groupById(rows)
   const values=[],wires=[]
   for(const row of rows){
     if(row.type==='COMPONENT'&&row.value.locked||!['WIRE','COMPONENT'].includes(row.type))continue
     const items=grouped.get(row.id)||[]
     const field=k=>items.filter(a=>a.type==='ATTR'&&a.value.key===k)
     const get=k=>field(k).length===1?field(k)[0]:null
     if(row.type==='COMPONENT'){
       const v=get('Value'),ref=get('Designator')?.value.value,uid=get('Unique ID')?.value.value
       if(v&&ref&&uid&&!v.value.locked&&typeof v.value.value==='string'&&v.value.value.length<=90)
         values.push({kind:'value',id:v.id,parent:row.id,ref,uid,from:v.value.value,line:v.line,legacyLock:row.value.locked==null||v.value.locked==null})
     }else{
       const n=get('NET')
       const segments=items.filter(t=>t.type==='LINE')
       if(!n||!n.value.value||typeof n.value.value!=='string'||n.value.value.length>90||segments.length!==1)continue
       const t=segments[0].value
       wires.push({kind:'wire',protected:row.value.locked!==false||!!n.value.locked||!!t.locked,id:row.id,attr:n.id,from:n.value.value,line:n.line,segment:[t.startX,t.startY,t.endX,t.endY]})
     }
   }
   pages.push({id,title:meta.title,parent,name,values,wires})
 }
 return {pages,pads}
}
const one=(rows,why)=>{check(rows.length===1,'AMBIGUOUS_TARGET · '+why);return rows[0]}
const shape=(idx,page,updates,edits,inverseOf=null,mode='schematic')=>({
 mode,board:idx.board,doc:idx.doc,target:mode==='schematic'?page.name:idx.name,page:page.id,parent:page.parent,title:page.title,updates,edits,inverseOf,
 ops:[],requiresAncillary:true,
 protected:['其他属性和器件','封装、坐标、铜线和孔','其余图页、工程依赖及固件'],
 checks:['唯一 ID、页、位号和引脚','改前与重开的原生双侧网表','非目标图元与目录逐项比对','新增 DRC 和飞线隔离'],
 warnings:mode==='schematic'?['仅改此页，允许属性显示顺序随专业版调整，允许移除空的网络标签组标记。实际分组不得改变。PCB 不会自动同步。任何不一致都阻止交付。',...(updates.some(v=>v.legacyLock)?['此版原理图未显式记录属性锁定状态，请在专业版确认可编辑后批准。']:[])]:['仅改两处焊盘的网络。专业版可能更新相关空规则和泪滴。新增物理错误将隔离副本，禁止生产。']
})
export function sheetPlan(tree,idx,input,inverse){
 checkedFields(input,['page','value','pair'])
 const {pages,pads}=sheetCatalog(tree,idx)
 const page=one(pages.filter(t=>t.id===input.page),'图页不属于选定板卡')
 const updates=[],edits=[]
 if(input.value){
    const {id,from,to}=input.value
    checkedFields(input.value,['id','from','to'])
    const r=one(page.values.filter(t=>t.id===id&&t.from===from),'未找到唯一的未锁定属性或改前值已变化')
    check(typeof to==='string'&&to!==from&&to===to.trim()&&to.length>0&&to.length<=90&&!/[\p{C}<>={}$]/u.test(to),'INVALID_VALUE · 仅支持 1 至 90 字的普通 Value 属性')
    updates.push({...r,to})
 }
 if(input.pair){
   check(Array.isArray(input.pair)&&input.pair.length===2,'SCOPE_DENIED · 请成对指定要互换的短线和预期端点')
   for(const [i,q] of input.pair.entries()){
      checkedFields(q,['id','from','uid','ref','pin'])
      const wire=one(page.wires.filter(t=>!t.protected&&t.id===q.id&&t.from===q.from),'短线不唯一、已锁定或已变化')
      const to=input.pair[1-i]?.from
      check(to&&to!==wire.from&&typeof to==='string','SCOPE_DENIED · 须选择两个不同现有网络')
      const {uid,ref,pin,from}=q
      const pad=one(pads.filter(t=>t.uid===uid&&t.ref===ref&&t.pin===pin),'原 PCB 位号、UID 和引脚无法唯一匹配')
      check(inverse||pad.net===from,'STALE_BASE · 所选 PCB 焊盘与短线网络不同')
      updates.push({...wire,to})
      edits.push({uid,ref,pin,from,to})
   }
   check(edits[0].uid!==edits[1].uid||edits[0].pin!==edits[1].pin,'SCOPE_DENIED · 两端点不可重复')
 }
 check(updates.length,'请选择属性或要交换的两个网络端点')
 return shape(idx,page,updates,edits,inverse||null)
}
export function reverseSheet(tree,idx,job,ids){
 const v=job.plan
 const selected=v.updates.filter(t=>ids?.includes(t.id))
 check(Array.isArray(ids)&&selected.length&&selected.length===ids.length,'SCOPE_DENIED · 未精确指定反向操作')
 const field=selected.find(t=>t.kind==='value'),wires=selected.filter(t=>t.kind==='wire')
 check(wires.length!==1,'SCOPE_DENIED · 网络互换不可只撤回一端')
 const value=field?{id:field.id,from:field.to,to:field.from}:null
 const pair=wires.length?wires.map((w,i)=>{const {uid,ref,pin}=v.edits[i];return {id:w.id,from:w.to,uid,ref,pin}}):null
 return sheetPlan(tree,idx,{page:v.page,value,pair},job.id)
}
export function checkLive(data,sheet,plan){
 check(data.nets?.components&&data.bom?.length&&data.position?.length&&sheet.consistent&&sheet.page===plan.page,'MISSING_INPUT · 未取得完整原生基线')
 const pcb=ends(data.nets),sch=ends(sheet.netlist)
 for(const op of plan.updates){
   if(op.kind==='value'){
      one(sheet.components.filter(t=>t.id===op.parent&&t.uid===op.uid&&t.ref===op.ref),'原生器件与属性不对应')
      one(sheet.attrs.filter(t=>t.id===op.id&&t.parent===op.parent&&t.key==='Value'&&t.value===op.from),'原生属性已变动')
   }else one(sheet.wires.filter(t=>t.id===op.id&&t.net===op.from&&hash(t.line)===hash(op.segment)),'短线与目标不符')
 }
 for(const e of plan.edits){
    const find=(rows,val)=>one(rows.filter(t=>t.uid===e.uid&&t.ref===e.ref&&t.pin===e.pin&&t.net===val),'原生网表未能确认指定端点')
    find(sch,plan.mode==='pads'&&!plan.inverseOf?e.to:e.from)
    if(!plan.inverseOf||plan.mode==='pads')find(pcb,e.from)
 }
 return {schema:hash(sch),pcb:hash(pcb),differences:difference(pcb,sch)}
}

export function padPlan(tree,idx,job,reverse=false){
 const previous=job.plan
 check(job.receipt?.files.result===tree.hash&&previous.edits.length===2&&
    (reverse?previous.mode==='pads':previous.mode==='schematic'&&job.state==='split'),'SCOPE_DENIED · 需从未改动的双侧对照结果另行确认')
 const {pages,pads}=sheetCatalog(tree,idx)
 const page=one(pages.filter(t=>t.id===previous.page),'图页已变化')
 const edits=previous.edits.map(t=>reverse?{...t,from:t.to,to:t.from}:t)
 const effects=[],targets=[]
 for(const edit of edits){
   const pad=one(pads.filter(t=>t.net===edit.from&&t.ref===edit.ref&&t.uid===edit.uid&&t.pin===edit.pin),'原端点可能锁定或已改变')
   targets.push(pad)
   for(const row of idx.rows){
     const f=row.value
     if(row.type==='TEARDROP'&&f.refs?.includes(pad.component+pad.pad)){
       check(f.locked===false,'LOCKED · 不可更改锁定的泪滴')
       effects.push({type:row.type,id:row.id,net:f.netName,owner:edit.ref+'.'+edit.pin,before:hash(f)})
     }
     if(row.type==='RULE_SELECTOR'&&JSON.parse(row.id)[1]?.[1]===edit.from&&
        !f.parent&&!f.locked&&[f.ruleKeyValue,f.copperValue,f.innerPlaneValue].every(o=>o&&Object.keys(o).length===0)){
       effects.push({type:row.type,id:row.id,net:edit.from,owner:edit.ref+'.'+edit.pin,before:hash(f)})
     }
   }
 }
 const plan=shape(idx,page,[],edits,reverse?job.id:null,'pads')
 return {...plan,effects,targets,related:job.id}
}
