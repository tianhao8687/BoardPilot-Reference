import React from'react'
import{retestSummary}from'../core/retest.mjs'
import{Sect,Button,Table,Tag,Notice,Download,short,useApp}from'./shared'
export function Retest({selected}){
 const {p,analysis,open}=useApp()
 const reports=retestSummary(p,analysis.readings)
 const sample=reports.find(r=>r.sample===selected)
 if(!sample||!p.measurements?.length&&!sample.history.length)return null
 return <section aria-label="按板复测">
   <Sect title={'复测范围 · '+sample.sample} action={<Tag tone={sample.mixed?'bad':'warn'}>{sample.mixed?'多因素变化':'根因待核'}</Tag>}>
     <p>第 {sample.epoch+1} 轮 · {sample.part} · {sample.build}</p>
     <Notice tone="warn">{sample.guidance}</Notice>
     {sample.controls.map(t=><p key={t.vary}>固定{t.constant} {t.keep}，对照{t.vary} {t.before} → {t.after}。</p>)}
     <Table heads={['样机','本轮原件','旧条件','待补测','练习记录']}>
       {reports.map(t=><tr className={t.sample===selected?'highlight':''} key={t.sample}><td>{t.sample}</td><td>{t.current.length}</td><td>{t.prior}</td><td>{t.pending.length}</td><td>{t.synthetic}</td></tr>)}
     </Table>
     <p>同测点、通道、仪器、工况和校准逐项比较。补齐原件不代表测试通过。</p>
     {sample.pending.map(t=><div key={t.before.id} className="logline">
       <b>待补测 · {t.before.signal} / {t.before.point} · {t.before.channel}</b>
       <p>{t.before.condition} · {t.before.device} · {t.reason}</p>
       <Button onClick={()=>open('scope',{selected:t.before.id})}>查看旧原件 {short(t.before.hash)}</Button>
     </div>)}
     {sample.matches.map(t=><div key={t.before.id} className="logline">
       <b>{t.status} · {t.after.signal} / {t.after.point}</b>
       <p>均值变化 {t.difference.mean??'未知'} {t.difference.unit} · 按原始窗口统计，未同步对时。</p>
       <Button onClick={()=>open('scope',{selected:t.after.id,other:t.before.id})}>对照本轮与旧波形</Button>
     </div>)}
     {!!p.measurements?.length&&<div className="actions wrap">
        <Download type="retestPack" name="BoardPilot-retest.zip">导出全部复测原件与报告</Download>
        <Download type="measureReport" name="BoardPilot-captures.json">仅导出测量报告</Download>
     </div>}
     <p className="muted">含当前项目所有样机与退回记录。只在获准范围内保存。实物、仪器和校准仍需人工核验。</p>
   </Sect>
 </section>
}
