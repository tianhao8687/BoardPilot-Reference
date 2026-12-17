import React,{useEffect,useRef,useState}from'react'
import{Cpu,Download,RefreshCw,CheckCircle2,AlertTriangle}from'lucide-react'
import{useApp,short,stamp}from'./shared'
import './arm.css'

const state={proposed:'待批准',approved:'已批准',building:'正在构建',failed:'构建失败',review:'仅供评审',revoked:'已撤回',interrupted:'已中断'}
import{saveZip}from'./transfer.mjs'
export function ArmBuild({compact=false}){
 const {p}=useApp()
 if(!p.index)return null
 if(!p.files.fw||p.fw.name!=='board.h')return compact?null:<details className="armHint"><summary>STM32F103C8T6 · 诊断固件</summary>先在「变更」读取并确认已保存的专业版网表。导入 board.h 后选择编译分支。只支持默认 I²C 引脚和受限宏格式，其他固件仍可在下方做静态核对。</details>
 return <Builder key={p.id+'-'+p.seq} compact={compact}/>
}
function Builder({compact}){
 const {p,api,run,go,busy:globalBusy}=useApp()
 const [data,D]=useState(),[job,J]=useState(),[busy,B]=useState(''),[fault,F]=useState(''),[agree,A]=useState(false),[joint,H]=useState(false)
 const lock=useRef(false),alive=useRef(false),generation=useRef(0),timer=useRef()
 const call=(op,args={})=>api('fwBuild',p.id,p.seq,{v:1,op,requestId:crypto.randomUUID(),...args})
 async function refresh(selected){
   const g=++generation.current
   clearTimeout(timer.current)
   const d=await call('list')
   const key=selected||d.jobs[0]?.id
   const j=key?(await call('detail',{job:key})).job:null
   if(!alive.current||g!==generation.current)return
   D(d);J(j)
   if(j?.state==='building')timer.current=setTimeout(()=>refresh(key).catch(e=>F(e.message)),750)
 }
 useEffect(()=>{alive.current=true;refresh().catch(e=>F(e.message));return()=>{alive.current=false;clearTimeout(timer.current);generation.current++}},[])
 async function action(op,d={}){
   if(lock.current)return
   lock.current=true;B(op);F('');A(false)
   try{
     if(op==='list')await refresh(d.job)
     else{
       const r=await call(op,d)
       if(!alive.current)return
       if(op==='export')await saveZip(r)
       else await refresh(r.job||d.job)
     }
   }catch(e){if(alive.current)F(e.message)}
   finally{lock.current=false;if(alive.current)B('')}
 }
 const scope=job?{job:job.id,digest:job.digest,confirm:true}:{}
 const disabled=!!busy||!!globalBusy
 const ready=data?.config
 const input=job?.plan.input
 const attached=job?.plan.hardware
 const stale=job&&(input.seq!==p.seq||input.firmware!==p.files.fw.hash||attached&&attached.job!==data?.hardware?.job)
 const preview=mode=>action('preview',{mode,hardware:joint?data.hardware.job:null})
 return <section aria-label="诊断固件构建" className={'armBuild'+(compact?' armCompact':'')}>
  <header><Cpu size={17}/><b>固件与联合评审</b><button title="刷新构建记录" aria-label="刷新构建记录" disabled={disabled} onClick={()=>action('list')}><RefreshCw size={14}/></button></header>
  <div className="armInner">
   <div className="armControl">
    <p>STM32F103C8T6 · LQFP48 · 被动采样</p>
    {p.observation?.recorded&&<p>随附 12 月 17 日专业版网表，未连接现场。诊断配置故意对调 I²C1 两个引脚。</p>}
    <div className="armRow">{data?.options.map(t=><button key={t.key} disabled={disabled} aria-pressed={p.fw.target===t.key&&p.keep==='pcb'} onClick={()=>run('firmware',{target:t.key,keep:'pcb'},'已保留 PCB，目标已更新')}>{t.label}</button>)}</div>
    {data?.blocked&&<div className="armWarn">{data.blocked}</div>}
    {ready&&<>
      <div className="armGrid">{data.config.proof.pins.map(t=><button key={t.signal} title={t.sheet+' · '+t.sourceLine} onClick={()=>go('signals',{signal:t.net})}>
        <span>{t.net} · {t.ref}.{t.pin}</span><b>{t.source.pin}{t.match?' ✓':' → '+t.port}</b><small>board.h · L{t.source.line}　手册 p.{t.page}</small>
      </button>)}</div>
      <p>图纸和 PCB 已核对。按原厂默认复用表判断，未测通信。</p>
      {!data.profile&&<button onClick={()=>go('signals')}>查看静态差异和补丁</button>}
      {data.hardware?.job?<label><input type="checkbox" checked={joint} onChange={e=>H(e.target.checked)}/>含已重开硬件 {short(data.hardware.job)} · {data.hardware.ops.map(t=>t.name).join('、')}</label>:<p>{data.hardware?.blocked||'需要联合评审时，先在「变更」制作几何副本，再刷新。'}</p>}
      <div className="armRow"><button disabled={disabled||!data.profile} onClick={()=>preview('baseline')}>预览原配置</button><button className="armMain" disabled={disabled||!data.profile||!data.config.changes.length} onClick={()=>preview('repair')}>预览修正</button></div>
    </>}
   </div>
   <div className="armResult">
    {!!data?.jobs.length&&<select aria-label="构建历史" disabled={disabled} value={job?.id||''} onChange={e=>action('list',{job:e.target.value})}>
      {data.jobs.map(t=><option value={t.id} key={t.id}>{state[t.state]} · {t.mode==='repair'?'修正':'原配置'} · {stamp(t.created)} · {short(t.id)}</option>)}
    </select>}
    {!job&&<p>预览后可逐行查看差异。编译只在新目录使用内置诊断程序，不运行工程脚本。</p>}
    {job&&<>
      <b>{attached?'联合评审':'固件评审'} · {input.key} · {state[job.state]}</b>
      <p>{input.changes.length?'只改 board.h 的 '+input.changes.length+' 行':'原样编译，不改配置'}{attached?'，包含硬件副本 '+short(attached.hash):'，不带硬件文件'}。</p>
      {input.changes.length>0&&<div className="armPatch">{input.changes.map(t=><div key={t.line}><del>{t.line} − {t.from}</del><ins>{t.line} + {t.to}</ins></div>)}</div>}
      {stale&&<div className="armWarn">旧版本仅供查阅，需重新生成候选。</div>}
      <details><summary>授权范围与版本</summary><p>工程 {input.board}　版本 {input.revision} / {input.variant}<br/>原配置 {short(input.firmware)} → {short(input.result)}<br/>编译器 {short(job.plan.profile.tools.gcc)}　提案 {short(job.digest)}<br/>{job.plan.exec} {job.plan.output}</p></details>
      {!stale&&job.state==='proposed'&&<>
        <label><input type="checkbox" checked={agree} onChange={e=>A(e.target.checked)}/>确认本次范围和新副本，批准有效期 5 分钟</label>
        <button className="armMain" disabled={disabled||!agree} onClick={()=>action('approve',scope)}>批准本次构建</button>
      </>}
      {!stale&&job.state==='approved'&&<button className="armMain" disabled={disabled} onClick={()=>action('execute',{...scope,approval:job.grant.id})}>在新目录编译</button>}
      {['proposed','approved','building'].includes(job.state)&&<button disabled={disabled} onClick={()=>action('revoke',scope)}>撤回本次构建</button>}
      {job.reason&&<div role="status" className={job.state==='review'?'armPass':'armWarn'}>{job.state==='review'?<CheckCircle2 size={15}/>:<AlertTriangle size={15}/>}{job.reason}</div>}
      {!!job.log?.length&&<details open={job.state==='failed'}><summary>编译日志 · {job.log.length} 步</summary><pre>{job.log.map(c=>[c.name+' '+c.args.join(' ')+' → '+c.code,c.text].join('\n')).join('\n')}</pre></details>}
      {job.artifact&&<>
        <p>GCC {job.artifact.review.firmware.version} · {job.artifact.review.firmware.pins}<br/>SHA-256 {short(job.artifact.hash)} · {Math.ceil(job.artifact.bytes/1024)} KB</p>
        {attached&&<p>硬件规则问题 {attached.drc.known?attached.drc.after:'未知'} 项。保留评审限制，未获生产许可。</p>}
        {!stale&&<button disabled={disabled} onClick={()=>action('export',{job:job.id})}><Download size={14}/>下载{attached?'联合':'固件'}评审包</button>}
      </>}
    </>}
   </div>
  </div>
  {fault&&<div className="armWarn" role="alert">{fault}</div>}
 </section>
}
