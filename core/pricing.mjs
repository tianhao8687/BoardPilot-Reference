// CNY is stored as integer millionths (ten thousandths of one fen).
// Convert to whole fen exactly once for each supplier's order line.
const requireValue=(value,msg)=>{if(!value)throw Error(msg)}
const amount=(s,places,label)=>{
 const v=String(s)
 requireValue(/^\d{1,12}(?:\.\d{1,6})?$/.test(v),label+'须为非负十进制数，最多保留六位元价或四位分价')
 const [head,tail='']=v.split('.')
 requireValue(tail.length<=places,label+'精度不支持，不能截断')
 const n=Number(head+tail.padEnd(places,'0'))
 requireValue(Number.isSafeInteger(n)&&n<=100000000000,label+'超出 10 万元上限')
 return n
}
export const readPrice=(fen,cny)=>{
 requireValue(!(fen&&cny),'同一行请只填一种报价单位，元或分')
 const micros=fen?amount(fen,4,'单价分'):cny?amount(cny,6,'单价元'):null
 return {fen:micros==null?null:micros/10000,micros}
}
function cny(micros){
 if(micros==null)return null
 const value=BigInt(micros)
 return String(value/1000000n)+'.'+(value%1000000n).toString().padStart(6,'0').replace(/^(\d{2}\d*?)0+$/,'$1')
}
export function economics(row){
 const currency=(row.currency||row['币种']||'CNY').toUpperCase()
 requireValue(['CNY','人民币','RMB'].includes(currency),'只支持人民币，其他币种请先另存并注明换算依据')
 const rounding=row.rounding||'half_up'
 requireValue(['half_up','half_even','ceil','floor'].includes(rounding),'未支持该渠道的结算方式，请先确认每行取整规则')
 const at=(row.quoted_at||'').trim()
 const until=(row.expires_at||'').trim()
 for(const v of [at,until])if(v){
   requireValue(/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v)&&
     Number.isFinite(Date.parse(v))&&new Date(v.slice(0,10)+'T00:00:00Z').toISOString().startsWith(v.slice(0,10)),
     '报价时刻或到期时刻应写明真实日期、时分秒和时区')
 }
 requireValue(!at||!until||Date.parse(at)<Date.parse(until),'报价时间必须早于到期时间')
 const pool=String(row.pool||'').trim(),smtPool=String(row.assembly_pool||'').trim()
 for(const s of [pool,smtPool,row.quote_id||'',row.source||''])requireValue(s.length<=180&&!/[\u0000-\u001f]/.test(s),'报价来源或库存池标识无效')
 return {rounding,currency:'CNY',pool,smtPool,quotedAt:at,expiresAt:until,quoteId:row.quote_id||''}
}
export const chinaDay=(at=Date.now())=>new Date(at+8*3600000).toISOString().slice(0,10)
export function quoteTime(p,day=chinaDay(),at=Date.now()){
 const expired=!!p.date&&p.date<day||!!p.expiresAt&&Date.parse(p.expiresAt)<=at
 const future=!!p.quotedAt&&Date.parse(p.quotedAt)>at
 const status=String(p.status||'catalog').toLowerCase()
 const denied=['denied','refused','forbidden','unauthorized','无权查询','拒绝'].includes(status)
 const eol=['eol','停产'].includes(status)
 const known=!denied&&!eol&&!future&&!expired&&['catalog','approved','authorized','quoted','valid','ok','获准','有效','正常','快照'].includes(status)
 const issue=denied?'无权查询':eol?'停产':expired?'报价过期':future?'报价时间尚未到达':known?'':'报价状态未知'
 return {expired,future,known,issue}
}
export function nextQuoteChange(rows,at=Date.now()){
 let next=null
 for(const r of rows){
   for(const ms of [r.date?Date.parse(r.date+'T00:00:00+08:00')+86400000:null,r.quotedAt?Date.parse(r.quotedAt):null,r.expiresAt?Date.parse(r.expiresAt):null]){
     if(ms>at&&(next===null||ms<next))next=ms
   }
 }
 return next
}
const asInt=n=>{const v=Number(n);requireValue(Number.isSafeInteger(v),'采购数量或金额过大，请拆批');return v}
const ceilDiv=(n,d)=>(n+d-1n)/d
function settle(value,mode){
 const whole=value/10000n,remainder=value%10000n
 const more=mode==='floor'?false:mode==='ceil'?remainder>0n:remainder===5000n&&mode==='half_even'?whole%2n!==0n:remainder>=5000n
 const rounded=whole+BigInt(more)
 return rounded>BigInt(Number.MAX_SAFE_INTEGER)?null:Number(rounded)
}
export function computeOrder(p,demand,today=chinaDay(),at=Date.now()){
 const {expired,known,issue}=quoteTime(p,today,at)
 const {moq=1,multiple=1,lossBps=0,assembly=null,breaks=[],rounding='half_up'}=p
 const extra=asInt(ceilDiv(BigInt(demand)*BigInt(lossBps),10000n))
 const order=demand===0?0:asInt(ceilDiv(BigInt(Math.max(demand+extra,moq)),BigInt(multiple))*BigInt(multiple))
 const tier=breaks.filter(v=>v.threshold<=order).at(-1)
 const chosen=tier||p
 const micros=known?(chosen.micros??(chosen.fen==null?null:Math.round(chosen.fen*10000))):null
 const priced=micros!=null&&micros>0
 const stock=known?p.stock??null:null
 const expected=order===0?0n:priced?BigInt(order)*BigInt(micros):null
 const cost=expected==null?null:settle(expected,rounding)
 const short=(d,s)=>!d?0:s==null?null:Math.max(0,d-s)
 const gap=short(order,stock),netGap=short(demand,stock)
 const assemblyGap=short(demand+extra,known?assembly:null)
 const availability=!demand?'不装':issue||(gap==null?'库存未知':gap?'缺 '+gap+' 颗':'账面足量')
 return {...p,order,extra,tier:tier?.threshold??1,assembly:known?assembly:null,assemblyGap,
   fen:priced?micros/10000:null,micros:priced?micros:null,stock,demand,expired,availability,cost,gap,netGap,
   unitCNY:priced?cny(micros):null,exactCNY:cny(expected),rounding,issue:issue||(!priced&&order?'单价待确认':cost==null?'金额超出上限，请拆批':''),
   ...(known?{}:{breaks:[]})}
}
export const assemblyOf=p=>p.assembly!==undefined?p.assembly:['K1','H1'].includes(p.kit)?{boards:1,source:'练习板装配定义'}:null
export const omitted=(p,ref)=>p.ref===ref?!!p.dnp:(p.omitted||[]).includes(ref)
const terms=t=>JSON.stringify([t.part,t.stock,t.moq,t.multiple,t.lossBps,t.fen,t.rounding||'half_up',(t.breaks||[]).map(v=>[v.threshold,v.fen]),
 t.status,t.date,t.quotedAt,t.expiresAt,t.source,t.quoteId,t.pack,t.nominal,t.assembly,t.smtPool])
