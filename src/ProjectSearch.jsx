import {pinAddress,pinMatches,pinPointer,quotePointer} from '../core/object-key.mjs'
import React,{useState} from 'react'
import {useApp,short} from './shared'
import {useDesk} from './Studio'

// Explicit search terms only. Neither a draft nor an Agent message is parsed
// here. Reuse source pointers and let the service recheck the current origin.
export function lookupActions(p,group,keyword){
  const q=keyword.normalize('NFKC').toUpperCase().replace(/\s+/g,'')
  const output=[]
  const add=(key,label,hint,action)=>output.push({key,label,hint,action})
  const turns=[...group.turns].reverse().filter(t=>t.basis===group.stamp&&!t.estimateWarning)
  const stocks=q.match(/^([A-Z][A-Z0-9_-]*\d[A-Z]?)(库存|报价|缺口|试算|用量)$/)||q.match(/^(?:查|查询|库存|报价|缺口|试算|用量)([A-Z][A-Z0-9_-]*\d[A-Z]?)$/)
  const trial=q.includes('试算')
  if(stocks||q==='试算'){
    const ref=stocks?.[1],file=p.files.parts?.hash
    const offers=[]
    const parts=p.parts.filter(r=>r.ref?.toUpperCase()===ref)
    if(file&&parts.length===1){
      const part=parts[0]
      const prior=turns.find(t=>t.reply?.calculation?.ref===part.ref&&t.reply.calculation.file===file)
      const pointer=quotePointer(p,part)
      if(prior)pointer.lotFrom=prior.id
      add('source-price',part.ref+(trial?' · 换批量试算':' · 库存与报价'),p.files.parts.name+' · 报价第 '+part.line+' 行',{pointer})
    }
    for(const turn of turns){
      for(const g of turn.reply?.purchase?.rows||[]){
        if(!file||g.file!==file||ref&&g.ref.toUpperCase()!==ref||trial&&g.group)continue
        for(const row of g.rows){
          const key=g.ref+'/'+row.line
          if(offers.some(i=>i.key===key))continue
          offers.push({key,g,row,turn:turn.id})
        }
      }
    }
    for(const {key,g,row,turn}of offers.slice(0,25)){
      const pointer={kind:'price',turn,key:g.ref,hash:file,lot:g.lot,part:row.part,record:row.line}
      add('price-'+key,g.ref+(trial?' · 换批量试算':' · 库存与报价'),g.lot+' 块 · 报价记录 '+row.line,{pointer})
    }
    if(!offers.length&&!(file&&parts.length===1)){
      const part=p.parts.find(r=>r.ref?.toUpperCase()===ref)
      if(!trial&&file&&part)add('source-price',part.ref+' · 库存原行',p.files.parts.name,{pointer:{kind:'original',key:'parts',partRef:part.ref,hash:file}})
      else add('need-price',trial?'换批量试算':ref+' · 核对报价',file?'先确认用量和批量':'补报价表',{panel:file?'needsEstimate':'missingQuote'})
    }
  }
  const pins=pinAddress(keyword)
  if(pins){
    const number=pins.pin
    const parts=pinMatches(p,pins)
    const seen=new Set()
    if(p.files.geometry&&p.files.fw)for(const t of parts){
      const key=t.ref+'.'+number
      if(seen.has(key))continue
      seen.add(key)
      const pointer=pinPointer(p,t)
      add('pin-'+key,t.ref+' · 第 '+number+' 脚',t.name+' · 核对板端和固件',{pointer,target:{ref:t.ref,pin:number}})
    }
    if(!seen.size)add('need-pins','第 '+number+' 脚 · 核对映射',!p.files.geometry?'补图纸':'检查网络和固件',{panel:p.files.geometry?'needsPin':'missingBoard'})
  }
  if(['导出BOM','下载BOM','BOM导出','装配BOM'].includes(q))add('bom-export','导出 BOM',p.files.bom?.name||'先确认装配资料',{panel:'bomExport'})
  return output
}
export function SearchOptions({kind,close}){
  const {p,api,open,go,download,desk}=useApp()
  const {choose,saveForSwitch}=useDesk()
  const [busy,lock]=useState(false),[error,warn]=useState('')
  const f=p.files.bom
  async function start(){
    if(busy)return
    lock(true)
    try{
      if(!await saveForSwitch())throw Error('请先处理当前草稿的保存问题。')
      const result=await api('openTeaching',p.id,p.seq,{confirm:true})
      desk.current.firstThread=result.thread
      close()
      await choose(result.project,result.thread)
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  return <div className="dConfig">
    {kind==='teaching'&&<>
      <p>打开便携记录仪教学板，试查一笔 C8 库存。已有教学板会自动接续，当前工程和草稿保留在本机。</p>
      <button type="button" className="dPrimary" disabled={busy} onClick={start}>打开教学板</button>
      {error&&<div role="alert">{error}</div>}
    </>}
    {kind==='bomExport'&&<>
      <p>{f?'已保存的装配 BOM · '+f.name+' · '+short(f.hash):'当前项目没有已核对的装配 BOM。报价表只能说明用量和库存。'}</p>
      {f?<button className="dOutline" onClick={()=>download('object',f.hash,f.name)}>下载 BOM 原件</button>:
        <button className="dOutline" onClick={()=>{close();open('import',{kind:'bom'})}}>导入装配 BOM</button>}
      <button className="dLink" onClick={()=>{close();go('release')}}>查看生产交付条件</button>
    </>}
    {kind==='needsEstimate'&&<>
      <p>这段对话还没有匹配的核算。请先用位号和板数查一次用量，或到物料工具确认报价。</p>
      <button className="dOutline" onClick={()=>{close();go('parts')}}>查看物料与采购</button>
      <button className="dLink" onClick={()=>{close();open('import',{kind:'parts'})}}>补报价表</button>
    </>}
    {kind==='needsPin'&&<>
      <p>没有同时匹配的引脚、网络与固件。先核对板卡和构建目标。</p>
      <button className="dOutline" onClick={()=>{close();go('signals')}}>查看原理图与固件</button>
      <button className="dLink" onClick={()=>{close();open('import',{kind:'fw'})}}>补充固件</button>
    </>}
  </div>
}
