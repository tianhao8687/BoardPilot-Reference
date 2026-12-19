import{check}from'../../core/sources.mjs'
import{jsonHash}from'../agents/facts.mjs'
export const toleranceUM=1
export const algorithm='BoardPilot.native.1'
export const um=n=>Math.round(n*25.4)
const integer=(v,what,max=2e6)=>check(Number.isSafeInteger(v)&&Math.abs(v)<max,'INVALID_POSITION · '+what+' 须是范围内的整数微米')
const angle=n=>((n%360)+360)%360
export function checkedFields(obj,allowed){
 check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>allowed.includes(k)),'SCOPE_DENIED · 不接受额外参数、脚本或未知字段')
}
const hit=(rect,p)=>p.x>=rect.x1&&p.x<=rect.x2&&p.y>=rect.y1&&p.y<=rect.y2
function area(box,a,b){
 const pts=box.filter(p=>p.every(Number.isFinite))
 if(!pts.length)return null
 const X=pts.map(p=>p[0]),Y=pts.map(p=>p[1])
 return {x1:Math.min(...X)+a,x2:Math.max(...X)+a,y1:Math.min(...Y)+b,y2:Math.max(...Y)+b}
}
function envelope(index,c){
 const v=c.value
 const pack=index.footprints.get(c.id)||v.attrs?.Footprint
 const footprint=index.bundle.get(pack)
 const data=v.footprintPrimitives?.length?v.footprintPrimitives:[...footprint?.atoms.values()||[]]
 const coords=[]
 for(const r of data){
    const s=r.value
    if(!s)continue
    if(r.type==='PAD'){
      const x=s.centerX,y=s.centerY
      const w=(s.defaultPad?.width||s.hole?.width||0)/2,h=(s.defaultPad?.height||s.hole?.height||0)/2
      const theta=(s.padAngle||0)*Math.PI/180
      for(const i of [-w,w])for(const j of [-h,h])coords.push([x+i*Math.cos(theta)-j*Math.sin(theta),y+i*Math.sin(theta)+j*Math.cos(theta)])
    }
    if(r.type==='LINE'&&[3,4,12,13,14,15,16,17,18,19,48,49].includes(s.layerId))coords.push([s.startX,s.startY],[s.endX,s.endY])
    if(r.type==='POLY'&&s.path?.[0]==='R'){
       const [,x,y,w,h]=s.path
       for(const i of [x,x+w])for(const j of [y,y-h])coords.push([i,j])
    }
 }
 const rad=(v.angle||0)*Math.PI/180
 return area(coords.map(([a,b])=>[um(a*Math.cos(rad)-b*Math.sin(rad)),um(a*Math.sin(rad)+b*Math.cos(rad))]),um(v.x),um(v.y))
}
export function objects(index){
 const copper=index.rows.filter(t=>t.type==='TEARDROP')
 const data=[]
 for(const r of index.rows){
   if(!['COMPONENT','STRING'].includes(r.type))continue
   const v=r.value
   const comp=r.type==='COMPONENT',kind=comp?'move_component':'move_text'
   const box=comp?envelope(index,r):null
   const name=comp?index.names.get(r.id):v.text
   const identity=String(v.attrs?.DeviceName||'')+' '+String(name)
   const pins=comp?index.rows.filter(t=>t.type==='PAD_NET'&&JSON.parse(t.id)[1]===r.id&&t.value.padNet).length:0
   const anchor=comp&&(!pins||/安装孔|螺丝孔|定位孔|MOUNT(?:ING)?[_ -]?HOLE|^MH\d+/i.test(identity))
   const linked=comp&&copper.some(a=>a.value.refs?.some(t=>typeof t==='string'&&t.startsWith(r.id)))
   const problem=v.locked!==false?'锁定或锁定状态未知':v.layerId!==(comp?1:3)?'未校准的板面或图层':anchor?'固定孔或无网络器件，作为受保护对象':linked?'连接了泪滴铜皮，移动可能破坏铜连接':!name?'缺少可确认的名称':comp&&!box?'未能测量封装范围':v.specialColor&&v.specialColor!=='#000000'?'自定义颜色无法确保保留':''
   const from={x:v.x,y:v.y,angle:v.angle??0,layer:v.layerId,name,uid:comp?v.attrs?.['Unique ID']||index.rows.find(t=>t.type==='ATTR'&&t.value.parentId===r.id&&t.value.key==='Unique ID')?.value.value||null:null,locked:v.locked}
   data.push({id:r.id,name,kind,from,at:{x:um(v.x),y:um(v.y)},box,pins,problem,
      color:v.specialColor||null,protected:!!problem,raw:jsonHash(v),line:r.line})
 }
 return data
}
export function mechanicalTarget(obj,measured){
 checkedFields(measured,['originX','originY','dx','dy','targetX','targetY','axisX','axisY','source','witnessUM','witnessMil','side'])
 const m=measured
 check(obj.kind==='move_component'&&obj.from.layer===1&&m.side==='top','UNCALIBRATED · 底面镜像或丝印基准不明')
 check(['right','left'].includes(m.axisX)&&['up','down'].includes(m.axisY)&&typeof m.source==='string'&&m.source.trim().length>1&&m.source.length<180,'UNCALIBRATED · 请给出轴向和尺寸资料依据')
 check(Number.isFinite(m.witnessMil)&&Number.isSafeInteger(m.witnessUM)&&m.witnessMil>0&&m.witnessUM>0&&Math.abs(um(m.witnessMil)-m.witnessUM)<=toleranceUM,'UNCALIBRATED · 已知尺寸无法校准原生单位')
 for(const k of ['originX','originY','dx','dy','targetX'])integer(m[k],k)
 const theta=angle(obj.from.angle)*Math.PI/180
 const offsetX=Math.round(Math.cos(theta)*m.dx-Math.sin(theta)*m.dy)
 const offsetY=Math.round(Math.sin(theta)*m.dx+Math.cos(theta)*m.dy)
 const x=m.originX+(m.axisX==='right'?1:-1)*m.targetX-offsetX
 let y=obj.at.y
 if(m.targetY!=null){
   integer(m.targetY,'机械中心 Y')
   y=m.originY+(m.axisY==='up'?1:-1)*m.targetY-offsetY
 }
 return {x,y,offsetX,offsetY}
}
function overlap(a,b){
 if(!a||!b)return 0
 return Math.max(0,Math.min(a.x2,b.x2)-Math.max(a.x1,b.x1))*Math.max(0,Math.min(a.y2,b.y2)-Math.max(a.y1,b.y1))
}
function shifted(item,v){
 const box=item.box
 if(!box)return null
 const dx=v.x-item.at.x,dy=v.y-item.at.y
 return {x1:box.x1+dx,x2:box.x2+dx,y1:box.y1+dy,y2:box.y2+dy}
}
// Restrict the inference to a single explicit outline rectangle. In
// particular the bounding box of a concave outline is not a board.
export function boardRectangle(index){
 const layers=index.rows.filter(t=>t.type==='LAYER'&&t.value.layerType==='OUTLINE'&&t.value.use===true)
 const layer=layers.length===1?layers[0].value.layerId:null
 const outlines=index.rows.filter(r=>r.value.polyType==='BOARD_OUTLINE'||layer!=null&&r.value.layerId===layer&&r.type!=='LAYER')
 if(outlines.length!==1||outlines[0].type!=='POLY')return null
 const a=outlines[0].value.path
 if(!Array.isArray(a))return null
 let xs,ys
 if(a[0]==='R'&&a.length>=5&&a.slice(5).every(v=>v===0)){
   const [,x,y,w,h]=a
   if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return null
   xs=[x,x+w];ys=[y-h,y]
 }else{
   if(a.length!==11||a[2]!=='L'||a[0]!==a[9]||a[1]!==a[10])return null
   const points=[[a[0],a[1]],[a[3],a[4]],[a[5],a[6]],[a[7],a[8]]]
   if(!points.flat().every(Number.isFinite)||new Set(points.map(t=>t.join(','))).size!==4)return null
   if(points.some(([x,y],i)=>{const t=points[(i+1)%4];return t[0]!==x&&t[1]!==y}))return null
   xs=points.map(t=>t[0]);ys=points.map(t=>t[1])
 }
 const toUM=v=>Number((v*25.4).toFixed(6))
 const border={x1:toUM(Math.min(...xs)),x2:toUM(Math.max(...xs)),y1:toUM(Math.min(...ys)),y2:toUM(Math.max(...ys))}
 return Object.values(border).every(Number.isFinite)&&border.x1<border.x2&&border.y1<border.y2?border:null
}
export function reviewSets(index,all,ops){
 const pending=new Map(ops.map(o=>[o.id,o]))
 const warnings=[]
 const border=boardRectangle(index)
 if(!border)warnings.push('非单一矩形板框。边界、开槽与禁布区仍须专业版和人工复核。')
 const moved=all.map(c=>{
    const op=pending.get(c.id),pos=op?.to||c.at
    if(op&&border)check(hit(border,pos),'OUT_OF_BOARD · '+c.name+' 的目标锚点超出板框')
    return {...c,pos,final:shifted(c,pos),moved:!!op}
 })
 for(const c of moved.filter(c=>c.moved&&c.kind==='move_component')){
    for(const b of moved.filter(b=>b.id!==c.id&&b.kind==='move_component'&&b.from.layer===c.from.layer)){
       const old=overlap(c.box,b.box),now=overlap(c.final,b.final)
       check((b.pos.x!==c.pos.x||b.pos.y!==c.pos.y)&&!(now>0&&!old),'GROUP_CONFLICT · '+c.name+' 与 '+b.name+' 组合后封装范围重叠')
       if(now>old)warnings.push(c.name+' 与 '+b.name+' 原有外包框重叠增加，需复核实体间隙')
    }
    for(const row of index.rows.filter(v=>v.type==='PAD'&&v.value.hole&&!v.value.num)){
       const pos={x:um(row.value.centerX),y:um(row.value.centerY)}
       check(c.final&&!hit(c.final,pos),'GROUP_CONFLICT · 目标封装遮挡固定孔')
    }
 }
 if(ops.some(a=>a.kind==='move_component'))warnings.push('器件锚点与附属标注随动。不会自动重布线，需复查焊盘、走线、贴片和孔位。')
 warnings.push('外包框检查只做初筛。重开后对照飞线与 DRC，实体间隙、丝印边界和实机功能未验证。')
 return {border,warnings:[...new Set(warnings)]}
}

