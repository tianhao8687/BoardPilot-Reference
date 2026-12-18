import React,{useState} from 'react'
import {useDesk} from './Studio'
const target=j=>({thread:j.thread,item:j.requirement,attempt:j.id,epoch:j.epoch})
export function NativeQuestion({j,q}){
  const {assignments:a}=useDesk()
  const [answers,set]=useState(q.questions.map(()=>''))
  const submit=choice=>a.act('answerDialog',{...target(j),instance:q.instance,turn:q.turn,token:q.token,
    choice,consent:true,...(choice==='answer'?{answers}:{})})
  return <div className="bdNative" role="group" aria-label="原轮提问">
    {q.questions.length>0?<><b>Codex 需要补充信息</b>
      <small>回答仅交给这一轮。不要填写密码或密钥。</small>
      {q.questions.map((row,i)=>{
        const update=e=>set(answers.map((v,k)=>k===i?e.target.value:v))
        return <label key={row.id}>{row.question}
          {row.options.length?<select value={answers[i]} onChange={update}>
            <option value="">请选择</option>
            {row.options.map(t=><option key={t} value={t}>{t}</option>)}
          </select>:<input maxLength={500} value={answers[i]} onChange={update}/>}
        </label>
      })}
    </>:<p>主机请求额外权限。本轮只读，无法授权命令、文件和改板操作。</p>}
    <div className="dActions">
      {q.questions.length>0&&<button type="button" className="dPrimary" disabled={a.busy||answers.some(t=>!t.trim())} onClick={()=>submit('answer')}>答复这一轮</button>}
      <button type="button" className="dOutline" disabled={!!a.busy} onClick={()=>submit('decline')}>拒绝此次请求</button>
    </div>
  </div>
}
const labels={waiting:'排队中 · 尚未发送',paused:'已暂停 · 尚未发送',withdrawn:'已撤回 · 未发送',
  sending:'正在补充',confirmed:'已补充到本轮',sent:'已转入下一轮',uncertain:'追加结果未确认 · 未另发'}
export function FollowUp({j,f}){
  const {assignments:a}=useDesk(),c=a.dialog
  const [text,set]=useState(f.text),[edit,editing]=useState(f.editing===true)
  const update=(change,fields)=>a.act('changeFollow',{...target(j),entry:f.id,revision:f.revision,change,...fields})
  const fresh=c?.previous!==j.id||!c?.resumable||j.dialog.scope!=='text'
  const editable=['waiting','paused'].includes(f.state)
  const action=async()=>{
    if(f.state==='waiting'){await update('hold');return}
    editing(true)
  }
  return <div className="bdFollow" data-follow={f.state}>
    <small>{labels[f.state]}</small>
    {edit&&editable?<><textarea aria-label="编辑待发消息" rows={2} maxLength={4000} value={text} onChange={e=>set(e.target.value)}/>
      <div className="dActions">
        <button className="dLink" disabled={!!a.busy||!text.trim()} onClick={()=>update('edit',{text})}>保存待发消息</button>
        <button className="dLink" onClick={()=>editing(false)}>取消编辑</button>
      </div></>:<>
      {f.state!=='withdrawn'&&<div>{f.text}</div>}
      {editable&&<div className="dActions">
        <button type="button" className="dLink" disabled={!!a.busy} onClick={action}>编辑</button>
        <button type="button" className="dLink" disabled={!!a.busy} onClick={()=>update('withdraw')}>撤回</button>
        {f.state==='paused'&&c?.ready&&!c.active&&<>
          <small>{c.alias} · 仅发这句，可能消耗额度</small>
          <button className="dOutline" disabled={!!a.busy} onClick={()=>update('send',{session:c.session,consent:true,fresh})}>{fresh?'在新会话发送':'作为下一条发送'}</button>
        </>}
      </div>}
      {f.next&&<button type="button" className="dLink" onClick={()=>a.target(j.thread,f.next)}>查看下一轮</button>}
    </>}
  </div>
}
