// No NLP, file-system access or planning. Only opaque handles minted for this
// execution may address the local evidence resolvers.
import {queryOrigin} from './selection-policy.mjs'
import {silkPreview} from '../native/silk.mjs'
import {randomBytes} from 'node:crypto'
import {check,quote} from '../../core/sources.mjs'
import {quoteTime,omitted} from '../../core/pricing.mjs'
import {resolveSelection,projectSelection} from './attachments.mjs'
import {findAttempt,storeAttempt,event} from './ledger.mjs'
import {jsonHash} from './facts.mjs'

const denied='SCOPE_DENIED · 超出本次只读范围或许可已结束。'
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>keys.includes(k))
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const handle={type:'string',minLength:16,maxLength:32}
const axis={type:'number',minimum:-100,maximum:100}
import {lotModes,lotTool} from '../lots.mjs'
const schema={
  estimate_lot:['用获准装配位置和总板数算净用量。仅在已确认贴片库存权限时给缺口。无下单权限。',object({handle,boardCount:{type:'integer',minimum:1,maximum:1000000}})],
  inspect_related:['从本轮器件查一层网络、原理图、物料行或已允许的装配用量。assembly 查看获准的本批装配，history 只用其返回的临时编号查历史和差异。查端点须用网络结果给出的临时编号。path 查到控制器，definition 查定义。两侧都获准时，用 path 返回的临时编号继续查固件。权限不足时请用户扩大范围。',object({handle,relation:{type:'string',enum:['nets','ends','sheet','material','usage','path','definition','assembly','history']}})],
  propose_change:['仅为已选顶层文字预览相对平移，单位 mm。右为正 X，上为正 Y。没有写入或批准权限。',object({handle,dx:axis,dy:axis,unit:{type:'string',enum:['mm']}})],
  find_objects:['仅在本轮授权内查找对象。多个候选请让用户选清楚。',object({query:{type:'string',maxLength:72}},[])],
  inspect_pin:['核对一脚获准的板端或固件行。不得推断相邻焊盘。',object({handle})],
  get_material:['读取一条获准的物料用量或库存快照。',object({handle})],
  estimate_material:['按明确总板数试算，不计未定义的损耗，不改变计划。',object({handle,boardCount:{type:'integer',minimum:1,maximum:1000000},unit:{type:'string',enum:['board']},loss:{type:'string',enum:['none']}},['handle','boardCount'])]
}
export function toolNames(refs,selection){
  const names=['find_objects']
  if(refs.some(r=>r.type==='anchor'))names.push('inspect_related')
  if(refs.some((r,i)=>r.type==='anchor'&&lotModes.includes(selection[i].mode)))names.push('estimate_lot')
  if(refs.some(r=>r.type==='silk'))names.push('propose_change')
  if(refs.some(r=>r.type==='pin'))names.push('inspect_pin')
  if(refs.some(r=>r.type==='quote'))names.push('get_material')
  if(refs.some((r,i)=>r.type==='quote'&&selection[i].mode==='both'))names.push('estimate_material')
  return names
}
export function descriptors(names){
  return names.map(name=>{
    const [description,inputSchema]=schema[name]
    return {name,description,inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}
  })
}
export const toolScope=scope=>jsonHash(['tool-v1',scope])
export function newTools(refs,selection){
  return {version:1,names:toolNames(refs,selection),handles:refs.map(()=>randomBytes(12).toString('hex')),calls:[]}
}
const fail=(reason,notice)=>({status:reason,notice,committed:false})
const invalid=()=>fail('invalid_input','请明确总板数和板数单位。数量须为 1 至 1000000 的整数。')
const out=()=>fail('outside_scope','对象或字段不在本轮许可内。请由用户补选，不能扩大到整板。')
function nameOf(r,mode){
  if(r.type==='anchor')return r.ref
  if(r.type==='silk')return r.ref+' · TOP_SILK'
  if(r.type==='quote')return r.ref+' · 报价第 '+r.line+' 行'
  return mode==='line'?'固件第 '+r.line+' 行':r.ref+'.'+r.number+' · '+r.net
}
// No IDs, filenames, paths, counts or derived fields outside the selected
// projection. A second hop can only use a handle minted by this exact turn.
function related(j,args,facts){
  if(!exact(args,['handle','relation'])||typeof args.handle!=='string'||
    !['nets','sheet','material','ends','usage','path','definition','assembly','history'].includes(args.relation))return out()
  const index=j.tools.handles.indexOf(args.handle)
  const source=i=>({sourceId:'source-'+(i+1),limited:true,committed:false})
  if(index>=0&&j.sources[index].ref.type==='anchor'){
    const v=facts[index],mode=j.sources[index].mode
    if(args.relation==='assembly'&&v.assemblyCheck)return {status:'ok',...source(index),component:v.component,
      assemblyCheck:v.assemblyCheck,next:randomBytes(12).toString('hex')}
    if(args.relation==='path'&&v.paths)return {status:'ok',...source(index),component:v.component,
      controller:v.controller,basis:v.basis,paths:v.paths,...mode==='routeBoth'?{next:randomBytes(12).toString('hex')}:{}}
    if(args.relation==='definition'&&mode==='routeConfig')return {status:'ok',...source(index),...v}
    if(args.relation==='usage'&&lotModes.includes(mode))return {status:'ok',...source(index),...v}
    if(args.relation==='nets'&&v.connections){
      const handles=new Map()
      const connections=v.connections.map(r=>{
        if(mode!=='neighbors')return r
        if(!handles.has(r.net))handles.set(r.net,randomBytes(12).toString('hex'))
        return {...r,handle:handles.get(r.net)}
      })
      return {status:'ok',...source(index),component:v.component,connections}
    }
    if(mode===args.relation&&['sheet','material'].includes(mode)){
      return v[mode]?{status:'ok',...source(index),...v}:fail('missing','此器件没有可确认的同版原行。')
    }
    return out()
  }
  if(args.relation==='history'){
    const c=j.tools.calls.find(x=>x.name==='inspect_related'&&x.index!=null&&x.turn===j.turn&&x.output.status==='ok'&&
      x.output.assemblyCheck&&x.output.next&&x.output.next===args.handle&&x.hash===jsonHash(x.output)&&
      x.factHash===jsonHash(facts[x.index])&&x.proof===j.sources[x.index].ref.proof)
    if(!c||!facts[c.index].priorCheck)return out()
    const {component,priorCheck}=facts[c.index]
    return {status:'ok',...source(c.index),component,priorCheck}
  }
  if(args.relation==='definition'){
    const prior=j.tools.calls.find(c=>c.name==='inspect_related'&&c.index!=null&&c.turn===j.turn&&
      c.output.status==='ok'&&c.output.next&&c.output.next===args.handle&&c.hash===jsonHash(c.output)&&
      c.factHash===jsonHash(facts[c.index])&&c.proof===j.sources[c.index].ref.proof&&j.sources[c.index].mode==='routeBoth')
    if(!prior)return out()
    const {component,controller,basis,branch,definitions}=facts[prior.index]
    return {status:'ok',...source(prior.index),component,controller,basis,branch,definitions}
  }
  if(args.relation!=='ends')return out()
  for(const c of j.tools.calls){
    if(c.name!=='inspect_related'||c.index==null||c.turn!==j.turn||c.output.status!=='ok'||
      c.hash!==jsonHash(c.output)||c.factHash!==jsonHash(facts[c.index])||c.proof!==j.sources[c.index].ref.proof||
      j.sources[c.index].mode!=='neighbors')continue
    const net=c.output.connections?.find(t=>t.handle===args.handle&&t.handle)?.net
    const linked=net&&facts[c.index].adjacent.find(x=>x.net===net)
    if(linked)return {status:'ok',...source(c.index),net,ends:linked.ends}
  }
  return out()
}
function evaluate(db,p,j,name,args,facts){
  const {sources,tools,thread}=j
  if(name==='estimate_lot'&&tools.names.includes(name)){
    const i=tools.handles.indexOf(args?.handle)
    if(i<0||!lotModes.includes(sources[i].mode))return out()
    const value=lotTool(facts[i],args)
    return value?{status:'ok',...value,sourceId:'source-'+(i+1),limited:true,committed:false}:invalid()
  }
  if(name==='inspect_related'&&tools.names.includes(name))return related(j,args,facts)
  if(!tools.names.includes(name)||!exact(args,['query','handle','boardCount','unit','loss','dx','dy']))return out()
  if(name==='find_objects'){
    if(!exact(args,['query'])||args.query!==undefined&&(typeof args.query!=='string'||!/^[\w+.\- ]{0,72}$/.test(args.query)))return out()
    const objects=sources.map(({ref,mode},i)=>({label:nameOf(ref,mode),kind:ref.type,fields:mode,handle:tools.handles[i]}))
      .filter(o=>o.label.toLowerCase().includes((args.query||'').toLowerCase()))
    return {status:objects.length?'ok':'outside_scope',objects,limited:true,committed:false}
  }
  const index=tools.handles.indexOf(args.handle)
  if(index<0)return out()
  if(name==='propose_change'){
    const {ref}=sources[index]
    if(ref.type!=='silk'||!exact(args,['handle','dx','dy','unit']))return out()
    if(tools.calls.filter(c=>c.name===name&&c.output.preview).length>=4)return fail('limited','一轮最多四个位置预览。')
    const {dx,dy,unit}=args
    let proposal
    try{
      proposal=silkPreview(db,p,thread,ref,{dx,dy,unit},{attempt:j.id,request:j.request,turn:j.turn})
    }catch(e){
      if(/^(INVALID_POSITION|OUT_OF_BOARD|EMPTY_MOVE)/.test(e.message))return fail('invalid_input','请核对相对位移、方向、毫米单位和板框。')
      throw e
    }
    const {id,plan}=proposal
    const {fromUM,requestedUM,toUM,errorUM,axes}=plan.silk
    return {status:'ok',sourceId:'source-'+(index+1),limited:true,committed:false,preview:id,silk:ref.ref,
      fromUM,requestedUM,toUM,errorUM,axes,layer:'TOP_SILK',affected:1,ancillary:plan.ops[0].ancillary,
      notice:'仅预览一处文字，未生成副本。尚需核对丝印边界和间隙。'}
  }
  if(['anchor','silk'].includes(sources[index].ref.type)||!exact(args,name==='estimate_material'?['handle','boardCount','unit','loss']:['handle']))return out()
  const {ref,mode}=sources[index]
  if((name==='inspect_pin')!==(ref.type==='pin'))return out()
  const {value,fact}=resolveSelection(db,p,thread,ref,mode)
  const evidence={status:'ok',sourceId:'source-'+(index+1),limited:true,committed:false}
  if(name==='inspect_pin')return {...evidence,...fact,...(mode==='both'?{state:value.state}:{})}
  const row=p.parts.find(r=>r.ref===ref.ref&&r.line===value.record&&r.part===value.part)
  const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d(?:[T ].{0,24})?$/.test(v)&&Number.isFinite(Date.parse(v))?v:null
  if(!row||!quoteTime(row).known)return fail('stale_quote','请更新有效的同版报价。')
  const basis={...evidence,basis:'local_snapshot',quotedAt:date(row.quotedAt||row.date),expiresAt:date(row.expiresAt),
    limitations:['selected_record_only','stock_snapshot_only']}
  if(name==='get_material')return {...basis,...fact}
  if(mode!=='both')return out()
  const {boardCount:n,unit,loss}=args
  if(!Number.isSafeInteger(n)||n<1||n>1000000||unit!==undefined&&unit!=='board')return invalid()
  if(loss!==undefined&&loss!=='none')return fail('loss_undefined','请先补充损耗的定义、计量单位和取整方式。')
  const result=quote(p.parts,ref.ref,n,omitted(p,ref.ref)).find(r=>r.part===row.part&&r.line===row.line)
  if(!result||![result.stock,result.demand,result.order,result.gap].every(q=>Number.isSafeInteger(q)&&q>=0))return fail('missing','用量或库存缺失。')
  return {...basis,ref:ref.ref,line:ref.line,boardCount:n,unit:'board',basisBoards:value.lot,perBoard:result.qty,
    demand:result.demand,stockPieces:result.stock,orderPieces:result.order,shortagePieces:result.gap,
    formula:'max(0, orderPieces - stockPieces)',limitations:[...basis.limitations,'loss_not_included']}
}