export function buildPlan(index,requested,options={}){
 const all=objects(index)
 check(Array.isArray(requested)&&requested.length>0&&requested.length<=12,'每次确认一组，限 1 至 12 个对象')
 const ids=new Set()
 const ops=requested.map(req=>{
    checkedFields(req,['id','kind','name','mode','x','y','basis'])
    check(['move_component','move_text'].includes(req.kind)&&['absolute','relative','mechanical'].includes(req.mode),'UNSUPPORTED_OPERATION · 仅支持指定器件和文字的平移')
    check(typeof req.id==='string'&&req.id.length<=128&&req.id,'AMBIGUOUS_TARGET · 必须指定图元 ID，不能只按文本匹配')
    const found=all.filter(v=>v.id===req.id&&v.kind===req.kind)
    const v=check(found.length===1&&found[0],'AMBIGUOUS_TARGET · 图元不唯一或类型不符')
    check(!ids.has(v.id)&&req.name===v.name,'STALE_TARGET · 对象重复、位号或文字已变化')
    ids.add(v.id)
    check(!v.problem,'UNSAFE_TARGET · '+v.problem)
    const at=v.at,to={...at}
    let measured=null
    if(req.mode==='mechanical'){
      check(req.x==null&&req.y==null,'机械中心与直接锚点不能混用')
      measured=mechanicalTarget(v,req.basis)
      to.x=measured.x;to.y=measured.y
    }else{
      check(!req.basis,'平移不能混入机械校准参数')
      for(const k of ['x','y'])if(req[k]!=null){
        integer(req[k],k)
        to[k]=req.mode==='relative'?v.at[k]+req[k]:req[k]
      }
    }
    integer(to.x,'目标 X'); integer(to.y,'目标 Y')
    const delta={x:to.x-at.x,y:to.y-at.y}
    const fields=['x','y'].filter(k=>delta[k]!==0)
    check(fields.length&&Math.max(Math.abs(delta.x),Math.abs(delta.y))>=2,'EMPTY_MOVE · 位移须大于 1 微米的重开容差')
    const ancillary=[]
    if(v.color==='#000000')ancillary.push('目标图元黑色特显可能恢复到默认值')
    if(v.kind==='move_component')ancillary.push('目标的附属标注位置随动，编辑器可能重排附属标注绘制顺序')
    return {kind:v.kind,id:v.id,name:v.name,from:v.from,at,to,delta,fields,sourceLine:v.line,measured,basis:req.basis,mode:req.mode,
      beforeHash:v.raw,ancillary,color:v.color||null,expected:options.inverseOf||null}
 })
 const review=reviewSets(index,all,ops)
 let copper=null
 if(options.repour===true||options.repour==='planes'){
   const pours=index.rows.filter(t=>t.type==='POUR'&&[1,2].includes(t.value.layerId))
   check(ops.some(t=>t.kind==='move_component')&&pours.length&&pours.every(t=>t.value.locked===false),'UNSAFE_TARGET · 有锁定区域、无可重算的外层铺铜或没有器件移动')
   const planes=options.repour==='planes'?index.rows.filter(t=>t.type==='LAYER_FILL').map(t=>{
     const key=JSON.parse(t.id)[1]
     const config=index.rows.find(v=>v.type==='LAYER'&&JSON.parse(v.id)[1]===key)
     check(config?.value.locked===false&&config.value.layerType==='PLANE'&&key>=15&&key<=46&&t.value.fill?.every(v=>!v.locked),'UNSAFE_TARGET · 内电层锁定或无法校准')
     return {key,nets:[...new Set(t.value.fill.map(v=>v.netName))].sort()}
   }):[]
   copper={planes,layers:[...new Set([...pours.map(t=>t.value.layerId),...planes.map(t=>t.key)])].sort(),
      regions:pours.map(t=>({id:t.id,net:t.value.netName,layer:t.value.layerId,definition:jsonHash(t.value)})),
      scope:'重算所列层的全部铺铜填充，保留轮廓、网络和间距规则。需复核实际铜形状。'}
 }
 return {algorithm,doc:index.doc,board:index.board,target:index.name,unit:'µm',toleranceUM,ops,...review,
   copper,requiresAncillary:!!copper||ops.some(t=>t.ancillary.length),group:'atomic',
   protected:['未选板与工程配置','未选中图元和孔位',copper?'封装、端点、走线和铺铜边界':'封装、端点、走线和铜皮','原理图与板框','BOM、未选中器件贴装坐标','固件与工程原件'],
   checks:['原生回读','保存后重新打开','完整目录与图元差异','DRC 与飞线增量','网表、BOM、贴装坐标'],inverseOf:options.inverseOf||null}
}
export function invert(previous,idx){
 const list=objects(idx)
 return previous.ops.map(op=>{
    const v=list.find(t=>t.id===op.id&&t.kind===op.kind)
    check(v&&v.name===op.name&&Object.keys(op.to).every(k=>Math.abs(v.at[k]-op.to[k])<=toleranceUM),'STALE_TARGET · 手动修改与待撤销对象冲突')
    return {kind:v.kind,id:v.id,name:v.name,x:op.at.x,y:op.at.y,mode:'absolute'}
 })
}
