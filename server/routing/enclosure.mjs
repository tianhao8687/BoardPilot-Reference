import{check,clean}from'../../core/sources.mjs'
import{checkedFields}from'../native/proposal.mjs'
import{outlineRectangle}from'../production/inspect.mjs'
import{jsonHash}from'../agents/facts.mjs'
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=.0010000001
export const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<=1500)
export const bounds=(a,n=2)=>vector(a,n*2)&&a.slice(0,n).every((v,i)=>v<a[n+i])
const gap=(a,b)=>Math.hypot(...a.slice(0,3).map((v,i)=>Math.max(0,v-b[3+i],b[i]-a[3+i])))
const round=n=>Number(n.toFixed(7))
export function enclosure(idx,input,hash,restore=false){
 checkedFields(input,['schema','name','basis','unit','board','doc','geometry','datum','solids','gauge','keepouts','protected','channels','minCopper'])
 const {board,doc,datum,solids,gauge,keepouts}=input
 check(input.schema==='boardpilot.keepout.1'&&input.unit==='mm'&&board===idx.board&&doc===idx.doc&&input.geometry===hash,'WRONG_BOARD · 需明确板卡、PCB、原件 SHA-256 与毫米单位')
 clean(input.name,'结构样本名称',90);clean(input.basis,'尺寸来源',360)
 checkedFields(datum,['origin','axes','outline','thickness','anchor'])
 const anchor=datum.anchor
 checkedFields(anchor,['id','ref','x','y','rotation','side'])
 const rect=outlineRectangle(idx)
 const thickness=idx.rows.filter(t=>t.type==='LAYER_PHYS').reduce((s,v)=>s+v.value.thickness,0)*.0254
 check(thickness>0&&near(thickness,datum.thickness)&&datum.axes==='PCB+X+Y,Z=top'&&
    vector(datum.origin,3)&&datum.origin.every(x=>x===0)&&near(rect.x,0)&&near(rect.y,0)&&vector(datum.outline,2)&&
    near(rect.width,datum.outline[0])&&near(rect.height,datum.outline[1]),'DATUM_MISMATCH · 须以矩形板左下角和顶面为基准，复核板厚和方向')
 const part=idx.components.find(t=>t.id===anchor.id)
 check(part&&part.value.layerId===1&&anchor.side==='T'&&idx.names.get(part.id)===anchor.ref&&
    near(part.value.x*.0254,anchor.x)&&near(part.value.y*.0254,anchor.y)&&part.value.angle===anchor.rotation,'DATUM_MISMATCH · 连接器身份、锚点、角度或面别不同')
 check(Array.isArray(solids)&&solids.length>=2&&solids.length<=120,'MISSING_ENVELOPE · 请输入 2–120 个有尺寸的正交包络体')
 const byID=new Map()
 const pcb=[0,0,-thickness,rect.width,rect.height,0]
 let boardGap=Infinity
 for(const t of solids){
    checkedFields(t,['id','box'])
    check(clean(t.id)===t.id&&!byID.has(t.id)&&bounds(t.box,3),'INVALID_ENVELOPE · 包络编号重复或尺寸无效')
    byID.set(t.id,t.box)
    boardGap=Math.min(boardGap,gap(t.box,pcb))
 }
 check(boardGap>.001,'MECHANICAL_CONFLICT · 壳体与裸板相交或重合')
 // Full swept AABB is exact here because the gauge translates on the positive X axis only.
 check(gauge,'MISSING_ENVELOPE · 缺插头量规，不能判断插拔')
 checkedFields(gauge,['box','travel','axis','clearance'])
 check(gauge.axis==='+X'&&bounds(gauge.box,3)&&Number.isFinite(gauge.travel)&&gauge.travel>0&&gauge.travel<=100&&Number.isFinite(gauge.clearance)&&gauge.clearance>=.01&&gauge.clearance<=10,'INVALID_ENVELOPE · 仅接受 +X 插入的非旋转正交量规')
 const sweep=gauge.box.slice()
 sweep[3]+=gauge.travel
 check(gauge.box[3]<0&&sweep[3]>=0&&sweep[1]<anchor.y&&anchor.y<sweep[4]&&sweep[2]>0&&gap(sweep,pcb)>=gauge.clearance,'DATUM_MISMATCH · 插入行程、接口中心或板面净距不符')
 const gauges=solids.map(t=>({solid:t.id,gapMM:round(gap(t.box,sweep))}))
 const worst=gauges.slice().sort((a,b)=>a.gapMM-b.gapMM)[0]
 check(worst.gapMM>=gauge.clearance,'MECHANICAL_CONFLICT · 插入量规与 '+worst.solid+' 净距只有 '+worst.gapMM+' mm')
 check(Array.isArray(keepouts)&&keepouts.length>0&&keepouts.length<=36,'MISSING_KEEPOUT · 需要明确禁布投影')
 const ids=new Set()
 const zones=keepouts.map(t=>{
    checkedFields(t,['solid','layer','clearance'])
    const b=byID.get(t.solid)
    check(b&&!ids.has(t.solid)&&[1,2].includes(t.layer)&&Number.isFinite(t.clearance)&&t.clearance>=.05&&t.clearance<=5,'INVALID_ZONE · 禁布区、面别或净距无效')
    ids.add(t.solid)
    check((t.layer===1?b[2]>0:b[5]<-thickness)&&b[0]>=0&&b[1]>=0&&b[3]<=rect.width&&b[4]<=rect.height,'INVALID_ZONE · 禁布体与指定板面不匹配')
    return {...t,rect:[b[0],b[1],b[3],b[4]]}
 })
 const gapMinimum=input.minCopper
 check(Number.isFinite(gapMinimum)&&gapMinimum>=.1&&gapMinimum<=3,'INVALID_GAP · 请给出不少于 0.1 mm 的异网净距要求')
 return {datum,rect,source:jsonHash(input),boardGapMM:round(boardGap),gaugeGapMM:worst.gapMM,gauges,sweep,zones,
    thickness:round(thickness),minCopper:gapMinimum,physicalFit:'unchecked',restoring:restore,
    scope:'正交壳体对裸板、量规直线行程对壳体。未核其他元件实体、公差、弹性形变或实物可插拔性。'}
}
