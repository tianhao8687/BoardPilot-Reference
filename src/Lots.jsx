import React,{useEffect,useRef,useState} from 'react'
import {useApp,stamp} from './shared'
import {nextQuoteChange,quoteTime} from '../core/pricing.mjs'
import {useDesk} from './Studio'
import './lots.css'

const number=n=>n.toLocaleString('zh-CN')
function digits(value){
 const s=value.trim().normalize('NFKC')
 return /^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(s)?Number(s.replaceAll(',','')):null
}
const labels={bom:'BOM',quote:'报价',candidate:'候选报价'}
const keyOf=s=>s.kind+'-'+s.line
function Summary({value:x}){
 const s=x.stock
 return <>
   <strong>{x.scope==='site'?'只算 '+x.ref:'整板同料'} · {x.boards} 块需要 {number(x.net)} 颗</strong>
   <div>{x.code||x.mpn||x.ref} · 每板 {x.perBoard} 颗 · {x.revision} / {x.variant}</div>
   <div>{x.rows.map(t=>t.ref+(t.fitted?'':'（'+t.why+'）')).join('、')}</div>
   {s.gap==null?<div className="bpLotRisk">贴片库存待核实 · {s.issue}</div>:
      <div className={s.gap?'bpLotRisk':''}>{s.assumed?'假设共用':'可贴库存共'} {number(s.available)} 颗，{s.gap?'净缺 '+number(s.gap)+' 颗':'净用量足够'}。未计损耗。</div>}
   {s.mallStock!=null&&<div>商城库存 {number(s.mallStock)} 颗，未作贴片库存。</div>}
   {s.selected&&<small>{s.selected.source||'未标注来源'} · {s.kind==='mall'?s.selected.pool:s.selected.smtPool} · {s.selected.quotedAt||'时间待补'} 至 {s.selected.expiresAt||s.selected.date||'待补'}</small>}
   {s.order!=null&&<small>按报价规则多计损耗 {number(s.extra)} 颗{s.lossGap!=null?'，计损耗缺 '+number(s.lossGap)+' 颗':''}。按起订和整包规则估算采购 {number(s.order)} 颗。未下单。</small>}
   {x.candidate&&<section className="bpCandidateFact" aria-label="替代复核">
     <b>{x.candidate.candidate} · 未批准替代</b>
     <small>{x.candidate.note}</small>
     {x.candidate.rows.map(r=><div key={r.ref}>
       <strong>{r.ref} · {r.nets.join(' / ')||'连接待补'} · {r.state}</strong>
       {r.doc&&<small>{r.doc.part} · {r.doc.rated} V · 容差 {r.doc.tolerance}% · {r.doc.locator} · {r.doc.revision}{r.typical!=null?' · 典型容量 '+r.typical+' μF':''}</small>}
       {!!r.reject.length&&<div className="bpLotRisk">{r.reject.join('、')}</div>}
       {!!r.missing.length&&<small>待核对　{r.missing.join('、')}</small>}
       {!!r.warnings.length&&<small>{r.warnings.join('、')}</small>}
     </div>)}
     {!x.candidate.rows.length&&<div>此范围没有实装位置。</div>}
   </section>}
   {x.diff&&<div className="bpLotDiff">
     <b>前次 {number(x.diff.previous)} 颗 → 本次 {number(x.net)} 颗</b>
     <div>{x.diff.changes.length?'有变化　'+x.diff.changes.join('、'):'没有发现条件变化'}</div>
     {!!x.diff.added.length&&<div>本次增加　{x.diff.added.join('、')}</div>}
     {!!x.diff.removed.length&&<div>不再计入　{x.diff.removed.join('、')}</div>}
     {!!x.diff.review.length&&<small>待更新或核实　{x.diff.review.join('、')}</small>}
   </div>}
 </>
}
function LotEditor({refItem:r,initial,turn,close,whole=false}){
 const {api,p,open}=useApp()
 const {group,manage}=useDesk()
 const prior=turn?.reply?.lotReview
 const [scope,range]=useState(prior?.scope||(whole?'board':'site'))
 const [batch,count]=useState(String(prior?.boards||initial||p.lot||''))
 const [skip,omit]=useState([])
 const [stock,set]=useState('unknown'),[assumed,stockOf]=useState(''),[pool,pick]=useState('')
 const [candidate,part]=useState(''),[pack,size]=useState('')
 const [preview,show]=useState(null),[pending,wait]=useState(false)
 const running=useRef(false)
 const input={boards:digits(batch),scope,skip,stock,...stock==='assume'?{assumed:digits(assumed)}:{},
   ...pool?{pool:Number(pool)}:{},...candidate.trim()?{candidate:candidate.trim(),...pack.trim()?{pack:pack.trim()}:{}}:{}}
 const body={thread:group.thread.id,source:group.source,input,...prior?{origin:turn.id}:{citation:r}}
 const key=JSON.stringify([p.id,p.seq,group.stamp,body])
 const view=preview?.key===key?preview:null
 const fields=preview?.value
 useEffect(()=>{
    let current=true
    const timer=setTimeout(()=>{
      api('thread',p.id,p.seq,{...body,op:'previewLot'}).then(data=>{
        if(current)show({...data,key})
      }).catch(e=>{if(current)show(old=>({key,error:e.message.replace(/^[A-Z_]+ · /,''),value:old?.value}))})
    },145)
    return ()=>{current=false;clearTimeout(timer)}
 },[key])
 async function keep(){
    if(!view?.proof||running.current)return
    running.current=true;wait(true)
    try{
      const result=await manage('keepLot',{...body,citation:view.citation,proof:view.proof,confirm:true})
      if(result?.addedTurn)close()
    }finally{running.current=false;wait(false)}
 }
 const assume=stock==='assume'
 const channels=fields?.stock?.channels||[]
 return <section className="bpLotForm" aria-label="备料试算">
   <div className="bpLotBar"><b>{r.ref} · 试算备料</b><button className="dLink" type="button" onClick={close}>收起试算</button></div>
   {prior&&<small>沿用上次板数和范围，按当前资料核对。请重新确认不装位置和库存。</small>}
   <div className="bpLotBar">
     <label>板数 <input aria-label="本批板数" inputMode="numeric" value={batch} onChange={e=>count(e.target.value)}/></label>
     <button className="dOutline" type="button" onClick={()=>{range(scope==='site'?'board':'site');omit([]);set('unknown');pick('');stockOf('')}}>
       {scope==='site'?'核对整板同料':'只算 '+r.ref}</button>
   </div>
   {fields?.scope===scope&&<div className="bpLotSwitch">{fields.rows.map(t=>
      <label key={t.ref}><input type="checkbox" disabled={t.why==='本版不装'} checked={t.why!=='本版不装'&&!skip.includes(t.ref)}
        onChange={e=>omit(e.target.checked?skip.filter(q=>q!==t.ref):[...skip,t.ref])}/>{t.ref} 实装</label>)}</div>}
   <label>库存依据 <select value={stock} onChange={e=>{set(e.target.value);pick('')}}>
     <option value="unknown">只算净用量</option><option value="assembly">同版贴片库存</option>
     <option value="mall">商城库存对照</option><option value="assume">假设共用可贴库存</option></select></label>
   {assume&&<label>共用 <input aria-label="假设可贴库存" inputMode="numeric" value={assumed} onChange={e=>stockOf(e.target.value)}/> 颗</label>}
   {['assembly','mall'].includes(stock)&&channels.length>1&&<label>取一笔 <select value={pool} onChange={e=>pick(e.target.value)}>
     <option value="">核对来源</option>{channels.map(x=><option key={x.line} value={x.line}>{x.ref} · {x.source||'缺来源'} · 第 {x.line} 行</option>)}</select></label>}
   <details><summary>能否一起换料</summary>
     <label>候选料号 <input maxLength={80} value={candidate} onChange={e=>part(e.target.value)}/></label>
     <label>候选封装 <input maxLength={80} value={pack} onChange={e=>size(e.target.value)}/></label>
     <small>输入完整候选料号。已有的报价、工况和电容手册会按位置核对。</small>
   </details>
   <div aria-live="polite" className="bpLotCalc">{!view?'正在核对…':view.error?<div role="alert">
     {view.error}
     {view.error.includes('BOM')&&<button type="button" className="dLink" onClick={()=>open('import',{kind:'bom'})}>补装配 BOM</button>}
   </div>:<Summary value={view.value}/>}</div>
   <button type="button" disabled={!view?.proof||pending} onClick={keep} className="dPrimary">在对话保留本次核算</button>
   <small>保留本次条件和原行，不改计划、不发给助手。</small>
 </section>
}
export function LotAction({item,turn,initial}){
 const [editing,change]=useState(false)
 const {group}=useDesk()
 if(!editing)return <button type="button" className="dLink" onClick={()=>change(true)}>
    {turn?(turn.lotStale?'按当前版本复算':'改条件复算'):'核对备料'}</button>
 return <LotEditor key={group.stamp} refItem={item} turn={turn} initial={initial} close={()=>change(false)}/>
}
export function LotFromPrice({turn,offer}){
 const {api,p,toast}=useApp()
 const {group}=useDesk()
 const [item,set]=useState(null)
 const [busy,wait]=useState(false)
 const ref=offer.ref,board=p.g
 if(!group.source||!board?.parts||!offer.lot||turn.reply.anchors?.length)return null
 const part=board.parts.find(x=>x.ref===ref)
 if(!part||turn.basis!==group.stamp||!p.observation?.receipt&&!p.files.bom)return null
 const request=async()=>{
   wait(true)
   try{
     const d={op:'snapshot',project:p.id,board:p.board,doc:board.doc,thread:group.thread.id,
        source:group.source,stamp:group.stamp,ref,object:part.id}
     set((await api('selectedObject',p.id,p.seq,d)).ref)
   }catch(e){toast(e.message,true)}
   finally{wait(false)}
 }
 return <div>
   <small>上面只算 {ref} 的采购报价。贴片库存需另核。</small>{' '}
   {item?<LotEditor refItem={item} initial={offer.lot} whole close={()=>set(null)}/>:
      <button type="button" disabled={busy} className="dLink" onClick={request}>核对整板同料</button>}
 </div>
}
function useExpired(row){
 const [,tick]=useState(0)
 const now=Date.now()
 const next=row?nextQuoteChange([row],now):null
 useEffect(()=>{
   if(!next)return
   const timer=setTimeout(()=>tick(t=>t+1),Math.min(Math.max(1,next-Date.now()+30),2147483000))
   return ()=>clearTimeout(timer)
 },[next,Math.floor(now/86400000)])
 return !!row&&quoteTime(row).expired
}
export function LotReview({turn}){
 const {inspection}=useDesk()
 const x=turn.reply.lotReview
 const expired=useExpired(x.stock.selected)
 function open(e,i){
   return inspection.inspect(e.currentTarget,[{kind:'lot',turn:turn.id,index:i,expected:turn.lotProof,key:x.ref}],0,'open',null,true)
 }
 return <section className="bpOutcome bpLotReview" aria-label={x.ref+' 备料核算'}>
    {(turn.lotStale||expired)&&<p className="bpLotRisk">原结果已过期，需按当前资料复算。以下为历史快照。</p>}
    <Summary value={x}/>
    <div className="bpAnchorLinks">{x.sources.map((s,i)=><button key={keyOf(s)} type="button" className="ixLink" onClick={e=>open(e,i)}>
      {labels[s.kind]}{s.kind==='bom'?' ':''}第 {s.line} 行</button>)}</div>
    <LotAction item={turn.refs[0]} turn={turn}/>
 </section>
}
export function LotOriginal({value}){
 const s=value.record
 return <section className="ixDetail ixFull bpLotOriginal" aria-label="备料原件">
    <b>{s.file} · 第 {s.line} 行</b>
    <small>{s.origin} · {value.revision} / {value.variant} · {stamp(s.at)}</small>
    {value.archive&&<p className="bpLotRisk">历史资料，当前条件有变化。</p>}
    {s.partial&&<p>仅显示所选位置字段。需要完整同料行时，请从试算中核对整板同料。</p>}
    <pre>{s.text}</pre>
    <details><summary>文件摘要</summary><code>{s.hash}</code></details>
 </section>
}