export function callTool(db,job,binding,call,authorize){
  check(exact(call,['id','name','arguments'])&&
    (Number.isSafeInteger(call.id)||typeof call.id==='string'&&/^[a-zA-Z0-9._:-]{1,96}$/.test(call.id))&&
    typeof call.name==='string'&&call.name.length<=64&&JSON.stringify(call).length<=4096,denied)
  const callKey=jsonHash([binding.instance,binding.remote,binding.turn,call.id])
  const input=jsonHash([call.name,call.arguments])
  return db.transaction(()=>{
    const j=findAttempt(db,job.project,job.id)
    check(j.tools&&j.dialog.instance===binding.instance&&j.remote&&j.turn&&j.remote===binding.remote&&j.turn===binding.turn&&
      j.epoch===job.epoch&&j.account===job.account&&j.state==='running'&&j.accept&&j.contextHash===job.contextHash,denied)
    const p=db.read(job.project)
    check(authorize(p,j),denied)
    // Check the current source and grant before consulting a cached call.
    const v=projectSelection(db,p,j.thread,j.sources.map(s=>s.ref),j.sources.map(s=>({proof:s.ref.proof,mode:s.mode})))
    check(toolScope(v.scope)===j.dialog.scope&&j.context.toolScope===j.dialog.scope,denied)
    const old=j.tools.calls.find(o=>o.callKey===callKey)
    if(old){
      check(old.input===input,'STALE_ATTEMPT · 工具调用编号不能更换参数。')
      return old.output
    }
    check(j.tools.calls.length<32,denied)
    event(db,j.project,j.request,j.id,'readTool.request',{callKey,turn:j.turn,input},'request:'+callKey)
    // The evidence of a dependent read is the earlier successful call in
    // this exact turn. Never accept a browser-supplied handle as a root.
    const name=j.tools.names.includes(call.name)?call.name:'denied'
    const token=call.arguments?.handle
    const parent=typeof token==='string'&&j.tools.calls.find(c=>c.turn===j.turn&&c.output.status==='ok'&&
      c.hash===jsonHash(c.output)&&(c.name==='find_objects'&&c.output.objects?.some(x=>x.handle===token)||
      c.name==='inspect_related'&&(c.output.next===token||c.output.connections?.some(x=>x.handle===token))))
    if(j.dialog.readSelection)check(queryOrigin(j),denied)
    const output=j.dialog.readSelection&&name!=='find_objects'&&!parent?out():
       evaluate(db,p,j,call.name,call.arguments,v.facts)
    check(JSON.stringify(output).length<=10000,denied)
    const entry={callKey,input,name,output,turn:j.turn,hash:jsonHash(output),at:new Date().toISOString()}
    if(output.status==='ok'&&parent)entry.via=parent.callKey
    if(name==='inspect_related'&&output.status==='ok')entry.relation=call.arguments.relation
    const index=name==='inspect_related'&&output.sourceId?
       Number(output.sourceId.slice('source-'.length))-1:j.tools.handles.indexOf(call.arguments?.handle)
    if(output.sourceId&&index>=0){
      entry.index=index
      entry.proof=j.sources[index].ref.proof
      entry.factHash=jsonHash(v.facts[index])
    }
    j.tools.calls.push(entry)
    storeAttempt(db,j)
    event(db,j.project,j.request,j.id,'readTool.result',{name,callKey,turn:j.turn,status:output.status,hash:entry.hash},'read:'+callKey)
    return output
  })
}
