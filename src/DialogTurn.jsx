import React from 'react'
import {useDesk} from './Studio'
import {stamp} from './shared'
import './dialogTurn.css'

export function DialogMenu({choose,close}){
  const {assignments:a,pop,ui}=useDesk()
  const c=a.dialog
  return <>
    <strong>Codex 对话 · 预览</strong>
    {!c?.ready?<p role="status">{c?.reason||'正在核对连接。'} 草稿仍在本机。</p>:<>
      <p>账号 {c.alias} · {c.model} {c.effort||''}。发送时只交给该账号本轮正文，可能消耗额度，费用上限未知。不会附带工程、调用工具或授予写权限。</p>
      {c.active?<p>请先在原消息查看本轮状态。</p>:ui.refs.length?<p>本轮含有引用。纯文字对话请先移除引用。原稿未发送。</p>:<>
        {c.needsNew&&<p>原会话已结束或范围变化。只能新开空白会话，不搬运旧消息。</p>}
        {!c.needsNew&&<button onClick={()=>choose(c,false)}>选择 Codex · 仅发正文</button>}
        {c.previous&&<button onClick={()=>choose(c,true)}>新开空白 Codex 会话</button>}
      </>}
    </>}
    <button onClick={()=>{close();pop('settings')}}>查看连接与资料</button>
    <button onClick={close}>取消</button>
  </>
}
const states={queued:'未发送 · 等待派发',sending:'正在连接',running:'正在回答',stopping:'正在停止',interrupted:'已停止',
  failed:'发送或回答失败',cancelled:'已取消 · 未发送',paused:'已暂停 · 未发送',unknown:'结果待核对 · 未自动重发',
  rejected:'回执未通过核对',superseded:'已返回，未采纳',returned:'已回答'}
export function DialogTurn({r}){
  const {assignments:a,pop,edit,ui,focusInput}=useDesk()
  const t=r.items[0],j=t?.attempts?.find(x=>x.id===r.dialog.attempt)
  if(!j)return <p className="dCaution">原消息暂时无法读取，请刷新。</p>
  const state=a.stopping===j.id?'stopping':j.state
  const action=op=>a.act(op,{thread:r.thread,item:t.id,attempt:j.id,epoch:j.epoch})
  const active=['queued','running','sending'].includes(state)
  const text=j.context?.text
  return <article className="dTurn waAssignment bdTurn" data-request={r.id}>
    <section tabIndex={-1} data-item={t.id} data-attempt={j.id}>
      {!j.restricted&&text&&<div className="dRequest bdQuestion">{text}</div>}
      <div className="bdMeta" role="status" data-phase={state}>Codex　{states[state]||'待核对'} · {stamp(j.created)}</div>
      {j.restricted?<p className="dCaution">已隐藏原账号的记录。请重新检测原账号。</p>:<>
        {state==='returned'&&j.answer&&<div className="bdAnswer">{j.answer}</div>}
        {j.archivedAnswer&&<details><summary>仅查看原回执</summary><div className="bdAnswer">{j.archivedAnswer}</div></details>}
        {j.reason&&<p className="dFine">{j.reason}</p>}
        {state==='returned'&&<small>仅文字回答 · 未核验工程 · 未改板</small>}
      </>}
      <div className="dActions">
        {active&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>action('interrupt')}>停止回答</button>}
        {state==='stopping'&&<small>等待本轮结束回执，记录保留。</small>}
        {state==='unknown'&&!j.restricted&&<button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>action('reconcile')}>核对原任务</button>}
        {(j.restricted||state==='failed')&&<button className="dLink" onClick={()=>pop('settings')}>查看连接</button>}
        {text&&['failed','cancelled','interrupted','rejected'].includes(state)&&<button type="button" className="dLink"
          onClick={()=>{edit({draft:ui.draft?ui.draft+'\n'+text:text});focusInput()}} disabled={ui.draft.length+text.length+(ui.draft?1:0)>4000}>取回原文到草稿</button>}
      </div>
    </section>
  </article>
}
export function DialogQueue({r,locate}){
  const t=r.tasks[0]
  return <div className="dRow">
    <span>{states[t.phase]||'核对记录'} · {t.restricted?'原账号受限':'仅文字'}</span>
    <button className="dLink" data-queue-item={t.id} onClick={()=>locate(r,t.id)}>{r.archived?'恢复并回到原消息':'回到原消息'}</button>
  </div>
}
