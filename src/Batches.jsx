import React,{useEffect,useRef,useState} from 'react'
import {Download,Paperclip} from 'lucide-react'
import {useDesk} from './Studio'
import {useApp,stamp} from './shared'
import {saveZip} from './transfer.mjs'
import './batches.css'

const labels={bom:'本批 BOM',position:'本批坐标',oldBom:'对照 BOM',oldPosition:'对照坐标',skipped:'不装清单'}
const message=e=>e.message.replace(/^[A-Z_]+ · /,'')
const human=s=>s===true?'是':s===false?'否':String(s)
const short=id=>id?id.slice(0,12):'待补'
const delta=d=>d.field+'　'+human(d.from)+' → '+human(d.to)+(d.unit?' mm（'+(d.delta>0?'+':'')+d.delta+' mm）':'')
function Site({row:x,open}){
 return <div className="bpBatchItem">
   <div><b>{x.ref}</b>　{x.status==='changed'?'有变化':x.status==='pending'?'待核对':'已查字段一致'}</div>
   {x.changes.map(c=><div key={c.key} className="bpBatchChange">{delta(c)}</div>)}
   {x.notes.map(t=><small key={t}>{t}</small>)}
   {x.files.length>0&&<span>需重出或复核　{x.files.join('、')}</span>}
   {open&&<div className="bpAnchorLinks">{Object.entries(x.lines).map(([field,line])=>line?
      <button type="button" key={field} className="ixLink" onClick={e=>open(e.currentTarget,field,x.ref)}>
        {labels[field]} 第 {line} 行</button>:null)}</div>}
 </div>
}
function Outcome({v,open}){
 const c=v.count,r=v.rows[0],d=v.diff
 const other=v.rows.slice(1).filter(t=>t.changes.length).map(t=>t.ref)
 const title=v.state==='changed'?v.affected+' 个位置有变化':v.state==='pending'?'还有 '+v.pending+' 处待核对':
    v.scope==='site'?'仅 '+v.ref+' 已查字段一致':'已查字段一致，仍需工艺复核'
 return <div className="bpBatchBody">
   <strong className={v.affected?'bpBatchChange':''}>{title}</strong>
   <small>本批 {v.current.revision} / {v.current.variant} · 对照 {v.prior.name||'来源待补'}{v.prior.variant?' / '+v.prior.variant:''}</small>
   {c&&<p>{c.positions} 个位置 · BOM {c.lines} 行 · {c.smd} 处纯贴片标记<br/>
     计划实装 {c.fitted} 处{c.notFitted?' · 不装 '+c.notFitted+' 处':''}
     {!!c.manualTotal&&<><br/>{c.manual.join('、')}{c.manualTotal>c.manual.length?' 等':''} 为非纯贴片标记，另核工艺。</>}</p>}
   {d&&<div className="bpBatchDiff">
     {!!d.cleared.length&&<b>已复核消除　{d.cleared.map(x=>x.ref+' '+x.field).join('、')}{d.clearedTotal>d.cleared.length?' 等 '+d.clearedTotal+' 项':''}</b>}
     {d.open>0&&<span>仍有 {d.open} 项差异</span>}
     {d.added>0&&<span>本次新发现 {d.added} 项</span>}
     {d.unverified>0&&<span>{d.unverified} 项证据不足，未解除　{d.outstanding.map(x=>x.ref+' '+x.field).join('、')}{d.unverified>d.outstanding.length?' 等':''}</span>}
   </div>}
   {!!other.length&&<span className="bpBatchChange">其他变化位号　{other.slice(0,8).join('、')}{v.affected-Number(!!r.changes.length)>8?' 等，详见清单':''}</span>}
   <Site row={r} open={open}/>
   {v.rows.length>1&&<details><summary>其余位置 · 先看变化和待核项</summary>
     {v.rows.slice(1).map(x=><Site key={x.ref} row={x} open={open}/>)}
     {v.rows.length<v.total&&<p>完整 {v.total} 处请查看下载清单。</p>}</details>}
   {v.follow.map(t=><small key={t}>{t}</small>)}
   <small>{v.limits.bare}</small><small>{v.limits.assembly}</small>
   <details><summary>核对来源和坐标约定</summary>
     <small>{v.prior.kind==='package'?'装配评审包内清单已核对':'用户选择的本机表格'} · {v.prior.revision||'版次待确认'} · {v.prior.at?stamp(v.prior.at):'时间待确认'}</small>
     <small>上批{v.prior.scope==='complete'?'声明覆盖全部实装项':'覆盖范围待核'}。仅当单板、同原点、无镜像、EDA 旋转与毫米制 Mid / Ref 定义都可比才计算偏移。</small>
     <small>设计与制板文件的摘要　只用于找回对应版本，不能据此批准返单。</small>
     <small>本批 PCB {short(v.current.pcb)} · 制板原件 {short(v.current.gerber)}</small>
     <small>对照 PCB {short(v.prior.pcb)} · 制板原件 {short(v.prior.gerber)}</small>
     {v.prior.reviewGerber&&<small>上批评审包内制板文件 {short(v.prior.reviewGerber)} · 与制板原件分开记录</small>}
     {Object.entries(v.tables).map(([k,t])=><small key={k}>{labels[k]} · {t.name} · {t.hash.slice(0,12)}</small>)}
   </details>
 </div>
}
function readFile(file){
 if(!file)return null
 if(file.size>(/\.zip$/i.test(file.name)?8*1024*1024:3000000))throw Error('评审包限 8 MiB，单张表格限 3 MB。')
 return new Promise((yes,no)=>{
   const r=new FileReader()
   r.onload=()=>yes({name:file.name,base64:String(r.result).split(',')[1]})
   r.onerror=()=>no(Error('资料读取失败，原件未改动。'))
   r.readAsDataURL(file)
 })
}
const body=(g,r,t,scope)=>({thread:g.thread.id,stamp:g.stamp,source:g.source,scope,
   ...t?{origin:t.id,expected:t.batchProof}:{citation:r}})
