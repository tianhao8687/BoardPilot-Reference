import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,FilePlus2} from 'lucide-react'
import {useApp,bytes64,short} from './shared'
import {useDesk} from './Studio'
import {requestedBus} from '../core/signal-scope.mjs'
import './materials.css'

export function Materials({r}){
 const {assignments:a}=useDesk()
 const [show,setShow]=useState('')
 const anchor=useRef(null)
 if(r.successor||r.nativeOrder||r.workflow)return null
 const wanted=role=>r.items?.some(t=>t.role===role&&!t.inherited&&t.provider!=='human'&&['blocked','stale','checking','failed'].includes(t.state))
 const signal=r.turn?r.turn.reply.needSignals:wanted('signal')
 const supply=r.turn?r.turn.reply.needQuote:wanted('procurement')
 if(!signal&&!supply)return null
 function open(e,key){anchor.current=e.currentTarget;setShow(key)}
 function close(){setShow('');requestAnimationFrame(()=>anchor.current?.focus({preventScroll:true}))}
 return <div className="bpMaterials">
   {!show&&<>
     {signal&&<div className="bpTask"><span>{typeof signal==='string'?signal:'核对固件目标和网络'}</span>
       <button className="dOutline" disabled={!!a.busy} onClick={e=>open(e,'signal')}><FilePlus2 size={15}/>补固件配置</button></div>}
     {supply&&<div className="bpTask"><span>{typeof supply==='string'?supply:'核对本版物料与报价'}</span>
       <button className="dOutline" disabled={!!a.busy} onClick={e=>open(e,'price')}><FilePlus2 size={15}/>补报价表</button></div>}
     {signal&&supply&&<button className="dLink" disabled={!!a.busy} onClick={e=>open(e,'both')}>同时补两项</button>}
   </>}
   {show&&<InputReview key={r.id+show} r={r} signal={show!=='price'} supply={show!=='signal'} close={close}/>}
 </div>
}
function InputReview({r,signal,supply,close}){
 const {p}=useApp()
 const {assignments:a,savedVersion}=useDesk()
 const dialog=useRef(),alive=useRef(true),lock=useRef(false)
 const [data,setData]=useState(null),[fault,setFault]=useState(''),[busy,setBusy]=useState(false)
 const [target,setTarget]=useState(''),[controller,setController]=useState(''),[nets,setNets]=useState([])
 const [files,setFiles]=useState({}),[ready,setReady]=useState(null)
 const bus=requestedBus(r.plan.source)
 const active=data?.branches?.find(v=>v.key===target)
 const custom=!!files.fw||!data?.branches?.length
 const changed=!!(files.parts||files.fw||target||controller||nets.length)
 const original=r.plan.source
 const question=!!r.turn
 const requested=bus.controllers.length===1?bus.controllers[0]:''
 const chosen=active||(!target&&data?.branches?.find(v=>v.key===data.target))
 const correct=data?.branches?.filter(v=>v.controller===requested&&!v.issue)||[]
 const mismatch=signal&&!custom&&!!chosen&&!!requested&&chosen.controller!==requested
 const wrong=signal&&(mismatch||bus.controllers.length>1||!custom&&!!active?.issue)
 function choose(key){setTarget(key);setFault('')}
 useEffect(()=>{
   const el=dialog.current
   el?.focus({preventScroll:true})
   el?.scrollIntoView({block:'start'})
 },[!!ready])
 useEffect(()=>{
   const el=dialog.current
   const target=el?.querySelector('[role="alert"]')||el
   if(data||fault)target?.scrollIntoView({block:mismatch?'center':'nearest'})
 },[!!data,!!mismatch,fault])
 useEffect(()=>{
    alive.current=true
    a.remote('inputs').then(value=>{if(alive.current)setData(value)}).catch(e=>{if(alive.current)setFault(e.message)})
    return ()=>{alive.current=false}
 },[])
 const select=k=>e=>{
   const file=e.currentTarget.files[0]
   if(k==='fw'){setTarget('');setController('');setNets([])}
   setFiles(x=>({...x,[k]:file}))
   setFault('')
 }
 function exit(){if(!lock.current)close()}
 async function proceed(){
    if(lock.current||!changed||wrong)return
    lock.current=true;setBusy(true);setFault('')
    try{
       if(ready){
          if(!Number.isInteger(await savedVersion()))throw Error('草稿尚未保存，请返回原委托处理保存冲突。')
          const done=await a.act(question?'commitQuestion':'commitInputs',{...ready.payload,ticket:ready.ticket,requestId:ready.requestId,confirm:true})
          if(done){close();return}
          if(alive.current)setFault('未收到保存确认。请先刷新检查原委托，避免另建重复任务。')
          return
       }
       const materials={}
       for(const [k,file]of Object.entries(files))if(file){
         if(!file.size||file.size>(k==='fw'?600000:4000000))throw Error('请选择非空文件。配置最多 600 KB，报价最多 4 MB。')
         materials[k]={name:file.name,base64:await bytes64(file)}
       }
       if(target)materials.target=target.trim()
       if(custom&&controller)materials.controller=controller
       if(custom&&nets.length)materials.nets=nets
       const payload={base:a.base,previous:r.id,materials}
       const {review,ticket}=await a.remote(question?'reviewQuestion':'reviewInputs',payload)
       if(alive.current){
          setReady({review,ticket,payload,requestId:crypto.randomUUID()})

       }
    }catch(e){if(alive.current)setFault(e.message||'不能读取资料，请重新选择。')}
    finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const review=ready?.review
 return <section ref={dialog} className="bpInputDialog" aria-label="补充委托资料" tabIndex={-1}
   onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(ready)setReady(null);else exit()}}}>
    <h4>{ready?'确认这次资料更新':signal&&supply?'补固件和报价':signal?'补固件配置':'补报价表'}</h4>
    <div className="waForm">
     <small>{p.name}　/　{p.slot||p.board} · Rev.{p.rev}　/　{question?'问题':'委托'} {short(r.id)}</small>
     <details><summary>查看原文</summary><div className="bpInputQuote">{original}</div></details>
     {!data&&!fault&&<div role="status">正在读取当前工程…</div>}
     <div hidden={!!ready} className="bpInputSections">
     {data&&signal&&<section>
       <h4>固件与引脚</h4>
       <small>{p.fw.name||'尚无配置'}　{p.fw.target?'当前目标 '+p.fw.target:'尚未选定目标'}{bus.controllers.length?'　原文指定 '+bus.controllers.join('、'):''}</small>
       {custom?<label>构建目标<input aria-label="本次构建目标" value={target} placeholder={p.fw.target||'按配置填写，如 BP_I2C1'} onChange={e=>setTarget(e.target.value)} maxLength={90}/></label>
       :<label>构建目标<select aria-label="本次构建目标" value={target} onChange={e=>choose(e.target.value)}>
         <option value="">先保留现状</option>
         {data.branches.map(v=><option key={v.key} value={v.key}>{v.key}　{v.nets.join(' / ')||'待核对'}</option>)}
       </select></label>}
       {signal&&!custom&&requested&&(!chosen||mismatch)&&<div className="bpCompare" role={mismatch?'alert':'status'}>
          <b>原文要求 {requested}，{chosen?'当前选择 '+chosen.controller:'还没有选择配置'}。</b>
          {data.branches.filter(v=>v.key===chosen?.key||v.controller===requested).map(v=><div key={v.key}>
            {v.controller}　{v.nets.join(' / ')||'缺端点'}　{v.lines?.length?'第 '+v.lines.join('、')+' 行':''}
          </div>)}
          {correct.length===1?<button className="dOutline" onClick={()=>choose(correct[0].key)}>选择 {requested} 对应配置</button>:
            <span>请先核对构建目标或替换配置文件。</span>}
       </div>}
       {active&&!custom&&!mismatch&&<small className={active.issue?'waAlert':''}>{active.issue||
         '按原生网表绑定 '+active.nets.join('、')+'。只更新构建目标，不改源码。'}</small>}
       {bus.controllers.length>1&&<small role="alert">原文含多个控制器，请拆成单条总线问题。</small>}
       {custom&&!files.fw&&data.controllers.length>0&&<label>控制器<select aria-label="本次控制器" value={controller} onChange={e=>setController(e.target.value)}>
         <option value="">按当前配置</option>{data.controllers.map(c=><option key={c}>{c}</option>)}
       </select></label>}
       {custom&&data.choices.length>0&&<fieldset><legend>需要重选时，指定一对 SDA 和 SCL</legend><div>{data.choices.map(n=><label key={n}><input type="checkbox" disabled={!nets.includes(n)&&nets.length>=2} checked={nets.includes(n)} onChange={e=>setNets(e.target.checked?[...nets,n]:nets.filter(x=>x!==n))}/>{n}</label>)}</div></fieldset>}
       <details open={!p.fw.name||undefined}><summary>{p.fw.name?'替换引脚配置文件':'添加引脚配置文件'}</summary>
        <input type="file" aria-label="引脚配置文件" accept=".h,.ioc,.txt" onChange={select('fw')}/>
        <small>仅解析文本。不会编译、烧录或执行附带脚本。</small>
       </details>
     </section>}
     {data&&supply&&<section>
       <h4>物料与报价</h4>
       <small>{p.files.parts?'现有 '+p.files.parts.name+'。上传将替换整张表，原版留档。':'请选择本版物料表。'}　{r.plan.supply?.targets?.join('、')}</small>
       <label>报价 CSV<input aria-label="补充报价 CSV" type="file" accept=".csv" onChange={select('parts')}/></label>
       <small>沿用原数量和装配规则。可只补报价，固件稍后再核对。</small>
     </section>}
     </div>
     {review&&<div className="bpInputSections">
       {review.selection&&<section>
         <h4>引脚选区</h4>
         <div><b>{review.priorTarget||'未指定'} → {review.target}</b></div>
         <div>{review.selection.controller}　{review.selection.nets.join('、')}　配置第 {review.selection.lines.join('、')} 行</div>
       </section>}
       {review.files.map(f=><section key={f.kind}>
          <h4>{f.kind==='parts'?'报价':'引脚配置'} · {f.name}</h4>
          <small>{f.prior?'旧版 '+short(f.prior)+' 将归档。':'本版新增。'}文件摘要 {short(f.hash)}</small>
          {f.kind==='parts'&&review.quote.map((q,i)=><div key={i} className="bpInputFigures">
             <b>{q.ref} · {q.lot} {q.unit}</b>
             {q.rows.map((t,j)=><div key={j}>
               <div>{t.part}　需求 {t.demand} · 库存 {t.stock??'未知'} · {t.availability}</div>
               <small>第 {t.line} 行　{t.source||'报价来源未填'}</small>
             </div>)}
          </div>)}
       </section>)}
       {review.candidateCleared&&<small className="waAlert">新表不含原候选，需重新比较。</small>}
       {!!review.requiresReview.length&&<div className="dCaution">仍需处理　{review.requiresReview.join('、')}</div>}
       <small>{question?'确认后保存资料并重新核对原问题，草稿保留。':'确认后保存资料并接续原委托，按依赖重新检查。'}外发和改板仍需另行批准。</small>
     </div>}
     {!ready&&<small>预览只在本机解析，不保存文件、不执行任务。</small>}
     {(fault||a.warn)&&<div className="dCaution" role="alert">{fault||a.warn}</div>}
     <div className="dActions">
       <button className="dLink" disabled={busy} onClick={()=>{if(ready){setReady(null);setFault('')}else exit()}}><ArrowLeft size={14}/>{ready?'返回修改':'取消'}</button>
       <span className="dGrow"/>
       <button className="dPrimary" disabled={!changed||!!wrong||busy||!!a.busy||!a.base} onClick={proceed}>{busy?'正在核对…':ready?(question?'保存并重新核对':'保存并接续原委托'):'预览资料变化'}<ArrowRight size={14}/></button>
     </div>
    </div>
 </section>
}
