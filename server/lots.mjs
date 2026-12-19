// The BOM identifies the part. A quote alone never establishes how many
// devices are populated, which other sites exist or who owns stock.
import {check} from '../core/sources.mjs'
import {omitted,quoteTime,computeOrder} from '../core/pricing.mjs'
import {manifestRows,priceRows,excerpt,verifiedBytes} from './board-export.mjs'
import {anchorSource,ports,capture,inThread} from './anchors.mjs'
import {jsonHash} from './agents/facts.mjs'
import {threadStamp} from './threads.mjs'
import {electrical} from './mlcc.mjs'

const bad='INVALID_INPUT · 请确认板数、用量、装配位置和库存口径。'
const stale='STALE_BASE · 料号、版本或工况有变化，请重新核算。'
const scope='SCOPE_DENIED · 请从当前板的原消息选择位号和可读范围。'
const same=(left,right)=>jsonHash(left)===jsonHash(right)
const exact=(d,keys)=>!!d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).every(k=>keys.includes(k))
const count=(n,max=1000000)=>Number.isSafeInteger(n)&&n>0&&n<=max
const safe=s=>typeof s==='string'&&/^[A-Za-z0-9._+()-]{1,80}$/.test(s)
const joined=(r,t)=>[t.code,t.mpn].some(x=>x&&x.toUpperCase()===r.part.toUpperCase())
function inputs(d){
 check(exact(d,['boards','scope','skip','stock','pool','assumed','candidate','pack'])&&count(d.boards)&&
   ['site','board'].includes(d.scope)&&Array.isArray(d.skip)&&d.skip.length<=200&&d.skip.every(safe)&&
   new Set(d.skip).size===d.skip.length&&['unknown','assume','mall','assembly'].includes(d.stock),bad)
 check(d.stock==='assume'?Number.isSafeInteger(d.assumed)&&d.assumed>=0&&d.assumed<=100000000:
   d.assumed===undefined,bad)
 check(d.pool===undefined||['assembly','mall'].includes(d.stock)&&count(d.pool,30001),bad)
 check(d.candidate===undefined||safe(d.candidate),bad)
 check(d.pack===undefined||!!d.candidate&&safe(d.pack),bad)
 return {...d,skip:[...d.skip].sort()}
}
function sites(a,d){
 const bom=manifestRows(a)
 const item=check(bom.rows.find(t=>t.ref===a.ref.ref),'MISSING_INPUT · 物料表中没有这个位号，不能以零用量代替。')
 const board=d.scope==='board'
 if(board){
   check(bom.complete&&bom.rows.every(t=>t.code)&&item.code,'MISSING_INPUT · 核全板需要完整位号和唯一供应商编号，请补齐本版 BOM。')
 }
 const samePart=board?bom.rows.filter(t=>t.code===item.code):[item]
 check(samePart.length<=200&&samePart.every(t=>t.mpn===item.mpn&&t.vendor===item.vendor&&
   t.pack===item.pack&&t.nominal===item.nominal),
   'MISSING_INPUT · 同号的供应商、料号、封装或规格不一致，或位置过多。请分组复核。')
 check(!board||/^LCSC$|^立创商城$|^嘉立创$/i.test(item.vendor),'MISSING_INPUT · 请先核对供应商，不能按不同渠道的数字归组。')
 check(d.skip.every(ref=>samePart.some(t=>t.ref===ref)),scope)
 let quote
 try{quote=priceRows(a)}catch{quote={rows:[],file:null,invalid:true}}
 const rows=samePart.map(t=>{
    const available=quote.rows.filter(q=>q.ref===t.ref&&joined(q,t))
    const off=!t.fitted||omitted(a.p,t.ref)||a.p.omitted?.includes(t.ref)||available.some(q=>q.dnp)
    const skip=d.skip.includes(t.ref)
    return {ref:t.ref,line:t.line,fitted:!off&&!skip,why:off?'本版不装':skip?'假设不装':'实装',
      object:a.p.g.parts.find(q=>q.ref===t.ref).id}
 })
 const relevant=quote.rows.filter(r=>samePart.some(t=>t.ref===r.ref&&joined(r,t)))
 return {item,bom,rows,relevant,quote}
}
function stockOf(s,d,net,at){
 const {relevant,quote,item}=s
 const {stock:kind}=d
 const channels=relevant.map(r=>({line:r.line,ref:r.ref,part:r.part,source:r.source,quotedAt:r.quotedAt,
   expiresAt:r.expiresAt,date:r.date,pool:r.pool,smtPool:r.smtPool,quote:r.quoteId,
   mall:r.stock!=null,assembly:r.assembly!=null}))
 const empty={kind,channels,available:null,gap:null,mallStock:null,assumed:false,order:null,extra:null}
 if(kind==='assume'){
   return {...empty,available:d.assumed,gap:Math.max(0,net-d.assumed),assumed:true,issue:'假设共用这笔可贴库存，未计损耗。'}
 }
 if(kind==='unknown')return {...empty,issue:'未指定可用来源'}
 const r=d.pool?relevant.find(x=>x.line===d.pool):relevant[0]
 if(!r)return {...empty,issue:quote.invalid?'报价原件或版本不符':'缺这笔料的同版报价'}
 const mall=kind==='mall'
 const poolKey=mall?'pool':'smtPool'
 const pool=r[poolKey]
 const peers=relevant.filter(t=>t[poolKey]===pool)
 const delivered=mall?'stock':'assembly'
 const fields=t=>[t.source,t.quotedAt,t.expiresAt,t.date,t[delivered],t.lossBps,t.multiple,t.moq,t.status]
 const base={...empty,selected:channels.find(t=>t.line===r.line)}
 const deny=issue=>({...base,issue})
 if(!d.pool&&new Set(relevant.map(t=>t[poolKey])).size>1)return deny('有多笔库存，请指定当前一笔')
 if(!pool||!r.source||!r.quotedAt||!(r.expiresAt||r.date))return deny('库存池、来源、采集或到期时间待确认')
 if(!peers.every(t=>same(fields(t),fields(r)))||quote.rows.some(t=>t[poolKey]===pool&&!joined(t,item)))
   return deny('共用库存记录不一致，未合并抵扣')
 if(r.pack&&item.pack&&(/^C\d/.test(item.ref)?packageCode(r.pack)!==packageCode(item.pack):r.pack!==item.pack)||r.nominal&&item.nominal&&r.nominal!==item.nominal||r.qty!==1)
   return deny('报价行规格或单点用量与 BOM 不符')
 const time=quoteTime(r,undefined,at)
 if(!time.known)return deny(time.issue)
 const {order,extra}=computeOrder(r,net,undefined,at)
 if(mall)return {...base,mallStock:r.stock,extra,order,issue:'商城库存不能抵扣贴片缺口'}
 if(r.assembly==null)return deny('没有该贴片库存池的可用量')
 return {...base,available:r.assembly,gap:Math.max(0,net-r.assembly),order,extra,lossGap:Math.max(0,net+extra-r.assembly),issue:''}
}
const packageCode=s=>String(s||'').trim().toUpperCase().replace(/^C(?=\d{4}$)/,'')
function compareCandidate(a,s,d){
 if(!d.candidate)return null
 const {p,db}=a
 const candidate=d.candidate
 check(![s.item.code,s.item.mpn].some(x=>x?.toUpperCase()===candidate.toUpperCase()),'请提供与设计料号不同的候选。')
 const rows=s.rows.filter(r=>r.fitted).map(r=>{
    const comp=p.g.parts.find(x=>x.id===r.object)
    let nets=[]
    try{nets=[...new Set(ports(a,comp).map(n=>n.net))]}catch{/* Unproven nets remain unknown. */}
    const q=s.quote.rows.find(x=>x.ref===r.ref&&x.part===candidate)
    const e=q&&electrical({...p,parts:p.parts.map(t=>t.ref===q.ref&&t.part===q.part?
      {...t,pack:packageCode(t.pack)}:t)},r.ref)
    const proof=e?.items.find(x=>x.part===candidate)
    const pack=q?.pack||d.pack
    const missing=[],reject=[],warnings=[]
    if(!nets.length)missing.push('同版电路')
    if(!pack||!s.item.pack)missing.push('封装')
    else if((/^C\d/.test(r.ref)?packageCode(pack)!==packageCode(s.item.pack):pack!==s.item.pack))reject.push('封装不符')
    if(d.pack&&q?.pack&&packageCode(d.pack)!==packageCode(q.pack))reject.push('输入封装与候选报价不同')
    const cap=/^C\d/.test(r.ref)
    if(!q)missing.push('该位置候选的报价原行')
    if(!cap)missing.push('该类元件的功能、额定参数和引脚兼容依据')
    let doc=null,point=null,typical=null
    if(cap){
      if(!e?.condition)missing.push('工作电压、峰值和容量要求')
      if(proof?.doc)try{
        verifiedBytes(db,proof.doc.hash)
        const {part,hash,sourceHash,revision,locator,rated,tolerance}=proof.doc
        doc={part,hash,sourceHash,revision,locator,rated,tolerance}
        point=proof.point
        typical=proof.typical
        missing.push(...proof.missing,'设计容差上限和全工况实测')
        reject.push(...proof.reject)
        warnings.push(...proof.warnings)
      }catch{missing.push('手册原件')}
      if(!doc)missing.push('手册耐压、容差和直流偏压曲线')
    }
    return {ref:r.ref,nets,missing,reject,warnings,doc,point,typical,quoteLine:q?.line,
       state:reject.length?'不满足':missing.length?'缺证':'待复核',allowed:false}
 })
 return {candidate,pack:d.pack,rows,allowed:false,note:'网络名仅作线索。未验证峰值或实物，不会替换器件。'}
}

