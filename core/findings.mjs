import {chinaDay,nextQuoteChange,quoteTime} from './pricing.mjs'

// A completed calculation and an engineering issue have separate lifetimes.
// Keep only an address for each source. Re-open it through inspectReference.
export const conflict=r=>!r.reason&&(r.state==='conflict'||r.mismatch)
export const pinRows=t=>t.role==='signal'?t.result?.checks||t.result?.evidence||[]:[]
export const reviewing=t=>!t.restricted&&!t.attempts?.[0]?.restricted&&['verified','checking'].includes(t.state)&&
  (!t.attempts?.length||t.attempts[0].state==='returned')
export const livePhase=s=>['queued','paused','running','sending','stopping'].includes(s)

export function stockFindings(purchase,at=Date.now()){
  const facts=[],seen=new Set(),day=chinaDay(at)
  const offers=purchase?.rows||[]
  for(const offer of offers){
    if(offer.group&&seen.has(offer.group))continue
    seen.add(offer.group)
    const pooled=!!offer.group
    const group=pooled?purchase.combined?.[offer.group-1]:null
    const members=pooled?offers.filter(v=>v.group===offer.group):[offer]
    const active=members.filter(v=>v.rows[0]?.demand!==0)
    const lead=active[0]||offer,row=lead.rows[0]
    const scope={refs:members.map(v=>v.ref),pooled,lot:lead.lot}
    const missing=label=>facts.push({...scope,label,open:true})
    if(!row||pooled&&(!group||group.invalid||group.boards!==lead.lot||group.rows.length!==members.length||
      members.some(v=>v.lot!==lead.lot||!group.rows.some(r=>r.ref===v.ref&&r.line===v.rows[0]?.line)))){
      missing('合并条件待复核')
      continue
    }
    if(!active.length){facts.push({...scope,label:'无需装配',open:false});continue}
    const rows=active.map(v=>v.rows[0])
    if(rows.some(r=>!r)){missing('库存未知');continue}
    const unavailable=rows.map(r=>quoteTime(r,day,at)).find(q=>!q.known)
    if(unavailable){missing(unavailable.issue+'，待复核');continue}
    const basis=pooled?group:row
    const known=Number.isSafeInteger(basis.stock)&&Number.isSafeInteger(basis.order)&&
      Number.isSafeInteger(basis.gap)&&basis.gap===Math.max(0,basis.order-basis.stock)
    const open=!known||basis.gap>0
    facts.push({...scope,open,gap:known?basis.gap:null,label:!known?'库存未知':open?'缺 '+basis.gap+' 颗':'账面缺口 0 颗',
      validUntil:nextQuoteChange(rows,at),training:/练习|教学|示例/.test(row.source),
      offer:{ref:lead.ref,file:lead.file,lot:lead.lot},row:{part:row.part,line:row.line}})
  }
  return facts.sort((a,b)=>Number(b.open)-Number(a.open))
}
export function review(t,at=Date.now()){
  const j=t.attempts?.[0],restricted=t.restricted||j?.restricted
  const checked=reviewing(t)
  const waiting=(!j||j.state==='superseded')&&!t.inherited&&!checked&&['planned','blocked'].includes(t.state)
  const conflicts=checked?pinRows(t).filter(conflict).length:0
  const stock=[]
  if(t.role==='procurement'&&!restricted){
    if(t.state==='stale'){
      const expired=t.result?.rows?.some(o=>o.rows.some(r=>quoteTime(r,chinaDay(at),at).expired))
      stock.push({label:expired?'报价过期，待复核':'资料已变化，缺料待复核',open:true})
    }else if(checked&&t.provider==='local'){
      stock.push(...stockFindings(t.result,at))
      if(!stock.length)stock.push({label:'库存待复核',open:true})
    }else if(waiting&&t.parent)stock.push({label:t.parent.shortage?'新资料待核算，缺料尚未解除':'新资料待核算',open:true})
  }
  const open=!!(restricted||conflicts||stock.some(v=>v.open))
  return {checked,waiting,conflicts,stock,open}
}
export function progress(reviews){
  const checked=reviews.filter(v=>v.checked).length
  const waiting=reviews.filter(v=>v.waiting).length
  const rest=reviews.length-checked-waiting
  return ['已核对 '+checked+' 项',waiting&&'另有 '+waiting+' 项尚未执行',rest&&rest+' 项需跟进'].filter(Boolean).join('，')
}
