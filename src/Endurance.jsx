import React from'react'
import{Sect,Table,Notice,Tag,short}from'./shared'
const n=(v,unit='',sign=false)=>v==null?'待补':(sign&&v>0?'+':'')+(Math.abs(v)>0&&Math.abs(v)<0.001?v.toExponential(2):Number(v.toFixed(3)))+unit
export function Endurance({value,preview=false}){
 if(!value?.target.candidates.length)return null
 const {target,options,sources}=value
 return <Sect title="续航要求与估算" action={<Tag tone={value.stale?'warn':'blue'}>{preview?'预览':'已存输入'} · 未实测</Tag>}>
   {target.candidates.map(t=><p key={t.index}><b>{t.kind} · 原文 L{t.line}</b>　{t.source}{t.edited&&<> → <strong>{t.text}</strong></>}</p>)}
   {target.issue&&<Notice tone="warn">{target.issue}。请在“要求与接口”修正条件。</Notice>}
   {!options.length?<Notice>尚无 A / B 负载表。请补充工作电流、休眠电流、占空比和同一电源轨的可用容量。</Notice>:<>
      <Table heads={['方案','预计时长','相差时长','可用容量差','结论']}>{options.map((o,i)=><tr key={i}>
          <td>{i?'B':'A'} · {o.name}</td><td>{n(o.estimate.runtime,' h')}</td><td>{n(o.estimate.hourDelta,' h',true)}</td>
          <td>{n(o.estimate.capacityDelta,' mAh',true)}</td><td>{o.label}</td>
      </tr>)}</Table>
      {options.map((o,i)=><details key={i} open={!!o.blocks.length}>
        <summary>{i?'B':'A'} · {n(o.capacity,' mAh')} ÷ {n(o.estimate.current,' mA')}　{n(target.hours,' h')} 需 {n(o.estimate.need,' mAh')}</summary>
        {!!o.blocks.length&&<Notice tone="warn">{o.blocks.join('。')}</Notice>}
        {o.loads.map((t,k)=><p key={k}>{t.name} · {t.row?'CSV 记录 '+t.row+' · ':''}{t.mode}　{t.expression&&<code>{t.expression} = {n(t.value,' mA')}</code>}</p>)}
        {!!o.revised.length&&<small>方案条件含人工输入或修改。请核对容量、目标和电源条件。</small>}
      </details>)}
   </>}
   <p className="muted">{value.scope} 正差表示余量，负差表示缺口。{sources.budget?'预算 '+sources.name+' · '+short(sources.budget)+'。':'未绑定原预算表。'}需求 {short(sources.requirement)}</p>
 </Sect>
}
