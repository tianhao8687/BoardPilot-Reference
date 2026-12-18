import React,{useState} from 'react'
import {FolderOpen,ArrowRight} from 'lucide-react'
import {ctx,Button} from './shared'
import {IntakeDialog} from './Intake'
import './first-open.css'

export function FirstOpen({api,enter,fatal}){
  const [open,set]=useState(false),[error,warn]=useState(''),[busy,lock]=useState(false)
  const [draft,write]=useState('')
  async function begin(op,archive){
    if(busy)return
    lock(true)
    warn('')
    try{
      const result=await api('firstProject',null,0,{op,archive,draft})
      await enter(result)
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  return <main className="bpFirst">
    <header><img src="/logo.svg" alt="" width="32" height="32"/> BoardPilot</header>
    <section>
      <h1>从工程或一个问题开始</h1>
      <p>打开嘉立创工程目录或 ZIP，也可以先试用教学板。原文件保持不变。</p>
      <div className="bpFirstActions">
        <Button icon={FolderOpen} tone="primary" disabled={busy} onClick={()=>{warn('');set(true)}}>打开工程</Button>
        <Button icon={ArrowRight} disabled={busy} onClick={()=>begin('example')}>试用示例</Button>
      </div>
      <div className="bpFirstDraft">
        <label htmlFor="first-question">还没有工程？先写下问题</label>
        <textarea id="first-question" rows={2} maxLength={4000} value={draft} disabled={busy}
          onChange={e=>write(e.target.value)} placeholder="例如，上电前要找原设计者确认哪些事？"/>
        <div><small>默认本机查资料。草稿不外发，连接 Codex 后由你决定是否发送。</small>
          <Button disabled={busy||!draft.trim()} onClick={()=>begin('question')}>带入对话</Button></div>
      </div>
      {(error||fatal)&&<p role="alert">{error||fatal} <button onClick={()=>location.reload()}>重新打开</button></p>}
    </section>
    {open&&<ctx.Provider value={{busy,close:()=>{if(!busy)set(false)},notice:error?{err:true,text:error}:null,
      inspect:(cmd,body)=>api(cmd,null,0,body),run:(_,args)=>begin('archive',args)}}>
      <IntakeDialog/>
    </ctx.Provider>}
  </main>
}
