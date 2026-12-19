// A repeat PCB order and a repeat assembly are independent decisions.
// Comparisons refer to supplied documents, never to actual factory work.
import {check} from '../../core/sources.mjs'
import {omitted} from '../../core/pricing.mjs'
import {boardTable,boundFile,exportReceipt} from '../board-export.mjs'
import {parseBatch,parseCurrent,degrees,placesComparable} from './batch-files.mjs'

const invalid='INVALID_INPUT · 请先确定复核一个位置或本板全部位置。'
const wrong='WRONG_BOARD · 本次导出的位置与板上对象不一致，请核对工程版本和图页。'
const unique=items=>[...new Set(items)]
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=0.002000001
const filesFor={add:['BOM','坐标表','钢网复核'],remove:['BOM','坐标表','钢网复核'],
  fitted:['BOM','坐标表','钢网复核'],mpn:['BOM'],supplier:['BOM'],pack:['BOM','坐标表','钢网复核'],
  mx:['坐标表'],my:['坐标表'],x:['坐标表'],y:['坐标表'],angle:['坐标表'],side:['坐标表','钢网复核'],smd:['坐标表','工艺复核']}
const fields={mpn:'制造商料号',supplier:'供应商料号',pack:'封装',mx:'吸取中心 X',my:'吸取中心 Y',x:'元件原点 X',y:'元件原点 Y',
   side:'面别',angle:'角度',smd:'纯贴片标记',fitted:'装配范围',add:'本批列入',remove:'本批未列'}
