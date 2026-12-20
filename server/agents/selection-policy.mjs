// An editor selection attests the origin, not the reader. Only a server
// profile and a successful isolated tool handshake can enable a real query.
import {check} from '../../core/sources.mjs'
import {editorReceipt,recheckEditor} from '../native/current-selection.mjs'
import {edition} from './tool-home.mjs'
import {jsonHash} from './facts.mjs'

const blocked='SCOPE_DENIED · 尚未确认此助手的只读工具。结果已留在本机。'
const stale='STALE_BASE · 请重新引用当前窗口的选中项，或明确选择本机快照。'
export function rehearsal(host){
 return host==='replay'&&process.env.BOARDPILOT_OFFLINE==='1'
}
function trusted(provider,host,caps){
 if(process.env.BOARDPILOT_OFFLINE==='1'||!caps?.start||!caps.tools||!caps.selection)return false
 return provider==='codex'?host===edition.version&&caps.dynamic===true&&
    process.env.BOARDPILOT_CODEX_ISOLATED==='preview'&&process.env.BOARDPILOT_CODEX_TOOLS==='preview':
    provider==='claude'&&caps.checkedCli===true&&host!=='replay'
}
export function queryOrigin(j){
 return rehearsal(j?.dialog?.host)||!!(j?.tools&&j?.dialog?.readSelection&&
    trusted(j.provider,j.dialog.host,j.dialog.capabilities)&&
    (j.provider!=='codex'||j.dialog.dynamic&&j.isolated?.attested&&j.isolated.remote===j.remote))
}
export function checkSelection(db,p,s,refs,tools){
 if(!refs?.some(r=>r.type==='anchor'))return
 if(rehearsal(s.version))return
 check(s.ready&&tools===true&&trusted(s.provider,s.version,s.capabilities),blocked)
 check(refs.length===1&&refs[0].type==='anchor','SCOPE_DENIED · 每次只核对一个选中器件。')
 const ref=refs[0]
 check(ref.origin==='snapshot'||editorReceipt(db,p,ref),stale)
}
export async function verifySelection(db,p,refs){
 if(process.env.BOARDPILOT_OFFLINE==='1')return
 for(const ref of refs||[])if(ref.type==='anchor'&&ref.origin==='editor')await recheckEditor(db,p,ref)
}
export function initialScope(refs,selection){
 return refs.map((ref,i)=>({component:ref.ref,scope:selection[i].mode}))
}
export function activeSelection(db,p,j,s){
 if(!j.sources?.some(x=>x.ref.type==='anchor'))return true
 if(rehearsal(j.dialog.host))return true
 const refs=j.sources.map(t=>t.ref)
 checkSelection(db,p,s,refs,!!j.tools)
 return !!(j.dialog.readSelection&&!j.dialog.previous&&!j.parentTurn&&!j.context.history&&
   jsonHash(j.context.objects)===jsonHash(initialScope(refs,j.sources)))
}

// Rebuild a read receipt from the actual chain of calls. A tool listed at
// startup, a precomputed preview and an assistant assertion prove no reads.
export function checkedQuery(j,fact){
 const {ref,mode}=j.sources[0]
 const same=(a,b)=>jsonHash(a)===jsonHash(b)
 const valid=j.tools.calls.filter(c=>c.turn===j.turn&&c.hash===jsonHash(c.output)&&c.output.status==='ok')
 const byKey=new Map(),used=[]
 for(const c of valid){
   const parent=byKey.get(c.via)
   if(c.name==='find_objects'){
      if(c.output.objects?.some(x=>x.handle===j.tools.handles[0]&&x.label===ref.ref&&x.fields===mode))
        byKey.set(c.callKey,c)
      continue
   }
   if(!parent||c.proof!==ref.proof||c.index!==0||c.output.sourceId!=='source-1'||c.factHash!==jsonHash(fact))continue
   if(c.name==='inspect_related'){
     const handles=parent.name==='find_objects'?[j.tools.handles[0]]:
       [parent.output.next,...(parent.output.connections||[]).map(x=>x.handle)].filter(Boolean)
     if(!handles.some(handle=>c.input===jsonHash([c.name,{handle,relation:c.relation}])))continue
   }
   byKey.set(c.callKey,c)
   used.push(c)
 }
 const receipt={mode,component:ref.ref,origin:ref.origin,revision:ref.revision,lookup:used.map(x=>x.callKey),complete:used.length>0}
 const board=used.find(c=>c.relation==='path'&&c.output.paths&&same(c.output.paths,fact.paths))
 const fw=used.find(c=>c.relation==='definition'&&c.output.definitions&&same(c.output.definitions,fact.definitions)&&
   (mode!=='routeBoth'||byKey.get(c.via)?.relation==='path'&&same(byKey.get(c.via)?.output.paths,fact.paths)))
 if(['routeBoard','routeConfig','routeBoth'].includes(mode)){
   receipt.complete=!!((mode==='routeConfig'||board)&&(mode==='routeBoard'||fw))
   receipt.pending=[...!board?['板端线路']:[],...!fw?['对应固件定义']:[],'实际构建和烧录版本']
   if(board&&fw)receipt.pins=board.output.paths.map(path=>{
     const row=fw.output.definitions.find(x=>x.signal===path.signal)
     check(row,stale)
     return {signal:path.signal,board:path.port,pin:row.pin,match:path.port===row.pin}
   })
 }
 return receipt
}

export function canReceiveResult(provider,host,caps){
 if(rehearsal(host))return true
 if(process.env.BOARDPILOT_OFFLINE==='1'||process.env.BOARDPILOT_HANDOFF!=='preview'||!caps?.start||!caps.attach)return false
 return provider==='codex'?host===edition.version:provider==='claude'&&caps.checkedCli===true&&host!=='replay'
}
