// An explicit selection is a reference, never a grant. Reconstruct it from
// the original document and a board-scoped index at every trust boundary.
import {createHash} from 'node:crypto'
import {check,parseParts} from '../core/sources.mjs'
import {projectDocuments} from './drawing.mjs'
import {threadStamp} from './threads.mjs'
import {jsonHash} from './agents/facts.mjs'
import {csvRecord} from './references.mjs'

const stale='STALE_BASE · 选中对象、工程版本或图页已变化。请重新选择，未按同名位号替换。'
const scope='SCOPE_DENIED · 请选择当前对话在这块板上的唯一器件。'
const missing='MISSING_INPUT · 缺同版 PCB 原件，不能核对当前选择。'
const hash=b=>createHash('sha256').update(b).digest('hex')
const plain=s=>typeof s==='string'&&/^[A-Za-z0-9_+./()[\] -]{1,75}$/.test(s)&&!s.includes('..')&&!s.includes('//')&&
  !/token|password|bearer|secret|api[_-]?key|sk-|gh[pousr]_|github_pat_/i.test(s)
const one=(list,error=stale)=>{check(list.length===1,error);return list[0]}
function raw(db,meta){
  let data
  try{data=db.get(meta.hash)}catch{throw Error(missing)}
  check(data&&hash(data)===meta.hash,missing)
  return Buffer.from(data).toString('utf8')
}
function record(lines,n,type){
  const text=lines[n-1]
  check(Number.isSafeInteger(n)&&n>0&&text&&text.length<131072,stale)
  const pos=text.indexOf('||')
  try{
    const head=JSON.parse(text.slice(0,pos)),body=JSON.parse(text.slice(pos+2).replace(/\|\s*$/,''))
    check(pos>0&&head.type===type&&head.id&&body,stale)
    return {id:head.id,body,text}
  }catch{throw Error(stale)}
}
export function inThread(db,p,thread){
  check(typeof thread==='string'&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread&&
    db.data.threads.openKind(p.id,thread),scope)
  check(!db.option('desktop-drift:'+p.id,null),stale)
}
function geometry(db,p,thread){
  inThread(db,p,thread)
  const file=p.files.geometry
  check(file?.hash&&p.g?.doc&&file.board===p.board&&file.rev===p.rev&&file.variant===p.variant,missing)
  const doc=projectDocuments(db,p),m=doc?.meta
  check(m&&m.boardId===p.board&&m.docId===p.g.doc&&m.projectId===p.id&&m.revision===p.rev&&
    m.variant===p.variant&&m.pcbHash===file.hash&&doc.profile.boards[p.board]&&doc.profile.pcbs[m.docId]?.board===p.board,stale)
  if(p.files.source){
    check(p.files.source.hash===m.hash,stale)
    raw(db,p.files.source)
  }
  const lines=raw(db,file).split(/\r?\n/)
  return {db,p,doc,m,file,lines}
}
function byId(a,id,ref){
  const {p,m,doc,lines}=a
  const belongs=r=>r.id===id||r.ref===ref
  const item=one(p.g.parts.filter(belongs))
  const source=one(doc.g.parts.filter(belongs))
  const indexed=one(m.parts.filter(belongs))
  check(item.ref===ref&&item.id===id&&source.ref===ref&&source.id===id&&indexed.ref===ref&&indexed.id===id&&
    ['line','x','y','side','rotation','locked','pack','signature'].every(k=>source[k]===item[k])&&
    record(lines,item.line,'COMPONENT').id===id,stale)
  return item
}
function make(a,thread,part,captured,origin){
  const {p,m,file}=a
  const pointer={kind:'anchor',stamp:threadStamp(p)}
  const fields={type:'anchor',origin,projectId:p.id,thread,board:p.board,revision:p.rev,variant:p.variant,
    docId:'pcb:'+m.docId,source:m.key,archiveHash:m.hash,fileHash:file.hash,file:file.name,
    ref:part.ref,objectId:part.id,line:part.line,captured,pointer,
    label:part.ref+' · '+(origin==='editor'?'选区快照':'PCB 快照')+' · '+p.rev}
  const proof=jsonHash(['board-selection-v1',fields,p.pcb,p.sch,p.parts,p.fw?.target,p.index?.mapping])
  return {...fields,proof}
}
export function capture(db,p,thread,d,origin='snapshot'){
  const a=geometry(db,p,thread)
  check(d.project===p.id&&d.board===p.board&&d.doc===p.g.doc&&d.stamp===threadStamp(p)&&d.source===a.m.key,stale)
  const part=byId(a,d.object,d.ref)
  return make(a,thread,part,new Date().toISOString(),origin)
}
export function anchorSource(db,p,thread,ref){
  check(ref?.type==='anchor'&&ref.thread===thread&&ref.projectId===p.id&&ref.board===p.board&&
    ref.docId==='pcb:'+p.g?.doc&&['snapshot','editor'].includes(ref.origin)&&
    typeof ref.captured==='string'&&Number.isFinite(Date.parse(ref.captured)),scope)
  const a=geometry(db,p,thread)
  const part=byId(a,ref.objectId,ref.ref)
  const canonical=make(a,thread,part,ref.captured,ref.origin)
  check(jsonHash(canonical)===jsonHash(ref),stale)
  return {...a,part,ref:canonical}
}
function validateRow(a,row){
  const part=one(a.p.g.parts.filter(x=>x.ref===row.ref))
  const entry=record(a.lines,row.line,'PAD_NET')
  let k
  try{k=JSON.parse(entry.id)}catch{throw Error(stale)}
  check(k[0]==='PAD_NET'&&k[1]===part.id&&String(k[2])===String(row.pin)&&entry.body.padNet===row.name&&
    row.board===a.p.board&&row.page===a.m.docId&&row.state==='connected',stale)
  return {ref:row.ref,pin:String(row.pin),net:row.name,line:row.line}
}
export function ports(a,part=a.part){
  const source=a.p.pcb.filter(x=>x.ref===part.ref&&x.name&&x.state==='connected')
  const unique=new Set(source.map(q=>String(q.pin)))
  check(source.length<=512&&unique.size===source.length,stale)
  const rows=source.map(r=>validateRow(a,r))
  if(part.signature){
    const truth=JSON.parse(part.signature).filter(([,net])=>net).map(([pin,net])=>[String(pin),net])
    check(jsonHash(truth.sort())===jsonHash(rows.map(r=>[r.pin,r.net]).sort()),stale)
  }
  return rows
}
export function neighbors(a,net){
  check(ports(a).some(t=>t.net===net),scope)
  const all=a.p.pcb.filter(x=>x.name===net&&x.state==='connected')
  const rows=all.map(t=>validateRow(a,t))
  check(new Set(rows.map(r=>JSON.stringify([r.ref,r.pin]))).size===rows.length,stale)
  return rows.filter(r=>r.ref!==a.ref.ref)
}
function sheetOf(a){
  const {p,m,doc,part}=a
  const mapped=m.mapping.filter(x=>x.ref===part.ref)
  if(mapped.length!==1||mapped[0].issue)return null
  const map=mapped[0],s=m.sheets.find(x=>x.doc===map.doc&&x.path===map.file)
  const rows=p.sch?.filter?.(x=>x.ref===part.ref)||[]
  if(!s||!rows.length||!rows.every(x=>x.board===p.board&&x.sourcePage===s.doc&&
      x.sourceDocument===map.file&&x.sourceLine===rows[0].sourceLine))return null
  const bytes=doc.files[s.path],line=rows[0].sourceLine
  check(bytes&&hash(bytes)===s.hash,stale)
  const entry=record(Buffer.from(bytes).toString('utf8').split(/\r?\n/),line,'COMPONENT')
  check(entry.id===map.object,stale)
  return {page:map.page,line,file:s.name,hash:s.hash,raw:entry.text}
}
function materialOf(a){
  const {p,part,db}=a
  const rows=p.parts?.filter(x=>x.ref===part.ref)||[]
  if(rows.length!==1)return null
  const meta=p.files.parts
  if(!meta?.hash||meta.board!==p.board||meta.rev!==p.rev||meta.variant!==p.variant)return null
  const text=raw(db,meta)
  const [row]=rows
  const checkRow=one(parseParts(text).filter(x=>x.ref===part.ref&&x.line===row.line))
  check(checkRow.part===row.part&&checkRow.qty===row.qty&&checkRow.dnp===row.dnp,stale)
  return {part:row.part,quantity:row.qty,line:row.line,file:meta.name,hash:meta.hash,...csvRecord(text,row.line)}
}
function cleanProjection(v){
  check(JSON.stringify(v).length<=8200,'SCOPE_DENIED · 关联过多。请改为只读本器件或在本机查看。')
  return v
}
export const anchorModes=['label','nets','neighbors','sheet','material']
export function projection(a,mode){
  const component=a.part.ref
  check(plain(component)&&anchorModes.includes(mode),scope)
  if(mode==='label')return {component}
  if(mode==='sheet'){
    const s=sheetOf(a)
    check(!s||plain(s.page),scope)
    return {component,sheet:s?{page:s.page,line:s.line}:null}
  }
  if(mode==='material'){
    const m=materialOf(a)
    check(!m||plain(m.part)&&Number.isSafeInteger(m.quantity)&&m.quantity>0,scope)
    return {component,material:m?{part:m.part,quantity:m.quantity,line:m.line}:null}
  }
  const connections=ports(a).map(({pin,net,line})=>{
    check(plain(net)&&plain(pin),scope)
    return {pin,net,line}
  })
  const value={component,connections}
  if(mode==='neighbors'){
    value.adjacent=[...new Set(connections.map(r=>r.net))].map(net=>{
      const ends=neighbors(a,net)
      check(ends.every(x=>plain(x.ref)&&plain(x.pin)),scope)
      return {net,ends}
    })
  }
  return cleanProjection(value)
}
function optional(fn){
  try{return fn()}catch{return null}
}
export function localAnchor(a){
  const {part,ref,p,doc}=a
  const connections=optional(()=>ports(a))
  const sheet=optional(()=>sheetOf(a)),material=optional(()=>materialOf(a))
  return {ref:part.ref,proof:ref.proof,board:doc.profile.boards[p.board]?.title||p.board,
    line:part.line,revision:p.rev,variant:p.variant,origin:ref.origin,
    nets:connections&&[...new Set(connections.map(x=>x.net))],
    sheet:sheet&&{name:sheet.file,line:sheet.line,page:sheet.page},
    material:material&&{part:material.part,line:material.line}}
}
export function anchorDetail(a,edge='object',token=null){
  const {part,p,ref,file,lines}=a
  let row=part,detail={line:part.line,file:file.name,hash:file.hash,raw:lines[part.line-1]},title=part.ref,ends
  if(edge==='net'){
    const source=one(ports(a).filter(x=>x.line===token))
    detail={...detail,line:source.line,raw:lines[source.line-1]}
    title=source.ref+'.'+source.pin+' · '+source.net
    ends=neighbors(a,source.net)
  }else if(edge==='end'){
    const dest=one(p.pcb.filter(r=>r.line===token&&r.ref!==part.ref))
    const rel=one(neighbors(a,dest.name).filter(n=>n.line===token))
    const link=one(p.g.parts.filter(x=>x.ref===rel.ref))
    row=byId(a,link.id,rel.ref)
    detail={...detail,line:rel.line,raw:lines[rel.line-1]}
    title=rel.ref+'.'+rel.pin+' · '+rel.net
  }else if(edge==='sheet')detail=check(sheetOf(a),missing)
  else if(edge==='material'){
    const m=check(materialOf(a),missing)
    detail={...m,raw:m.text}
  }else check(edge==='object'&&!token,scope)
  const links=optional(()=>ports(a))||[]
  const source=localAnchor(a)
  return {kind:'anchor',project:p.id,thread:ref.thread,stamp:ref.pointer.stamp,title,edge,source,links,ends,
    citation:ref,focus:{ref:row.ref,id:row.id,x:row.x,y:row.y},line:detail.line,file:detail.file,hash:detail.hash,
    original:detail.raw.slice(0,8192),truncated:detail.truncated||detail.raw.length>8192}
}
export function inspectAnchor(db,p,seq,d){
  check(seq===p.seq&&d.project===p.id&&d.board===p.board&&d.doc===p.g?.doc&&d.revision===p.rev&&
    d.variant===p.variant&&d.stamp===threadStamp(p)&&d.expected===d.citation?.proof,stale)
  return anchorDetail(anchorSource(db,p,d.thread,d.citation),d.edge,d.token)
}
