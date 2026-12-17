import React,{useState}from'react'
import{Sect,Tag,Button,Download,Notice,Import,Field,short,useApp}from'./shared'
import './mlcc.css'
const fields=[['voltage','直流偏压 V'],['peak','最高电压 V'],['minimum','最低温度 ℃'],['maximum','最高温度 ℃'],['nominal','标称容量 µF'],['minUF','容量下限 µF'],['package','英制封装'],['hz','测量频率 Hz'],['signal','曲线测试激励 V']]
const f=n=>Number(n.toFixed(4))
export function CapacitorReview(){
 const {p,analysis,run,busy,download}=useApp()
 const {condition:c,stale,items,notes}=analysis.electrical
 const [values,V]=useState(c?Object.fromEntries(fields.map(([k])=>[k,String(k==='package'?c.pack:c[k])])):{})
 const [source,S]=useState(c?.source||'')
 if(!/^C\d+/i.test(p.ref)&&!c&&!items.some(t=>t.doc))return null
 const ready=source.trim()&&fields.every(([k])=>values[k]?.trim())
 return <Sect title={'电容替代复核 · '+p.ref} action={<Tag>仅候选</Tag>}>
  <div className="capReview">
    <div className="actions wrap"><Import kind="datasheet">补充电容资料</Import><Download type="capacitor" name="electrical.json">导出核对记录</Download></div>
    {stale&&<Notice tone="warn">版本、变体或报价已改变。旧条件和手册记录已暂停使用。</Notice>}
    <details open={!c}>
       <summary>{c?c.voltage+' V 直流 · 最高 '+c.peak+' V · '+c.minimum+' 到 '+c.maximum+' ℃ · 至少 '+c.minUF+' µF　查看或修改条件':'填入工作条件后再比较额定值和偏压'}</summary>
       <div className="capFields">{fields.map(([key,label])=><Field key={key} label={label} type={key==='package'?'text':'number'} step="any" value={values[key]||''} onChange={e=>V({...values,[key]:e.target.value})}/>)}</div>
       <Field label="设计依据或工况记录" value={source} onChange={e=>S(e.target.value)}/>
       <Button disabled={!ready||!!busy} onClick={()=>run('capacitor',{...values,source,confirm:true,ref:p.ref,proof:p.files.parts.hash},'已按当前位号复算，不更改设计料号')}>确认工况并复核</Button>
    </details>
    {c&&<small>依据 {c.source} · {c.pack} / {c.nominal} µF · {c.hz} Hz · 激励 {c.signal} V</small>}
    <div className="capItems">
    {items.map(t=><article key={t.part}>
      <div className="heading"><span>{t.role} · L{t.line}</span><b data-result={t.state}>{t.state}</b></div>
      <strong>{t.part}</strong>
      {t.doc&&<p>{t.doc.pack} · {t.doc.uf} µF ±{t.doc.tolerance}% · {t.doc.dielectric}<br/>额定 {t.doc.rated} V · {t.doc.minimum} 至 {t.doc.maximum} ℃</p>}
      {[...t.reject,...t.missing,...t.warnings].map(msg=><p className="capIssue" key={msg}>{msg}</p>)}
      {t.point&&<p>在 {t.point.temp} ℃、{t.point.v} V<br/>{t.doc.uf} × (1 {t.point.deltaPct<0?'−':'+'} {Math.abs(f(t.point.deltaPct))}%) ≈ <b>{f(t.typical)} µF</b><br/>典型曲线 L{t.point.line}</p>}
      {t.doc&&<details><summary>核查原页和来源</summary>
       <p>{t.doc.locator} · {t.doc.revision}</p>
       <p>{t.doc.channel}。原件 SHA-256 {t.doc.sourceHash}</p>
       <a target="_blank" rel="noreferrer noopener" href={t.doc.url}>查阅 {new URL(t.doc.url).hostname}</a>
       <button className="link" onClick={()=>download('object',t.doc.hash,'evidence-'+short(t.doc.hash)+'.txt')}>下载本机导入记录</button>
      </details>}
    </article>)}
    </div>
    <p className="muted">{notes}</p>
  </div>
 </Sect>
}