function Form({item,turn,close}){
 const {api,p}=useApp()
 const {manage,group}=useDesk()
 const [files,pick]=useState({}),[bundle,mode]=useState(false)
 const [rev,label]=useState(''),[variant,name]=useState('')
 const [verified,bind]=useState(false),[full,cover]=useState(false),[basis,same]=useState(false)
 const [pending,wait]=useState(false),[issue,warn]=useState(''),[result,show]=useState(null)
 const lock=useRef(false),active=useRef(true)
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
 const mark=useRef(null)
 useEffect(()=>{
   if(mark.current&&(result||issue))mark.current.scrollIntoView({block:'nearest'})
 },[result,issue])
 const old=turn?.reply.batch
 const base=body(group,item,turn,old?.scope||'site')
 const update=fn=>e=>{warn('');show(null);fn(e)}
 const field=(k,title)=><label className="bpBatchFile">{title}
    <input type="file" accept={k==='archive'?'.zip':'.csv,.tsv,.txt'} onChange={update(e=>pick({...files,[k]:e.target.files[0]}))}/></label>
 async function submit(){
   if(lock.current)return
   lock.current=true;wait(true);warn('')
   try{
     if(result){
       const done=await manage('keepBatch',{...base,input:result.input,confirm:true,proof:result.proof})
       if(done?.addedTurn&&active.current)close()
       return
     }
     const at=Math.max(files.bom?.lastModified||0,files.position?.lastModified||0)
     const input=bundle?{archive:await readFile(files.archive)}:{
       bom:await readFile(files.bom),position:await readFile(files.position),
       source:{name:rev.trim(),revision:rev.trim(),variant:variant.trim(),at:at?new Date(at).toISOString():null,
         ...verified?{board:p.board,doc:p.g.doc}:{},scope:full?'complete':'partial',
         ...basis?{unit:'mm',origin:'pcb',frame:'single',view:'direct',point:'mid-ref',angle:'eda'}:{}}}
     if(!active.current)return
     const r=await api('thread',p.id,p.seq,{op:'previewBatch',...base,input})
     if(active.current)show({...r,input})
   }catch(e){if(active.current)warn(message(e))}
   finally{lock.current=false;if(active.current)wait(false)}
 }
 const available=bundle?files.archive:files.bom||files.position
 return <section className="bpBatchForm" aria-label="装配对照资料">
   <div className="bpBatchTitle"><b>{turn?'复核修订稿':'对照上批装配'} · {item.ref}</b>
      <button disabled={pending} type="button" className="dLink" onClick={close}>收起</button></div>
   <fieldset disabled={pending}>
     {bundle?field('archive','装配评审包 ZIP'):<>
       <div className="bpBatchGrid">{field('bom','物料表 BOM')}{field('position','坐标表')}</div>
       <div className="bpBatchGrid">
         <label>来源与版次<input type="text" placeholder="如 首批 A2" maxLength={80} value={rev} onChange={update(e=>label(e.target.value))}/></label>
         <label>装配版本<input type="text" placeholder="如 标准版" maxLength={64} value={variant} onChange={update(e=>name(e.target.value))}/></label>
       </div>
       <label><input type="checkbox" checked={verified} onChange={update(e=>bind(e.target.checked))}/>核实来自当前板和图页 · {p.index?.boardName||p.slot||p.board}</label>
       <label><input type="checkbox" checked={full} onChange={update(e=>cover(e.target.checked))}/>两表覆盖全部实装位置</label>
       <label><input type="checkbox" checked={basis} onChange={update(e=>same(e.target.checked))}/>确认同原点的单板、无镜像，毫米、旋转和吸取中心均用 EDA 原始约定</label>
       <small>不确定的条件可留空。有 Revision 列请填写原值。时间取所选文件最后修改时间，工厂记录另核。</small>
     </>}
     <button className="dLink" type="button" onClick={update(()=>{mode(!bundle);pick({})})}>{bundle?'改用两张表格':'已有装配评审包？选 ZIP'}</button>
     {(result||issue)&&<div ref={mark} className="bpBatchPreview" aria-live="polite">
       {result&&<Outcome v={result.value}/>}
       {issue&&<p role="alert">{issue}</p>}
     </div>}
     <small>仅本机核对。确认后原资料与结果保存在本机，不改工程。</small>
     <button type="button" className="bpBatchSubmit" disabled={!available} onClick={submit}>
       {pending?'核对中…':result?'保留本次对照':'预览变化'}</button>
   </fieldset>
 </section>
}

