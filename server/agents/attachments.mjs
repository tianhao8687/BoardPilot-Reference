// Resolve a saved citation locally. Only the projection below can cross the
// transport boundary. A provider's response never creates a clickable source.
import {check} from '../../core/sources.mjs'
import {checkedSilk} from '../native/silk.mjs'
import {checkedPin,checkedQuote} from '../references.mjs'
import {readThreads} from '../threads.mjs'
import {jsonHash} from './facts.mjs'
import {currentAgent} from './account-view.mjs'
import {findAttempt,findReq} from './ledger.mjs'

const denied='SCOPE_DENIED · 仅可附上这轮明确选择的引脚、固件行、报价或丝印字段。请重新查看预览。'
const stale='STALE_BASE · 资料或原消息已变化。仅保留当时的只读摘录，请重新取证。'
const safe=v=>typeof v==='string'&&/^[\w.+-]{1,72}$/.test(v)&&!/token|password|bearer|secret|api[_-]?key|sk-|gh[pousr]_|github_pat_/i.test(v)
const modes={silk:['position'],pin:['net','line','both'],quote:['usage','stock','both']}

export function resolveSelection(db,p,thread,ref,mode){
  check(ref&&Object.hasOwn(modes,ref.type)&&modes[ref.type].includes(mode)&&safe(ref.ref),denied)
  if(ref.type==='silk')return checkedSilk(db,p,ref,thread)
  if(ref.type==='pin'){
    const value=checkedPin(db,p,ref,thread)
    const row=value.code.find(v=>v.line===ref.line)
    const {net,boardPin}=value
    const fact={}
    if(mode!=='line'){
      check([net,boardPin,String(ref.number)].every(safe),denied)
      fact.pad=ref.ref+'.'+ref.number
      fact.net=net
      fact.port=boardPin
    }
    if(mode!=='net'){
      const file=ref.file.split(/[\\/]/).at(-1)
      check(safe(file)&&row&&jsonHash(row)===ref.lineHash&&
        /^\s*#\s*define\s+[A-Z][A-Z0-9_]{0,63}\s+P[A-Z]\d{1,2}\s*$/.test(row.text)&&
        !/token|password|bearer|secret|api[_-]?key|github_pat_/i.test(row.text),denied)
      fact.firmware={file,line:row.line,text:row.text}
    }
    return {value,fact}
  }
  const value=checkedQuote(db,p,ref,thread)
  const {lot,qty,stock,line,demand,gap,order,part}=value
  const unbatched=value.lookup&&lot==null
  check(!value.issue&&!value.pooled&&(!value.validUntil||Date.now()<value.validUntil)&&
    (unbatched?[line]:[lot,line]).every(n=>Number.isSafeInteger(n)&&n>0),stale)
  const fact={ref:ref.ref,line,...unbatched?{}:{boards:lot}}
  if(mode!=='stock'){
    check((unbatched?[qty]:[qty,demand]).every(n=>Number.isFinite(n)&&n>=0),denied)
    Object.assign(fact,{perBoard:qty,...unbatched?{}:{demand}})
  }
  if(mode!=='usage'){
    check(safe(part)&&(unbatched?[stock]:[stock,order,gap]).every(n=>Number.isSafeInteger(n)&&n>=0),denied)
    Object.assign(fact,{part,stock,...unbatched?{}:{order,gap}})
  }
  return {value,fact}
}
export function projectSelection(db,p,thread,refs,selection){
  check(Array.isArray(selection)&&refs.length>0&&refs.length<=16&&selection.length===refs.length,denied)
  const facts=refs.map((ref,i)=>{
    const s=selection[i]
    check(s&&Object.keys(s).length===2&&s.proof===ref.proof,denied)
    return resolveSelection(db,p,thread,ref,s.mode).fact
  })
  return {facts,scope:jsonHash(['explicit-source-v1',selection,facts])}
}
export function previewSelection(db,p,d,status){
  const {thread,selection}=d
  check(status.ready&&status.session===d.session&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread,denied)
  const t=readThreads(db,p,{thread}).thread
  check(t.id===thread,denied)
  const refs=t.ui.refs
  const {facts,scope}=projectSelection(db,p,thread,refs,selection)
  const digest=jsonHash([status.session,status.previous,scope,t.ui.draft,d.tools===true?'query':'attached'])
  const fresh=!!status.previous&&(status.needsNew||status.lastScope!==scope)
  return {selection,facts,scope,digest,fresh:d.tools===true||fresh,refs}
}
export function attachmentRecord(db,p,d){
  const {thread,item,attempt,request,epoch,index,proof}=d
  const j=findAttempt(db,p.id,attempt)
  check(j.dialog&&j.account&&j.account===currentAgent(db,j.provider)&&j.thread===thread&&j.requirement===item&&j.request===request&&
    j.epoch===epoch&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread,denied)
  const r=findReq(db,p.id,request)
  check(r.dialog?.attempt===attempt&&r.thread===thread&&Number.isInteger(index)&&index>=0,denied)
  const source=j.sources?.[index]
  check(source&&source.ref.proof===proof&&jsonHash(j.context)===j.contextHash,denied)
  const {value,fact}=resolveSelection(db,p,thread,source.ref,source.mode)
  if(j.tools){
    const call=j.tools.calls.find(c=>c.index===index&&c.proof===source.ref.proof&&c.turn===j.turn)
    check(call&&call.factHash===jsonHash(fact)&&call.hash===jsonHash(call.output),stale)
  }else check(jsonHash(fact)===jsonHash(j.context.facts?.[index]),stale)
  return {request,item,attempt,thread,epoch,index,ref:value.citation,value}
}
