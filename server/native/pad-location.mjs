import {sha} from '../eda.mjs'
import {projectDocuments} from '../drawing.mjs'
import {inspectBoardSnapshot} from './tree.mjs'

// All coordinates are local to a verified saved PCB, in its native units (mil, Y up).
// Never accept a location, footprint or pad ID from a link or a model.
const only=rows=>rows.length===1?rows[0]:null
const unconfirmed=reason=>({reason})
const changed='图纸或网表来源已变化'
const unclear='引脚与焊盘没有唯一对应'
const unsupported='暂不支持该层、镜像、旋转或焊盘形状'
const flipped=v=>v.mirror||v.mirrored||v.reverse||v.flipX||v.flipY
function sameFile(p,file){
  return !!(file?.hash&&file.board===p.board&&file.rev===p.rev&&file.variant===p.variant)
}
function padGeometry(idx,part,target){
  const component=only(idx.components.filter(v=>v.id===part.id&&idx.names.get(v.id)===part.ref))
  if(!component||component.line!==part.line)return unconfirmed(unclear)
  const pose=component.value
  const attrs=idx.rows.filter(v=>v.type==='ATTR'&&v.value.parentId===part.id)
  const field=key=>{
    const values=attrs.filter(v=>v.value.key===key)
    const embedded=pose.attrs?.[key]
    if(!values.length)return embedded
    const value=only(values)?.value.value
    return !embedded||value===embedded?value:null
  }
  if(field('Unique ID')!==part.uid||field('Designator')!==part.ref||field('Footprint')!==part.pack)
    return unconfirmed('器件实例与封装资料不符')
  const fp=idx.bundle.get(part.pack)
  if(!fp||fp.docType!=='FOOTPRINT')return unconfirmed('缺少嵌入封装')
  if(part.side!=='top'||part.rotation!==0||pose.layerId!==1||pose.angle!==0||flipped(pose)||pose.pinSwap||
    !Number.isFinite(pose.x)||!Number.isFinite(pose.y))return unconfirmed(unsupported)
  const assignments=idx.rows.filter(v=>v.type==='PAD_NET').map(row=>({row,key:JSON.parse(row.id)}))
    .filter(({key})=>key[0]==='PAD_NET'&&key[1]===part.id)
  const match=only(assignments.filter(({key})=>String(key[2])===target.pin))
  if(!match||match.key.length!==4||match.row.line!==target.line||match.row.value.padNet!==target.name)
    return unconfirmed(unclear)
  const id=match.key[3]
  if(typeof id!=='string'||!id||assignments.filter(v=>v.key[3]===id).length!==1)return unconfirmed(unclear)
  const item=only([...fp.atoms.values()].filter(v=>v.type==='PAD'&&v.value&&(v.id===id||String(v.value.num)===target.pin)))
  if(!item||item.id!==id||String(item.value.num)!==target.pin)return unconfirmed(unclear)
  const v=item.value,shape=v.defaultPad
  if(v.layerId!==1||flipped(v)||v.relativeAngle||!Array.isArray(v.specialPad)||v.specialPad.length||
    ![0,90,180,270].includes(v.padAngle)||!['RECT','OVAL','ELLIPSE'].includes(shape?.padType)||
    ![v.centerX,v.centerY,shape.width,shape.height].every(Number.isFinite)||shape.width<=0||shape.height<=0||
    v.hole?.width||v.hole?.height||v.padType!=='NORMAL')return unconfirmed(unsupported)
  const swap=v.padAngle%180!==0
  const width=swap?shape.height:shape.width,height=swap?shape.width:shape.height
  return {pad:{id,component:part.id,footprint:part.pack,number:target.pin,net:target.name,
    linkLine:match.row.line,padLine:item.line,layer:v.layerId,shape:shape.padType,
    x:pose.x+v.centerX,y:pose.y+v.centerY,width,height}}
}
export function padLocation(db,p,mapped,target){
  if(!mapped||!target)return unconfirmed('仅有网络提示，未确认物理引脚')
  const {index:i,observation:a,files:f}=p
  if(!i||!a||a.project!==p.id||a.board!==p.board||i.board!==p.board||a.doc!==p.g.doc||i.doc!==p.g.doc||
     i.rev!==p.rev||i.source!==f.source?.hash||a.index!==i.source||a.enet!==i.enet||i.enet!==f.sch?.hash||
     i.geometry!==f.geometry?.hash||![f.geometry,f.source,f.sch].every(v=>sameFile(p,v))||
     target.board!==p.board||target.page!==i.doc||target.state!=='connected')return unconfirmed(changed)
  const part=only(p.g.parts.filter(v=>v.ref===mapped.ref))
  const map=only(i.mapping?.filter(v=>v.ref===mapped.ref)||[])
  const end=only(p.pcb.filter(v=>v.board===p.board&&v.page===i.doc&&v.ref===mapped.ref&&v.pin===mapped.pin))
  if(!part?.pack||!part.uid||!map||map.issue||map.pack!==part.pack||map.pcbId!==part.id||map.pcbLine!==part.line||
    map.uid!==part.uid||mapped.uid!==part.uid||map.file!==mapped.sheet||map.line!==mapped.sourceLine||
    !end||end.name!==mapped.net||target.name!==end.name||end.line!==target.line||end.line!==mapped.pcbLine||
    end.ref!==target.ref||end.pin!==target.pin||a.suspect?.includes(mapped.net))return unconfirmed(unclear)
  try{
    const bytes=db.get(f.geometry.hash),raw=db.get(f.sch.hash)
    if(sha(bytes)!==i.geometry||sha(raw)!==i.enet||sha(db.get(i.source))!==i.source||
       !only(a.files.filter(v=>v.hash===i.geometry&&/\.epcb2$/i.test(v.path))))return unconfirmed(changed)
    const native=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')).components?.[part.uid]
    const pin=only(Object.values(native?.pinInfoMap||{}).filter(v=>String(v.number)===target.pin))
    if(!pin||native.props?.Designator!==part.ref||native.props?.['Unique ID']!==part.uid||
       native.props?.Footprint!==part.pack||pin.net!==mapped.net||pin.name!==mapped.port)return unconfirmed(unclear)
    const {meta,g}=projectDocuments(db,p)||{}
    const instance=only(g?.parts.filter(v=>v.id===part.id)||[])
    if(!instance||instance.x!==part.x||instance.y!==part.y||instance.uid!==part.uid||instance.pack!==part.pack||
       instance.side!==part.side||instance.rotation!==part.rotation||meta.kind!=='import'||meta.pcbHash!==i.geometry||
       meta.hash!==i.source||meta.docId!==i.doc||meta.boardId!==p.board||meta.projectId!==p.id||
       meta.variant!==p.variant||meta.revision!==p.rev)return unconfirmed(changed)
    const location=padGeometry(inspectBoardSnapshot(p,bytes),part,target)
    if(!location.pad)return location
    return {pad:{...location.pad,source:meta.key,geometry:i.geometry,doc:i.doc}}
  }catch{
    return unconfirmed('无法核实原件中的封装与焊盘记录')
  }
}
