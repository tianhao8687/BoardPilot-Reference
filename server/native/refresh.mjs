import{unitAddress,missingUnitPins}from'../symbol.mjs'
// Re-read an engineer's saved revision without letting the editor touch the source directory.
import{resolve,join}from'node:path'
import{mkdirSync,lstatSync,realpathSync}from'node:fs'
import{zipSync}from'fflate'
import{check,parseNet}from'../../core/sources.mjs'
import{parsePCB}from'../../core/board.mjs'
import{matchReferences,sheetPoints}from'../source-map.mjs'
import{raw}from'../project.mjs'
import{id,now,finger}from'../store.mjs'
import{retire}from'../changes.mjs'
import{invalidate}from'../tasks.mjs'
import{jsonHash as hash,snapshot}from'../agents/facts.mjs'
import{unique}from'../agents/ledger.mjs'
import{readTree,stableTree,inspectTree,readIndex,copyTree,normalizeEntry,manifest}from'./tree.mjs'
import{checkedFields}from'./proposal.mjs'
import{nativeProbe,aliveAt}from'./bridge.mjs'
import{readSheet}from'./schematic.mjs'
import{ends,difference}from'./electrical.mjs'
import{rulesDiff,ratsDiff}from'./compare.mjs'
const key=p=>'desktop-drift:'+p.id
const identity=p=>({board:p.board,doc:p.g.doc})
const same=(a,b)=>hash(a)===hash(b)
const locked=(db,p)=>db.one('SELECT j.id FROM bp_native_leases l JOIN bp_native_plans j ON j.id=l.job WHERE j.project=?',p.id)
function valid(db,p,desktop){
 check(p.index?.mode==='sheets'&&p.g?.readOnly&&p.index.doc===p.g.doc&&p.index.board===p.board&&p.index.pages?.length&&p.index.geometry===p.files.geometry?.hash&&p.index.source===p.files.source?.hash,'MISSING_INPUT · 请先导入同板的完整原理图和 PCB 索引')
 check(!desktop?.summary(p.id),'SESSION_BUSY · 请先保存、关闭源工程并断开现场联动')
 check(!locked(db,p),'LEASE_BUSY · 本工程仍有副本写入或等待对账')
}
const mapBoard=rows=>rows.map(r=>[r.id,r.ref,r.uid,r.pack]).sort()
const connected=rows=>rows.filter(t=>t.net||t.name).map(t=>JSON.stringify([t.ref,t.pin,t.net||t.name])).sort()
export function matchFolder(tree,p){
 const idx=inspectTree(tree,identity(p))
 const {index,selected,docs}=readIndex(tree)
 const {g,nets,board}=parsePCB(raw(tree.data.get(idx.name)))
 check(board===p.board&&g.doc===p.g.doc&&same(mapBoard(g.parts),mapBoard(p.g.parts)),'WRONG_BOARD · PCB 器件、封装或唯一标识不符。更换设计请另建工程')
 const pages=[],refs=[]
 for(const [uuid,t]of Object.entries(index.profile.sheets||{})){
    if(index.profile.schematics?.[t.schematic_uuid]?.board!==p.board)continue
    const file=selected.get(uuid)
    check(file&&file.doc.docType==='SCH_PAGE'&&[...file.doc.atoms.values()].some(a=>a.type==='META'&&a.value?.schematic===t.schematic_uuid),'WRONG_PAGE · 图页父级不匹配')
    const rows=sheetPoints(file.doc,t.title,file.name,docs.get(file.name))
    refs.push(...rows)
    const {name:path,size,hash}=tree.files.find(v=>v.name===file.name)
    pages.push({uuid,title:t.title,path,size,hash,count:rows.length})
 }
 check(same(pages.map(t=>t.uuid).sort(),p.index.pages.map(t=>t.uuid).sort()),'WRONG_PAGE · 图纸清单改变，需另建索引')
 const mapped=matchReferences(g,refs)
 check(!mapped.extras.length&&mapped.rows.every(t=>!t.issue||t.issue==='封装与图页不同'),'AMBIGUOUS_TARGET · 位号未一一对应，需另建索引')
 const initial=p.index.files.find(t=>/\.eprj3$/i.test(t.path))?.path
 check(initial===tree.index&&p.index.files.every(t=>tree.data.has(t.path)),'WRONG_BOARD · 目录结构或索引名不一致')
 const files=p.index.files.map(f=>{
   const t=tree.files.find(t=>t.name===f.path)
   return {path:t.name,hash:t.hash,size:t.size}
 })
 check(pages.every(page=>files.some(f=>f.path===page.path))&&files.some(f=>f.path===idx.name),'WRONG_PAGE · 选定文件已更名')
 return {g,nets,board,pages,refs,mapping:mapped.rows,files,name:idx.name}
}
function sameRef(net,uid,ref){
 const t=net.components?.[uid]
 return t&&t.props?.Designator===ref&&t.props?.['Unique ID']===uid
}
const delta=(rows,newer)=>{const table=v=>v.map(t=>({...t,key:JSON.stringify([t.ref,t.pin]),net:t.name}));return difference(table(rows),table(newer))}
export function compareRevision(p,data,pcb,sheet){
 const left=ends(pcb.nets),right=ends(sheet.netlist)
 const schematic=JSON.parse(sheet.netlist)
 const located=new Map(data.refs.map(t=>[t.uid,t]))
 const multi=new Map(data.mapping.filter(t=>t.units).map(t=>[t.uid,t]))
 check(same(connected(data.nets),connected(left)),'VERIFY_FAILED · PCB 源码与原生端点不一致')
 check(Object.keys(schematic.components).length===located.size&&Object.keys(pcb.nets.components).length===data.g.parts.length,'VERIFY_FAILED · 原生器件总数不符')
 const properties=[]
 for(const t of data.mapping){
    const r=located.get(t.uid)
    check(r&&sameRef(schematic,t.uid,t.ref)&&sameRef(pcb.nets,t.uid,t.ref)&&schematic.components[t.uid].props.Symbol===r.symbol&&r.symbol,'VERIFY_FAILED · 原生网表器件身份或符号与所选图纸不同')
    const a=pcb.nets.components[t.uid].props.Value,b=schematic.components[t.uid].props.Value
    if((a??null)!==(b??null))properties.push({ref:t.ref,uid:t.uid,from:a??null,to:b??null})
 }
 const rows=parseNet(sheet.netlist,{board:p.board,page:''}).map(t=>{
    const src=located.get(t.uid)
    check(src,'VERIFY_FAILED · 原生网表有无法定位的引脚')
    const component=schematic.components[t.uid]
    const pin=component?.pinInfoMap?.[t.pin]
    const attested=pin?.number===t.pin&&pin.net===t.name&&pin.name&&pcb.nets.components[t.uid]?.pinInfoMap?.[t.pin]?.net===t.name&&
       component.props?.['Manufacturer Part']===pcb.nets.components[t.uid]?.props?.['Manufacturer Part']&&component.props?.FootprintName===pcb.nets.components[t.uid]?.props?.FootprintName
    const physical=attested?{port:pin.name,device:component.props['Manufacturer Part'],package:component.props.FootprintName}:{}
    const address=unitAddress(multi.get(t.uid)||src,component,t)
    return {...t,...physical,...address}
 })
 const gaps=missingUnitPins(data.mapping,schematic.components,p.board)
 rows.push(...gaps)
 const d=difference(left,right)
 const pcbChanges=delta(p.pcb,data.nets)
 const schChanges=delta(p.sch?.length?p.sch:p.pcb,rows).filter(t=>t.from||t.to)
 const conflict=d.filter(t=>t.from||t.to),unknown=d.filter(t=>!t.from&&!t.to)
 const unmapped=data.mapping.filter(t=>t.issue).map(t=>({uid:t.uid,ref:t.ref,issue:t.issue}))
 for(const gap of rows.filter(t=>t.issue))unmapped.push({ref:gap.ref,uid:gap.uid,pin:gap.pin,issue:gap.issue})
 const affected=[...new Set([...pcbChanges,...schChanges].flatMap(t=>[t.from,t.to]).filter(Boolean))]
 const suspect=[...new Set([...(p.observation?.suspect||[]),...affected])]
 const drc=rulesDiff(pcb.drc,pcb.drc),rats=ratsDiff(pcb.rats,pcb.rats)
 return {rows,report:{conflict,unknown,unmapped,properties,pcbChanges,schChanges,prior:p.sch?.length?'原理图实测':'旧 PCB 端点，仅作比较',affected,suspect,
    connected:[left.filter(t=>t.net).length,right.filter(t=>t.net).length],pcb:hash(left),sch:hash(right),
    rules:drc.known?drc.after:null,rats:rats.known?rats.after:null,production:false}}
}
const nowFile=(p,name,bytes,db)=>({name,hash:db.put(bytes),size:bytes.length,board:p.board,rev:p.rev,variant:p.variant,at:now()})
function protect(db,p,reason){
 const why='工程师已接管图纸与 PCB。旧输入的结论仅作历史参考。'
 const token=id(),at=now()
 const old=db.option(key(p),null)
 db.set(key(p),{manual:token,at,reason,previous:old?.stamp||old?.previous||null,unsaved:true})
 db.audit(p.id,'manual.pause',why,snapshot(p).id)
 return {token,at}
}
export class RevisionReader{
 constructor(jobs){this.jobs=jobs;this.pending=new Map();this.inFlight=new Set()}
 async handle(p,seq,d){
    const {db,desktop}=this.jobs
    if(d.op==='takeover'){
       checkedFields(d,['v','op','requestId','confirm'])
       check(d.confirm===true,'请确认暂停相关委托并撤销旧批准')
       return unique(db,p.id,seq,d,cur=>{
          valid(db,cur,desktop)
          const stop=protect(db,cur,'manual')
          retire(cur,'人工接管，原批准失效')
          db.save(cur,'manual.takeover','已冻结旧图纸及 PCB 的有关委托，采购依据仍可复核。')
          return {at:stop.at,seq:cur.seq}
       })
    }
    if(d.op==='acceptRevision')return this.accept(p,seq,d)
    checkedFields(d,['v','op','entry','confirm','saved','requestId'])
    check(p.seq===seq&&d.confirm===true&&d.saved===true,'STALE_BASE · 需确认已保存关闭并允许在本机读取')
    valid(db,p,desktop)
    check(!this.inFlight.has(p.id),'SESSION_BUSY · 新版正在读取')
    this.inFlight.add(p.id)
    try{
      const entry=normalizeEntry(d.entry)
      const checkSource=async()=>{
        check(!(await aliveAt(entry)).length,'DIRTY_UNKNOWN · 专业版仍在使用该目录，请保存并关闭')
        return stableTree(entry)
      }
      const probe=await nativeProbe()
      check(probe.status==='ready','READ_ONLY · '+probe.message)
      const tree=await checkSource(),data=matchFolder(tree,p)
      check(db.read(p.id).seq===seq,'STALE_BASE · 工作台已换版')
      valid(db,p,desktop)
      const pause=protect(db,p,'comparison')
      const dir=resolve(db.root,'native-reads')
      mkdirSync(dir,{recursive:true})
      check(!lstatSync(dir).isSymbolicLink()&&realpathSync.native(dir).toLowerCase()===dir.toLowerCase(),'本机副本根目录不可用')
      const copy=copyTree(tree,join(dir,id())),events=[]
      const audit=(kind,v)=>events.push({at:now(),kind,...v})
      const {pcb,sheet}=await this.jobs.editor({...identity(p),entry:copy.entry},audit,async native=>{
         const pcb=await native.inspect()
         check(same(native.identity.pages.slice().sort(),data.pages.map(t=>t.uuid).sort()),'WRONG_PAGE · 原生图纸与目录不匹配')
         const sheet=await readSheet(native,copy.entry,native.identity.pages[0],audit)
         return {pcb,sheet}
      })
      check(readTree(copy.entry).hash===tree.hash,'STALE_BASE · 只读重开造成变化，停止接入')
      const result=compareRevision(p,data,pcb,sheet)
      const checkAgain=await checkSource()
      check(checkAgain.hash===tree.hash&&checkAgain.pathKey===tree.pathKey&&db.read(p.id).seq===seq&&db.option(key(p),null)?.manual===pause.token,'STALE_BASE · 读取期间资料已变化')
      const record={...result.report,at:now(),project:p.id,seq,board:p.board,doc:p.g.doc,source:tree.hash,sourceBefore:snapshot(p).id,files:data.files,
         receipt:db.put(Buffer.from(JSON.stringify({pcb,sheet,events,files:manifest(tree)}))),version:probe.version}
      const ticket=id(),digest=hash(record)
      for(const [k,v]of this.pending)if(v.project===p.id||v.expires<Date.now())this.pending.delete(k)
      this.pending.set(ticket,{project:p.id,seq,entry,pause:pause.token,digest,record,sign:tree.pathKey,expires:Date.now()+600000})
      db.audit(p.id,'manual.read','隔离核对新版，未覆盖任何文件 · '+record.conflict.length+' 处端点分歧',record.receipt)
      return {ticket,digest,record}
    }finally{this.inFlight.delete(p.id)}
 }
 async accept(p,seq,d){
    checkedFields(d,['op','v','ticket','digest','confirm','requestId'])
    const {db,desktop}=this.jobs
    const a=this.pending.get(d.ticket)
    check(a?.project===p.id&&a.seq===seq&&d.confirm===true&&a.expires>Date.now()&&d.digest===a.digest&&a.digest===hash(a.record),'STALE_BASE · 接入确认过期或来源不匹配，需重新核对')
    check(!(await aliveAt(a.entry)).length,'DIRTY_UNKNOWN · 源工程重新打开，未接入')
    const tree=await stableTree(a.entry)
    check(tree.hash===a.record.source&&tree.pathKey===a.sign,'STALE_BASE · 核对后文件已改变')
    const data=matchFolder(tree,p)
    const captured=JSON.parse(db.get(a.record.receipt))
    const {pcb,sheet}=captured
    const result=compareRevision(p,data,pcb,sheet)
    const resp=unique(db,p.id,seq,d,cur=>{
       valid(db,cur,desktop)
       check(db.option(key(p),null)?.manual===a.pause&&snapshot(cur).id===a.record.sourceBefore&&readTree(a.entry).hash===tree.hash,'STALE_BASE · 工程或操作已被替换')
       const zip=Buffer.from(zipSync(Object.fromEntries(data.files.map(f=>[f.path,tree.data.get(f.path)])),{level:4,mtime:new Date(2000,0,1)}))
       check(zip.length<=8388608,'副本索引超过 8 MiB，请另建工程')
       const updated={geometry:nowFile(cur,cur.files.geometry.name,tree.data.get(data.name),db),
           source:nowFile(cur,'selected-source.zip',zip,db),sch:nowFile(cur,'native-schematic.enet',Buffer.from(sheet.netlist),db)}
       const note='使用工程师已保存的工作版本，历史结论需按依赖复算。'
       retire(cur,note)
       for(const [kind,file]of Object.entries(updated)){
          if(cur.files[kind]?.hash===file.hash)continue
          if(cur.files[kind])cur.archive.push({kind,...cur.files[kind]})
          cur.files[kind]=file
          invalidate(cur,kind,note)
       }
       cur.index={...cur.index,at:now(),archive:tree.hash,source:updated.source.hash,geometry:updated.geometry.hash,files:data.files,pages:data.pages,mapping:data.mapping,
          enet:updated.sch.hash,verifiedElectrical:false,recordedAt:null,origin:'professional-reopen'}
       cur.observation={...a.record,index:updated.source.hash,enet:updated.sch.hash}
       cur.g=data.g;cur.pcb=data.nets;cur.sch=result.rows
       cur.priorRules=cur.rules;cur.rules=pcb.drc;cur.ruleInput=finger(cur.g);cur.externalRules=true
       cur.native=null
       db.set(key(cur),null)
       db.sql('DELETE FROM bp_native_heads WHERE project=?',cur.id)
       db.save(cur,'manual.accept',note+' PCB 和原理图仍有 '+a.record.conflict.length+' 处端点分歧。')
       return {seq:cur.seq,base:snapshot(cur).id,receipt:a.record.receipt,production:false}
    })
    this.pending.delete(d.ticket)
    return resp
 }
}