const blocked=reason=>({state:'blocked',why:reason,lines:[],cost:null,production:false,ordered:false})
function allocate(rows,key,stock){
 let left=stock
 for(const r of rows){
   const got=!r.demand?0:stock==null?null:Math.min(left,r.demand)
   r[key]=got
   r[key+'Gap']=got==null?null:r.demand-got
   if(got)left-=got
 }
 return left
}
// Each bill of materials is evaluated independently. The first offer per ref is the design part.
// Alternatives, even when bookmarked, are never a source of stock for this order.
export function ledger(p,options={}){
 const {refs=null,at=Date.now(),quantity=p.lot,unit='套'}=options
 const factor=unit==='板'?1:unit==='整拼'?assemblyOf(p)?.panel:assemblyOf(p)?.boards
 const day=chinaDay(at)
 if(!Number.isSafeInteger(factor)||factor<1)return blocked('请确认每套或每拼的装配板数。')
 const boards=quantity*factor
 if(!Number.isSafeInteger(boards)||boards<1||boards>1e6)return blocked('换算后最多 100 万块板，请核对批量或拆批。')
 const keep=refs?new Set(refs):null
 const used=new Set(),groups=new Map()
 for(const r of p.parts){
   if(used.has(r.ref)||keep&&!keep.has(r.ref))continue
   used.add(r.ref)
   const part=r.part.toUpperCase(),key=JSON.stringify([part,r.pool||''])
   const dnp=r.dnp||omitted(p,r.ref)
   if(!groups.has(key))groups.set(key,{part:r.part,pool:r.pool||'',sources:[],rows:[]})
   const group=groups.get(key)
   group.sources.push(r)
   group.rows.push({ref:r.ref,line:r.line,dnp,perBoard:r.qty,demand:dnp?0:boards*r.qty})
 }
 if(!used.size||keep&&used.size!==keep.size)return blocked('位号与本版报价不匹配。')
 const lines=[],smt=new Map(),unresolved=new Set()
 for(const {part,pool,sources,rows}of groups.values()){
   const active=sources.filter((_,i)=>!rows[i].dnp)
   const first=active[0]||sources[0], demand=rows.reduce((n,r)=>n+r.demand,0)
   const origin={part,pool,rows,demand,source:first.source,date:first.date,quoteId:first.quoteId,quotedAt:first.quotedAt,expiresAt:first.expiresAt,
     smtPool:first.smtPool||'',supplierRows:sources.map(s=>s.line)}
   const claimKey=JSON.stringify([part.toUpperCase(),first.smtPool||''])
   if(active.some(v=>terms(first)!==terms(v))){
     for(const t of active)unresolved.add(JSON.stringify([t.part.toUpperCase(),t.smtPool||'']))
     lines.push({...origin,issue:'同料同池的库存、规格或报价条件不一致，请核对原单。',order:null,cost:null,stock:null,assembly:null,gap:null,assemblyGap:null,invalid:true})
     continue
   }
   let q
   try{q=computeOrder(first,demand,day,at)}catch(e){unresolved.add(claimKey);lines.push({...origin,issue:e.message,order:null,cost:null,invalid:true});continue}
   const {extra,order,cost,stock,assembly,assemblyGap,gap,netGap,availability,issue,moq,multiple,lossBps,unitCNY,exactCNY,rounding,tier}=q
   const line={...origin,extra,order,cost,stock,assembly,assemblyGap,gap,netGap,availability,issue,moq,multiple,lossBps,unitCNY,exactCNY,rounding,tier,
     unassigned:allocate(rows,'supply',stock),lossNeed:demand+extra,dated:!!(first.expiresAt||first.date)}
   lines.push(line)
   if(order){
     const key=JSON.stringify([part.toUpperCase(),first.smtPool||''])
     if(!smt.has(key))smt.set(key,[])
     smt.get(key).push(line)
   }else{allocate(rows,'smt',0)}
 }
 for(const [key,rows] of smt){
   const shared=rows.length>1
   const conflict=unresolved.has(key)||rows.some(t=>t.assembly!==rows[0].assembly)
   let remaining=conflict?null:rows[0].assembly
   for(const t of rows){
     t.sharedSMT=shared
     t.assemblyAvailable=remaining
     if(conflict)t.smtIssue='同一供贴池的原始库存不一致或无法核定'
     t.assemblyGap=remaining==null?null:Math.max(0,t.lossNeed-remaining)
     const left=allocate(t.rows,'smt',remaining)
     t.assemblyRemaining=remaining=left==null?null:Math.max(0,left-t.extra)
   }
 }
 const sum=lines.some(t=>t.cost==null)?null:lines.reduce((n,t)=>n+BigInt(t.cost),0n)
 const cost=sum==null||sum>BigInt(Number.MAX_SAFE_INTEGER)?null:Number(sum)
 const uncertain=lines.some(t=>t.demand>0&&(!t.dated||t.issue||t.gap==null||t.assemblyGap==null||!t.source))
 return {project:p.id,revision:p.rev,board:p.board,variant:p.variant,query:{quantity,unit,factor,boards},day,
   snapshot:p.files?.parts?.hash||null,state:cost==null||uncertain?'incomplete':'estimated',lines,cost,
   why:sum!=null&&cost==null?'金额超出上限，拆批后确认。':null,production:false,ordered:false,
   shortage:lines.filter(t=>t.gap>0||t.assemblyGap>0).length,
   method:'同料同供应池合并。按报价行顺序分配实装数量，再计本池损耗、起订和整包。供贴按池另计。单价按百万分之一元计算，逐采购行结算至分。仅作快照估算。'}
}
