// This resolver works only on an imported, hashed PCB snapshot. A dialog
// proposal cannot be upgraded into an approval or a writable directory.
import {check} from '../../core/sources.mjs'
import {id,now} from '../store.mjs'
import {jsonHash,snapshot} from '../agents/facts.mjs'
import {threadStamp} from '../threads.mjs'
import {inspectBoardSnapshot} from './tree.mjs'
import {buildPlan,checkedFields} from './proposal.mjs'
import {signature} from './orders.mjs'

export const workEpoch=(db,key)=>db.option('native-basis:'+key,null)
export const advanceEpoch=(db,key)=>db.set('native-basis:'+key,id())
const stale='STALE_BASE · 文字、来源或工作版本已改变，请重新选择。'
const unsafe='UNSAFE_TARGET · 只支持来源可证明、独立且未锁定的顶层水平丝印。'
const rounded=n=>Number(n.toFixed(6))
const units=mil=>rounded(mil*25.4)
function basis(db,p,thread){
  check(thread&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&db.data.threads.openKind(p.id,thread),'SCOPE_DENIED · 请回原工程和对话。')
  check(!db.option('desktop-drift:'+p.id,null)&&!db.data.native.currentRevision(p.id),stale)
  const file=p.files.geometry
  check(file&&p.index?.files,'MISSING_INPUT · 需要已核对的 PCB 原件和单位，未生成副本。')
  const idx=inspectBoardSnapshot(p,db.get(file.hash))
  return {idx,epoch:workEpoch(db,p.id),file}
}
export function silkObjects(idx){
  const layers=idx.rows.filter(r=>r.type==='LAYER'&&r.value.layerId===3)
  const layer=layers[0]?.value
  const canvases=idx.rows.filter(r=>r.type==='CANVAS')
  const canvas=canvases[0]?.value
  check(canvases.length===1&&canvas.unit==='mil'&&canvas.originX===0&&canvas.originY===0,
    'UNKNOWN_UNIT · 未确认 mil 坐标和画布零点。仅保留原件。')
  check(layers.length===1&&layer.layerType==='TOP_SILK'&&layer.locked===false&&layer.use===true,unsafe)
  const rows=idx.rows.filter(r=>r.type==='STRING')
  const counts=new Map(),ids=new Map()
  for(const r of rows){
    counts.set(r.value.text,(counts.get(r.value.text)||0)+1)
    ids.set(r.id,(ids.get(r.id)||0)+1)
  }
  return rows.filter(({id,value:v})=>typeof id==='string'&&/^[a-z0-9_-]{1,128}$/i.test(id)&&ids.get(id)===1&&
    typeof v.text==='string'&&v.text.trim()&&v.text.length<=72&&counts.get(v.text)===1&&
    v.layerId===3&&v.angle===0&&v.locked===false&&!v.parentId&&!v.groupId&&!v.partitionId&&
    v.mirror===false&&v.reverse===false&&(!v.specialColor||v.specialColor==='#000000')&&
    [v.x,v.y].every(n=>Number.isFinite(n)&&Math.abs(n)<78000)&&
    !idx.rows.some(t=>t.value.parentId===id||t.value.refs?.includes?.(id)))
}
function refOf(p,thread,r,b){
  const {value:v}=r
  const pointer={kind:'silk',stamp:threadStamp(p),id:r.id}
  const ref={type:'silk',thread,projectId:p.id,board:p.board,variant:p.variant,revision:p.rev,
    label:v.text+' · 顶层丝印',ref:v.text,objectId:r.id,fileHash:b.file.hash,docId:b.idx.doc,line:r.line,pointer}
  return {...ref,proof:jsonHash([ref,p.seq,b.epoch,v])}
}
export function silkCatalog(db,p,thread){
  const b=basis(db,p,thread)
  return silkObjects(b.idx).map(r=>({citation:refOf(p,thread,r,b),x:r.value.x,y:r.value.y}))
}
export function checkedSilk(db,p,ref,thread){
  const b=basis(db,p,thread)
  const row=check(silkObjects(b.idx).find(t=>t.id===ref?.objectId),unsafe)
  const citation=refOf(p,thread,row,b)
  check(jsonHash(ref)===jsonHash(citation),stale)
  const {x,y}=row.value
  const fact={silk:citation.ref,layer:'TOP_SILK',x,y,unit:'mil',origin:'canvas (0,0)',axes:'+X right, +Y up'}
  const value={citation,project:p.id,thread,stamp:citation.pointer.stamp,kind:'silk',title:citation.label,
    line:row.line,file:b.file.name,fact}
  return {idx:b.idx,fact,value}
}
export function relativeSilk(idx,ref,move){
  checkedFields(move,['dx','dy','unit'])
  check(move.unit==='mm'&&[move.dx,move.dy].every(n=>Number.isFinite(n)&&Math.abs(n)<=100),
    'INVALID_POSITION · 请用毫米明确两个方向的位移，每轴不超过 100 毫米。')
  const row=check(silkObjects(idx).find(r=>r.id===ref.objectId&&r.value.text===ref.ref),unsafe)
  const from={},target={},error={},requested={},delta={}
  for(const k of ['x','y']){
    from[k]=units(row.value[k])
    requested[k]=rounded(1000*move['d'+k])
    const exact=from[k]+requested[k]
    target[k]=Math.round(exact)
    delta[k]=target[k]-Math.round(from[k])
    error[k]=rounded(target[k]-exact)
    check(!move['d'+k]||Math.abs(delta[k])>1,'INVALID_POSITION · 每个移动方向都须超过 1 微米容差。')
  }
  const plan=buildPlan(idx,[{id:row.id,name:ref.ref,kind:'move_text',mode:'relative',...delta}])
  const op=plan.ops[0],actual={}
  for(const k of ['x','y']){
    // An untouched axis is never written, even if the native anchor is
    // fractional in micrometres. Keep its actual physical location.
    if(!op.fields.includes(k)){target[k]=from[k];error[k]=0}
    actual[k]=rounded(target[k]-from[k])
  }
  if(plan.border){
    const {x1,x2,y1,y2}=plan.border
    check(target.x>=x1&&target.x<=x2&&target.y>=y1&&target.y<=y2,
      'OUT_OF_BOARD · '+ref.ref+' 的实际目标锚点超出板框。')
  }
  plan.silk={layer:'TOP_SILK',origin:[0,0],axes:'+X 向右，+Y 向上',unit:'mil',umPerMil:25.4,
    fromUM:from,requestedUM:requested,toUM:target,actualUM:actual,errorUM:error,anchor:row.value.origin,
    protectedAtoms:idx.rows.length-1,affected:[op.id],sourceLine:row.line}
  return plan
}
export function silkPreview(db,p,thread,ref,move,origin=null){
  const {idx}=checkedSilk(db,p,ref,thread)
  const plan=relativeSilk(idx,ref,move)
  const file=p.files.geometry
  const tree={hash:file.hash,files:[{name:file.name,hash:file.hash,size:file.size}],index:file.name,bytes:file.size,dirs:[],pathKey:jsonHash(['snapshot',file.hash])}
  const j={id:id(),project:p.id,seq:p.seq,base:snapshot(p).id,created:now(),tree,plan,copyId:id(),
    state:'proposed',version:'snapshot',scope:{previewOnly:true,silk:{thread,ref,move,origin,epoch:workEpoch(db,p.id)}}}
  j.updated=j.created
  j.digest=signature(j)
  db.data.native.save(j)
  db.data.native.record(j.id,j.created,'preview',{digest:j.digest,source:tree.hash,scope:j.scope})
  return j
}