function currentTables(a){
 const {p}=a
 const receipt=exportReceipt(a)
 const b=boardTable(a,'bom'),pos=p.files.placement?boundFile(a,'placement'):boardTable(a,'position')
 const raw=parseCurrent(a,b,pos),native=new Map(receipt.pcb.parts.map(t=>[t.ref,t]))
 const board=new Map(p.g.parts.map(t=>[t.ref,t]))
 check(board.size===p.g.parts.length&&native.size===board.size&&
   [...raw.parts.keys(),...raw.places.keys()].every(ref=>board.has(ref)),wrong)
 const rows=new Map()
 for(const [ref,obj] of board){
   const n=native.get(ref),m=raw.parts.get(ref),v=raw.places.get(ref)
   check(n&&n.id===obj.id&&n.uid===obj.uid,wrong)
   const issues=[...raw.issues],info=receipt.pcb.nets?.components?.[obj.uid]?.props
   const fitted=omitted(p,ref)||p.parts?.some(t=>t.ref===ref&&t.dnp)||m?.fitted===false?false:m?true:null
   if(!m)issues.push('本批 BOM 未列，装配范围待核')
   if(m&&(!info||info.Designator!==ref||m.pack!==info.FootprintName||m.mpn!==info['Manufacturer Part']||
      m.supplier!==(info['Supplier Part']||'')))issues.push('本批物料与板端封装或料号待核')
   if(!v&&fitted!==false)issues.push('本批缺坐标行')
   if(v&&fitted!==false){
     if(!near(v.x,n.x*0.0254)||!near(v.y,n.y*0.0254)||v.side!==(n.layer===1?'T':n.layer===2?'B':null)||
        v.angle!==degrees(n.angle)||v.pack!==m?.pack)issues.push('本批坐标、封装或朝向与原生 PCB 不符')
     if(!near(v.x,v.mx)||!near(v.y,v.my))issues.push('本批吸取中心偏离元件原点，需核贴片基准')
   }
   rows.set(ref,{ref,obj:obj.id,pcbLine:obj.line,m,v,fitted,issues})
 }
 let gerber=null
 if(p.files.manufacture)try{gerber=boundFile(a,'manufacture').hash}catch{/* Only classify a verified fabrication source. */}
 const source={gerber,kind:b.origin||'本版导入',revision:p.rev,variant:p.variant,at:p.observation.at,
   pcb:p.files.geometry.hash,receipt:p.observation.receipt,board:p.board,doc:p.g.doc,
   bomAt:b.at,positionAt:pos.at}
 return {...raw,rows,source}
}
function spot(ref,now,then){
 const item=now.rows.get(ref),c=item?.m,v=item?.v,b=then.parts.get(ref),y=then.places.get(ref)
 const dnp=then.skipped.includes(ref)||b?.fitted===false
 const panel=then.source.frame==='panel'||[...then.issues,...now.issues].some(v=>v.includes('原表拼板'))
 const fitted=item?item.fitted:false,was=!then.hasSource||panel||dnp&&y?null:dnp?false:b?true:null
 const notes=[...(item?.issues||[])],changes=[],checked=[]
 const add=(key,from,to)=>{
    const isPoint=['mx','my','x','y'].includes(key)
    if(from===to){checked.push(fields[key]);return}
    const delta=isPoint?Number((to-from).toFixed(8)):undefined
    changes.push({key,field:fields[key],from,to,...isPoint?{delta,unit:'mm'}:{}})
 }
 if(!then.hasSource)notes.push('缺少上批来源、时间或板与图页确认')
 else if(panel)notes.push('拼板范围与单板不可直接对照，请提供单板原件')
 else if(!item){
    if(!c&&(b||y)){
      if(now.parts.size===now.rows.size&&now.places.size===now.rows.size)add('remove','上批列出','本批未列')
      else notes.push('本批资料不全，不能确认移除')
    }
 }else{
   if(!then.bom)notes.push('缺上批 BOM')
   if(!then.position)notes.push('缺上批坐标文件')
   if(dnp&&y)notes.push('上批不装标记与坐标同时存在')
   if(fitted!==null&&was!==null)add('fitted',was?'列入':'不装',fitted?'列入':'不装')
   if(!b&&!dnp&&fitted){
     if(then.bom&&then.position&&!y&&then.source.scope==='complete'){
       add('add','上批两表未列','本批列入')
       notes.push('未列不等于工厂确认未装，请核对上批实装')
     }else notes.push('上批缺本位号的 BOM 行')
   }
   if(fitted&&was!==false&&!y&&then.position&&(!changes.some(x=>x.key==='add')))notes.push('上批缺本位号的坐标行')
   if(was===true&&!y&&then.position)notes.push('上批物料和坐标范围不一致')
   if(!b&&y)notes.push('上批有坐标但没有对应物料')
   if(fitted&&was&&b&&c)for(const key of ['mpn','supplier','pack']){
     if(!b[key]||!c[key])notes.push('缺少'+fields[key])
     else add(key,b[key],c[key])
   }
   if(fitted&&was&&v&&y){
     const problems=[...then.issues,...now.issues,...placesComparable(y),...placesComparable(v)]
     if(y.pack!==b?.pack||v.pack!==c?.pack)problems.push('物料与坐标封装不一致')
     if(y.side&&v.side&&y.side!==v.side){
       add('side',y.side,v.side)
       problems.push('面别不同，须核对翻面与镜像基准')
     }
     if(item.issues.length)problems.push('本批坐标或物料基线需核对')
     if(problems.length)notes.push(...problems)
     else{
       for(const key of ['side','smd','angle','mx','my','x','y'])add(key,y[key],v[key])
       if(!near(y.mx,y.x)||!near(y.my,y.y))notes.push('上批吸取中心和元件原点有偏置，请核对贴片基准')
     }
   }
 }
 const manual=(v?.smd===false&&fitted===true)||(y?.smd===false&&was===true)
 if(manual)notes.push('非纯贴片标记，另核装配方式')
 if(!changes.length&&!checked.length&&!notes.length)notes.push('材料不够，无法核对')
 const files=unique(changes.flatMap(d=>filesFor[d.key]))
 const lines={bom:c?.line||null,position:v?.line||null,oldBom:b?.line||null,oldPosition:y?.line||null,
   skipped:then.dnpRows?.get(ref)?.line||null}
 const status=changes.length?'changed':notes.length?'pending':'same'
 return {ref,status,lines,changes,checked,notes:unique(notes),files,
   fitted,was,smd:v?.smd??null,manual:!!manual,
   pcbLine:item?.pcbLine||null,object:item?.obj||null}
}

