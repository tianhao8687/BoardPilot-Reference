import React,{useState,useEffect,useRef} from 'react'
import {useDesk} from './Studio'
import './handoff.css'

const names={codex:'Codex',claude:'Claude Code'}
const mode={full:'新会话 · 精简交接',blank:'新会话 · 仅发新问题',delta:'接回原会话'}
const categories={goal:'目标',constraint:'限制',next:'待查',decision:'用户决定',correction:'更正',withdrawn:'不再交接'}
const modes={pin:{net:'仅板端',line:'仅固件行',both:'板端和固件行'},quote:{usage:'仅用量',stock:'仅库存与缺口',both:'用量与库存'}}
export function Handoff({target,close}){
 const {assignments:a,ui,flush,focusInput,group}=useDesk()
 const [spec,set]=useState({}),[preview,show]=useState(null),[error,fail]=useState(''),[waiting,busy]=useState(false)
 const [revision,update]=useState(0),[more,expand]=useState(false)
 const lock=useRef(false)
 const provider=target.provider,thread=group.thread.id
 const watch=JSON.stringify([ui.draft,ui.refs.map(r=>r.proof),provider,target.session,thread,a.owner,a.latest,a.delivering])
 // Keep the same inputs while recalculating a selection. Never display an
 // earlier recipient's content or allow sending with an earlier digest.
 const requested=JSON.stringify([spec,revision])
 const data=preview?.watch===watch?preview.data:null
 const pending=!data||preview.requested!==requested
 const chosen=pending&&spec.selected?spec.selected:data?.selected
 useEffect(()=>{
   if(!a.handoffEnabled)return
   let valid=true
   async function load(){
     fail('')
     try{
       await flush()
       if(!valid)return
       const preview=await a.remote('previewHandoff',{provider,...spec})
       if(valid)show({watch,requested,data:preview})
     }catch(e){if(valid)fail(e.message)}
   }
   void load()
   return()=>{valid=false}
 },[watch,spec,revision,provider,a.handoffEnabled])
 const leave=()=>{close();focusInput()}
 const toggle=k=>{
   const checked=chosen.includes(k)
   const selected=checked?chosen.filter(x=>x!==k):[...chosen,k]
   set({...spec,selected,blank:false})
 }
 function field(ref,value){
   const fields=(spec.fields||[]).filter(f=>f.proof!==ref.proof)
   if(value)fields.push({proof:ref.proof,mode:value})
   set({fields})
 }
 async function confirm(){
   if(lock.current||pending||!data?.digest||!ui.draft.trim())return
   lock.current=true;busy(true)
   try{
     const ok=await a.act('confirmHandoff',{provider,...spec,selected:data.selected,version:data.version,
       expires:data.expires,digest:data.digest,consent:true})
     if(ok)leave()
     else{show(null);fail('交接未确认。请检查原消息和最新草稿。')}
   }finally{busy(false);lock.current=false}
 }
 return <div className="bpHandoff" aria-label="交接预览" role="group">
   <strong>{target.version==='replay'?'模拟 · ':''}交给 {names[provider]}</strong>
   {!a.handoffEnabled?<p>两位助手的真实交接还未验证。原稿保留，当前负责人不变。</p>:
     error?<><p role="alert">{error}</p><button onClick={()=>{set({});update(revision+1)}}>重新预览</button></>:
     !data?<p role="status">正在本机核对…</p>:data.blocked?<><p role="status">{data.blocked}</p>
       {data.wait&&<small>结束后自动更新预览，仍要你确认。</small>}
       {data.stop&&<button disabled={!!a.busy} onClick={()=>a.act('interrupt',data.stop)}>停止原轮，等回执</button>}
       <button disabled={!!a.busy} onClick={()=>{a.refresh();update(revision+1)}}>重新核对</button></>:<>
     <p role="status">{pending?'正在核对所选内容…':mode[data.mode]+' · 带上 '+data.delivered.length+' 条'+(data.known.length?'，已知 '+data.known.length+' 条不重复发':'')}</p>
     {data.reason&&<small>{data.reason}</small>}
     {data.mode!=='blank'&&<>
        {ui.refs.filter(r=>modes[r.type]).map(r=><label className="bpHandField" key={r.proof}>{r.label}
          <select aria-label={'交接字段 '+r.label} value={spec.fields?.find(s=>s.proof===r.proof)?.mode||''} onChange={e=>field(r,e.target.value)}>
            <option value="">不带这份资料</option>
            {Object.entries(modes[r.type]).map(([k,v])=><option value={k} key={k}>{v}</option>)}
          </select></label>)}
        {data.options.length>0&&<details open={more} onToggle={e=>expand(e.currentTarget.open)}>
          <summary>核对或删减内容 · {data.bytes} 字节</summary>
          {data.options.map(x=><label key={x.key} className="bpHandItem">
            <input type="checkbox" checked={chosen.includes(x.key)} onChange={()=>toggle(x.key)}/>
            <span><b>{x.kind}{pending?'':data.known.includes(x.key)?' · 原会话已知':data.delivered.includes(x.key)?' · 将带上':''}</b>{x.value}</span>
          </label>)}
        </details>}
        {data.omitted>0&&<small>未带 {data.omitted} 条{data.truncated?'，其中 '+data.truncated+' 条超过 16 KiB':''}。历史只作引用。</small>}
        {data.critical&&<p role="alert">有选中内容放不下。请先取消部分条目或从空白开始。</p>}
     </>}
     <button type="button" className="dLink" onClick={()=>{expand(false);set(spec.blank?{}:{blank:true})}}>{spec.blank?'改用精简交接':'从空白开始'}</button>
     <small>{target.version==='replay'?'协议回放，不产生费用。':target.alias+' · '+target.model+' · '+(target.budgetUSD?'估算限额 $'+target.budgetUSD:'费用未知')+'。'}只带上述内容和下方新问题。无工具、附件或写入权限。</small>
     <button className="bpHandSend" disabled={pending||waiting||!!a.busy||data.critical||!ui.draft.trim()} onClick={confirm}>{waiting?'正在确认…':!ui.draft.trim()?'先写下新问题':'交接并发送'}</button>
   </>}
   <button type="button" disabled={waiting} onClick={leave}>取消交接</button>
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
