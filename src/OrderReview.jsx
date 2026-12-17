import React,{useState}from'react'
import{Sect,Tag,Button,Import,Evidence,Download,Notice,Table,Field,money,short,useApp}from'./shared'
import{assemblyOf}from'../core/pricing.mjs'
import './order.css'
const shown=n=>n??'未知'
const rounding={half_up:'四舍五入',half_even:'四舍六入五成双',floor:'向下取整',ceil:'向上取整'}
function Assembly(){
 const {p,run,busy}=useApp()
 const choice=assemblyOf(p)
 const [boards,B]=useState(choice?.boards||''),[panel,P]=useState(choice?.panel||'')
 return <details className="orderInputs" open={!choice}>
   <summary>{choice?'每套 '+choice.boards+' 块板'+(choice.panel?'　每拼 '+choice.panel+' 块板':'')+' · '+choice.source:'装配关系待确认'}</summary>
   <div className="actions bottom wrap">
      <Field label="每套板数" type="number" min={1} max={10000} value={boards} onChange={e=>B(e.target.value)}/>
      <Field label="每拼板数（选填）" type="number" min={1} max={10000} value={panel} onChange={e=>P(e.target.value)}/>
      <Button disabled={busy||!boards} onClick={()=>run('assembly',{boards,panel,confirm:true},'装配已确认，按本版批量重算')}>确认装配关系</Button>
      {choice&&<Button disabled={busy} onClick={()=>run('assembly',{unknown:true,confirm:true},'已清除装配关系')}>清除关系</Button>}
   </div>
 </details>
}
export function OrderReview({expired}){
 const {p,analysis,load}=useApp()
 const v=analysis.procurement
 const [offset,O]=useState(0),[filter,F]=useState('')
 const rows=v.lines.filter(t=>[t.part,t.pool,t.source,t.quoteId,...t.rows.map(x=>x.ref)].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
 const page=rows.slice(offset,offset+10)
 return <Sect title="整单合并核算" action={<Tag tone={v.state==='estimated'&&!expired?'blue':'warn'}>{expired?'报价状态已变化':v.state==='estimated'?'快照估算 · 未下单':'待确认 · 未下单'}</Tag>}>
  <div className="orderBody">
   <Assembly key={p.id+'-'+JSON.stringify(p.assembly)}/>
   {expired?<div className="actions"><Notice tone="warn">报价到期或生效时间已变，请先重核。</Notice><Button onClick={()=>load(p.id)}>重新读取</Button></div>:
   v.state==='blocked'?<Notice tone="warn">{v.why}</Notice>:<>
     <div className="orderTop">
       <div><b>{v.query.quantity} 套 × {v.query.factor} 板</b><small>共 {v.query.boards} 块板 · {p.variant}</small></div>
       <div><b>{v.lines.length} 组原料</b><small>{v.shortage} 组有已知缺口</small></div>
       <div><b>{v.cost==null?'总额待核':money(v.cost)}</b><small>各行结算合计 · 不含税运</small></div>
       <Download type="procurement" name="procurement.json">导出整单明细</Download>
     </div>
     <p className="muted">每个位号按首行原料核算。备选不计入采购。供货缺口按整包采购量，供贴缺口按实装加损耗。{v.why}</p>
     {v.lines.length>8&&<input aria-label="筛选整单" type="search" placeholder="位号、料号、报价单或库存池" value={filter} onChange={e=>{F(e.target.value);O(0)}}/>}
     {page.map((t,i)=><details className="orderGroup" key={JSON.stringify([t.part,t.pool])} open={!!t.invalid}>
        <summary><span><b>{t.part}</b> · {t.pool||'同料默认池'}<small>{t.rows.slice(0,5).map(a=>a.ref+(a.dnp?' 不装':'')).join('、')}{t.rows.length>5?' 等 '+t.rows.length+' 项':''}</small></span>
          <span>净需 {t.demand} · 采购 {shown(t.order)}<small>供货缺 {shown(t.gap)}　供贴缺 {shown(t.assemblyGap)}</small></span>
          <span>{money(t.cost)}<small className={t.issue||t.smtIssue||!t.dated?'orderWarn':''}>{t.issue||t.smtIssue||(!t.dated?'未给有效期':t.availability)}</small></span>
        </summary>
        {t.issue&&<Notice tone="warn">{t.issue}</Notice>}
        {t.smtIssue&&<Notice tone="warn">{t.smtIssue}</Notice>}
        <p>来源 {t.source||'未注明'}　报价单 {t.quoteId||'未注明'}　数据行 {t.supplierRows.join('、')}<br/>
          {t.quotedAt?'报价 '+t.quotedAt+'　':''}有效至 {t.expiresAt||t.date||'未注明'}　摘要 {short(v.snapshot)}</p>
        {!t.invalid&&<>
          <p>{t.demand} 颗 + {t.lossBps/100}% 损耗（向上取整 {t.extra} 颗），起订 {t.moq}，整包 {t.multiple}。<br/>
          {t.order} 颗 × {t.unitCNY??'未知'} 元（{t.tier} 颗起）= {t.exactCNY??'未知'} 元，按行{rounding[t.rounding]}至分。</p>
          <p>供货 {shown(t.stock)}，实装净缺 {shown(t.netGap)}，采购缺 {shown(t.gap)}。供贴池 {t.smtPool||'同料默认池'} 共 {shown(t.assembly)}，本行分配前可用 {shown(t.smtIssue?null:t.assemblyAvailable??t.assembly)}，含损耗缺 {shown(t.assemblyGap)}。</p>
        </>}
        <Table heads={['位号','原单行','每板','净需','供货分配','供贴分配','净缺']}>{t.rows.map(a=><tr key={a.ref}>
           <td>{a.ref}</td><td>{a.line}</td><td>{a.dnp?'不装':a.perBoard}</td><td>{a.demand}</td><td>{shown(a.supply)}</td><td>{shown(a.smt)}</td><td>{shown(a.supplyGap)}</td>
        </tr>)}</Table>
     </details>)}
     {!rows.length&&<p>未找到符合条件的料号或位号。</p>}
     {rows.length>10&&<div className="actions"><Button disabled={offset===0} onClick={()=>O(offset-10)}>前十组</Button><span>{offset+1}–{offset+page.length} / {rows.length}</span><Button disabled={offset+10>=rows.length} onClick={()=>O(offset+10)}>后十组</Button></div>}
     <OrderCheck c={v.comparison}/>
     <small>{v.method} 供贴池默认按料号共用，显式区分独立库存池后方可分开计算。</small>
   </>}
  </div>
 </Sect>
}

function OrderCheck({c}){
 const fields={quoteId:'报价单号',boards:'板数',refs:'位号',dnp:'不装',demand:'净需',extra:'损耗',order:'采购量',stock:'供货库存',assembly:'供贴库存',gap:'采购缺口',assemblyGap:'供贴缺口',micros:'单位价（百万分之一元）',cost:'结算金额（分）',missing:'缺对照行',extraRow:'多对照行'}
 return <div className="orderCheck">
   <div className="actions wrap"><Import kind="orderCheck">导入人工对照单</Import>
   {c&&<><Evidence kind="orderCheck"/><Tag tone={c.match?'blue':'warn'}>{c.match?'字段一致':'待核对'} · {c.compared} 行</Tag></>}</div>
   {c&&<>
      <p>{c.reason} 只核对原单字段，未验证供应商授权或实际成交。</p>
      {c.differences.length>0&&<Table heads={['单号行 / 料号','核对项','对照单','本次核算']}>{c.differences.slice(0,50).map((d,i)=><tr key={i}>
        <td>{d.line||'—'} · {d.part} {d.pool}</td><td>{fields[d.key]}</td><td>{shown(d.reference)}</td><td>{shown(d.actual)}</td></tr>)}</Table>}
      {c.differences.length>50&&<small>{c.differences.length} 个差异，已列前 50 个。整单文件保留全部记录。</small>}
   </>}
 </div>
}