function progress(old,value){
 const affected=r=>new Map(r.rows.flatMap(t=>t.changes.map(x=>[JSON.stringify([t.ref,x.key]),{...x,ref:t.ref}])))
 const prior=affected(old),next=affected(value),cleared=[],open=[],unverified=[]
 // A gap in the intermediate revision cannot silently close an earlier issue.
 for(const x of old.diff?.unverified||[])prior.set(JSON.stringify([x.ref,x.key]),x)
 const byRef=new Map(value.rows.map(t=>[t.ref,t]))
 for(const [key,x]of prior){
   const t=byRef.get(x.ref)
   if(next.has(key))open.push(next.get(key))
   else if(t&&t.checked.includes(x.field)&&!t.notes.some(v=>/基线|本批坐标|本批物料/.test(v))||
       x.key==='add'&&t?.was===true&&t?.fitted===true&&t.checked.includes(fields.fitted)&&t.lines.oldPosition&&
          t.checked.includes(fields.mx)&&t.checked.includes(fields.mpn))cleared.push(x)
   else unverified.push(x)
 }
 const added=[...next].filter(([k])=>!prior.has(k)).map(([,x])=>x)
 const sameEvidence=old.prior.hash===value.prior.hash&&old.tables.oldBom?.hash===value.tables.oldBom?.hash&&
   old.tables.oldPosition?.hash===value.tables.oldPosition?.hash&&
   JSON.stringify(old.prior)===JSON.stringify(value.prior)
 return {cleared,open,unverified,added,sameEvidence,priorScope:old.scope,
   previousRevision:old.current.revision,previousVariant:old.current.variant}
}
export function compareBatch(a,scope,input,previous=null){
 check(scope==='site'||scope==='board',invalid)
 const now=currentTables(a),then=parseBatch(a.p,input)
 const ref=a.ref.ref
 check(now.rows.has(ref),wrong)
 const whole=scope==='board'
 const ids=new Map()
 for(const name of [...now.rows.keys(),...then.parts.keys(),...then.places.keys(),...then.skipped]){
   const id=name.normalize('NFKC').toUpperCase()
   check(!ids.has(id)||ids.get(id)===name,'INVALID_INPUT · 位号大小写或字符宽度不一致，请核实原件。')
   ids.set(id,name)
 }
 const refs=whole?unique([ref,...now.rows.keys(),...then.parts.keys(),...then.places.keys(),...then.skipped]):[ref]
 check(refs.length<=2000,'INVALID_INPUT · 一次最多核对 2000 个位置，请先按单点复查。')
 const rows=refs.map(t=>spot(t,now,then))
 const tables={},documents={}
 for(const [key,file]of Object.entries({bom:now.bom,position:now.position,oldBom:then.bom,
    oldPosition:then.position,skipped:then.skips})){
   if(file){
     tables[key]={name:file.name,hash:file.hash,entries:file.list.length}
     documents[key]=file.lines
   }
 }
 const affected=rows.filter(t=>t.changes.length).map(t=>t.ref)
 const pending=rows.filter(t=>t.notes.length).map(t=>t.ref)
 const files=unique(rows.flatMap(t=>t.files))
 const manual=rows.filter(t=>t.fitted&&t.smd===false).map(t=>t.ref)
 const count=whole?{positions:now.places.size,lines:now.bom.list.length,sites:now.rows.size,
   smd:[...now.places.values()].filter(r=>r.smd).length,manual:[...now.places.values()].filter(r=>r.smd===false).map(r=>r.ref),
   fitted:rows.filter(t=>t.fitted).length,notFitted:rows.filter(t=>t.object&&t.fitted===false).map(t=>t.ref)}:null
 const follow=[]
 if(!whole)follow.push('只核对 '+ref+'，整批其余位置尚未检查。')
 if(!then.hasSource)follow.push('补齐上批来源、版次、时间和板图归属。')
 if(then.source.scope!=='complete')follow.push('上批资料未声明覆盖全部实装位置，不能按缺行判断不装。')
 if(affected.length)follow.push('不要沿用受影响的旧装配资料。按清单重新导出并复核。')
 if(manual.length)follow.push('复核非纯贴片工艺。请保留这些位号。')
 if(files.includes('钢网复核'))follow.push('核对开口和钢网版本，必要时重出。')
 if(rows.some(t=>t.changes.some(x=>x.unit||x.key==='angle'||x.key==='side'))){
   follow.push('追查位置变化对应的 PCB 和制板文件。确认设计版次、坐标基准和钢网后再评审。')
 }
 const limits={bare:'裸板单独核对设计版次、制板文件和板框。现有对照不能判定是否要重画或能否返单。',
   assembly:'尚未核实工厂最终实装、贴片机旋转约定、极性与钢网。仅供评审。'}
 const current=now.source
 const report={ref,scope,rows,count,affected,pending,files,follow,limits,
   current,prior:then.source,tables,completeSource:then.hasSource,
   state:affected.length?'changed':pending.length?'pending':whole?'checked':'local',
   orderPlaced:false,production:false,writable:false}
 if(previous)report.diff=progress(previous,report)
 const compared=rows[0].checked.includes(fields.mx)||rows[0].changes.some(d=>d.key==='mx')
 const selected=(table,part)=>{
   const material=table.parts.get(ref),v=table.places.get(ref)
   return {fitted:part,code:material?.supplier||null,pack:material?.pack||null,
      ...(v&&compared?{mx:v.mx,my:v.my,x:v.x,y:v.y,unit:v.unit,smd:v.smd,side:v.side,angle:v.angle}:{})}
 }
 const selectedRows={current:selected(now,rows[0].fitted),prior:selected(then,rows[0].was)}
 return {report,documents,selectedRows}
}