export function BatchAction({item,turn}){
 const {group}=useDesk()
 const [editing,set]=useState(false)
 if(!editing)return <button className="dLink" type="button" onClick={()=>set(true)}>{turn?'复核修订稿':'对照上批装配'}</button>
 return <Form key={group.thread.id+group.stamp} item={item} turn={turn} close={()=>set(false)}/>
}
export function BatchReview({turn}){
 const {api,p}=useApp()
 const {group,manage,cite,inspection}=useDesk()
 const [busy,wait]=useState(false),[issue,warn]=useState('')
 const r=turn.reply.batch,item=turn.refs[0],lock=useRef(false)
 const active=useRef(true)
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
 async function perform(fn){
   if(lock.current)return
   lock.current=true;wait(true);warn('')
   try{await fn()}catch(e){if(active.current)warn(message(e))}
   finally{lock.current=false;if(active.current)wait(false)}
 }
 const refresh=scope=>perform(async()=>{
    const b=body(group,item,turn,scope)
    const {proof}=await api('thread',p.id,p.seq,{...b,op:'previewBatch'})
    if(active.current)await manage('keepBatch',{...b,confirm:true,proof})
 })
 const download=()=>perform(async()=>{
   const result=await api('thread',p.id,p.seq,{op:'exportBatch',thread:group.thread.id,stamp:group.stamp,
      turn:turn.id,proof:turn.batchProof,confirm:true})
   if(active.current)await saveZip(result)
 })
 const open=(el,field,ref)=>inspection.inspect(el,[{kind:'batch',turn:turn.id,expected:turn.batchProof,field,ref,key:labels[field]}],0,'open',null,true)
 return <section className="bpOutcome bpBatchReview" aria-label={r.ref+' 装配对照'}>
   {turn.batchStale&&<p className="bpBatchChange">历史记录 · 已有更新，原行可查。</p>}
   <Outcome v={r} open={open}/>
   <div className="bpAnchorLinks">
     {!turn.batchStale&&r.scope==='site'&&<button type="button" className="dLink" disabled={busy} onClick={()=>refresh('board')}>继续查整板</button>}
     <button type="button" className="dLink" disabled={busy} onClick={download}><Download size={14}/> 下载{turn.batchStale?'历史':'本批'}变化清单</button>
     {turn.batchStale?<button className="dLink" type="button" disabled={busy} onClick={()=>refresh(r.scope)}>按当前资料复查</button>:
       <button type="button" className="dLink" disabled={busy} onClick={()=>cite(item,group.thread.id,()=>active.current)}><Paperclip size={14}/> 引用这次对照</button>}
   </div>
   <BatchAction item={item} turn={turn}/>
   {issue&&<p role="alert">{issue}</p>}
 </section>
}
export function BatchOriginal({value:v}){
 const r=v.record
 return <section className="ixDetail ixFull bpBatchOriginal" aria-label="装配对照原件">
    <b>{r.file} · 第 {r.line} 行</b>
    <small>{r.revision} / {r.variant} · {r.at?stamp(r.at):'时间待核'}</small>
    {v.archive&&<p className="bpBatchChange">历史快照，保留当时的原行。</p>}
    <pre>{r.text}</pre>
    <details><summary>原表列名和文件摘要</summary><pre>{r.head}</pre><code>{r.hash}</code></details>
 </section>
}
