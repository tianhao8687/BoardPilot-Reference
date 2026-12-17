import{check,clean,csv,int}from'../core/sources.mjs'
import{ledger,readPrice,nextQuoteChange}from'../core/pricing.mjs'
import{finger}from'./store.mjs'
const identity=(part,pool)=>JSON.stringify([part,pool])
const index=rows=>rows.map(t=>t.ref).sort().join('|')
const value=(s,label,allowBlank=false)=>s===''&&allowBlank?null:int(check(/^\d+$/.test(s)&&s,'订单中 '+label+' 需要非负整数'),label,0,Number.MAX_SAFE_INTEGER)
const names=(s,blank=false)=>{
 if(blank&&!s)return ''
 const parts=(s||'').split('|').map(x=>clean(x,'对照单的位号'))
 check(new Set(parts).size===parts.length,'对照单的位号重复')
 return parts.sort().join('|')
}
export function importComparison(p,text){
 check(p.files.parts?.hash,'先导入报价快照')
 const ids=new Set()
 const rows=csv(text).map((row,i)=>{
    check(row.quote_sha?.toLowerCase()===p.files.parts.hash,'第 '+(i+2)+' 行的报价摘要不符，请核对报价版本')
    const part=clean(row.part,'对照单料号'),pool=row.pool||'',id=identity(part,pool)
    check(!ids.has(id),'同一料号和供应池只能一行')
    ids.add(id)
    const refs=names(row.refs),dnp=names(row.dnp,true)
    check(!dnp||dnp.split('|').every(n=>refs.split('|').includes(n)),'不装位号不在本行')
    return {line:i+2,part,pool,quoteId:clean(row.quote_id,'报价单号',180),boards:value(row.boards,'板数'),refs,dnp,
      demand:value(row.demand,'净需'),extra:value(row.extra,'损耗'),order:value(row.order,'采购数量'),stock:value(row.stock,'供货库存',true),
      assembly:value(row.assembly,'供贴库存',true),gap:value(row.gap,'采购缺口',true),assemblyGap:value(row.assembly_gap,'供贴缺口',true),
      micros:readPrice('',row.unit_cny).micros,cost:value(row.cost_fen,'结算金额分',true)}
 })
 return {quote:p.files.parts.hash,variant:p.variant,rev:p.rev,board:p.board,rows}
}
export function orderReport(p){
 const at=Date.now(),report=ledger(p,{at})
 const q=p.orderCheck
 const base={...report,quoteName:p.files.parts?.name??null,imported:p.files.parts?.at??null,
    calculated:new Date(at).toISOString(),recheck:nextQuoteChange(p.parts,at),inputs:finger([p.id,p.rev,p.board,p.variant,p.lot,p.assembly,p.files.parts?.hash,p.omitted,p.ref,p.dnp]),approved:false}
 if(!q)return base
 const status={file:p.files.orderCheck?.hash,name:p.files.orderCheck?.name,manual:true,authorized:null,match:false,differences:[],compared:0}
 base.comparison=status
 if(report.state==='blocked'||q.quote!==p.files.parts?.hash||q.board!==p.board||q.variant!==p.variant||q.rev!==p.rev){
   status.reason='报价快照、工程版本或装配条件已变化。请重新绑定对照单。'
   return base
 }
 const entries=new Map(q.rows.map(t=>[identity(t.part,t.pool),t]))
 const diff=(t,key,reference,actual)=>status.differences.push({part:t.part,pool:t.pool,line:t.line,key,reference,actual})
 for(const line of report.lines){
   const key=identity(line.part,line.pool)
   const t=entries.get(key)
   if(!t){diff(line,'missing','缺对照行','有核算行');continue}
   entries.delete(key)
   const input={...line,boards:report.query.boards,refs:index(line.rows),dnp:index(line.rows.filter(t=>t.dnp)),micros:readPrice('',line.unitCNY).micros}
   for(const f of ['quoteId','boards','refs','dnp','demand','extra','order','stock','assembly','gap','assemblyGap','micros','cost'])
       if(t[f]!==input[f])diff(t,f,t[f],input[f]??null)
   status.compared++
 }
 for(const t of entries.values())diff(t,'extraRow','有对照行','缺核算行')
 status.match=!status.differences.length&&report.state==='estimated'
 if(report.state!=='estimated')status.reason='存在未知、过期或冲突的报价条件，不能确认整单一致。'
 return base
}
