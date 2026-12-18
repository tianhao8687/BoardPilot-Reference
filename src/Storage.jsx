import React,{useRef,useState} from 'react'
import {Database,ShieldCheck,ChevronDown} from 'lucide-react'
import {Button} from './shared'

const name=s=>s.kind==='postgres'?'PostgreSQL '+s.version+' · '+s.database+' · 本机端口 '+s.port:'SQLite · 本机文件'
const commitText={postgres:'备份并切换到 PostgreSQL',sqlite:'备份并转到新 SQLite 副本',backup:'备份并重新打开'}

export function Storage({storage,backup,call,commit,expanded=false}){
  const [form,edit]=useState(false),[error,warn]=useState(''),[pending,wait]=useState(false),[preview,show]=useState(null)
  const [recent,remember]=useState(null),[readOnly,view]=useState('')
  const pg=storage.kind==='postgres',fields=useRef(null)
  function clear(){
    if(fields.current)fields.current.elements.password.value=''
    edit(false)
    view('')
    warn('')
    show(null)
  }
  async function inspect(action){
    if(pending)return
    warn('')
    wait(true)
    try{
      let connection
      if(action==='postgres'){
        const el=fields.current.elements
        connection={host:'127.0.0.1',database:el.database.value.trim(),port:Number(el.port.value),user:el.user.value.trim(),password:el.password.value}
        el.password.value=''
      }
      const result=await call('storagePreview',{action,connection})
      show(result)
      edit(false)
    }catch(e){warn(e.message+' 当前仍使用 '+storage.name+'。')}
    finally{wait(false)}
  }
  async function review(){
    if(pending)return
    if(readOnly)return view('')
    wait(true)
    try{view((await call('viewBackup',{receipt:recent.receipt})).html)}
    catch(e){warn(e.message)}
    finally{wait(false)}
  }
  const totals=preview?.totals
  return <details open={expanded} className="bpStorage" onToggle={e=>{
    if(e.target!==e.currentTarget)return
    if(!e.currentTarget.open)clear()
    else call('backupInfo').then(remember).catch(e=>warn(e.message))
  }}>
    <summary><Database size={16}/>当前存储 <b>{name(storage)}</b><span>高级设置 <ChevronDown size={15}/></span></summary>
    {error&&<p className="bpUpgradeFault" role="alert">{error}</p>}
    {recent?.at&&<div className="bpUpdateActions">
      <Button disabled={pending} onClick={review}>{readOnly?'关闭只读副本':'查看上次备份'}</Button>
      <small>{new Date(recent.at).toLocaleString()} · 已核验</small>
    </div>}
    {readOnly&&<iframe title="备份只读副本" sandbox="" style={{width:'100%',height:'53vh',border:0}} srcDoc={readOnly}/>}
    {storage.connected===false?<p className="bpUpgradeFault" role="alert">PostgreSQL 已断开。已暂存的文字可在原连接恢复后核对。没有改用 SQLite。</p>:<>
      {preview?<div className="bpStorageReview">
        <b><ShieldCheck size={17}/>{preview.action==='postgres'?'已验证空数据库':preview.action==='backup'?'即将备份当前工作区':'将保留 PostgreSQL 上的最新工作'}</b>
        {preview.to&&<p>目标　<strong>{name(preview.to)}</strong></p>}
        <p>本次包含 {totals.projects} 个项目、{totals.threads} 段对话、{totals.messages} 条消息、{totals.requests} 份委托和 {totals.attachments} 份附件与工作文件。</p>
        <p>本机备份　<code>{preview.backup}</code></p>
        <p>先保存草稿，暂停编辑，核对完成后自动重启。原数据保留，旧授权会停止，未决任务不会重发。</p>
        <div className="bpUpdateActions">
          <Button tone="primary" onClick={()=>commit(preview.token)}>{commitText[preview.action]}</Button>
          <Button onClick={clear}>取消</Button>
        </div>
      </div>:form?<form ref={fields} autoComplete="off" onSubmit={e=>{e.preventDefault();inspect('postgres')}}>
        <p>复制到这台电脑上独立的 PostgreSQL 16 或以上空库。先验证目标，确认后才会写入。</p>
        <div className="bpDbFields">
          <label>本机端口<input required name="port" type="number" min="1024" max="65535" placeholder="填独立实例的端口"/></label>
          <label>数据库名<input required name="database" maxLength={63} autoComplete="off"/></label>
          <label>用户名<input required name="user" maxLength={63} autoComplete="off"/></label>
          <label>密码<input required type="password" name="password" maxLength={1024} autoComplete="new-password"/></label>
        </div>
        <small>仅连接 127.0.0.1。连接凭据由当前 Windows 账户加密保护，备份不含凭据。</small>
        <div className="bpUpdateActions">
          <Button type="submit" disabled={pending} tone="primary">验证连接与空库</Button>
          <Button disabled={pending} onClick={clear}>取消</Button>
        </div>
      </form>:<>
        <p>{pg?'工程数据写入 PostgreSQL，附件保存在本机。转回 SQLite 时，会把最新工作复制到新目录。':'个人使用无需配置。版本更新会自动接着上次的工作。'}</p>
        {pg&&backup&&<p>最近备份　<code>{backup}</code></p>}
        <div className="bpUpdateActions">
          <Button disabled={pending} onClick={()=>inspect('backup')}>备份当前资料</Button>
          <Button disabled={pending} onClick={()=>edit(true)}>{pg?'复制到独立 PostgreSQL 新库':'配置 PostgreSQL'}</Button>
          {pg&&<Button disabled={pending} onClick={()=>inspect('sqlite')}>转回 SQLite</Button>}
        </div>
      </>}
      {pending&&<p role="status">正在检查当前资料和目标…</p>}
    </>}
  </details>
}
