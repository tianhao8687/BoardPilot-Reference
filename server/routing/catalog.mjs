import{outlineRectangle}from'../production/inspect.mjs'
import{check}from'../../core/sources.mjs'
const mm=n=>Number((n*.0254).toFixed(7))
export function routeCatalog(idx,geometry){
 const rect=outlineRectangle(idx)
 const lines=idx.rows.filter(t=>t.type==='LINE'&&[1,2].includes(t.value.layerId))
 check(lines.length<=20000,'UNSUPPORTED_ROUTE · 当前只能导出两万段以内的线路')
 const anchors=idx.components.filter(t=>t.value.layerId===1).map(({id,value:v})=>({
    id,ref:idx.names.get(id),x:mm(v.x),y:mm(v.y),rotation:v.angle,side:'T'
 }))
 const thickness=mm(idx.rows.filter(t=>t.type==='LAYER_PHYS').reduce((s,v)=>s+v.value.thickness,0))
 return {schema:'boardpilot.route-source.1',board:idx.board,doc:idx.doc,geometry,unit:'mm',
   basis:'原生 PCB 坐标，顶面 z=0。只有以原点为左下角的矩形板支持本次调整。应自行核实机械图和板厚。',
   outline:[rect.width,rect.height],origin:[rect.x,rect.y,0],thickness,anchors,
   lines:lines.map(({id,value:v})=>({id,net:v.netName,layer:v.layerId,locked:v.locked,width:mm(v.width),
      start:[mm(v.startX),mm(v.startY)],end:[mm(v.endX),mm(v.endY)]}))}
}
