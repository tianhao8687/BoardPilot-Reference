// Only read the engineering files already bound to the active project.
// Never accept paths or object hashes from the browser as source selectors.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { unzipSync, zipSync } from 'fflate'
import { check } from '../core/sources.mjs'
import { parsePCB, readEDADocuments } from '../core/board.mjs'
import { finger, now } from './store.mjs'
import { sha } from './eda.mjs'

export const viewerDigest = '8e7544bd51b8ec26ff2e7bf3def96e1f0e90346f6295b5588f11dceb3b728d92'
export function viewerPage() {
  const html = readFileSync(new URL('../src/vendor/easyeda-viewer-0.7.17.html', import.meta.url))
  check(sha(html) === viewerDigest, '查看器文件与已核验版本不符')
  const script = html.toString().match(/<script type="module" crossorigin>([\s\S]*?)<\/script>/)[1]
  const digest = createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64')
  return { html, csp: "default-src 'none'; script-src 'sha256-" + digest +
    "'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'" }
}
const kits = new Map()
function source(db,p) {
  if (!p.g?.doc) return null
  if(!p.index&&p.viewerBase?.source&&p.viewerBase.geometry===p.files.geometry?.hash&&p.viewerBase.doc===p.g.doc&&p.viewerBase.board===p.board){
    const hash=p.viewerBase.source
    return {name:'沿用上一版图纸 · 只读',hash,bytes:()=>db.get(hash),kind:'inherited'}
  }
  if (p.index || p.block || p.mountDemo) {
    const hash = p.index?.source || p.block?.sources?.source || p.files.source?.hash
    if (!hash || p.files.source?.hash !== hash || (p.index && p.files.geometry?.hash !== p.index.geometry)) return null
    return { name:'已导入快照', hash, bytes:()=>db.get(hash), kind:'import' }
  }
  if (!p.g.readOnly && ['K1','H1'].includes(p.kit)) {
    if (p.native?.hash) return { name:'专业版重开副本', hash:p.native.hash, bytes:()=>db.get(p.native.hash), kind:'native' }
    if (!kits.has(p.kit)) {
      const bytes=readFileSync('fixtures/viewer/'+p.kit+'.zip')
      kits.set(p.kit,{name:'原始练习工程',hash:sha(bytes),bytes:()=>bytes,kind:'kit'})
    }
    return kits.get(p.kit)
  }
  return null
}
const keyOf=(p,hash)=>finger([p.id,p.board,p.rev,p.variant,p.g.doc,hash])
export function drawingKey(db,p) {
  const s=source(db,p)
  return s?keyOf(p,s.hash):null
}
const byZip = new Map()
export function projectDocuments(db,p) {
  const s=source(db,p)
  if (!s) return null
  const key=keyOf(p,s.hash)
  if (byZip.has(key)) return byZip.get(key)
  const input=unzipSync(s.bytes(),{filter:f=>/\.(eprj3|epcb2|ecfg|esch2)$/i.test(f.name)})
  const names=Object.keys(input)
  const pick=ext=>names.filter(k=>k.toLowerCase().endsWith(ext))
  check(names.every(n=>!/(^\/|\\|:|(^|\/)\.\.?\/)/.test(n)), '资料包含无效路径')
  check(pick('.eprj3').length===1 && pick('.epcb2').length===1,'无法唯一确定主板文档')
  const index=pick('.eprj3')[0], pcb=pick('.epcb2')[0]
  const profile=JSON.parse(Buffer.from(input[index]).toString('utf8').replace(/^\uFEFF/,'')).profile
  const parsed=parsePCB(Buffer.from(input[pcb]).toString('utf8'))
  const g=parsed.g
  check(g.doc===p.g.doc && profile.pcbs[g.doc]?.board===parsed.board,'图纸与当前板卡身份不一致')
  if (s.kind==='import'||s.kind==='inherited') {
    check(parsed.board===p.board && sha(input[pcb])===p.files.geometry?.hash,'板卡或文件内容已变化，请重新导入')
    if (p.index||p.viewerBase) for(const f of (p.index||p.viewerBase).files) check(input[f.path] && sha(input[f.path])===f.hash,'选定文档摘要不符')
  }
  const pageIdentity=path=>{
    const pages=[...readEDADocuments(Buffer.from(input[path]).toString('utf8')).values()].filter(t=>t.docType==='SCH_PAGE')
    return pages.length===1?pages[0].uuid:null
  }
  const mapping = (p.index||p.viewerBase)?.mapping || []
  const ratlines = s.kind==='kit' ? JSON.parse(readFileSync('fixtures/'+p.kit+'/before.json')).rats?.total
    : s.kind==='native'?p.native?.ratlines:null
  const meta={
    key,ratlines,hash:s.hash,kind:s.kind,source:s.name,boardId:parsed.board,docId:g.doc,
    pcbName:pcb.split('/').at(-1),pcbHash:sha(input[pcb]),projectId:p.id,revision:p.rev,variant:p.variant,
    sheets:pick('.esch2').map(path=>({path,doc:pageIdentity(path),name:path.split('/').at(-1),hash:sha(input[path])})),
    parts:g.parts.map(c=>({id:c.id,ref:c.ref,x:c.x,y:c.y,angle:c.rotation,side:c.side,locked:c.locked})),
    origin:g.origin,silk:g.texts?.find(t=>t.text===p.g.silk?.text)?.x,
    mapping:mapping.flatMap(m=>(m.units||[m]).map(u=>({ref:m.ref,page:u.page,doc:u.sheet,issue:m.issue,object:u.object,file:u.file,...(u.unit?{unit:u.unit}:{} )}))),
  }
  const target={meta,profile,files:input,index,pcb,g}
  byZip.set(key,target)
  if (byZip.size>4) byZip.delete(byZip.keys().next().value)
  return target
}
export function drawing(db,p) {
  const file=projectDocuments(db,p)
  if (!file) return { unavailable:true, reason:p.g?'这份资料没有已核对的完整工程。可在工作台画布定位，或导入含 .eprj3 的工程。':'请选择工程目录或 ZIP，也可以先写需求。' }
  const {meta,files}=file
  const note=db.option('annotations:'+meta.key,{version:0,data:null})
  const zipped=zipSync(files,{level:1,mtime:new Date(2000,0,1)})
  return {...meta,base64:Buffer.from(zipped).toString('base64'),note}
}
export function saveAnnotations(db,p,d) {
  const doc=projectDocuments(db,p)
  check(doc && doc.meta.key===d.key,'图纸版本已改变，未覆盖批注。请保留原记录并重新打开')
  const {data}=d
  check(data?.projectId===p.id && data.revision===p.rev && data.schemaVersion===1 && Array.isArray(data.annotations) &&
    Array.isArray(data.documents) && data.annotations.length<=500 && Buffer.byteLength(JSON.stringify(data))<1600000, '批注项目、版本或容量不符')
  const pcb='pcb:'+p.g.doc
  const ids=new Set([pcb,...Object.keys(doc.profile.sheets||{}).map(k=>'schematic:'+k)])
  check(data.documents.every(x=>ids.has(x.id)) && data.documents.some(x=>x.id===pcb),'批注所指的图纸不存在')
  const unique = new Set()
  for (const a of data.annotations) {
    check(typeof a.id==='string' && a.id && !unique.has(a.id) && ids.has(a.documentId) &&
      data.documents.some(x=>x.id===a.documentId) && typeof a.text==='string' && a.text.length<8000 &&
      a.geometry && Object.values(a.geometry).every(v=>Number.isFinite(v) && Math.abs(v)<1e10),'无效批注，请检查图纸和坐标')
    unique.add(a.id)
  }
  return db.transaction(()=>{
    const key='annotations:'+d.key
    check(db.option(key,{version:0}).version===d.version,'其他窗口已更新批注，请另存后重新读取')
    const entry = {version:d.version+1,at:now(),data,unit:'EasyEDA Viewer document coordinates',author:'本机工程师',source:doc.meta.hash}
    db.set(key,entry)
    return {version:entry.version,at:entry.at}
  })
}
