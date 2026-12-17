import React,{createContext, useContext} from 'react'
import {ScanLine, X, LoaderCircle} from 'lucide-react'
export const Studio = createContext(null)
export const useDesk=()=>useContext(Studio)
export const names={layout:'布局',silk:'丝印',signal:'引脚核对',procurement:'采购',bench:'样机',plan:'方案',model:'拆分建议'}
export function Ref({v,tab='pcb',children}){
  const {locate}=useDesk()
  if(!v)return null
  return <button className="dRef" data-designator={v} data-destination={tab} title={'在'+(tab==='pcb'?'PCB':'原理图')+'定位 '+v}
    onClick={()=>locate(v,tab)}><ScanLine size={14}/>{children||v}</button>
}
export function Icon({icon:I,label,onClick,active,disabled,children,...args}){
  return <button type="button" aria-label={label} title={label} className={'dIcon'+(active?' dOn':'')} onClick={onClick} disabled={disabled} {...args}>
    <I size={16} aria-hidden="true"/>{children}
  </button>
}
export function PaneMessage({text,action,click,busy=false}){
  return <div className="dEmpty">{busy&&<LoaderCircle size={22} className="dSpin"/>}<span>{text}</span>{action&&<button className="dLink" onClick={click}>{action} →</button>}</div>
}
export const fmt=n=> Number.isFinite(n)?n.toFixed(2)+' mm':'未确定'
export const toolKind={layout:'board',silk:'board',signal:'signals',procurement:'parts',bench:'bench',plan:'plan',model:'tasks'}
export function HeaderRow({title,close,children}){return <div className="dBoxTitle"><b>{title}</b><span className="dGrow"/>{children}<Icon icon={X} label="关闭面板" onClick={close}/></div>}
