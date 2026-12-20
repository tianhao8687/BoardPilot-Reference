import React,{useState,useEffect,useRef} from 'react'
import {useDesk} from './Studio'
import './handoff.css'

const names={local:'本机',codex:'Codex',claude:'Claude Code'}
const mode={full:'新会话 · 精简交接',blank:'新会话 · 仅发新问题',delta:'接回原会话'}
const categories={goal:'目标',constraint:'限制',next:'待查',decision:'用户决定',correction:'更正',withdrawn:'不再交接'}
const modes={pin:{net:'仅板端',line:'仅固件行',both:'板端和固件行'},quote:{usage:'仅用量',stock:'仅库存与缺口',both:'用量与库存'}}
const localNames={lot:'带上本次核算',price:'带上本次核算',batch:'带上这次对照',route:'带上这次线路核对'}
function choices(r){
 if(r.local==='lot'||r.local==='price')return {usage:'仅带用量，隐藏库存和缺口',both:'用量、库存与缺口'}
 if(r.local==='batch')return {position:'仅带坐标',bom:'仅带物料',both:'物料与坐标'}
 if(r.local==='route'||r.route)return {net:'只带板端线路',line:'只带固件定义',both:'两侧与本机结论'}
 return modes.pin
}
// Keep denials across menu changes. Only the digest of a local source is
// retained in this tab. Positive selections never carry to another preview.
function remembered(id){
 try{
   const d=JSON.parse(sessionStorage.getItem(id))
   return Array.isArray(d)?d.filter(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)):[]
 }catch{return []}
}
const without=(list=[],key)=>list.filter(v=>v!==key)
export function Handoff({target,close,composing}){
 const {assignments:a,ui,flush,focusInput,group}=useDesk()
 const provider=target.provider,thread=group.thread.id
 const cache='bp:omit:'+thread+':'+provider
 const [spec,set]=useState(()=>({excluded:remembered(cache)}))
 const [preview,show]=useState(null),[error,fail]=useState(''),[waiting,busy]=useState(false)
 const [revision,update]=useState(0),[more,expand]=useState(false)
 const lock=useRef(false),latest=useRef(0),list=useRef(null)
 const watch=JSON.stringify([group.turns.at(-1)?.id,group.stamp,ui.scroll,ui.draft,ui.refs.map(r=>r.proof),provider,target.session,thread,a.owner,a.latest,a.delivering])
 const requested=JSON.stringify([spec,revision])
 const [notice,notify]=useState(''),[inspected,inspect]=useState('')
 const data=preview?.watch===watch?preview.data:null
 const pending=!data||preview.requested!==requested
 const chosen=pending&&spec.selected?spec.selected:data?.selected||[]
 useEffect(()=>{
   if(!a.handoffEnabled)return
   const seq=++latest.current
   async function load(){
     fail('')
     try{
       await flush()
       if(seq!==latest.current)return
       const next=await a.remote('previewHandoff',{provider,...spec})
       if(seq===latest.current)show({watch,requested,data:next})
     }catch(e){if(seq===latest.current)fail(e.message)}
   }
   void load()
   return()=>{latest.current++}
 },[watch,spec,revision,provider,a.handoffEnabled])
 const leave=()=>{close();focusInput()}
 const change=patch=>{
   if(lock.current)return
   const next={...spec,selected:undefined,...patch}
   try{sessionStorage.setItem(cache,JSON.stringify(next.excluded))}catch{}
   set(next)
 }
 function toggle(row,on){
   notify('')
   const {key,sourceId}=row
   const same=new Set(data.options.filter(x=>on?x.key===key:x.sourceId===sourceId).map(x=>x.key))
   const selected=chosen.filter(k=>!same.has(k)),excluded=without(spec.excluded,sourceId)
   const preferred=(spec.preferred||[]).filter(k=>!same.has(k))
   if(on){preferred.push(key);selected.push(key)}else excluded.push(sourceId)
   change({excluded,preferred,selected,blank:false})
 }
 function field(ref,value){
   const fields=(spec.fields||[]).filter(f=>f.proof!==ref.proof)
   if(value)fields.push({proof:ref.proof,mode:value})
   const reset=data.options.filter(x=>x.report?.proof===ref.proof).map(x=>x.report.group)
   notify('资料范围已改变。相关结果请重新勾选。')
   const keep=(spec.preferred||[]).filter(k=>!data.options.some(x=>x.key===k&&reset.includes(x.report?.group)))
   change({fields,preferred:keep,reports:(spec.reports||[]).filter(f=>!reset.includes(f.group))})
 }
 function portion(row,value){
   const {group}=row.report
   const reports=(spec.reports||[]).filter(f=>f.group!==group)
   reports.push({group,mode:value})
   inspect(group)
   notify('范围已改变。请重新勾选要带的结果。')
   change({reports,preferred:without(spec.preferred,row.key)})
 }
 async function confirm(){
   if(lock.current||pending||error||composing||data?.critical||data?.draftConflict||!data?.digest||!ui.draft.trim())return
   lock.current=true;busy(true)
   try{
     const ok=await a.act('confirmHandoff',{provider,...spec,selected:data.selected,version:data.version,
       expires:data.expires,digest:data.digest,consent:true})
     if(ok)leave()
     else{show(null);fail('交接未确认。请检查原消息和最新草稿。')}
   }finally{busy(false);lock.current=false}
 }
 const title=x=>!x.report?x.kind:x.report.local?x.report.ref+' · '+localNames[x.report.local]:
   x.report.source?'带上本轮只读查询结果':'带上这次核对结果'
 const row=x=><label key={x.key} className="bpHandItem">
   <input type="checkbox" checked={chosen.includes(x.key)} disabled={waiting||x.withheld} onChange={e=>toggle(x,e.target.checked)}/>
   <span><b>{title(x)}{pending?'':x.withheld?' · 含排除原文，已略过':data.known.includes(x.key)?' · 原会话已知':data.delivered.includes(x.key)?' · 将带上':''}</b>{!x.report&&x.value}</span>
 </label>
 function reportCard(x){
   const r=x.report,open=chosen.includes(x.key)||inspected===r.group
   return <div key={r.group} className="bpHandReport">
     <div className="bpReportLine">
       {row(x)}
       {!chosen.includes(x.key)&&<button type="button" className="dLink" aria-expanded={open}
         onClick={()=>inspect(open?'':r.group)}>{open?'收起':'查看内容'}</button>}
     </div>
     {open&&<>
       <p className="bpReportText">{x.value}</p>
       <label>可带的内容 <select aria-label={r.local?r.ref+' '+x.kind+'字段':'协作结果字段'} disabled={waiting||pending}
          value={r.mode} onChange={e=>portion(x,e.target.value)}>
         {Object.entries(choices(r)).filter(([m])=>!r.limit||r.limit==='both'||r.limit===m)
           .map(([k,v])=><option key={k} value={k}>{v}</option>)}
       </select></label>
     </>}
   </div>
 }
 const reports=data?.options?.filter(x=>x.report)||[],text=data?.options?.filter(x=>!x.report)||[]
 const local=reports.filter(x=>x.report.local),saved=local.filter(x=>!chosen.includes(x.key)).length
 const stale=spec.preferred?.some(k=>!data?.options?.some(x=>x.key===k))
 const answers=text.filter(x=>x.kind.startsWith('助手原话'))
 const active=!!a.handoffEnabled&&!error&&!!data&&!data.blocked
 const recheck=()=>{change({preferred:[],reports:[],fields:[],blank:true});update(v=>v+1)}
 return <div className="bpHandoff" aria-label="交接预览" role="group">
   <div className="bpHandHeading"><strong>{target.version==='replay'?'模拟 · ':''}交给 {names[provider]}</strong>
     {active&&<p role="status">{pending?'正在核对所选内容…':mode[data.mode]+' · 带上 '+data.delivered.length+' 条'+(data.known.length?'，已知 '+data.known.length+' 条不重复发':'')}</p>}
   </div>
   <div className="bpHandContent">
   {!a.handoffEnabled?<p>两位助手的真实交接还未验证。结果和草稿已留在本机，当前负责人不变。</p>:
     error?<><p role="alert">{error}</p><button onClick={recheck}>重新预览 · 仅发新问题</button></>:
     !data?<p role="status">正在本机核对…</p>:data.blocked?<><p role="status">{data.blocked}</p>
       {data.wait&&<small>结束后自动更新预览，仍要你确认。</small>}
       {data.stop&&<button disabled={!!a.busy} onClick={()=>a.act('interrupt',data.stop)}>停止原轮，等回执</button>}
       <button disabled={!!a.busy} onClick={()=>{a.refresh();update(revision+1)}}>重新核对</button></>:<>
     {data.reason&&<small>{data.reason}</small>}
     {data.mode!=='blank'&&<>
        {!pending&&!!saved&&<small>已在本机保留 {local.length} 份结果，{saved} 份尚未带给 {names[provider]}。</small>}
        {!pending&&(notice||stale)&&<small role="status">{notice||'结果有变化。未沿用原选择，请重新勾选。'}</small>}
        {ui.refs.filter(r=>modes[r.type]).map(r=><label className="bpHandField" key={r.proof}>{r.label}
          <select aria-label={'交接字段 '+r.label} disabled={waiting} value={spec.fields?.find(s=>s.proof===r.proof)?.mode||''} onChange={e=>field(r,e.target.value)}>
            <option value="">不带这份资料</option>
            {Object.entries(modes[r.type]).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select></label>)}
        {reports.map(reportCard)}
        {!!data.staleResults&&<small>有核对结果已变化或未完成。请回原消息复核，未带入交接。</small>}
        {!reports.length&&!!answers.length&&!answers.some(x=>chosen.includes(x.key))&&<small>上一位的答复未选。要继续上次的工作，可在下方选择原句。</small>}
        {!more&&text.filter(x=>data.delivered.includes(x.key)).slice(0,2).map(x=><div className="bpHandBrief" key={x.key}><b>{x.kind}</b> {x.value}</div>)}
        {text.length>0&&<details ref={list} open={more} onToggle={e=>expand(e.currentTarget.open)}>
          <summary>核对或删减内容 · 共 {text.length} 条</summary>
          {answers.length>8&&<button type="button" className="dLink" onClick={()=>list.current?.querySelector('.bpHandItem:last-of-type input')?.focus()}>到最后一条</button>}
          {text.map(row)}
          <small>本次新增 {data.bytes} 字节，最多 16 KiB。{data.hidden?'不符合条件的历史未列入。':''}</small>
        </details>}
        {data.repeats>0&&<small>另有 {data.repeats} 条复述了排除的原文，已一起略过。</small>}
        {data.omitted>0&&<small>未带 {data.omitted} 条{data.truncated?'，其中 '+data.truncated+' 条超过 16 KiB':''}。历史仅作引用。</small>}
     </>}
     <button type="button" disabled={waiting} className="dLink" onClick={()=>{expand(false);change({blank:!spec.blank})}}>{spec.blank?'改用精简交接':'从空白开始'}</button>
     <small>{target.version==='replay'?'协议回放，不产生费用。':target.alias+' · '+target.model+' · '+(target.budgetUSD?'估算限额 $'+target.budgetUSD:'费用未知')+'。'}只带所选内容和下方新问题。无工具、附件或写入权限。</small>
   </>}
   </div>
   {active&&data.draftConflict&&<p role="alert">新问题含已排除的原文，请修改问题或调整选择。</p>}
   {active&&data.critical&&<p role="alert">已选内容超过 16 KiB，选择已保留。请先减少条目。</p>}
   <div className="bpHandActions">
     <button type="button" disabled={waiting} onClick={leave}>取消交接</button>
     {active&&<button type="button" className="bpHandSend" disabled={pending||waiting||composing||!!a.busy||data.critical||data.draftConflict||!ui.draft.trim()} onClick={confirm}>{waiting?'正在确认…':!ui.draft.trim()?'先写下新问题':'交接并发送'}</button>}
   </div>
 </div>
}
export function HandoffLine({j}){
 const h=j.handoff
 if(!h)return null
 const note=h.received?'已交接':j.state==='unknown'?'交接待核对':j.ended?'未交接':'等待交接回执'
 return <details className="bpHandLine">
   <summary>{names[h.from]} → {names[h.to]} · {note} · {h.count} 条</summary>
   <small>{mode[h.mode]} · {h.kept} 条已知 · {h.bytes} 字节{h.received?' · 仅确认收到':''}</small>
   {h.items?.map(([kind,text],i)=><div key={i}>{kind}　{text}</div>)}
 </details>
}
export function HandoffMark({j}){
 const {assignments:a}=useDesk()
 const [mark,set]=useState(''),[ok,prompt]=useState(false)
 if(!a.handoffEnabled||j.restricted||j.state!=='returned'||j.receipt?.purpose!=='main'||j.dialog?.scope!=='text'||j.receipt.archived)return null
 if(j.historyMark==='withdrawn')return <small>本轮已从后续交接中排除。原接收者可能仍保有记录。</small>
 const submit=async()=>{
   const result=await a.act('markHistory',{attempt:j.id,item:j.requirement,epoch:j.epoch,revision:j.markRevision||0,mark,confirm:true})
   if(result){prompt(false);set('')}
 }
 return <div className="bpHandMark">
   <label>交接时把我的问题标为 <select value={mark||j.historyMark||''} onChange={e=>{set(e.target.value);prompt(!!e.target.value)}}>
     <option value="">按原文</option>{Object.entries(categories).map(([key,value])=><option key={key} value={key}>{value}</option>)}
   </select></label>
   {ok&&<button type="button" className="dLink" disabled={!!a.busy||!!a.owner?.pending} onClick={submit}>确认标记</button>}
 </div>
}
