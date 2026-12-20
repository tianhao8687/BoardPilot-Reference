import React,{useEffect,useState} from 'react'
import {useApp} from './shared'
import {useDesk} from './Studio'
import {stamp} from './shared'
import {CandidateLinks} from './Candidate'
import {Displacement} from './SilkPreview'
import {Handoff,HandoffLine,HandoffMark} from './Handoff'
import {NativeQuestion,FollowUp} from './LiveTurn'
import './dialogTurn.css'

const fields={anchor:{label:'只附位号',nets:'本器件引脚和网络',neighbors:'网络和同网端点',sheet:'原理图页与行号',material:'报价料号与用量',usageSite:'单点装配用量',usageBoard:'整板同料位置与用量',stockBoard:'整板同料和可贴库存',routeBoard:'只查板端线路',routeConfig:'只查对应固件定义',routeBoth:'沿线路查固件定义',batchSite:'只查这处装配对照',batchBoard:'查已复核的整板差异'},silk:{position:'只附文字和原坐标'},pin:{net:'只附焊盘和网络',line:'只附固件原行',both:'焊盘和固件原行'},quote:{usage:'只附用量',stock:'只附库存与缺口',both:'用量和库存缺口'}}
function BatchSelection({title,item}){
 const {selected:t,count:c}=item
 return <span>
   {title} · {t.fitted==null?'实装范围待核':t.fitted?'列入':'不装'}
   {t.code?' · '+t.code:''}{t.pack?' · '+t.pack:''}
   {t.unit?<><br/>中心 ({t.mx}, {t.my}) {t.unit} · 元件原点 ({t.x}, {t.y}) {t.unit} · {t.side==='T'?'顶面':'底面'} {t.angle}°</>:<> · 坐标不可比，未附数值</>}
   {c&&<><br/>整板 {c.positions} 个位置 · 计划实装 {c.fitted} · 纯贴片 {c.smd}
     {!!c.manual.length&&<> · 非纯贴片 {c.manual.join('、')}</>}</>}
 </span>
}
export function Fields({fact:f}){
  return <div className="bdFact">
    {f.component&&<span>器件 {f.component}</span>}
    {f.assemblyCheck&&<BatchSelection title={f.assemblyCheck.scope==='site'?'仅本位置 · 本批':'已复核的整板范围 · 本批起点'} item={f.assemblyCheck}/>}
    {f.priorCheck&&<>
      <BatchSelection title="对照资料" item={f.priorCheck}/>
      <details><summary>查看 {f.priorCheck.results.length} 处装配差异和待核项</summary>
        {f.priorCheck.results.map(x=><div key={x.ref}>{x.ref} · {x.fields.length?x.fields.join('、'):x.unresolved.length?'待核实':'已查字段一致'}
          {x.movement.map(t=><div key={t.field}>{t.field} {t.delta>0?'+':''}{t.delta} {t.unit}</div>)}
          {!!x.unresolved.length&&<div>{x.unresolved.join('。')}</div>}</div>)}
        {f.priorCheck.outstanding?.map(d=><div key={d.ref+d.field}>{d.ref} {d.field} 仍未解除</div>)}
      </details>
    </>}
    {f.controller&&<span>{f.controller} · 默认映射 {f.branch}</span>}
    {f.paths?.map(x=><span key={x.signal}>{x.signal} · {x.from} → {x.net} → {x.to} · {x.port} · PCB 第 {x.fromLine}、{x.line} 行</span>)}
    {f.definitions?.map(x=><span key={x.signal}>{x.signal} · {x.file} 第 {x.line} 行 · {x.pin}</span>)}
    {f.connections?.map(n=><span key={n.line}>第 {n.line} 行 · {n.pin} 脚 / {n.net}</span>)}
    {f.usage&&<span>{f.code} · {f.scope==='site'?'只算这一处':'整板同料'} · 每板 {f.perBoard} 颗</span>}
    {f.usage?.map(t=><span key={t.ref}>{t.ref} · {t.fitted?'实装':'不装'} · 第 {t.line} 行</span>)}
    {f.inventory&&<span>{f.inventory.unknown?'可贴库存待核实':'可贴库存 '+f.inventory.available+' 颗 · '+f.inventory.quotedAt}</span>}
    {f.netPieces!=null&&<span>{f.boards} 块共 {f.netPieces} 颗{f.assemblyGap!=null?'，差 '+f.assemblyGap+' 颗':''}，未计损耗</span>}
    {f.sheet&&<span>{f.sheet.page} 第 {f.sheet.line} 行</span>}
    {f.material&&<span>{f.material.part} · 每板 {f.material.quantity} · 报价第 {f.material.line} 行</span>}
    {f.ends&&<span>{f.net} · {f.ends.map(e=>e.ref+'.'+e.pin).join('、')||'没有其他端点'}</span>}
    {f.adjacent?.map(n=><span key={n.net}>{n.net} · {n.ends.map(e=>e.ref+'.'+e.pin).join('、')}</span>)}
    {f.silk&&<span>{f.silk} · 顶层丝印 ({f.x}, {f.y}) mil · 画布零点，正向右和上</span>}
    {f.pad&&<span>{f.pad} · {f.net} · {f.port}</span>}
    {f.firmware&&<code>{f.firmware.file} 第 {f.firmware.line} 行　{f.firmware.text}</code>}
    {f.ref&&<span>{f.ref}{f.boards?' · '+f.boards+' 块':''} · 报价第 {f.line} 行</span>}
    {f.perBoard!=null&&<span>每板 {f.perBoard} 颗{f.demand!=null?' · 需要 '+f.demand+' 颗':''}</span>}
    {f.part&&<span>{f.part} · 库存 {f.stock}{f.gap!=null?' · 采购 '+f.order+' · 缺 '+f.gap+' 颗':''}</span>}
  </div>
}
function SendSources({c,choose}){
  const {api,p}=useApp()
  const {ui,group,flush}=useDesk()
  const [options,set]=useState({}),[preview,show]=useState(null)
  const [askTools,allow]=useState(false)
  const anchor=ui.refs.find(r=>r.type==='anchor')
  const active=!!anchor&&c.version!=='replay'
  const tools=c.tools&&(active?c.capabilities?.selection===true:askTools)
  const allowed=(!active||tools&&ui.refs.length===1)&&(c.capabilities?.attach!==false||tools)&&ui.refs.every(r=>fields[r.type]&&r.proof)
  const selection=ui.refs.map(r=>({proof:r.proof,mode:options[r.proof]||(r.type==='anchor'?active?(p.pcb?.some(x=>x.ref===r.ref&&/SCL|SDA/i.test(x.name))?'routeBoth':'nets'):'label':r.type==='pin'?'net':r.type==='silk'?'position':'usage')}))
  const key=JSON.stringify([group.thread.id,c.session,c.previous,ui.draft,selection,p.seq,tools])
  useEffect(()=>{
    if(!allowed)return
    let here=true
    async function load(){
      try{
        await flush()
        if(!here)return
        const value=await api('work',p.id,p.seq,{v:1,op:'previewDialog',provider:c.provider,thread:group.thread.id,requestId:crypto.randomUUID(),session:c.session,selection,...(tools?{tools:true}:{})})
        if(here)show({key,...value})
      }catch(e){if(here)show({key,error:e.message})}
    }
    load()
    return()=>{here=false}
  },[key,allowed])
  if(active&&!tools)return <p>还没有确认只读工具权限，{anchor.ref} 已留在本机。可先本机核对。</p>
  if(active&&ui.refs.length!==1)return <p>这轮只查一个器件。请移除其他引用，或留在本机核对。</p>
  if(c.capabilities?.attach===false&&!tools)return <p>此连接不接受附件。请移除引用后只发文字，或留在本机核对。</p>
  if(!allowed)return <p>暂时只能附精确焊盘、对应的固件行、单条报价和顶层文字。请移除其他引用，或留在本机核对。</p>
  const v=preview?.key===key?preview:null
  return <div className="bdPreview" aria-label="本轮附带资料">
    {active?<small>{anchor.origin==='editor'?'选自专业版窗口，每次查询前重核选区。':'只读本机快照，未连接实时选区。'}依据来自 {anchor.revision} 快照。</small>:
      c.tools?<label className="bdCheck"><input type="checkbox" checked={!!tools} onChange={e=>allow(e.target.checked)}/>允许本轮自主查询</label>:
      <small>自主查询未启用。可改为随消息附上字段。</small>}
    <b>{active?'允许 '+c.name+' 本轮查什么？':tools?'仅允许按需读取以下字段':'仅附这些字段'}</b>
    {ui.refs.map((r,i)=><div key={r.proof}>
      <label>{r.type==='pin'?r.ref+'.'+r.number:r.ref}
        <select aria-label={r.label+' 附带范围'} value={selection[i].mode} onChange={e=>set({...options,[r.proof]:e.target.value})}>
          {Object.entries(fields[r.type]).filter(([k])=>active?k!=='label':r.type!=='anchor'||tools||k==='label').map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {v?.facts&&!active&&<Fields fact={v.facts[i]}/>}
    </div>)}
    {!v?<span>正在本机核对…</span>:v.error?<span role="alert">{v.error}{active&&selection[0].mode==='routeBoth'&&v.error.includes('MISSING_INPUT')?' 可改选只查板端线路。':''}</span>:<>
      {tools&&ui.refs.some(r=>r.type==='anchor')&&<details><summary>展开全部可查字段和原行号</summary><code>{JSON.stringify(v.facts)}</code></details>}
      {tools?<span>{active?'先发问题、位号和上面选定的范围，按需查证。':'只先发正文。可查本轮对象。'}{v.tools.includes('propose_change')?'允许提出文字位移预览。':''}{v.tools.some(t=>['estimate_material','estimate_lot'].includes(t))?'可按明确板数试算。':''}不改工程、不下单。每次新开隔离会话。</span>:
        <><details><summary>查看实际发送字段</summary><code>{JSON.stringify(v.facts)}</code></details>
        <span>另附当前输入的正文。未授权读取其他内容。{v.fresh?'范围有变化，将使用新的空白会话。':''}</span></>}
      <button type="button" className="dPrimary" disabled={!ui.draft.trim()} onClick={()=>choose(c,v.fresh,{digest:v.digest,selection,...(tools?{tools:true}:{})})}>
        {ui.draft.trim()?active&&selection[0].mode==='routeBoth'?'允许查所连引脚和对应固件行':tools?'仅授权本轮查询':'本轮附上所选资料':'请先写下问题'}</button>
    </>}
  </div>
}
function sourceTarget(r,j,link){
  return {request:r.id,thread:r.thread,item:r.dialog.item,epoch:j.epoch,attempt:r.dialog.attempt,link}
}
function ResumeSummary({connection:c,choose}){
  const {assignments:a,ui,edit}=useDesk()
  const prior=a.list.find(x=>x.dialog?.attempt===c.previous)
  const j=prior?.items[0]?.attempts.find(x=>x.id===c.previous)
  const [shown,toggle]=useState(false)
  if(!j||j.restricted||j.state!=='returned'||!j.answer||!c.needsNew||c.lastScope!=='text'||ui.refs.length)return null
  const text='上次的问题\n'+j.context.text.slice(0,260)+'\n上次答复节选（未核验）\n'+j.answer.slice(0,360)
  const draft=text+'\n\n'+ui.draft
  return <>
    <button type="button" onClick={()=>toggle(!shown)}>{shown?'收起摘要':'预览接续摘要'}</button>
    {shown&&<div className="bdPreview">
      <div className="bdAnswer" style={{whiteSpace:'pre-wrap'}}>{text}</div>
      <small>只把以上节选放入草稿。请核对后再发送，不沿用旧许可。</small>
      <button type="button" disabled={draft.length>4000} onClick={()=>{edit({draft});choose(c,true)}}>带入新会话草稿</button>
    </div>}
  </>
}
export function DialogMenu({choose,close,composing,provider='codex',local,review}){
  const {assignments:a,pop,ui,edit,focusInput,group}=useDesk()
  const saved=group.turns.some(t=>t.kind==='check'&&(t.reply?.lotReview||t.reply?.batch||t.reply?.routes?.length||t.reply?.calculation))
  const claude=provider==='claude',name=claude?'Claude Code':'Codex'
  const c=a.connections?.[provider]||(!claude?a.dialog:null)
  if((local||a.owner?.provider&&a.owner.provider!==provider)&&c?.ready)return <Handoff key={provider+":"+c.session} target={c} close={close} composing={composing}/>
  return <>
    <strong>{name} 对话 · 预览{c?.version==='replay'?' · 模拟':''}</strong>
    {!c?.ready?<p role="status">{saved&&name+' 尚未连接。结果已留在本机。'}{c?.reason||'正在核对连接。'} 草稿仍在本机。</p>:<>
      <p>{c.alias} · {c.model} {c.effort||''} · {claude?c.version==='replay'?'模拟估算限额 $'+c.budgetUSD+'，不产生真实费用。':'独立 API，实际鉴权未验证。估算限额 $'+c.budgetUSD+'，实际账单可能超出。':'可能消耗额度，费用上限未知。'}{ui.refs.length?'仅使用本轮确认的字段。':'仅发正文。'}无文件和写入权限。</p>
      {saved&&!a.owner?.provider&&!c.active&&(a.handoffEnabled?<button type="button" onClick={review}>选择要带上的本机结果</button>:<p>核对结果已留在本机，尚未开放交接。</p>)}
      {c.active?<>{c.status==='unknown'?<>
        <p>上一轮结果未确认。可先查原记录，或另开会话，仅发送草稿正文。</p>
        <button disabled={!!ui.refs.length} onClick={()=>choose(c,true)}>使用新的空白会话</button>
      </>:c.control&&['sending','running','queued'].includes(c.status)?
        <button onClick={()=>choose(c,false)}>继续当前对话 · 只发文字</button>:<p>请先查看原消息的状态。</p>}</>:ui.refs.length?<SendSources c={c} choose={choose}/>:<>
        {(c.needsNew||c.lastScope&&c.lastScope!=='text')&&<p>原会话已结束或范围变化。只能新开空白会话，不搬运旧消息。</p>}
        {!c.needsNew&&(!c.lastScope||c.lastScope==='text')&&<button onClick={()=>choose(c,false)}>选择 {name} · 仅发正文</button>}
        <ResumeSummary connection={c} choose={choose}/>
        {c.previous&&<button onClick={()=>choose(c,true)}>新开空白 {name} 会话</button>}
      </>}
    </>}
    {claude&&<>
      {!c?.ready&&<button type="button" onClick={()=>{close();focusInput()}}>继续用当前助手</button>}
      <button disabled={!!a.busy||c?.active} onClick={()=>a.act('connectClaude',{consent:true})}>检查 Claude Code 连接</button>
      <small>{!c?.ready?'仅检查独立安装和 API 配置。不读取订阅登录，不发送问题。':!c.tools?'目前只可发送文字或所选摘录。':'工具只在本轮明确允许后调用。'}</small>
    </>}
    {!claude&&c?.allowed&&<>
      {!c.enabled&&<p>启用只检查账号。只有按下发送才把正文交给 Codex，可能消耗额度。同一范围可继续原对话，资料需另行确认。</p>}
      {!c.ready&&<button type="button" disabled={!!a.busy} onClick={()=>a.act('connectCodex',{enable:true,consent:true})}>{c.enabled?'重新检测 Codex':'启用 Codex 对话'}</button>}
      {c.ready&&<p role="status">{c.tools?'可查所选资料 · 受限预览':'可以聊天，暂时不能查板。'+c.queryReason}</p>}
      {c.canProbe&&c.ready&&!c.tools&&<button disabled={!!a.busy} onClick={()=>a.act('probeTools')}>连接查板工具</button>}
      {c.enabled&&!c.active&&<button type="button" disabled={!!a.busy} onClick={()=>a.act('connectCodex',{enable:false,consent:true})}>关闭 Codex 对话</button>}
    </>}
    <button onClick={()=>{close();pop('settings')}}>查看连接与资料</button>
    {!claude&&!c?.ready&&<button type="button" onClick={()=>{edit({model:''});close();focusInput()}}>本机查资料</button>}
    <button onClick={close}>取消</button>
  </>
}
const states={queued:'未发送 · 等待派发',sending:'正在连接',running:'正在回答',stopping:'正在停止',interrupted:'已停止',
  failed:'发送或回答失败',cancelled:'已取消 · 未发送',paused:'已暂停 · 未发送',unknown:'结果待核对 · 未自动重发',
  rejected:'回执未通过核对',superseded:'已返回，未采纳',returned:'已回答'}
const actions={estimate_lot:'核算装配用量',inspect_related:'沿关联查原件',propose_change:'提出丝印位移预览',find_objects:'查找获准对象',inspect_pin:'对照引脚',get_material:'查物料快照',estimate_material:'试算用量',denied:'已拦截'}
function RelatedLines({r,j,callKey,index,f}){
 const {inspection}=useDesk()
 const link=j.links?.find(x=>x.index===index&&x.kind==='anchor')
 if(!link)return null
 function line(edge,row,label){
   const related={callKey,edge,line:row.line}
   return <button type="button" key={edge+row.line} className="ixLink"
     onClick={e=>inspection.record(e.currentTarget,{...sourceTarget(r,j,link),related})}>{label} · 第 {row.line} 行</button>
 }
 return <div className="bpAnchorLinks">
   {[...f.assemblyCheck?.lines||[],...f.priorCheck?.lines||[]].map(t=>line('batch-'+t.field,t,
      {bom:'本批 BOM',position:'本批坐标',oldBom:'对照 BOM',oldPosition:'对照坐标',skipped:'不装清单'}[t.field]))}
   {f.paths?.map(t=>line('path',t,t.net+' · '+t.to+(j.dialog.readSelection?' / '+t.port:'')))}
   {f.definitions?.map(t=>line('definition',t,t.file+' · '+t.signal+(j.dialog.readSelection?' / '+t.pin:'')))}
   {f.connections?.map(t=>line('net',t,t.net+' / '+t.pin+' 脚'))}
   {f.ends?.map(t=>line('end',t,t.ref+'.'+t.pin))}
   {f.usage?.filter((t,i,rows)=>rows.findIndex(v=>v.line===t.line)===i).map(t=>line('bom',t,'BOM'))}
   {f.inventory?.line&&line('quote',f.inventory,'库存')}
   {f.sheet&&line('sheet',f.sheet,f.sheet.page)}
   {f.material&&line('material',f.material,'报价')}
 </div>
}
function ToolEvidence({j,r,stale}){
  const {showSilk}=useDesk()
  const calls=j.tools.calls
  const used=calls.filter(c=>c.index!=null&&c.output.status==='ok')
  return <section className="bdTools" aria-label="本机工具记录">
    {j.dialog?.readSelection&&<small>{j.provider==='codex'?'Codex':'Claude Code'} · {j.dialog.revision} 本机快照 · 只列本次实际调用</small>}
    <b>{stale?'旧版记录 · 请重新核对':used.length?'仅核对 '+j.links.map(x=>x.label).join('、'):'未获得可用的工程证据'}</b>
    {j.checkedQuery?.pins&&<div>{j.checkedQuery.pins.map(x=><span key={x.signal} className={x.match?'':'ixRisk'}>
       {x.signal} · 板端 {x.board} / 固件 {x.pin} · {x.match?'定义相符':'引脚不符'}　</span>)}</div>}
    {j.checkedQuery?.pending?.length>0&&<small>还需核实 {j.checkedQuery.pending.join('、')}</small>}
    {used.map(({callKey,index,output:f})=>f.preview?
      <div key={callKey}><strong>{f.silk} · 仅预览，未生成副本</strong>
        <Displacement preview={f}/>
        <button type="button" className="ixLink" onClick={()=>showSilk({job:f.preview})}>查看提案记录</button></div>:f.boardCount!=null?
      <div key={callKey}>{f.boardCount} 块 · 需采购 {f.orderPieces} 颗，库存 {f.stockPieces} 颗，缺 {f.shortagePieces} 颗。仅试算，未计损耗。</div>:
      <div key={callKey}><Fields fact={f}/><RelatedLines {...{r,j,callKey,index,f}}/>{f.state==='conflict'&&<b className="ixRisk">引脚仍有冲突</b>}</div>)}
    <small>{used.some(c=>c.output.assemblyCheck?.scope==='board')?'仅按获准的整板装配对照。':used.some(c=>c.output.usage&&c.output.scope==='board')?'仅按已授权的同料范围核算。':'没有检查整板，'}不能据此放行或视作已解决。{!used.length?'可改为附上所选摘录。':''}</small>
    {!!calls.length&&<details><summary>本轮工具调用 · {calls.length} 次</summary>
      {calls.map(c=><div key={c.callKey}>{actions[c.name]}{c.relation==='path'?' · 板端':c.relation==='definition'?' · 固件':''}{c.via?' · 沿用上一步编号':''} · {c.output.status==='ok'?'已返回':c.output.notice||'未提供资料'}</div>)}
    </details>}
  </section>
}
function SessionReceipt({j}){
  const x=j.receipt
  if(!x)return null
  const local=['cancelled','paused','queued'].includes(x.state)&&!x.nativeStart
  const note=j.restricted?'原账号受限。这里只保留本机状态。':x.origin==='ambiguous'?'旧记录无法唯一确认所属会话，仅保留查看。':
    x.origin==='restored'?'备份中的历史记录。发送许可没有恢复。':
    x.ack?'已核对原轮的回答和消息编号。':
    x.state==='unknown'?'未收到可信的结束回执，可能已发送，不会自动重试。':
    local?'尚未发出。':x.nativeStart?'已收到这一轮的启动回执。':'尚未确认对方收到消息。'
  return <details className="bdReceipt">
    <summary>核对记录</summary>
    {!j.restricted&&x.generation&&<div>{({main:'主对话',private:'单独追问',joint:'协作',tool:'本轮查询'})[x.purpose]} · 第 {x.generation} 次会话 · 第 {x.position} 轮</div>}
    <div>{note}</div>
    {!j.restricted&&j.provider==='claude'&&!local&&<div>{j.dialog?.host==='replay'?'模拟 · ':''}{j.cost==null?'费用未知':'客户端估算 $'+j.cost} · 估算限额 ${j.dialog.budgetUSD}</div>}
    <HandoffMark j={j}/>
    <small>{j.dialog?.host==='replay'?'模拟 · 未调用真实模型':local||j.restricted?'仅本机记录':x.usage!=null?'本轮报告 '+x.usage+' 个 token':'用量未提供'}</small>
  </details>
}
export function DialogTurn({r}){
  const {assignments:a,pop,edit,ui,focusInput,inspection}=useDesk()
  const t=r.items[0],j=t?.attempts?.find(x=>x.id===r.dialog.attempt)
  if(!j)return <p className="dCaution">原消息暂时无法读取，请刷新。</p>
  const state=a.stopping===j.id?'stopping':j.state
  const action=op=>a.act(op,{thread:r.thread,item:t.id,attempt:j.id,epoch:j.epoch})
  const active=['queued','running','sending'].includes(state)
  const text=j.context?.text
  return <article className="dTurn waAssignment bdTurn" data-request={r.id}>
    <section tabIndex={-1} data-item={t.id} data-attempt={j.id}>
      {!j.restricted&&<HandoffLine j={j}/>}
      {!j.restricted&&text&&<div className="dRequest bdQuestion">{text}</div>}
      <div className="bdMeta" role="status" data-phase={state}>{j.dialog?.host==='replay'?'模拟 · ':''}{j.provider==='claude'?'Claude Code':'Codex'}　{states[state]||'待核对'} · {stamp(j.created)}</div>
      {j.restricted?<p className="dCaution">已隐藏原账号的记录。请重新检测原账号。</p>:<>
        {j.live&&state==='running'&&<div className="bdAnswer bdStreaming" data-progress={j.live.progress}>{j.live.text}<small>正在生成，内容待确认</small></div>}
        {j.questions?.map(q=><NativeQuestion key={q.token} q={q} j={j}/>)}
        {j.followUps?.map(f=><FollowUp key={f.id+'-'+f.revision} f={f} j={j}/>)}
        {j.tools&&<ToolEvidence j={j} r={r} stale={t.state==='stale'}/>}
        {state==='returned'&&j.answer&&(j.dialog?.readSelection&&!j.checkedQuery?.complete?<details><summary>助手原话 · 依据不足，尚未核实</summary><div className="bdAnswer">{j.answer}</div></details>:j.comparison&&!j.tools?<details><summary>原始位移建议</summary><div className="bdAnswer">{j.answer}</div></details>:<div className="bdAnswer">{j.answer}</div>)}
         <CandidateLinks data={j.comparison}/>
        {j.links?.length>0&&<div className="bdSources">
          <small>{t.state==='stale'?'历史摘录 · 原件需重新核对':j.tools?'工具实际读取的来源':'随消息附带 · 未自主查板'}</small>
          {j.links.map(link=><button type="button" className="ixLink" key={link.index} data-source-index={link.index}
             onClick={e=>inspection.record(e.currentTarget,sourceTarget(r,j,link))}>{link.label}</button>)}
          {j.context.facts&&<details><summary>核对当时的摘录</summary>{j.context.facts.map((f,i)=><Fields key={i} fact={f}/>)}</details>}
        </div>}
        {j.archivedAnswer&&<details><summary>仅查看原回执</summary><div className="bdAnswer">{j.archivedAnswer}</div></details>}
        {j.reason&&<p className="dFine">{j.reason}</p>}
        {j.draftReturned&&<small>原文已放回草稿，没有再次发送。</small>}
        {state==='returned'&&<small>对话回答 · 未核验工程 · 未改板</small>}
      </>}
      <SessionReceipt j={j}/>
      {state==='unknown'&&!j.restricted&&j.controls?.inspect&&<p className="dFine">先核对原轮。无法继续时，可在输入框选择新会话，旧权限不会转交。</p>}
      <div className="dActions">
        {active&&!j.restricted&&!j.controls?.interrupt&&state!=='queued'&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>action('withdraw')}>仅停止接纳</button>}
        {active&&!j.restricted&&(j.controls?.interrupt||state==='queued')&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>action('interrupt')}>停止回答</button>}
        {state==='stopping'&&<small>等待本轮结束回执，记录保留。</small>}
        {state==='unknown'&&!j.restricted&&j.controls?.inspect&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>action('reconcile')}>核对原任务</button>}
        {(j.restricted||state==='failed')&&<button className="dLink" onClick={()=>pop('settings')}>查看连接</button>}
        {text&&!j.draftReturned&&['failed','cancelled','interrupted','rejected','unknown'].includes(state)&&<button type="button" className="dLink"
          onClick={()=>{edit({draft:ui.draft?ui.draft+'\n'+text:text});focusInput()}} disabled={ui.draft.length+text.length+(ui.draft?1:0)>4000}>取回原文到草稿</button>}
      </div>
    </section>
  </article>
}
export function DialogQueue({r,locate}){
  const t=r.tasks[0]
  return <div className="bdSources"><div className="dRow">
    <span>{states[t.phase]||'核对记录'} · {t.restricted?'原账号受限':r.dialog.mode==='query'?'只读查询':t.links?.length?'附带资料':'仅文字'}</span>
    <button className="dLink" data-queue-item={t.id} onClick={()=>locate(r,t.id)}>{r.archived?'恢复并回到原消息':'回到原消息'}</button>
    </div>
    {t.pending>0&&<small>有 {t.pending} 条待处理消息</small>}
    {t.waitingForUser>0&&<small>等你答复 · {t.waitingForUser} 项</small>}
    {t.links?.map(link=><button type="button" className="ixLink" key={link.proof} data-source-index={link.index}
       onClick={()=>locate(r,t.id,sourceTarget(r,t,link))}>{link.label}</button>)}
  </div>
}
