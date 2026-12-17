// Compare both alternatives on one energy boundary. Quantize *inputs* only at
// the budget's documented 0.001 precision. Make pass/fail comparisons as integers.
const milli=v=>BigInt(Math.round(v*1000))
const ratio=(x,y)=>Number(x)/Number(y)
const rounded=v=>Number(v.toFixed(9))
const differs=(a,b,fields)=>fields.filter(k=>(a?.[k]??null)!==(b?.[k]??null))
const fields=['name','kind','bus','qty','run','idle','duty','peak','price','vmin','vmax','vio']
const supply=['name','rail','io','limit','capacity','hours','ceiling']
export function enduranceRequirement(rows){
 const candidates=[]
 for(const [i,r]of rows.entries()){
   const s=r.text.trim()
   if(!/续航|连续运行|工作时长/.test(s))continue
   const values=[...s.matchAll(/(?<![.\d,，+\-−])(\d{1,6}(?:\.\d{1,3})?)\s*(小时|h(?:ours?)?|天)(?![a-zA-Z])/gi)]
   const valid=values.length===1&&!/未知|未定|待定|不要求|无需|无须|不需要|取消|不超过|至多|最多|最高|以内|以下|(?<!不)小于|不大于|不足|不到|(?<!不)低于|或|[~～<≤±]|(?:到|至)\s*\d|[-–—−]\s*\d|约\s*\d|左右|大概|以上均可|(?:\d|小时|天)\s*[/、]\s*\d/.test(s)&&r.kind!=='未知'
   const n=valid?Number(values[0][1])*(values[0][2]==='天'?24:1):null
   candidates.push({index:i,line:r.line,source:r.source,text:s,kind:r.kind,hours:n>0?n:null,edited:s!==r.source})
 }
 const hard=candidates.filter(t=>t.kind==='硬约束')
 const chosen=hard.length?hard:candidates.filter(t=>t.kind!=='偏好')
 const values=new Set(chosen.map(t=>t.hours))
 const hours=values.size===1?chosen[0].hours:null
 return {candidates,hours,source:hard.length?'硬约束':'目标',issue:!chosen.length?'未指定可比较的续航目标':values.size>1?'存在多个续航要求，请确认工况或统一目标':!hours?'时长范围或条件不明确，请编辑要求':'',verified:false}
}
// Current in mA = sum(qty * (run_milli*duty_milli + idle_milli*(100000-duty_milli))) / 1e8
export function weighted(rows){
 if(!rows.length||rows.some(r=>[r.qty,r.run,r.idle,r.duty].some(v=>v==null)))return null
 return rows.reduce((sum,r)=>sum+BigInt(r.qty)*(milli(r.run)*milli(r.duty)+milli(r.idle)*(100000n-milli(r.duty))),0n)
}
export function balance(o,hours){
 const load=weighted(o.loads)
 const cap=o.capacity==null?null:milli(o.capacity)
 const current=load==null?null:ratio(load,100000000n)
 const runtime=load&&cap?ratio(cap*100000n,load):null
 const specified=hours!=null?milli(hours):null
 const need=specified!=null&&load?load*specified:null
 const margin=need!=null&&cap!=null?cap*100000000n-need:null
 return {current,runtime,need:need==null?null:rounded(ratio(need,100000000000n)),capacityDelta:margin==null?null:rounded(ratio(margin,100000000000n)),hourDelta:margin==null?null:rounded(ratio(margin,load*1000n)),
   meets:margin==null?null:margin>=0n,verified:false}
}
export function endurance(p,budget=p.plan?.budget,stale=false){
 const target=enduranceRequirement(p.reqs||[])
 const old=p.budgetSource?.hash&&p.budgetSource.hash===p.files.budget?.hash?p.budgetSource:null
 const options=(budget?.options||[]).map((o,i)=>{
    const recorded=old?.options[i]
    const revised=differs(o,recorded,supply)
    const blocks=[]
    if(!o.loads.length)blocks.push('缺负载曲线')
    if(o.capacity==null)blocks.push('缺同轨可用容量')
    if(o.hours!=null&&target.hours!=null&&milli(o.hours)!==milli(target.hours))blocks.push('表中 '+o.hours+' 小时与需求 '+target.hours+' 小时不同')
    if(stale)blocks.push('条件或需求已改，待重新确认预算')
    if(target.issue)blocks.push(target.issue)
    const loads=o.loads.map((r,k)=>{
       const prev=recorded?.loads[k]
       const changed=differs(r,prev,fields)
       const value=weighted([r])
       if(value==null)blocks.push(r.name+' 缺电流、数量或占空比')
       return {name:r.name,row:old?.records[i]?.[k]||null,changed,mode:prev?(changed.length?'手工修改':'文件'):'手工录入',
          value:value==null?null:ratio(value,100000000n),expression:value==null?null:r.qty+' × ('+r.run+' × '+r.duty+'% + '+r.idle+' × '+Number((100-r.duty).toFixed(3))+'%)'}
    })
    const calc=balance(o,target.hours)
    if(calc.current===0)blocks.push('平均电流为零，不能估算')
    const pass=blocks.length?null:calc.meets
    return {name:o.name,capacity:o.capacity,loadRail:o.rail,goal:o.hours,loads,revised,blocks,estimate:calc,meets:pass,
       label:pass===null?'待确认':pass?'估算满足，待实测':'估算不足',verified:false}
 })
 return {target,options,stale,unknown:!options.length||options.every(t=>t.meets===null),
   sources:{requirement:p.files.input?.hash||null,budget:old?.hash||null,name:old?.name||null,recordType:'CSV 数据记录号，从 1 起，不计表头'},
   scope:'同一负载侧电源轨。可用容量应已扣除转换损耗和容量折减。只作选型估算，不含实测结论。',verified:false}
}
