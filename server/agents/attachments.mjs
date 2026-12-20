// Resolve a saved citation locally. Only the projection below can cross the
// transport boundary. A provider's response never creates a clickable source.
import {check} from '../../core/sources.mjs'
import {lotProjection,lotModes,computeLot,lotStamp} from '../lots.mjs'
import {batchProjection,batchModes,batchEdges,batchLine} from '../production/batches.mjs'
import {routeModes,routeProjection,routeOriginal} from '../routes.mjs'
import {checkSelection,rehearsal} from './selection-policy.mjs'
import {anchorSource,projection,anchorModes,anchorDetail} from '../anchors.mjs'
import {checkedSilk} from '../native/silk.mjs'
import {checkedPin,checkedQuote} from '../references.mjs'
import {readThreads} from '../threads.mjs'
import {jsonHash} from './facts.mjs'
import {currentAgent} from './account-view.mjs'
import {findAttempt,findReq} from './ledger.mjs'

const denied='SCOPE_DENIED · 仅可附上这轮明确选择的引脚、固件行、报价、器件或丝印字段。请重新查看预览。'
const stale='STALE_BASE · 资料或原消息已变化。仅保留当时的只读摘录，请重新取证。'
const safe=v=>typeof v==='string'&&/^[\w.+-]{1,72}$/.test(v)&&!/token|password|bearer|secret|api[_-]?key|sk-|gh[pousr]_|github_pat_/i.test(v)
const modes={get anchor(){return [...anchorModes,...lotModes,...routeModes,...batchModes]},silk:['position'],pin:['net','line','both'],quote:['usage','stock','both']}

export function resolveSelection(db,p,thread,ref,mode){
  check(ref&&Object.hasOwn(modes,ref.type)&&modes[ref.type].includes(mode)&&safe(ref.ref),denied)
  if(ref.type==='anchor'){
    const a=anchorSource(db,p,thread,ref)
    return {fact:batchModes.includes(mode)?batchProjection(a,mode):routeModes.includes(mode)?routeProjection(a,mode):lotModes.includes(mode)?lotProjection(a,mode):projection(a,mode),get value(){return anchorDetail(a)},
      open(edge,line){
        if(batchEdges.includes(edge))return {...anchorDetail(a),...batchLine(a,mode,edge,line)}
        if(['path','definition'].includes(edge)){
          check(routeModes.includes(mode)&&mode!==(edge==='path'?'routeConfig':'routeBoard'),denied)
          return routeOriginal(a,edge,line)
        }
        if(!['bom','quote'].includes(edge))return anchorDetail(a,edge,line)
        check(lotModes.includes(mode),denied)
        const x=computeLot(a,{scope:mode==='usageSite'?'site':'board',boards:1,skip:[],stock:mode==='stockBoard'?'assembly':'unknown'})
        const r=check(x.sources.find(o=>o.kind===edge&&o.line===line),denied)
        return {...anchorDetail(a),edge,line,file:r.file,hash:r.hash,original:r.text,partial:r.partial,truncated:false}
      }}
  }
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
  const local=selection.some(s=>lotModes.includes(s.mode))?[lotStamp(p)]:[]
  return {facts,scope:jsonHash(['explicit-source-v1',selection,facts,...local])}
}
export function previewSelection(db,p,d,status){
  const {thread,selection}=d
  check(status.ready&&status.session===d.session&&db.option('current')===p.id&&db.option('thread:'+p.id)===thread,denied)
  const t=readThreads(db,p,{thread}).thread
  check(t.id===thread,denied)
  const refs=t.ui.refs
  if(refs.some(x=>x.type==='anchor')){
    checkSelection(db,p,status,refs,d.tools)
    check(refs.every((x,i)=>x.type!=='anchor'||d.tools===true||selection?.[i]?.mode==='label'),
      'SCOPE_DENIED · 只附位号时不会附带相邻资料。请单独核准查询范围。')
  }
  const {facts,scope}=projectSelection(db,p,thread,refs,selection)
  const receipt=refs.some(x=>x.type==='anchor')&&!rehearsal(status.version)?
    [status.provider,status.version,status.alias,!!status.capabilities?.selection,refs.map(x=>x.origin)]:[]
  const digest=jsonHash([status.session,status.previous,scope,t.ui.draft,d.tools===true?'query':'attached',...receipt])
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
  const resolved=resolveSelection(db,p,thread,source.ref,source.mode)
  const {fact}=resolved
  let {value}=resolved
  if(d.related!==undefined)check(j.tools&&source.ref.type==='anchor'&&d.related&&
    Object.keys(d.related).length===3&&typeof d.related.callKey==='string'&&
    ['net','end','sheet','material','bom','quote','path','definition',...batchEdges].includes(d.related.edge)&&Number.isSafeInteger(d.related.line),denied)
  if(j.tools){
    const call=j.tools.calls.find(c=>c.index===index&&c.proof===source.ref.proof&&c.turn===j.turn&&
       (!d.related||c.callKey===d.related.callKey))
    check(call&&call.factHash===jsonHash(fact)&&call.hash===jsonHash(call.output),stale)
    if(d.related){
      const {edge,line}=d.related,o=call.output
      check(['inspect_related','estimate_lot'].includes(call.name)&&o.status==='ok'&&Number.isInteger(line),denied)
      const lines=o.assemblyCheck?.lines||o.priorCheck?.lines
      const list=batchEdges.includes(edge)?lines?.filter(x=>edge==='batch-'+x.field):edge==='path'?o.paths:edge==='definition'?o.definitions:edge==='bom'?o.usage:edge==='quote'?[o.inventory]:edge==='net'?o.connections:edge==='end'?o.ends:edge==='sheet'?[o.sheet]:edge==='material'?[o.material]:null
      check(list?.some(x=>x?.line===line),denied)
      value=resolved.open(edge,['net','end','bom','quote','path','definition',...batchEdges].includes(edge)?line:null)
      check(value.edge===edge&&value.line===line,stale)
    }
  }else check(jsonHash(fact)===jsonHash(j.context.facts?.[index]),stale)
  return {request,item,attempt,thread,epoch,index,ref:value.citation,value}
}
