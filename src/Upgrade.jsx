import React,{useState,useEffect,useRef} from 'react'
import {RefreshCw,FolderOpen,ArrowUpCircle} from 'lucide-react'
import {useApp,Button,bytes64} from './shared'
import './upgrade.css'
import {Storage} from './Storage'

const format=v=>v?'v'+v:'未检查'
const newer=(a,b)=>a&&a.localeCompare(b,'en',{numeric:true})>0
const pause=ms=>new Promise(r=>setTimeout(r,ms))
export async function waitForSwitch(session){
  const start=Date.now()
  while(Date.now()-start<240000){
    await pause(420)
    try{
      const res=await fetch('/ready',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(1900)})
      if(!res.ok)continue
      const status=await res.json()
      if(status.session===session&&status.ready){location.replace('/');return}
    }catch{/* The server deliberately releases its port during handoff. */}
  }
  throw Error('还未收到新工作台的核对结果。请查看启动窗口，确认当前版本后重新连接。')
}
function Summary({notice}){
  if(!notice)return null
  const {totals:w,warnings:x}=notice
  return <section className={'bpUpdateReceipt'+(notice.ok?'':' bpUpgradeFault')} role={notice.ok?'status':'alert'}>
    <b>{notice.text}</b>
    {w&&<details><summary>查看核对结果</summary>
      <p>{w.projects} 个项目 · {w.threads} 段对话 · {w.messages} 条消息 · {w.drafts} 份草稿 · {w.attachments} 份附件与工作文件 · {w.requests} 份委托</p>
      <p>已核对身份、内容、引用和偏好。{notice.mode==='converted'?'旧资料已在独立副本中转换。':notice.mode==='postgres'?'已核对 PostgreSQL 记录和独立工程文件。':notice.mode==='returned'?'新副本已包含切换前的工作。':'资料格式兼容，沿用原库。'}</p>
      {!notice.position&&<p>旧版未保存的临时视野、文字选区无法找回，已回到上次保存的位置。</p>}
      {!!x.expired&&<p>{x.expired} 条报价已过期。保留历史记录，采购前请更新。</p>}
      {!!x.drift&&<p>{x.drift} 个工程上次检测到外部原件变化。请核对已保存的版次，旧批准不可继续使用。</p>}
      {!!x.snapshots&&<p>工程附件沿用本地快照。未自动检查或覆盖外部原件，重连后请复核变化。</p>}
      {!!x.unconfirmed&&<p>{x.unconfirmed} 条未决结果需在原渠道对账，没有重发。</p>}
      <p>历史授权不会执行。使用外部账号或写入前需要重新核验。</p>
      {notice.backup&&<p>本机备份　<code>{notice.backup}</code></p>}
    </details>}
  </section>
}
export function Upgrade(){
  const {api,p,desk,close,dialog}=useApp()
  const [state,set]=useState(null),[step,show]=useState(''),[error,warn]=useState('')
  const picker=useRef(),active=useRef(true)
  const call=(op,args={})=>api('updates',p.id,p.seq,{op,...args})
  useEffect(()=>{
    active.current=true
    let timer
    const refresh=()=>call('status').then(r=>{
      if(active.current){set(r);if(r.phase)timer=setTimeout(refresh,680)}
    }).catch(e=>warn(e.message))
    const pending=desk.current.preparingVersion
    if(pending){
      show('正在准备新版')
      pending.then(r=>{if(active.current)set(r)})
        .catch(e=>{if(active.current)warn(e.message)})
        .finally(()=>{if(active.current)show('')})
    }else refresh()
    return ()=>{active.current=false;clearTimeout(timer)}
  },[])
  async function run(op,file){
    if(step||desk.current.switching||desk.current.preparingVersion)return
    let sent=false
    warn('')
    try{
      const zip=op==='local'
      if(zip&&(!file||file.size>24*1024*1024))throw Error('请选择 24 MB 以内的正式版 ZIP 文件')
      let r=state
      const storage=op==='storageMove'
      if(!storage&&(op!=='switch'||!r.prepared||newer(r.published,r.prepared))){
        show(zip?'正在校验并准备本地包':op==='check'?'正在检查官方版本':'正在准备新版')
        // Reopening the dialog during file encoding must follow the same operation.
        const pending=(async()=>call(op==='switch'?'prepare':op,zip?{zip:await bytes64(file)}:{}))()
        desk.current.preparingVersion=pending
        try{r=await pending}finally{delete desk.current.preparingVersion}
        if(!active.current)return
        set(r)
        if(r.failure||op!=='switch')return
      }
      desk.current.switching=true
      show('正在保存最后的草稿')
      const point=await desk.current.checkpoint?.()
      if(!point)throw Error('尚未保存当前工作，已暂缓切换。请先处理保存冲突再重试。')
      const {session}=storage?await call(op,{...point,token:file}):await call('switch',{...point,versionTo:r.prepared})
      sent=true
      show(storage?'正在备份、核对资料并重启工作台':'正在备份资料并核对新版')
      await waitForSwitch(session)
    }catch(e){
      warn(e.message)
      if(sent)desk.current.reconnect=true
    }finally{
      if(active.current){desk.current.switching=false;show('')}
    }
  }
  const available=state&&(newer(state.published,state.prepared||state.running.version)?state.published:state.prepared)
  const bad=error||state?.failure
  const waiting=step||state?.phase
  return <section className="bpUpgrade" aria-label="版本与更新">
    <div className="bpVersions">
      <span>正在运行 <b>{format(state?.running?.version||process.env.BOARDPILOT_VERSION)}</b></span>
      <span>已发布 <b>{state?.published?format(state.published):state?.online===false?'离线未检查':'未检查'}</b></span>
      <span>已准备 <b>{state?.prepared?format(state.prepared):'无待装版本'}</b></span>
    </div>
    {waiting?<p role="status">{waiting}…</p>:<>
      {!available&&<Summary notice={state?.notice}/>}
      {available&&state?.notice?.ok===false&&<Summary notice={state.notice}/>}
      {bad&&<p className="bpUpgradeFault" role="alert">{bad}</p>}
      {state&&!state.managed&&<p>此实例未通过启动入口运行。请先保存并正常关闭，再从启动工作台进入。</p>}
      {available&&<p>发现 <strong>{format(available)}</strong>。更新后会保留项目、对话和设置。切换前会先备份。</p>}
      {state?.published&&!available&&!bad&&<p>已在使用最新的稳定版。</p>}
      <div className="bpUpdateActions">
        {desk.current.reconnect?<Button onClick={()=>location.reload()}>重新连接</Button>:state?.managed&&<>
          {available&&<><Button icon={ArrowUpCircle} tone="primary" onClick={()=>run('switch')}>更新并重启</Button>
            <Button onClick={close}>稍后</Button></>}
          {state.online&&<Button icon={RefreshCw} onClick={()=>run('check')}>{bad?'重试检查':'检查更新'}</Button>}
          {newer(state.published,state.prepared||state.running.version)&&<Button onClick={()=>run('prepare')}>先准备新版</Button>}
          <Button icon={FolderOpen} onClick={()=>picker.current?.click()}>{bad&&!state.online?'重新选择本地包':'选择本地更新包'}</Button>
        </>}
      </div>
      {state?.managed&&<small>{state.online?'仅在点击检查时访问 GitHub。':'离线模式。'} 本地包只在本机校验，准备完成前可关闭此窗口继续工作。</small>}
    </>}
    {state?.managed&&state.storage&&!waiting&&!desk.current.reconnect&&<Storage expanded={dialog?.section==='backup'} storage={state.storage} backup={state.backup} call={call} commit={token=>run('storageMove',token)}/>}
    <input type="file" ref={picker} accept=".zip" aria-label="本地更新包" hidden onChange={e=>{
      const f=e.target.files[0];e.target.value='';if(f)run('local',f)
    }}/>
  </section>
}
