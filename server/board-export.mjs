// Local, content-addressed evidence. Reading an export never re-opens an
// editor, regenerates production data, fetches a URL or requests an order.
import {createHash} from 'node:crypto'
import {check,csv,parseParts} from '../core/sources.mjs'
import {parseBom} from './fabrication.mjs'
import {jsonHash} from './agents/facts.mjs'

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const mismatch='STALE_BASE · 导出文件与当前板、图页或装配版不一致，请补同版资料。'
const missing='MISSING_INPUT · 缺少本版的原始导出文件。'
export function verifiedBytes(db,hash){
 let data
 try{data=hash&&db.get(hash)}catch{throw Error(missing)}
 check(data&&data.length>0&&digest(data)===hash,missing)
 return Buffer.from(data)
}
export function boundFile({db,p},kind){
 const f=p.files[kind]
 check(f&&f.board===p.board&&f.rev===p.rev&&f.variant===p.variant,mismatch)
 const bytes=verifiedBytes(db,f.hash)
 check(f.size===bytes.length,mismatch)
 return {...f,bytes}
}
export function engineeringText(bytes){
 const le=bytes[0]===255&&bytes[1]===254
 check(!le||bytes.length%2===0,'INVALID_INPUT · UTF-16LE 文件不完整')
 const text=new TextDecoder(le?'utf-16le':'utf-8',{fatal:true}).decode(bytes)
 check(!text.includes('\0'),'INVALID_INPUT · 文件含空字节，请使用 UTF-8 或带标记的 UTF-16LE。')
 return text.replace(/\r+\n/g,'\n').replace(/\r/g,'\n').replace(/\n+$/,'')
}
export function exportReceipt(a){
 const {p,db}=a,o=p.observation,i=p.index
 check(o?.receipt&&i&&o.project===p.id&&o.board===p.board&&o.doc===p.g.doc&&
    i.doc===p.g.doc&&i.board===p.board&&o.index===i.source&&i.source===p.files.source?.hash&&
    i.geometry===p.files.geometry.hash&&o.source===i.archive&&o.files?.some(t=>t.path==='pcb/'+i.pcbName&&t.hash===i.geometry),mismatch)
 const value=JSON.parse(verifiedBytes(db,o.receipt))
 const rows=value?.pcb?.parts
 const byId=new Map(p.g.parts.map(t=>[t.id,t.ref]))
 check(Array.isArray(rows)&&byId.size===p.g.parts.length&&rows.length===byId.size&&
   new Set(rows.map(t=>t.id)).size===rows.length&&rows.every(t=>byId.get(t.id)===t.ref),mismatch)
 if(value.files?.files)check(value.files.files.some(f=>f.name==='pcb/'+i.pcbName&&f.hash===i.geometry),mismatch)
 return value
}
export function boardTable(a,kind){
 if(a.p.files[kind]){
   const file=boundFile(a,kind)
   return {...file,origin:'本版导入',text:engineeringText(file.bytes)}
 }
 const r=exportReceipt(a),o=a.p.observation
 const list=r.pcb[kind]
 check(Array.isArray(list)&&list.length>0&&list.length<=8388608&&
   list.every(t=>Number.isInteger(t)&&t>=0&&t<=255),missing)
 const bytes=Buffer.from(list)
 return {name:kind+'.csv',hash:digest(bytes),receipt:o.receipt,at:o.at,bytes,
     text:engineeringText(bytes),origin:o.recorded?'教学工程导出记录':'已记录的本机导出'}
}
function records(file){
 const fields=csv(file.text)
 const lines=file.text.split('\n')
 check(fields.length===lines.length-1&&lines.every(s=>s.trim()&&s.length<=64000),
    'INVALID_INPUT · 请检查表头、空行或跨行字段，无法可靠定位原行。')
 return {fields,lines}
}
export function manifestRows(a){
 const file=boardTable(a,'bom')
 const {fields,lines}=records(file)
 for(const row of fields){
   check(/^[1-9]\d*$/.test(row.Quantity||row['数量']||'')&&
     /^(yes|true|1|装|实装|装配|no|false|0|不装|dnp)$/i.test(row.fitted??row['装配']??'yes'),
     'INVALID_INPUT · 请明确 BOM 数量和装配状态，不能拿包装数代替位号数量。')
 }
 const rows=parseBom(file.text)
 const board=new Set(a.p.g.parts.map(t=>t.ref))
 const seen=new Set()
 for(const r of rows){
    check(board.has(r.ref)&&!seen.has(r.ref.toUpperCase()),mismatch)
    seen.add(r.ref.toUpperCase())
    const fieldsAt=fields[r.line-2]
    const code=String(r.supplier).trim().toUpperCase()
    r.code=/^C[1-9]\d{0,14}$/.test(code)?code:''
    r.vendor=fieldsAt.Supplier||fieldsAt['供应商']||''
    r.nominal=fieldsAt.Value||fieldsAt['标称']||''
    r.text=lines[r.line-1]
 }
 return {file,rows,complete:board.size===a.p.g.parts.length&&board.size===rows.length}
}
export function priceRows(a){
 if(!a.p.files.parts)return {file:null,rows:[]}
 const file=boundFile(a,'parts')
 const text=engineeringText(file.bytes)
 const rows=parseParts(text)
 check(jsonHash(rows)===jsonHash(a.p.parts),mismatch)
 const {lines}=records({text})
 return {file,rows:rows.map(r=>({...r,text:lines[r.line-1]}))}
}
export function excerpt(file,row,kind){
 return {kind,file:file.name,hash:file.hash,origin:file.origin||'本版导入',at:file.at,
    line:row.line,text:row.text,receipt:file.receipt||null}
}
