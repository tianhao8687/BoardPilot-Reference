import{check}from'../../core/sources.mjs'
import{vector}from'./enclosure.mjs'
export const unit=0.0254
export const round=v=>Number(v.toFixed(7))
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const inner=(a,b)=>a[0]*b[0]+a[1]*b[1]
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const side=(a,b,c)=>cross(sub(b,a),sub(c,a))
function distanceTo(p,a,b){
 const v=sub(b,a),length2=inner(v,v)
 if(!length2)return distance(a,p)
 const s=Math.min(1,Math.max(0,inner(sub(p,a),v)/length2))
 return distance(p,[a[0]+s*v[0],a[1]+s*v[1]])
}
function segments(a,b,c,d){
 if(side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0)return 0
 return Math.min(distanceTo(a,c,d),distanceTo(b,c,d),distanceTo(c,a,b),distanceTo(d,a,b))
}
const inside=(a,b,margin=0)=>a[0]>=b[0]+margin&&a[0]<=b[2]-margin&&a[1]>=b[1]+margin&&a[1]<=b[3]-margin
const rectangle=(l,s,r,n)=>[[l,s],[r,s],[r,n],[l,n]]
function toBox(a,b,box){
 if(inside(a,box)||inside(b,box))return 0
 const v=rectangle(...box)
 return Math.min(...v.map((p,i)=>segments(a,b,p,v[(i+1)%4])))
}
function extent(points){
 check(points.length>1&&points.every(a=>vector(a,2)),'UNSUPPORTED_COPPER · 图形顶点超限')
 const x=points.map(p=>p[0]),y=points.map(p=>p[1])
 return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]
}
const scale=pt=>pt.map(v=>v*unit)
const turn=(x,y,a)=>{
 const s=Math.sin(a*Math.PI/180),c=Math.cos(a*Math.PI/180)
 return [x*c-y*s,x*s+y*c]
}
const path=(v,transform=scale)=>{
 check(Array.isArray(v)&&v.length>=5&&v.length<=1800&&v[2]==='L','UNSUPPORTED_COPPER · 仅支持直线边界')
 const pts=v.filter((_,i)=>i!==2)
 check(pts.every(Number.isFinite)&&!(pts.length%2),'UNSUPPORTED_COPPER · 多边形或禁布区未能解析')
 return extent(Array.from({length:pts.length/2},(_,i)=>transform(pts.slice(i*2,i*2+2))))
}
function pads(idx,c,items,nets){
 const a=c.value
 check(a.layerId===1&&Number.isFinite(a.angle)&&a.angle%90===0,'UNSUPPORTED_PAD · 仅处理顶层正交封装的双面板')
 const local=([x,y])=>{
   const [u,v]=turn(x,y,a.angle)
   return scale([u+a.x,v+a.y])
 }
 for(const t of idx.bundle.get(idx.footprints.get(c.id)).atoms.values()){
   const v=t.value
   if(!v||![1,2,12].includes(v.layerId))continue
   const item={id:c.id+'/'+t.id,layer:v.layerId,kind:t.type,net:'',radius:0}
   if(t.type==='FILL'&&v.layerId===12){
      for(const q of v.path){
        check(q[0]==='CIRCLE'&&q.length===4&&Number.isFinite(q[3])&&q[3]>0,'UNSUPPORTED_PAD · 未知定位孔')
        items.push({...item,point:local([q[1],q[2]]),radius:q[3]*unit})
      }
      continue
   }
   if(t.type==='ACTIVE_LAYER')continue
   check(t.type==='PAD'&&v.defaultPad&&v.specialPad?.length===0,'UNSUPPORTED_PAD · 封装内铜形状不受支持')
   const pad=v.defaultPad
   if(pad.padType==='POLYGON')item.box=path(pad.path,local)
   else{
     check(['RECT','OVAL','ELLIPSE'].includes(pad.padType)&&pad.width>0&&pad.height>0&&Number.isFinite(v.padAngle),'UNSUPPORTED_PAD · 未知焊盘')
     const rx=pad.width/2,ry=pad.height/2
     const pts=rectangle(-rx,-ry,rx,ry).map(pt=>{
        const [x,y]=turn(pt[0],pt[1],v.padAngle)
        return local([x+v.centerX,y+v.centerY])
     })
     item.box=extent(pts)
     item.radius=(Math.hypot(v.padOffsetX||0,v.padOffsetY||0)+.00001)*unit
   }
   item.net=nets.get(c.id+'/'+t.id)||''
   items.push(item)
 }
}
export function track(t){
 const v=t.value
 check(Number.isFinite(v.width)&&v.width>0&&[v.startX,v.startY,v.endX,v.endY].every(Number.isFinite),'INVALID_ROUTE · 未知走线')
 return {id:t.id,kind:'LINE',layer:v.layerId,net:v.netName||'',radius:v.width*unit/2,
    a:scale([v.startX,v.startY]),b:scale([v.endX,v.endY]),locked:v.locked}
}
export function obstacles(idx){
 const items=[],nets=new Map()
 check(!idx.rows.some(t=>t.type==='LAYER'&&t.value.use!==false&&['SIGNAL','PLANE'].includes(t.value.layerType)),'UNSUPPORTED_COPPER · 暂不处理内层')
 for(const t of idx.rows){
   const v=t.value
   if(t.type==='PAD_NET'){
      const [,part,,pad]=JSON.parse(t.id)
      nets.set(part+'/'+pad,v.padNet)
   }
   if(t.type==='VIA'){
      check(Number.isFinite(v.viaDiameter)&&v.viaDiameter>0,'UNSUPPORTED_COPPER · 过孔尺寸不完整')
      items.push({id:t.id,layer:12,kind:'VIA',point:scale([v.centerX,v.centerY]),radius:v.viaDiameter*unit/2,net:v.netName||''})
   }
   if(![1,2,12].includes(v.layerId))continue
   if(t.type==='LINE')items.push(track(t))
   else if(t.type==='REGION'||t.type==='FILL'){
     for(const polygon of v.path)items.push({id:t.id,kind:t.type,layer:v.layerId,box:path(polygon),radius:0,net:v.netName||''})
   }else check(['ACTIVE_LAYER','LAYER','POUR','COMPONENT','LAYER_PHYS'].includes(t.type),'UNSUPPORTED_COPPER · 请先人工复核 '+t.type)
 }
 for(const c of idx.components)pads(idx,c,items,nets)
 check(items.length<=12000,'只支持 12000 个以内的铜图形和禁布边界')
 return items
}
const gap=(s,o)=> (o.point?distanceTo(o.point,s.a,s.b):o.box?toBox(s.a,s.b,o.box):segments(s.a,s.b,o.a,o.b))-s.radius-o.radius
const sameLayer=(s,o)=>s.layer===o.layer||o.layer===12
export function measureSegments(rows,items,scope,enc,options={}){
 const selected=new Set(rows.map(t=>t.id))
 const next=rows.map(track)
 let length=0
 const nearest={wire:{gapMM:Infinity},bound:{gapMM:Infinity}}
 const zones=enc.zones.filter(t=>t.layer===scope.layer).map(t=>({...t,gapMM:Infinity}))
 const extent=[0,0,enc.rect.width,enc.rect.height]
 for(const s of next){
    length+=distance(s.a,s.b)
    // The two fixed end caps are common copper. The middle segment, both bends and displaced copper stay in the region.
    check([s.a,s.b].every(pt=>inside(pt,scope.region,s===next[1]?s.radius:0)&&inside(pt,extent,s.radius+enc.minCopper)),'OUT_OF_SCOPE · 走线超出核准区域或板边余量')
    for(const zone of zones)zone.gapMM=Math.min(zone.gapMM,Math.max(0,toBox(s.a,s.b,zone.rect)-s.radius))
    for(const t of items){
       if(!sameLayer(s,t)||selected.has(t.id))continue
       if(t.net&&t.net===s.net){
          // Only the outer anchors can meet another same-net wire, via or pad.
          const joint=next[1]
          if(s===joint)check(gap(s,t)>.001,'BRANCH_CONFLICT · 中间段或折角与同网分支、焊盘或过孔相连')
          continue
       }
       const d=gap(s,t)
       const k=t.kind==='LINE'||t.kind==='VIA'?'wire':'bound'
       if(d<nearest[k].gapMM)nearest[k]={gapMM:d,kind:t.kind,id:t.id,net:t.net,segment:s.id}
    }
 }
 for(const k of ['bound','wire']){
   const v=nearest[k]
   check(Number.isFinite(v.gapMM)&&v.gapMM>=enc.minCopper-1e-9,'CLEARANCE · '+scope.net+' 至 '+(v.net||v.kind||'未测障碍')+' '+(v.id||'')+' 净距 '+round(v.gapMM)+' mm，小于许可值')
   v.gapMM=round(v.gapMM)
 }
 for(const t of zones){
   t.gapMM=round(t.gapMM)
   if(options.clear)check(t.gapMM>=t.clearance,'KEEPOUT · '+scope.net+' 距 '+t.solid+' 不足 '+t.clearance+' mm')
 }
 return {lengthMM:round(length),nearest,zones,pointsMM:[next[0].a,...next.map(s=>s.b)].map(pt=>pt.map(round))}
}
export function checkOtherTracks(items,enc){
 const wires=items.filter(t=>t.kind==='LINE')
 for(const z of enc.zones){
    const bad=wires.filter(t=>t.layer===z.layer&&toBox(t.a,t.b,z.rect)-t.radius<z.clearance-1e-9)
    check(!bad.length,'KEEPOUT · 禁布区仍有其他冲突走线 '+bad.slice(0,4).map(t=>t.net).join('、'))
    check(!items.some(t=>t.kind==='VIA'&&toBox(t.point,t.point,z.rect)-t.radius<z.clearance-1e-9),'KEEPOUT · 禁布范围内存在过孔')
 }
}
// The two diagonals keep their supporting line, but copper between the old and new
// corner is added or removed. A same-net joint there could otherwise disappear.
export function guardDiagonalEnds(from,to,items){
 const omit=new Set(from.map(t=>t.id))
 for(const [i,vertex] of [[0,'b'],[2,'a']]){
    const side=track(from[i]),goal=track(to[i])
    const moving={...side,a:side[vertex],b:goal[vertex]}
    for(const t of items){
       if(omit.has(t.id)||!sameLayer(side,t)||t.net!==side.net)continue
       check(gap(moving,t)>.001,'BRANCH_CONFLICT · 斜线变化段与同网图元 '+t.id+' 相接')
    }
 }
}
