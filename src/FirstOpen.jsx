import React,{useState} from 'react'
import {FolderOpen,ArrowRight} from 'lucide-react'
import {ctx,Button} from './shared'
import {IntakeDialog} from './Intake'
import './first-open.css'

export function FirstOpen({api,enter,fatal}){
  const [open,set]=useState(false),[error,warn]=useState(''),[busy,lock]=useState(false)
  async function begin(op,archive){
    if(busy)return
    lock(true)
    warn('')
    try{
      const result=await api('firstProject',null,0,{op,archive})
      await enter(result)
    }catch(e){warn(e.message)}
    finally{lock(false)}
  }
  return <main className="bpFirst">
    <header><img src="/logo.svg" alt="" width="32" height="32"/> BoardPilot</header>
    <section>
      <h1>打开你的第一个工程</h1>
      <p>从嘉立创工程目录或 ZIP 开始。先在本机预览，原文件保持不变。</p>
      <div className="bpFirstActions">
        <Button icon={FolderOpen} tone="primary" disabled={busy} onClick={()=>{warn('');set(true)}}>打开工程</Button>
        <Button icon={ArrowRight} disabled={busy} onClick={()=>begin('example')}>试用示例</Button>
      </div>
      {(error||fatal)&&<p role="alert">{error||fatal} <button onClick={()=>location.reload()}>重新打开</button></p>}
    </section>
    {open&&<ctx.Provider value={{busy,close:()=>{if(!busy)set(false)},notice:error?{err:true,text:error}:null,
      inspect:(cmd,body)=>api(cmd,null,0,body),run:(_,args)=>begin('archive',args)}}>
      <IntakeDialog/>
    </ctx.Provider>}
  </main>
}
