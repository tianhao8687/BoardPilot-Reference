import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { useApp } from './shared'

export function useThreads(active) {
  const {p,desk,api,toast,load,nativeJob,jumpTicket}=useApp()
  const [group,put]=useState(null), [fault,fail]=useState(''), [saving,stage]=useState(''), [index,render]=useState(0)
  const ownReply=useRef(null)
  const current=useRef(null), buffers=useRef(new Map()), order=useRef(0), alive=useRef(true), pending=useRef(false)
  const latest=useRef(p); latest.current=p
  const request=(cmd,body)=>api(cmd,p.id,latest.current.seq,body)
  const entry=()=>buffers.current.get(current.current)
  const bump=()=>{if(alive.current) render(i=>i+1)}
  const error=(e)=>{if(alive.current){fail(e.message);toast(e.message,true)}}
  function ingest(result) {
    const t=result.thread
    let b=buffers.current.get(t.id)
    if (!b || (!b.dirty && !b.sending && !b.error && b.version<t.version)) {
      b={ui:t.ui,id:t.id,version:t.version,dirty:false,chain:Promise.resolve()}
      buffers.current.set(t.id,b)
    }
    b.draftTicket=result.draftTicket
    b.writer??=crypto.randomUUID()
    current.current=t.id
    desk.current.current={project:p.id,id:t.id}
    put(result)
    stage(b.local|| (b.error?'保存冲突':b.dirty?'保存中':'已保存'))
    if(result.draftRestored)toast('已接回本机草稿，未发送。')
    fail(b.error||'')
  }
  async function refresh(thread,select=false,params={}) {
    const ticket=++order.current
    try{
      const data=await request('threads',{thread,select,...params})
      if(alive.current && ticket===order.current)ingest(data)
      return data
    } catch(e){if(ticket===order.current)error(e)}
  }
  async function reconnect(){
    const b=entry()
    if(!b?.local||b.dirty||b.sending||pending.current||b.retrying)return
    b.retrying=true
    try{
      const before=b.ui
      if(b.local==='未保存'){
        b.dirty=true
        await flush(b)
        if(b.local==='未保存'||b.error||!b.local)return
      }
      const data=await request('recoverDraft',{thread:b.id,draftTicket:b.draftTicket})
      if(!alive.current||b!==entry()||before!==b.ui||b.dirty||b.sending)return
      if(data.thread.id!==b.id||data.draftTicket!==b.draftTicket)return
      const preserved=x=>x.draft===b.ui.draft&&JSON.stringify(x.refs)===JSON.stringify(b.ui.refs)
      if(!preserved(data.thread.ui)&&!data.alternates?.some(preserved))return
      buffers.current.delete(b.id)
      ingest(data)
      if(data.alternates?.length)toast('两处都有新内容，两份草稿已保留。')
    }catch{}finally{b.retrying=false}
  }
  useEffect(()=>{
    if(saving!=='已保存在本机')return
    const retry=setInterval(reconnect,4200)
    return ()=>clearInterval(retry)
  },[saving,group?.thread.id])
  function flush(b=entry()) {
    if(!b)return Promise.resolve()
    clearTimeout(b.timer)
    if(!b.dirty || b.error&&!b.local)return b.chain
    b.dirty=false
    const ui=b.ui
    b.chain=b.chain.then(async()=>{
      if(b.error&&!b.local)return
      b.sending=true
      try{
        const data=await request('thread',{op:'save',thread:b.id,version:b.version,ui,
          ...b.draftTicket?{draftTicket:b.draftTicket,writer:b.writer}:{}})
        if('localDraft' in data){
          b.local=data.localDraft?'已保存在本机':'未保存'
          b.error=data.localDraft?'正在等原连接恢复。文字已保存在本机，未发送。':data.reason+'，草稿未保存。请先另存。'
          if(alive.current&&current.current===b.id&&!b.dirty&&b.ui===ui){stage(b.local);fail(b.error)}
          return
        }
        b.local=null
        b.error=null
        if(alive.current&&current.current===b.id)fail('')
        b.version=data.version
        if(alive.current && current.current===b.id && !b.dirty && b.ui===ui)stage('已保存')
      }catch(e){
        b.local=b.draftTicket?'未保存':null
        b.error=b.local?'未确认保存，请先另存草稿。'+e.message:e.message
        if(current.current===b.id&&alive.current){stage(b.local||'保存冲突');fail(b.error)}
      } finally {b.sending=false}
    })
    return b.chain
  }
  async function saveForSwitch(){
    if(pending.current||!entry())return null
    const t=current.current
    const entries=[...buffers.current.values()]
    await Promise.all(entries.map(b=>flush(b)))
    if(t!==current.current||pending.current||entries.some(b=>b.error||b.dirty||b.sending))return null
    return {thread:t,version:entry().version,draft:entry().ui.draft}
  }
  async function savedVersion(){
    const b=entry()
    if(!b)return null
    await flush(b)
    return current.current===b.id&&!b.error&&!b.dirty&&!b.sending?b.version:null
  }
  function edit(change,wait=0,id=current.current) {
    const b=buffers.current.get(id)
    if(!b)return
    const delta=typeof change==='function'?change(b.ui):change
    if(!delta)return
    b.ui={...b.ui,...delta}
    b.dirty=true
    if(id===current.current){bump();if(!b.error||b.local)stage('保存中')}
    clearTimeout(b.timer)
    if(wait)b.timer=setTimeout(()=>flush(b),wait)
    else flush(b)
  }
  async function change(tid) {
    if(tid===current.current)return
    const b=entry()
    if (pending.current || b?.error) return toast('请先保留当前草稿或等待本轮操作完成。',true)
    await flush(b)
    if(!b?.error)await refresh(tid,true)
  }
  async function manage(op,opts={}) {
    const b=entry()
    if(!b || pending.current)return
    try{
      pending.current=true
      await flush(b)
      if(b.error)throw Error(b.error)
      const ticket=++order.current
      const data=await request('thread',{op,thread:b.id,...opts})
      if(data.addedTurn&&ticket===order.current)ownReply.current={thread:b.id,id:data.addedTurn}
      if(op==='resolveEstimate'&&ticket===order.current)ownReply.current={thread:b.id,id:data.turns.find(t=>t.choiceOf===opts.turn)?.id}
      if(alive.current && ticket===order.current)ingest(data)
      return data
    }catch(e){error(e)}finally{pending.current=false}
  }
  async function send(op,fields={}) {
    const b=entry()
    if(!b||pending.current||!b.ui.draft.trim())return false
    try{
      pending.current=true
      stage('提交中')
      await flush(b)
      if(b.error)throw Error(b.error)
      const ui=b.ui
      const dialogue=op==='sendDialog'||op==='followDialog'||op==='confirmHandoff'||op==='confirmGroup'
      const cmd=op==='plan'||dialogue?'work':op==='model'?'threadPlan':'thread'
      const data={op,thread:b.id,version:b.version,...fields}
      if(dialogue){
        data.text=ui.draft
        const key=JSON.stringify({...data,requestId:null})
        if(b.lastCommand?.key===key)data.requestId=b.lastCommand.id
        else b.lastCommand={id:data.requestId,key}
      }
      let r
      try{r=await request(cmd,data)}
      catch(e){
        if(!dialogue)throw e
        const status=await request('work',{op:'dialogReceipt',v:1,thread:b.id,command:data.requestId}).catch(()=>null)
        if(op==='confirmGroup'?!status?.group:!status?.attempt)throw e
        r=status
      }
      if(dialogue)b.lastCommand=null
      ownReply.current={thread:b.id,id:r.turn||r.request}
      b.version=r.version
      b.ui=b.ui.draft===ui.draft?{...b.ui,draft:'',refs:[],...op==='confirmHandoff'?{model:data.provider}:{}}:b.ui
      if(!alive.current||current.current!==b.id)return false
      if(op==='model')await load(p.id)
      if(!alive.current||current.current!==b.id)return false
      const fresh=await refresh(b.id)
      if(op==='check'&&fresh&&alive.current&&current.current===b.id&&!b.ui.pinned&&b.ui.right){
        const answer=fresh.turns.find(t=>t.id===r.turn)?.reply
        const ref=answer?.components?.length===1?answer.components[0].ref:null
        if(ref&&!answer.calculation&&['pcb','sch'].includes(b.ui.tab)&&ref!==b.ui.target)
          edit({target:ref,tab:answer.roles.includes('signal')?'sch':'pcb',sheet:''},0,b.id)
      }
      return true
    }catch(e){
      stage(b.local||'保留草稿')
      toast(e.message,true)
      if(alive.current&&e.message.includes('已变化'))await load(p.id)
      return false
    }finally{pending.current=false}
  }
  async function cite(ref,tid=current.current,accept=null) {
    const b=buffers.current.get(tid)
    if(!b)return false
    try {
      const r=await request('thread',{op:'cite',thread:tid,ref})
      if(accept&&!accept())return false
      if(b.ui.refs.length>=16)throw Error('引用已满，请先移除不用的对象')
      edit(ui=>({refs:[...ui.refs.filter(x=>!(x.objectId===r.objectId && x.docId===r.docId&& x.source===r.source)),r]}),0,tid)
      if(current.current===tid&&alive.current)stage('已引用')
      return true
    }catch(e){error(e);return false}
  }
  async function recover(keep=false) {
    const b=entry()
    if (!b)return
    const draft=b.ui.draft
    const file=new Blob([JSON.stringify({project:p.id,thread:b.id,ui:b.ui},null,2)],{type:'application/json'})
    const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='BoardPilot-本机草稿.json';a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1500)
    if(keep===true||b.local)return
    buffers.current.delete(b.id)
    await refresh(b.id)
    if(draft)toast('已下载本地草稿，并读取服务器上的最新内容')
  }
  useLayoutEffect(()=>{
    alive.current=true
    const leaving=()=>flush()
    window.addEventListener('pagehide',leaving)
    return ()=>{alive.current=false;order.current++;flush();window.removeEventListener('pagehide',leaving)}
  },[])
  useEffect(()=>{
    if(!active)return
    const jump=desk.current.jump
    if(jump?.project===p.id&&jump.work){
      delete desk.current.jump
      const w=jump.work
      const tid=w.archived?null:w.thread
      refresh(tid||current.current,true).then(data=>{
        if(!data||!alive.current||current.current!==data.thread.id)return
        if(w.archived)return desk.current.openQueue?.()
        if(tid&&data.thread.id!==tid)return toast('对话已归档或不可用，请在待处理中核对。',true)
        if(w.request)desk.current.anchor?.(data.thread.id,w.request,w.item)
        if(w.job){
          edit({tab:'changes',target:'order/'+w.job,tool:'',right:true})
          desk.current.showCopy?.()
        }
      })
    }else if(jump?.project===p.id) {
      delete desk.current.jump
      refresh(null,true,{targetPage:jump.page}).then(data=>{
        if(!data||!alive.current||current.current!==data.thread.id)return
        const tab=jump.page==='signals'?'sch':jump.page==='board'?'pcb':'files'
        const ref=p.g?.parts.find(o=>o.ref===jump.ref)?.ref||''
        edit({tab,right:true,pinned:false,target:ref,tool:jump.page})
      })
    } else refresh(current.current,!current.current)
  },[active,p.seq,nativeJob?.state,jumpTicket])
  return {group,ownReply,saveForSwitch,ui:entry()?.ui,stage:saving,error:fault,edit,cite,change,manage,send,flush,savedVersion,
    savedPosition:()=>{
      const b=entry()
      if(!b?.draftTicket||b.dirty||b.sending||b.error||pending.current)return null
      return {draftTicket:b.draftTicket,thread:b.id,version:b.version}
    },
    refresh:()=>refresh(current.current), recover,reconnect, getCurrent:()=>current.current, latestUi:()=>entry()?.ui}
}
