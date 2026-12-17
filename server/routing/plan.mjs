import{inspectFills}from'./fill.mjs'
import{check,clean}from'../../core/sources.mjs'
import{checkedFields,toleranceUM}from'../native/proposal.mjs'
import{jsonHash as hash}from'../agents/facts.mjs'
import{enclosure,bounds}from'./enclosure.mjs'
import{guardDiagonalEnds,checkOtherTracks,obstacles,measureSegments,unit,round}from'./distance.mjs'
const near=(x,y,tol=.0000011)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=tol
const xy=(v,s)=>[v[s+'X'],v[s+'Y']]
const diagonal=(x,y)=>Math.abs(x)>.01&&near(Math.abs(x),Math.abs(y))
const vec=([a,b],[c,d])=>[c-a,d-b]
const validPair=(a,b)=>near(a.endX,b.startX)&&near(a.endY,b.startY)
const val=t=>({startX:t.startX,startY:t.startY,endX:t.endX,endY:t.endY})
const fields=['startX','startY','endX','endY']
const milk=v=>Number(v.toFixed(6))
function segments(idx,group){
 const layers=idx.rows.filter(t=>t.type==='LAYER'&&t.value.layerId===group.layer)
 check(layers.length===1&&layers[0].value.locked===false&&layers[0].value.use===true,'LOCKED_LAYER · 目标层锁定或未启用')
 const rows=group.ids.map(id=>{
    const t=check(idx.rows.find(r=>r.type==='LINE'&&r.id===id),'WRONG_TARGET · 走线 ID 不存在或类型不同')
    const v=t.value
    check(v.locked===false&&v.groupId===0&&!v.partitionId,'LOCKED_TARGET · 锁定、有组或在分区中的线段无法单独修改')
    check(v.layerId===group.layer&&v.netName===group.net,'WRONG_TARGET · 图层或网络不符')
    return t
 })
 const [a,b,c]=rows.map(t=>t.value)
 check(rows.every(t=>t.value.width===b.width)&&validPair(a,b)&&validPair(b,c),'WRONG_TARGET · 路径非同宽或前后不连续')
 const vert=near(b.startX,b.endX)
 check(vert!==near(b.startY,b.endY),'UNSUPPORTED_ROUTE · 中间段须水平或竖直')
 for(const l of [a,c])check(diagonal(...vec(xy(l,'start'),xy(l,'end'))),'UNSUPPORTED_ROUTE · 相邻两段都必须为 45°')
 return {rows,vert}
}
function shifted(rows,vert,mu){
 const proposed=structuredClone(rows)
 const [first,middle,last]=proposed.map(t=>t.value)
 const delta=mu/25.4
 for(const [edge,s,t]of [[first,'end','start'],[last,'start','end']]){
   const {startX,startY,endX,endY}=edge
   const sign=Math.sign((endX-startX)*(endY-startY))
   const x=milk(edge[s+'X']+(vert?delta:delta*sign))
   const y=milk(edge[s+'Y']+(vert?delta*sign:delta))
   edge[s+'X']=middle[t+'X']=x
   edge[s+'Y']=middle[t+'Y']=y
 }
 return proposed
}
function checkDirection(before,after){
 const [a,b,c]=after.map(t=>t.value)
 check(validPair(a,b)&&validPair(b,c),'NON_CONTIGUOUS · 端点错开')
 for(let i=0;i<3;i++){
    const old=before[i].value,next=after[i].value
    const [u,v]=vec(xy(old,'start'),xy(old,'end')),[x,y]=vec(xy(next,'start'),xy(next,'end'))
    check(Math.hypot(x,y)*unit>=.1&&u*x+v*y>0&&Math.abs(x*v-y*u)<.00001*Math.hypot(u,v),'BAD_BEND · 移动后出现短线、折返或角度变化')
 }
 check(xy(a,'start').every((n,i)=>n===xy(before[0].value,'start')[i])&&xy(c,'end').every((n,i)=>n===xy(before[2].value,'end')[i]),'ANCHOR_CHANGED · 外侧端点必须保持不变')
}
const copperPlan=(idx,selected)=>{
 const pours=idx.rows.filter(t=>t.type==='POUR')
 const layers=new Set(selected.map(t=>t.layer))
 check(pours.length&&pours.length<=80&&pours.every(t=>[1,2].includes(t.value.layerId)&&t.value.locked===false)&&!idx.rows.some(t=>t.type==='LAYER_FILL'),'LOCKED_COPPER · 仅支持没有锁定铜区的外层铺铜')
 const regions=pours.filter(t=>layers.has(t.value.layerId))
 check(regions.length&&[...layers].every(l=>regions.some(t=>t.value.layerId===l)),'MISSING_COPPER · 所选板面需要可核验的铺铜定义')
 return {planes:[],layers:[...layers].sort(),regions:regions.map(t=>({id:t.id,net:t.value.netName,layer:t.value.layerId,definition:hash(t.value)})),
    scope:'重算所选层全部铺铜。未授权修改铜区边界、网络或规则，需人工复核重算的派生填充。'}
}
const routes=idx=>idx.rows.filter(t=>t.type==='LINE'&&[1,2].includes(t.value.layerId))
const wireKey=t=>[t.id,t.value.netName,t.value.layerId,t.value.locked,t.value.width,val(t.value)]
export function planRoutes(idx,geometry,input,undo=null){
 const restore=!!undo
 const shell=enclosure(idx,input,geometry,restore)
 const channels=input.channels
 check(Array.isArray(channels)&&channels.length>=1&&channels.length<=6&&Array.isArray(input.protected)&&input.protected.length<=1000,'INVALID_ROUTE · 需要 1–6 组路径和受保护对象清单')
 const protectedSet=new Set(input.protected)
 check(protectedSet.size===input.protected.length&&input.protected.every(v=>typeof v==='string'&&idx.rows.filter(t=>t.id===v).length===1),'WRONG_TARGET · 受保护清单不唯一或对象缺失')
 const ids=new Set(),nets=new Set()
 const changes=[],actions=[],groups=[]
 const original=obstacles(idx)
 for(const g of channels){
   checkedFields(g,['net','layer','solid','ids','shiftUM','region'])
   check(clean(g.net)===g.net&&[1,2].includes(g.layer)&&Array.isArray(g.ids)&&g.ids.length===3&&bounds(g.region)&&
     Number.isSafeInteger(g.shiftUM)&&Math.abs(g.shiftUM)>=10&&Math.abs(g.shiftUM)<=2000,'INVALID_ROUTE · 需要三个连续图元，偏移 10–2000 整数微米')
   check(!nets.has(g.net),'INVALID_ROUTE · 每条网络只开放一组调整')
   check(shell.zones.some(t=>t.solid===g.solid&&t.layer===g.layer),'INVALID_ZONE · 路径与禁布投影不对应')
   nets.add(g.net)
   const {rows,vert}=segments(idx,g)
   const target=shifted(rows,vert,restore?-g.shiftUM:g.shiftUM)
   if(restore){
      for(let i=0;i<rows.length;i++){
         const t=check(undo.actions.find(t=>t.id===rows[i].id),'SCOPE_DENIED · 撤回目标与上次不同')
         check(fields.every(k=>near(t.to[k],rows[i].value[k],toleranceUM/25.4)),'STALE_BASE · 线路已被手动改动')
         Object.assign(target[i].value,t.at)
      }
   }
   checkDirection(rows,target)
   guardDiagonalEnds(rows,target,original)
   for(let i=0;i<3;i++){
     const t=rows[i],v=t.value
     check(!ids.has(t.id)&&!protectedSet.has(t.id),'LOCKED_TARGET · 受保护或重复选中图元 '+t.id)
     ids.add(t.id)
     const at=val(v),to=val(target[i].value)
     const altered=fields.filter(k=>!near(at[k],to[k]))
     check(altered.length===(i===1?4:2),'INVALID_ROUTE · 走线移动字段不完整')
     actions.push({id:t.id,name:g.net,layer:g.layer,locked:false,width:v.width,at,to,fields:altered,beforeHash:hash(v),line:t.line})
     changes.push(target[i])
   }
   // EasyEDA splits a segment at a still-occupied junction when extending through it.
   // Preserve identity by freeing the interior junctions first. Never accept generated IDs.
   const trio=actions.splice(-3)
   const priority=t=>{
      if(t.fields.length===4)return 1
      const len=xy=>Math.hypot(xy.endX-xy.startX,xy.endY-xy.startY)
      return len(t.to)<len(t.at)?0:2
   }
   actions.push(...trio.sort((a,b)=>priority(a)-priority(b)))
   const before=measureSegments(rows,original,g,shell)
   check(restore||before.zones.some(t=>t.solid===g.solid&&t.gapMM<t.clearance),'EMPTY_MOVE · 目前走线未侵入所选投影或其间距，无需调整')
   groups.push({...g,axis:vert?'X':'Y',shiftUM:restore?-g.shiftUM:g.shiftUM,before})
 }
 const projected={...idx,rows:idx.rows.map(v=>v.type==='LINE'&&ids.has(v.id)?changes.find(t=>t.id===v.id):v)}
 const items=obstacles(projected)
 for(const g of groups){
    const {rows}=segments(projected,g)
    g.after=measureSegments(rows,items,g,shell,{clear:!restore})
    g.differenceMM=round(g.after.lengthMM-g.before.lengthMM)
 }
 if(!restore)checkOtherTracks(items,shell)
 // Both bends share one middle segment and must move together. Never authorize a single vertex out of context.
 const copper=copperPlan(idx,groups)
 const wires=routes(idx),via=idx.rows.filter(t=>t.type==='VIA')
 return {algorithm:'BoardPilot.native.route.1',mode:'route',doc:idx.doc,board:idx.board,target:idx.name,unit:'µm',toleranceUM,
    ops:[],group:'atomic',requiresAncillary:true,copper,inverseOf:undo?.id||null,
    route:{shell,input,actions,groups,lineUnits:'mil',toleranceUM,unchanged:wires.length-actions.length,
       sourceLines:hash(wires.map(wireKey).sort()),vias:via.length,sourceVias:hash(via.map(t=>[t.id,hash(t.value)]).sort()),
       protectedIDs:input.protected,fullRouter:false,production:false},
    protected:['所有未选走线、过孔和锁定图元','两端固定锚点、线宽、层、网络','器件、丝印、焊盘、板框、铜区定义、原理图','原始工程、物料、贴装和固件'],
    checks:['投影和走线间距','原生逐段核对','重铺、保存、重开','路径、所有图元和未选文件差异','飞线、DRC、网表、BOM 和坐标'],
    warnings:[shell.scope,'仅处理同层两折角直线，禁布投影约束走线和过孔，不代表原生敷铜禁区。','净距对直线、过孔和矩形障碍保守估计。铺铜由专业版重算并复查。',...(restore?['反向恢复将重新出现已知投影冲突。仅作为恢复原设计的评审副本，禁止投产。']:[])]}
}
export function reverseRoutes(idx,tree,prev,ids){
 const r=prev.plan.route
 check(prev.state==='review'&&!prev.plan.inverseOf&&tree.hash===prev.receipt.files.result&&Array.isArray(ids)&&ids.length===r.actions.length&&r.actions.every(t=>ids.includes(t.id)),'SCOPE_DENIED · 仅允许撤回完整已核验路线，手改后需重新建基线')
 return planRoutes(idx,r.input.geometry,r.input,{id:prev.id,actions:r.actions})
}
export function verifyTracks(idx,raw){
 const wires=routes(idx)
 check(Array.isArray(raw)&&raw.length===wires.length,'VERIFY_FAILED · 原生走线数量不同')
 const byID=new Map(raw.map(t=>[t.id,t]))
 check(byID.size===raw.length,'VERIFY_FAILED · 原生走线 ID 重复')
 for(const t of wires){
    const a=byID.get(t.id),b=t.value
    check(a&&a.layer===b.layerId&&a.net===(b.netName||'')&&a.locked===b.locked&&near(a.width,b.width)&&fields.every(k=>near(a[k],b[k],toleranceUM/25.4)),'VERIFY_FAILED · 原生走线 '+t.id+' 位置、网络、锁定、宽度或板层不符')
 }
 return {count:wires.length,hash:hash(raw.slice().sort((a,b)=>a.id.localeCompare(b.id))),locked:raw.filter(t=>t.locked).length}
}
export function checkedRoute(before,after,plan,pre,post){
 const r=plan.route
 const from=verifyTracks(before,pre.tracks),to=verifyTracks(after,post.tracks)
 const items=obstacles(after)
 const comparisons=[]
 for(const g of r.groups){
    const original=segments(before,g).rows,rows=segments(after,g).rows
    checkDirection(original,rows)
    guardDiagonalEnds(original,rows,items)
    for(const t of rows){
       const action=r.actions.find(a=>a.id===t.id)
       check(fields.every(k=>near(t.value[k],action.to[k],toleranceUM/25.4)),'VERIFY_FAILED · 落盘线路偏离提案 '+t.id)
    }
    const measured=measureSegments(rows,items,g,r.shell,{clear:!plan.inverseOf})
    comparisons.push({net:g.net,layer:g.layer,before:g.before,measured,differenceMM:round(measured.lengthMM-g.before.lengthMM)})
 }
 if(!plan.inverseOf)checkOtherTracks(items,r.shell)
 const vias=after.rows.filter(t=>t.type==='VIA')
 check(vias.length===r.vias&&r.sourceVias===hash(vias.map(t=>[t.id,hash(t.value)]).sort()),'VERIFY_FAILED · 过孔发生变化')
 const others=idx=>routes(idx).filter(t=>!r.actions.some(a=>a.id===t.id)).map(wireKey).sort()
 check(hash(others(before))===hash(others(after)),'VERIFY_FAILED · 非目标走线发生变化')
 return {comparisons,from,to,fills:inspectFills(before,after,plan),unrelated:r.unchanged,viaCount:vias.length,viaHash:r.sourceVias,protectedCount:r.protectedIDs.length,
    outsideWiresHash:hash(others(after)),restored:!!plan.inverseOf,unresolvedProjection:!!plan.inverseOf,geometryOnly:true,production:false}
}
