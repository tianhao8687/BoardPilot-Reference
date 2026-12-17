import React,{useRef,useState}from'react'
import{Download,FolderSearch,ArrowRight}from'lucide-react'
import{useDesk}from'./Studio'
import{short}from'./shared'
const label={signal:'Codex · 引脚',datasheet:'WorkBuddy · 公开手册',procurement:'本机 · 采购'}
const expected={signal:'codex',datasheet:'workbuddy',procurement:'local'}
export function ExportTemplate({r}){
 const {assignments:a}=useDesk()
 const [error,E]=useState(''),[hash,H]=useState(''),[busy,B]=useState(false)
 const eligible=r.items.length>0&&r.items.every(t=>expected[t.role]===t.provider)
 if(!eligible)return null
 async function save(){
    E('');H('');B(true)
    try{
       const {template}=await a.remote('exportWorkflow',{request:r.id,confirm:true})
       const url=URL.createObjectURL(new Blob([JSON.stringify(template)],{type:'application/json'}))
       const link=document.createElement('a')
       link.href=url;link.download='BoardPilot-'+short(template.digest)+'.bpwork';link.click()
       setTimeout(()=>URL.revokeObjectURL(url),3000)
       H(template.digest)
    }catch(e){E(e.message)}finally{B(false)}
 }
 return <details className="waInfo"><summary>导出只读委托模板</summary>
    <p>只保存执行分工、单料批量和输入摘要。原话、路径、账号、网络名、料号、结果和批准留在本机。收件方须重新选择本机工程与参数，并单独授权。</p>
    <p>{r.items.map(t=>label[t.role]).join('　／　')}</p>
    <button className="dOutline" disabled={busy} onClick={save}><Download size={14}/>下载委托模板</button>
    {hash&&<div className="dFine">内容摘要 {short(hash)}，从“项目委托”导入。</div>}
    {error&&<div className="dCaution" role="alert">{error}</div>}
 </details>
}
const initial={entry:'',read:false,parts:'',lot:'',ref:'',channel:'cloud',sda:'',scl:'',controller:''}
export function ImportTemplate({close}){
 const {assignments:a}=useDesk()
 const [file,setFile]=useState(null),[form,set]=useState(initial),[result,R]=useState(null)
 const [error,E]=useState(''),[busy,B]=useState(''),[agreed,approve]=useState(false)
 const ticket=useRef(0)
 const includes=n=>file?.steps.some(t=>t.role===n)
 function change(key,value){
    ticket.current++;E('');R(null);approve(false);B('')
    set(old=>({...old,[key]:value,...(key==='entry'?{read:false}:{})}))
 }
 async function choose(f){
    if(!f)return
    const seq=++ticket.current
    E('');setFile(null);R(null);set(initial);approve(false);B('read')
    try{
       if(f.size>6000||!f.size)throw Error('请选择小于 6 KB 的 .bpwork 模板。旧 .bpflow 文件请从工程工具中恢复。')
       const raw=await f.text()
       const data=await a.remote('describeWorkflow',{raw})
       if(seq!==ticket.current)return
       const proc=data.steps.find(t=>t.role==='procurement')
       set({...initial,lot:String(proc?.lot||'')})
       setFile({...data,raw})
    }catch(e){if(seq===ticket.current)E(e.message)}finally{if(seq===ticket.current)B('')}
 }
 const params=()=>({
    raw:file.raw,entry:form.entry.trim().replace(/^"|"$/g,''),read:form.read,
    ref:includes('procurement')?form.ref:null,lot:includes('procurement')?Number(form.lot):null,
    scope:{nets:includes('signal')?[form.scl,form.sda]:[],controller:form.controller.trim().toUpperCase(),
        parts:form.parts.trim().split(/[\s,，]+/).filter(Boolean),channel:form.channel}
 })
 async function map(){
    const seq=++ticket.current
    R(null);E('');approve(false);B('map')
    try{
       const d=params()
       const {view,ticket:key}=await a.remote('mapWorkflow',d)
       if(seq===ticket.current)R({view,key,d,requestId:crypto.randomUUID()})
    }catch(e){if(seq===ticket.current)E(e.message)}finally{if(seq===ticket.current)B('')}
 }
 async function create(){
    E('');B('create')
    try{
       const r=await a.remote('newWorkflow',{...result.d,ticket:result.key,confirm:agreed,rebind:agreed,requestId:result.requestId})
       a.target(r.thread,r.request)
       await a.refresh()
       close()
    }catch(e){E(e.message);B('');if(/STALE|SCOPE_DENIED/.test(e.message))R(null)}
 }
 const v=result?.view
 const net=(key,n)=> <label>{n} 网络<select value={form[key]} onChange={e=>change(key,e.target.value)}>
     <option value="">从当前板选择</option>
     {file.nets.filter(t=>t.toUpperCase().includes(n)).map(t=><option key={t} value={t}>{t}</option>)}
  </select></label>
 return <details className="waInfo bpIncoming"><summary>导入只读委托模板</summary>
   <div className="waForm" inert={busy==='create'?true:undefined}>
    <small>仅建立新委托，保留当前草稿。不会连接宿主、运行步骤或写入工程。摘要只能检查文件是否改变，请自行核对来源。</small>
    <label>选择 .bpwork 文件<input type="file" disabled={!!busy} accept=".bpwork,application/json" aria-label="选择委托模板" onChange={e=>{choose(e.target.files[0]);e.target.value=''}}/></label>
    {file&&<>
       <div className="dFine">模板 {short(file.digest)}　{file.steps.map(t=>label[t.role]).join(' ｜ ')}</div>
       <div className={file.sameBoard?'waGreen':'dCaution'}>{file.sameBoard?'同一板卡与版本摘要':'与原板或版本不同，须重新核对全部映射'}　PCB {short(file.binding.doc||'')}　原件 {short(file.binding.geometry||'')}</div>
       <label>目标工程的 .eprj3 完整路径<input aria-label="重绑工程路径" disabled={!!busy} value={form.entry} onChange={e=>change('entry',e.target.value)} placeholder="另机保存的完整工程"/></label>
       {includes('signal')&&<>
          <div className="ptPair">{net('scl','SCL')}{net('sda','SDA')}</div>
          <label>控制器 · 当前固件目标 {file.binding.firmware||'未设定'}<input aria-label="目标控制器" placeholder="例如 I2C1" value={form.controller} onChange={e=>change('controller',e.target.value)}/></label>
       </>}
       {includes('datasheet')&&<div className="ptPair">
          <label>公开完整料号<input aria-label="目标公开料号" value={form.parts} onChange={e=>change('parts',e.target.value)} placeholder="多个料号以逗号分隔"/></label>
          <label>WorkBuddy 通道<select value={form.channel} onChange={e=>change('channel',e.target.value)}><option value="cloud">云端</option><option value="local">PC 助理</option></select></label>
       </div>}
       {includes('procurement')&&<div className="ptPair">
          <label>目标物料位号<select aria-label="重绑物料" value={form.ref} onChange={e=>change('ref',e.target.value)}><option value="">选择已有报价</option>{file.targets.map(t=><option key={t}>{t}</option>)}</select></label>
          <label>重算批量 · 套<input type="number" aria-label="重绑批量" min="1" max="1000000" value={form.lot} onChange={e=>change('lot',e.target.value)}/></label>
       </div>}
       <label className="ncAgree"><input type="checkbox" disabled={!!busy} checked={form.read} onChange={e=>change('read',e.target.checked)}/>允许只读核对本机工程目录。路径和工程内容不会随模板发送。</label>
       <button className="dOutline" disabled={!!busy||!form.read||!form.entry} onClick={map}><FolderSearch size={14}/>{busy==='map'?'正在核对…':'核对本机资料和分工'}</button>
    </>}
    {v&&<div className="waGrant">
       <b>{v.index}　{v.files} 份 · {short(v.hash)}</b>
       <div>{v.source}</div>
       {v.steps.map(t=><div key={t.role}>
          <div className="dRow"><b>{label[t.role]}</b><span className="dGrow"/><small>{t.changed?'输入已变':'输入一致'}</small></div>
          <span className={t.blocked?'waAlert':'waGreen'}>{t.blocked?t.reason:(t.provider==='local'?'可单独复算':'等待逐项授权')}</span>
       </div>)}
       <label className="ncAgree"><input type="checkbox" disabled={!!busy} checked={agreed} onChange={e=>approve(e.target.checked)}/>{v.changed?'已核对不同的资料或目标，同意在当前基准重建。':'已核对当前工程与参数。'}不沿用任何旧批准。</label>
       <button className="dPrimary" disabled={!agreed||!!busy} onClick={create}>创建委托，暂不执行 <ArrowRight size={14}/></button>
    </div>}
    {error&&<div role="alert" className="dCaution">{error}</div>}
   </div>
 </details>
}