export function lotStamp(p){
 return jsonHash([threadStamp(p),p.observation?.receipt,p.parts,p.electrical,p.capConditions,p.pcb,p.sch,p.index?.mapping])
}
function snapshots(s,d){
 const used=new Set()
 const sources=[]
 function add(file,t,kind){
   const k=kind+t.line
   if(used.has(k))return
   used.add(k)
   const row=excerpt(file,t,kind)
   // Do not even include other designators or a net quantity in the
   // local single-site message. The user can expand the scope explicitly.
   if(kind==='bom'&&d.scope==='site'){
     row.partial=true
     row.text=[t.ref,t.code,t.mpn,t.pack,t.nominal].join(' · ')
   }
   sources.push(row)
 }
 for(const t of s.bom.rows)if(s.rows.some(x=>x.ref===t.ref))add(s.bom.file,t,'bom')
 if(['assembly','mall'].includes(d.stock)){
   for(const q of s.relevant)if(!d.pool||q.line===d.pool)add(s.quote.file,q,'quote')
 }
 if(d.candidate)for(const q of s.quote.rows)if(q.part===d.candidate&&s.rows.some(t=>t.ref===q.ref))add(s.quote.file,q,'candidate')
 check(Buffer.byteLength(JSON.stringify(sources))<=180000,'INVALID_INPUT · 关联原行过多，请在原表中核对。')
 return sources
}
function difference(old,n){
 const oldRefs=old.rows.filter(t=>t.fitted).map(t=>t.ref),newRefs=n.rows.filter(t=>t.fitted).map(t=>t.ref)
 const changes=[]
 for(const [key,name] of [['code','料号'],['mpn','制造商型号'],['variant','装配版'],['revision','版次'],
   ['target','构建目标'],['boards','板数'],['net','净用量'],['scope','范围'],['bom','物料表'],['price','报价文件'],
   ['stock','库存来源、时间或数量'],['candidate','候选和电路依据'],['basis','工程依据']]){
   if(!same(old[key],n[key]))changes.push(name)
 }
 const added=newRefs.filter(t=>!oldRefs.includes(t)),removed=oldRefs.filter(t=>!newRefs.includes(t))
 if(added.length||removed.length)changes.push('装配位置')
 return {changes,added,removed,previous:old.net,previousBoards:old.boards,
    review:changes.length?['备料清单',...changes.some(x=>['装配位置','装配版','物料表','料号','版次'].includes(x))?['装配图','贴装坐标']:[]]:[]}
}
export function computeLot(a,input,previous=null,at=Date.now()){
 const d=inputs(input)
 const s=sites(a,d),p=a.p
 const perBoard=s.rows.filter(t=>t.fitted).length
 const net=d.boards*perBoard
 const stock=stockOf(s,d,net,at)
 const candidate=compareCandidate(a,s,d)
 const result={ref:a.ref.ref,code:s.item.code||null,mpn:s.item.mpn,pack:s.item.pack,nominal:s.item.nominal,
   target:p.fw?.target||null,revision:p.rev,variant:p.variant,scope:d.scope,options:d,
   boards:d.boards,perBoard,net,stock,rows:s.rows,candidate,basis:lotStamp(p),
   bom:s.bom.file.hash,price:s.quote.file?.hash||null,sources:snapshots(s,d),
   production:false,ordered:false,approved:false}
 if(previous)result.diff=difference(previous,result)
 return result
}
function priorTurn(db,p,t,id){
 const row=check(db.data.threads.turn(id,t),scope)
 const turn=JSON.parse(row.body)
 check(turn.projectId===p.id&&turn.board===p.board&&turn.reply?.lotReview&&turn.refs?.[0]?.type==='anchor',scope)
 return turn
}
export function compareLot(db,p,t,d){
 inThread(db,p,t)
 let old=null,ref=d.citation
 if(d.origin){
   const prior=priorTurn(db,p,t,d.origin)
   old=prior.reply.lotReview
   const prev=prior.refs[0]
   check(prev.docId==='pcb:'+p.g.doc,stale)
   if(!ref)ref=capture(db,p,t,{project:p.id,board:p.board,doc:p.g.doc,source:d.source,stamp:threadStamp(p),
      ref:prev.ref,object:prev.objectId})
   check(ref.ref===prev.ref&&ref.objectId===prev.objectId&&ref.board===prev.board,stale)
 }
 const a=anchorSource(db,p,t,ref)
 const value=computeLot(a,d.input,old)
 const proof=jsonHash([p.id,t,d.origin||null,ref.proof,value])
 if(d.op==='keepLot')check(d.proof===proof&&d.confirm===true,stale)
 return {citation:ref,value,proof}
}
export function lotStatus(db,p,turns){
 if(!turns.some(t=>t.reply?.lotReview))return
 const current=lotStamp(p)
 const available=new Map()
 for(const t of turns){
   const lot=t.reply?.lotReview
   if(!lot)continue
   const hashes=[t.source&&t.refs[0].archiveHash,t.refs[0].fileHash,...lot.sources.map(t=>t.receipt||t.hash),
      ...lot.candidate?.rows.map(t=>t.doc?.hash)||[]].filter(Boolean)
   for(const h of hashes)if(!available.has(h))try{verifiedBytes(db,h);available.set(h,true)}catch{available.set(h,false)}
   t.lotStale=lot.basis!==current||!hashes.every(k=>available.get(k))||!!db.option('desktop-drift:'+p.id,null)
 }
}
export function lotRecord(db,p,seq,d){
 inThread(db,p,d.thread)
 check(seq===p.seq&&p.id===d.project&&d.stamp===threadStamp(p)&&d.board===p.board&&d.doc===p.g.doc&&
   d.revision===p.rev&&d.variant===p.variant&&Number.isInteger(d.index)&&d.index>=0,stale)
 const turn=priorTurn(db,p,d.thread,d.turn)
 const v=turn.reply.lotReview,source=v.sources[d.index],ref=turn.refs[0]
 check(source&&turn.lotProof===d.expected&&turn.lotProof===jsonHash([p.id,d.thread,turn.lotOrigin,ref.proof,v]),stale)
 lotStatus(db,p,[turn])
 return {kind:'lot',project:p.id,thread:ref.thread,stamp:threadStamp(p),title:v.ref+' · '+(v.code||v.mpn),
    record:source,revision:v.revision,variant:v.variant,archive:!!turn.lotStale}
}
export const lotModes=['usageSite','usageBoard','stockBoard']
export function lotProjection(a,mode){
 check(lotModes.includes(mode),scope)
 const site=mode==='usageSite',stock=mode==='stockBoard'
 const input={boards:1,scope:site?'site':'board',skip:[],stock:stock?'assembly':'unknown'}
 const x=computeLot(a,input)
 check(safe(x.ref)&&(!x.code||safe(x.code))&&x.rows.every(t=>safe(t.ref)),scope)
 const fact={component:x.ref,code:x.code,scope:x.scope,perBoard:x.perBoard,
    usage:x.rows.map(({ref,line,fitted})=>({ref,line,fitted}))}
 if(stock){
    const v=x.stock,selected=v.selected
    fact.inventory={available:v.available,unknown:v.available==null}
    if(!fact.inventory.unknown){
      const {line,quotedAt,expiresAt,date}=selected
      Object.assign(fact.inventory,{line,quotedAt,expiresAt,date,channel:'assembly'})
    }
 }
 check(JSON.stringify(fact).length<=7900,scope)
 return fact
}
export function lotTool(fact,args){
 if(!exact(args,['handle','boardCount'])||!count(args.boardCount))return null
 const demand=fact.perBoard*args.boardCount
 const n=fact.inventory?.available
 return {...fact,netPieces:demand,boards:args.boardCount,
     ...fact.inventory?{assemblyGap:n==null?null:Math.max(0,demand-n)}:{},lossIncluded:false,ordered:false}
}
