import React,{useEffect,useState,useRef}from'react'
import{Layers,Download,RefreshCw,AlertTriangle,CheckCircle2}from'lucide-react'
import{useApp,short,stamp}from'./shared'
import{saveZip}from'./transfer.mjs'
import './arm.css'
import {Pilot} from './Pilot'
import './production.css'
const csvRefs=s=>s.trim()?s.trim().split(/[,，、;\s]+/).filter(Boolean):[]
async function bytes(file){
 if(file.size>8*1024*1024)throw Error('请选择 8 MiB 以内的评审包')
 return new Promise((resolve,reject)=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result.split(',')[1])
    r.onerror=()=>reject(Error('无法读取文件'))
    r.readAsDataURL(file)
 })
}
export function Production(){
 const {p,api,busy:globalBusy,desk,showTools,nav,load:refreshApp}=useApp()
 const [data,set]=useState(),[job,J]=useState(''),[fault,F]=useState(''),[busy,B]=useState('')
 const [saved,S]=useState(false),[entry,E]=useState(''),[name,N]=useState(''),[note,T]=useState(''),[skip,K]=useState('')
 const [proposal,P]=useState(null),[agree,A]=useState(false),[result,R]=useState(null),[filter,Q]=useState('')
 const lock=useRef(false),alive=useRef(false)
 const act=(op,args={})=>api('population',p.id,p.seq,{op,v:1,requestId:crypto.randomUUID(),...args})
 const clear=()=>{P(null);A(false);R(null);F('')}
 async function run(label,fn){
   if(lock.current)return
   lock.current=true;B(label);F('')
   try{await fn()}catch(e){if(alive.current)F(e.message)}finally{lock.current=false;if(alive.current)B('')}
 }
 function load(d,init=false,selected=''){
   if(!alive.current)return
   set(d);J(selected||(init&&d.history.find(t=>t.id===nav?.assembly)?.id)||d.history[0]?.id||'')
   if(init){clear();K(d.required.join(', '));N(d.required.length?'当前装配':'全部装配');T('')}
 }
 useEffect(()=>{
   alive.current=true
   let valid=true
   act('list').then(d=>{if(valid)load(d,true)}).catch(e=>{if(valid)F(e.message)})
   return()=>{valid=false;alive.current=false}
 },[])
 const c=data?.capture,disabled=!!busy||globalBusy
 const input={name,note,dnp:csvRefs(skip),receipt:c?.id}
 const capture=mode=>run('正在读取原件',async()=>{
    clear();S(false)
    const d=await act('capture',{mode,confirm:true,...(mode==='live'?{entry,saved}:{})})
    load(d,true)
 })
 const preview=()=>run('逐项核对',async()=>{clear();const d=await act('preview',input);if(alive.current){P(d.plan);Q('')}})
 const issue=()=>run('生成装配资料',async()=>{
    A(false);R(null)
    const {job}=await act('export',{...input,digest:proposal.digest,confirm:true})
    load(await act('list'),false,job.id)
    await saveZip(await act('download',{job:job.id}))
 })
 function upload(type,file){
    if(!file)return
    R(null)
    run('核对来件',async()=>{
       if(type!=='zip'&&file.size>3000000)throw Error('请使用 3 MB 以内的 UTF-8 表格')
       const r=type==='zip'?await act('verify',{job,base64:await bytes(file)}):await act('compare',{...input,digest:proposal.digest,type,contents:await file.text()})
       if(alive.current)R({...r,file:file.name,type})
    })
 }
 function pick(label,type){
    return <label className="mfgPick">{label}<input type="file" accept={type==='zip'?'.zip':'.csv'} disabled={disabled} onChange={e=>{upload(type,e.target.files[0]);e.target.value=''}}/></label>
 }
 const selected=data?.history.find(t=>t.id===job)
 const rows=proposal?.rows.filter(t=>(t.ref+' '+t.pack+' '+t.mpn).toLowerCase().includes(filter.trim().toLowerCase()))
 const example=data?.archive&&!data.required.length
 return <section className="armBuild mfgReview" aria-label="装配变体">
  <header><Layers size={17}/><b>装配变体</b><small>同板核对 · 仅供评审</small>
   <button aria-label="刷新装配状态" disabled={disabled} onClick={()=>run('刷新',async()=>load(await act('list'),true))}><RefreshCw size={14}/></button></header>
  {fault&&<div className="armWarn" role="alert"><AlertTriangle size={15}/>{fault}</div>}
  {busy&&<div role="status">{busy}…</div>}
  {data?.reason&&<div className="armWarn">{data.reason}</div>}
  {data&&<div className="armInner">
    <div className="armControl">
     <b>1　核对数据来源</b>
     {c&&<div className={data.current?'armPass':'armWarn'}>
       <b>{!data.current?'已过期 · ':''}{c.mode==='archive'?'专业版历史记录':'专业版直接读取'} · {c.count} 个位号</b>
       <div>{stamp(c.at)} · v{c.version}</div>
       <div>{c.connected} 个连接端点 · {c.drc.violations} 处违规 · {c.drc.rats} 条飞线</div></div>}
     {!data.current&&<p>先用「变更」核对原理图和 PCB。读取制造资料只打开隔离副本，不保存源工程。</p>}
     {!data.current&&data.archive&&<><button className="armMain" disabled={disabled} onClick={()=>capture('archive')}>载入专业版历史导出</button>
       <small>仅限本例同一版本 · {stamp(data.archive.at)} · 无需启动专业版</small></>}
     <details open={!data.archive&&!data.current}>
       <summary>从已保存的 .eprj3 重新读取</summary>
       <div className="armControl">
        <input aria-label="已保存的工程路径" value={entry} disabled={disabled} placeholder="本机完整 .eprj3 路径" onChange={e=>{S(false);E(e.target.value)}}/>
        <label><input type="checkbox" checked={saved} disabled={disabled} onChange={e=>S(e.target.checked)}/>我已保存关闭原工程，允许在本机复制完整目录，用专业版读取 BOM、坐标、制板图与规则结果。</label>
        <div className="armRow"><button disabled={disabled||!saved||!entry.trim()} onClick={()=>capture('live')}>从专业版读取</button>
        <button onClick={()=>{showTools(false);desk.current.changes?.()}}>核对工程版本</button></div>
       </div>
     </details>
     {data.current&&<>
       <b>2　指定装配差异</b>
       {example&&<div className="armRow">
          <button disabled={disabled} onClick={()=>{clear();K('');N('全部装配');T('按此版原生 BOM 全部装配，供首轮装配核对')}}>全部装配</button>
          <button disabled={disabled} onClick={()=>{clear();K('LED1, R7');N('无指示灯');T('评估省去指示灯和串联电阻的装配清单，须另核对功能与钢网')}}>去掉指示灯</button></div>}
       <label className="mfgText">装配名称<input value={name} disabled={disabled} maxLength={40} onChange={e=>{clear();N(e.target.value)}}/></label>
       <label className="mfgText">不装位号<input value={skip} disabled={disabled} onChange={e=>{clear();K(e.target.value)}} placeholder="用逗号分隔，留空即全部装配"/></label>
       {data.required.length>0&&<small>项目已指定不装，须保留 {data.required.join('、')}</small>}
       <label className="mfgText">变体依据<textarea value={note} rows={2} disabled={disabled} maxLength={300} onChange={e=>{clear();T(e.target.value)}} placeholder="为何调整，如何验收"/></label>
       <button disabled={disabled||!name.trim()||!note.trim()} onClick={preview}>核对装配清单</button>
     </>}
    </div>
    <div className="armResult">
      <b>3　复核并导出</b>
      {!proposal?<p>对照原生网表、物料表、坐标和制板图。逐项检查位号、封装、角度、面别和不装清单后，生成独立 ZIP。</p>:<>
       <div className="mfgNumbers">{[['实装',proposal.fitted],['其中纯贴片',proposal.smt],['需人工核对',proposal.manual.length],['不装',proposal.dnp.length]].map(([k,v])=><div key={k}><strong>{v}</strong><small>{k}</small></div>)}</div>
       <p>{p.rev} / {proposal.name} · {proposal.layers.length} 个制板图层 · {short(proposal.digest)}</p>
       {proposal.manual.length>0&&<p>非纯贴片件 {proposal.manual.join('、')}</p>}
       {proposal.dnp.length>0&&<div className="armWarn">不装 {proposal.dnp.join('、')}。此包不含钢网，须重建并复核开口。</div>}
       <details><summary>逐个检查 {proposal.total} 个位号和坐标</summary>
          <input type="search" value={filter} placeholder="搜索位号、料号、封装" aria-label="筛选装配明细" onChange={e=>Q(e.target.value)}/>
          <div className="mfgTable"><table><thead><tr><th>位号</th><th>器件</th><th>坐标 mm</th><th>面 / 角</th></tr></thead><tbody>
          {rows.map(t=><tr key={t.id}><td><b>{t.ref}</b><br/>{!t.fitted?'不装':t.smd?'贴片':'人工'}</td><td>{t.mpn}<br/>{t.pack}</td><td>{t.x}, {t.y}<br/>源行 {t.pcbLine}</td><td>{t.side==='T'?'顶面':'底面'}<br/>{t.angle}°</td></tr>)}
          </tbody></table>{!rows.length&&<p>没有匹配项</p>}</div></details>
       <label><input type="checkbox" checked={agree} disabled={disabled} onChange={e=>A(e.target.checked)}/>已核对 {proposal.name} 的位号、面别、工艺和不装清单，仅导出评审资料。</label>
       <button className="armMain" disabled={disabled||!agree} onClick={issue}><Download size={15}/>导出装配评审包</button>
       <div className="armRow">{pick('比对坐标 CSV','position')}{pick('比对 BOM','bom')}</div>
       <small>比对当前预览与已导出的 position.csv 或 BOM.csv。</small>
      </>}
      {selected&&<>
       <b>核对已导出的 ZIP</b>
       <select value={job} disabled={disabled} aria-label="装配历史" onChange={e=>{J(e.target.value);R(null)}}>{data.history.map(t=><option value={t.id} key={t.id}>{t.current?'':'存档 · '}{t.name} · {t.revision} · {stamp(t.created)}</option>)}</select>
       <small>{selected.fitted} 件 · {selected.mode==='archive'?'历史原件':'直接读取'} · SHA-256 {selected.sha256}</small>
       <div className="armRow"><button disabled={disabled} onClick={()=>run('下载',async()=>saveZip(await act('download',{job})))}>下载原包</button>{pick('核验整包','zip')}</div>
      </>}
      {result&&<div role="status" className={result.status==='matched'?'armPass':'armWarn'}>
       {result.status==='matched'?<><CheckCircle2 size={15}/>与{result.type==='zip'?'所选历史文件':'当前装配预览'}一致</>:<>已拦截 · {result.reason||result.count+' 处差异'}</>}
       <div>{result.file}</div>
       {result.issues?.map((v,i)=><div key={i}>{v.ref} · {v.field}{v.line?' · 第 '+v.line+' 行':''}</div>)}
       {result.count>100&&<small>只显示前 100 项，请修正后重试</small>}
      </div>}
    </div>
  </div>}
  {selected&&<Pilot key={selected.id} selected={selected} online={data.current} disabled={disabled}
    act={act} readFile={bytes} initial={nav?.assembly===selected.id?nav?.pilot:null} updateAgenda={()=>alive.current&&refreshApp(p.id)} onBuild={()=>{showTools(false);desk.current.changes?.()}}/>}
 </section>
}
