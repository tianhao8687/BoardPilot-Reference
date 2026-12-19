// Read review material in memory. Never extract paths, open Gerber files,
// fetch hyperlinks, execute spreadsheet cells or contact a factory.
import {inflateRawSync,crc32} from 'node:zlib'
import {check,clean,csv} from '../../core/sources.mjs'
import {parseBom} from '../fabrication.mjs'
import {digest,engineeringText} from '../board-export.mjs'
import {jsonHash} from '../agents/facts.mjs'

const bad='INVALID_INPUT · 请使用原始 BOM、坐标表，或完整的 BoardPilot 装配评审包。'
const damage='VERIFY_FAILED · 评审包不完整、条目重复或摘要不符，请找回原包。'
const wrong='WRONG_BOARD · 上批来源与当前工程、板或图页不符。请核对资料，不按文件名配对。'
const unitError='坐标单位不明或不同'
const angleError='旋转约定未确认'
export const sameBasis={unit:'mm',origin:'pcb',frame:'single',view:'direct',angle:'eda',point:'mid-ref'}
const own=(o,cols)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>cols.includes(k))
const finite=v=>v!=null&&Number.isFinite(v)
const max=8*1024*1024
function input(f,zip=false){
 check(own(f,['name','base64'])&&typeof f.base64==='string'&&f.base64.length<=11200000,bad)
 const name=clean(f.name,'文件名',140),bytes=Buffer.from(f.base64,'base64')
 check(!/[\\/:<>|?*\0]/.test(name)&&!name.includes('..')&&(zip?/\.zip$/i:/\.(csv|tsv|txt)$/i).test(name)&&
    bytes.length>0&&bytes.length<=(zip?max:3000000)&&bytes.toString('base64')===f.base64,bad)
 return {name,bytes,hash:digest(bytes)}
}
function unpack(bytes){
 const end=bytes.length-22
 check(end>0&&bytes.readUInt32LE(end)===0x06054b50&&bytes.readUInt16LE(end+20)===0&&bytes.readUInt32LE(end+4)===0,damage)
 const count=bytes.readUInt16LE(end+10),central=bytes.readUInt32LE(end+16)
 check(count>=4&&count<=48&&bytes.readUInt16LE(end+8)===count&&central+bytes.readUInt32LE(end+12)===end,damage)
 const files=new Map(),names=new Set()
 let i=central,total=0,offset=0
 const number=(p,n)=>n===4?bytes.readUInt32LE(p):bytes.readUInt16LE(p)
 for(let n=0;n<count;n++){
   check(i+46<=end&&number(i,4)===0x02014b50,damage)
   const a=k=>number(i+k,2),b=k=>number(i+k,4)
   const name=bytes.subarray(i+46,i+46+a(28))
   const key=new TextDecoder('utf-8',{fatal:true}).decode(name)
   check(/^(?:origin\/)?[^\\/:*?"<>|\0-\x1f]{1,120}$/.test(key)&&!key.includes('..')&&!names.has(key.toLowerCase()),damage)
   names.add(key.toLowerCase())
   const method=a(10),size=b(24),compressed=b(20),at=b(42)
   total+=size
   check(at===offset&&at+30<=central&&total<=16*1024*1024&&size>0&&size<=max&&
      [0,8].includes(method)&&(a(8)&~0x800)===0&&number(at,4)===0x04034b50&&
      number(at+6)===a(8)&&number(at+8)===method&&number(at+14,4)===b(16)&&number(at+18,4)===compressed&&
      number(at+22,4)===size&&number(at+26)===name.length&&bytes.subarray(at+30,at+30+name.length).equals(name),damage)
   const start=at+30+name.length+number(at+28)
   offset=start+compressed
   check(offset<=central,damage)
   const body=bytes.subarray(start,offset)
   const raw=method===0?body:inflateRawSync(body,{maxOutputLength:size})
   check(raw.length===size&&crc32(raw)===b(16),damage)
   files.set(key,raw)
   i+=46+a(28)+a(30)+a(32)
 }
 check(i===end&&offset===central,damage)
 return files
}
function table(name,bytes){
 check(bytes?.length&&bytes.length<=3000000,bad)
 const text=engineeringText(bytes)
 const list=csv(text),lines=text.split('\n')
 check(lines.length===list.length+1&&lines.every(t=>t.trim()&&t.length<64000)&&list.length<=10000,
     'INVALID_INPUT · 表格须有完整表头且每一行只含一条记录。')
 return {name,hash:digest(bytes),text,list,lines}
}
function archive(p,f){
 const zip=input(f,true)
 try{
   const all=unpack(zip.bytes),json=k=>JSON.parse(engineeringText(all.get(k)))
   const m=json('manifest.json'),e=json('evidence.json')
   check(m.schema==='boardpilot.assembly-review.1'&&m.production===false&&m.orderPlaced===false,damage)
   check(m.board===p.board&&m.doc===p.g.doc&&m.project===p.id,wrong)
   check(m.files&&Object.keys(m.files).length===all.size-1&&
      [...all].every(([name,b])=>name==='manifest.json'||m.files[name]?.bytes===b.length&&m.files[name]?.sha256===digest(b)),damage)
   const {schema,origin,files,digest:plan,...meta}=m
   const {rows}=e
   check(Array.isArray(rows)&&rows.length===m.total&&rows.filter(t=>t.fitted).length===m.fitted&&
      new Set(rows.map(t=>t.ref)).size===rows.length&&
      jsonHash([{...meta,files:origin},rows])===plan&&Array.isArray(m.dnp)&&
      jsonHash(rows.filter(t=>!t.fitted).map(t=>t.ref).sort())===jsonHash([...m.dnp].sort()),damage)
   const bom=table('BOM.csv',all.get('BOM.csv')),position=table('position.csv',all.get('position.csv'))
   check([bom,position].every(t=>t.list.every(o=>o.Plan===plan&&o.Revision===m.revision&&o.Assembly===m.name)),damage)
   const evidence=new Map(rows.map(t=>[t.ref,t]))
   check([bom,position].every(t=>t.list.length===m.fitted&&t.list.every(o=>evidence.get(o.Designator)?.fitted)),damage)
   for(const r of bom.list){
     const t=evidence.get(r.Designator)
     check(t.pack===r.Footprint&&t.mpn===r['Manufacturer Part']&&t.supplier===r['Supplier Part']&&r.Quantity==='1'&&r.fitted==='yes',damage)
   }
   for(const r of position.list){
     const t=evidence.get(r.Designator)
     check(t.pack===r.Footprint&&t.angle===Number(r.Rotation)&&t.side===r.Layer&&r.SMD===(t.smd?'Yes':'No')&&
       ['Mid X','Mid Y','Ref X','Ref Y'].every((k,i)=>r[k]===[t.mx,t.my,t.x,t.y][i]+'mm'),damage)
   }
   const skips=m.dnp.length?table('DNP.csv',all.get('DNP.csv')):null
   const dnpRows=material(skips)
   check(dnpRows.size===m.dnp.length&&m.dnp.every(r=>dnpRows.get(r)?.fitted===false)&&
     (!skips||skips.list.every(o=>o.Plan===plan&&o.Revision===m.revision&&o.Assembly===m.name)),damage)
   const basis={...sameBasis,unit:e.unit,origin:e.origin==='PCB Ref/Mid · EDA'?'pcb':'unknown',
      angle:e.angle==='degrees, normalized to [0,360)'?'eda':'unknown'}
   check([m.pcb,origin['gerber.zip'],files['Gerber.zip']?.sha256].every(k=>/^[a-f0-9]{64}$/.test(k)),damage)
   const source={gerber:origin['gerber.zip'],reviewGerber:files['Gerber.zip'].sha256,board:m.board,doc:m.doc,revision:m.revision,variant:m.name,at:m.capturedAt,
     name:zip.name,hash:zip.hash,plan,pcb:m.pcb,scope:'complete',kind:'package',...basis}
   return {source,bom,position,skipped:m.dnp,dnpRows,skips}
 }catch(e){throw Error(e.message===wrong?wrong:damage)}
}
const labels=['name','revision','variant','board','doc','at','scope',...Object.keys(sameBasis)]
function pair(p,d){
 check(own(d,['bom','position','source'])&&(d.bom||d.position)&&own(d.source||{},labels),bad)
 const s=d.source||{}
 const source={kind:'files'}
 for(const key of labels)if(s[key])source[key]=clean(s[key],key,128)
 check((!source.board||source.board===p.board)&&(!source.doc||source.doc===p.g.doc),wrong)
 const read=x=>{if(!x)return null;const f=input(x);return table(f.name,f.bytes)}
 return {bom:read(d.bom),position:read(d.position),source,skipped:[]}
}
const code=s=>clean(s,'位号',64)
const validRef=s=>check(/^[\p{L}\p{N}_.+-]+$/u.test(code(s)),bad)
function mapping(list){
 const keys=new Set()
 for(const r of list){
   validRef(r.ref)
   check([r.pack,r.mpn,r.supplier].every(k=>!k||k.length<=256&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(k)),bad)
   const id=r.ref.normalize('NFKC').toUpperCase()
   check(!keys.has(id),'INVALID_INPUT · 表中位号重复，请检查大小写或拼板。')
   keys.add(id)
 }
 return new Map(list.map(t=>[t.ref,t]))
}
function header(row,options,required=true){
 const active=options.filter(k=>Object.hasOwn(row,k))
 check(active.length<=1&&(!required||active.length===1),bad)
}
function material(file){
 if(!file)return new Map()
 const h=file.list[0]
 check(!Object.keys(h).some(k=>['dnp','donotplace','donotpopulate','不装','是否装配'].includes(heading(k))),
   'INVALID_INPUT · 请将不装信息转换为 fitted 列，逐行注明 yes 或 DNP。')
 for(const opts of [['Quantity','数量'],['Designator','ref','位号']])header(h,opts)
 for(const opts of [['Footprint','封装'],['Manufacturer Part','制造商料号'],['Supplier Part','供应商料号'],['fitted','装配']])header(h,opts,false)
 for(const r of file.list)check(/^[1-9]\d{0,4}$/.test(r.Quantity??r['数量'])&&
    /^(yes|true|1|装|实装|装配|no|false|0|不装|dnp)$/i.test(r.fitted??r['装配']??'yes'),bad)
 return mapping(parseBom(file.text))
}
function coord(v){
 const m=/^([-+]?\d{1,7}(?:\.\d{1,8})?)\s*(mm|mil)$/i.exec(v)
 return m?.[2]?.toLowerCase()==='mm'?Number(m[1]):null
}
export const degrees=n=>Math.round((((n%360)+360)%360)*1e6)%360000000/1e6
function placement(file){
 if(!file)return new Map()
 const h=file.list[0]
 header(h,['Designator','ref','位号'])
 header(h,['Footprint','封装'],false)
 check(Object.hasOwn(h,'Mid X')||Object.hasOwn(h,'Ref X'),bad)
 return mapping(file.list.map((r,i)=>{
   const angle=/^[-+]?\d{1,3}(?:\.\d+)?$/.test(r.Rotation)&&Math.abs(+r.Rotation)<=360?degrees(+r.Rotation):null
   const smd=/^(yes|no)$/i.test(r.SMD)?/^yes$/i.test(r.SMD):null
   const x=coord(r['Ref X']),y=coord(r['Ref Y']),mx=coord(r['Mid X']),my=coord(r['Mid Y'])
   const side=['T','B'].includes(r.Layer)?r.Layer:null
   return {ref:r.Designator||r.ref||r['位号'],line:i+2,pack:r.Footprint||r['封装']||'',angle,smd,x,y,mx,my,side,
      unit:[x,y,mx,my].every(finite)?'mm':null}
 }))
}
const heading=k=>k.normalize('NFKC').toLowerCase().replace(/[ _-]/g,'')
function declared(p,tables,s,issues){
 const ids={board:p.board,boardid:p.board,板号:p.board,板卡:p.board,document:p.g.doc,documentid:p.g.doc,
   pcbid:p.g.doc,doc:p.g.doc,docid:p.g.doc,图页:p.g.doc,project:p.id,projectid:p.id,工程编号:p.id,
   revision:s.revision,版次:s.revision,assembly:s.variant,装配版本:s.variant}
 const basis={unit:['unit','units','单位'],origin:['origin','原点'],frame:['frame','panel','拼板'],
   view:['view','mirror','mirrored','镜像'],point:['center','point','中心定义'],angle:['angleconvention','rotationconvention','旋转约定']}
 const plans=new Set()
 for(const t of tables.filter(Boolean)){
   const names=Object.keys(t.list[0]).map(n=>[n,heading(n)])
   const fields=names.filter(([,key])=>Object.hasOwn(ids,key)||key==='plan'||Object.values(basis).some(a=>a.includes(key)))
   for(const r of t.list)for(const [name,k]of fields){
     if(Object.hasOwn(ids,k)){
       if(r[name]&&(!['revision','版次','assembly','装配版本'].includes(k)||ids[k]))check(r[name]===ids[k],wrong)
     }else if(k==='plan'){
       if(r[name])plans.add(r[name])
     }else for(const [key,cols]of Object.entries(basis)){
       if(cols.includes(k)&&r[name]!==s[key])issues.add('原表'+cols.at(-1)+'与声明不符')
     }
   }
 }
 check(plans.size<2&&(!s.plan||plans.has(s.plan)),wrong)
}
function validTime(s){
 if(!s||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)$/.test(s))return false
 const day=s.slice(0,10),ms=Date.parse(day)
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===day&&Date.parse(s)<=Date.now()+60000
}
export function parseBatch(p,d){
 const {source:s,bom,position,skipped,dnpRows,skips}=d?.archive?
    (check(own(d,['archive']),bad),archive(p,d.archive)):pair(p,d)
 const issues=new Set()
 declared(p,[bom,position],s,issues)
 const hasSource=!!(s.name&&s.revision&&s.variant&&s.board===p.board&&s.doc===p.g.doc&&
    validTime(s.at))
 if(s.unit!=='mm')issues.add(unitError)
 if(s.frame!=='single')issues.add('单板与拼板口径不明或不同')
 if(s.view!=='direct')issues.add('镜像或观察面未确认')
 if(s.origin!=='pcb')issues.add('坐标原点未确认')
 if(s.point!=='mid-ref')issues.add('吸取中心和元件原点定义不同')
 if(s.angle!=='eda')issues.add(angleError)
 return {source:s,hasSource,dnpRows,skips,issues:[...issues],bom,position,skipped,parts:material(bom),places:placement(position)}
}
export function parseCurrent(a,rawBom,rawPositions){
 const tableOf=f=>table(f.name,f.bytes)
 const bom=tableOf(rawBom),position=tableOf(rawPositions),issues=new Set()
 const s={...sameBasis,revision:a.p.rev,variant:a.p.variant}
 declared(a.p,[bom,position],s,issues)
 return {bom,position,parts:material(bom),places:placement(position),issues:[...issues]}
}
export function placesComparable(v){
 if(!v)return []
 const missing=[]
 if(!v.unit)missing.push(unitError)
 if(!v.side)missing.push('面别未确认')
 if(!finite(v.angle))missing.push(angleError)
 if(v.smd===null)missing.push('缺少贴装方式')
 return missing
}
