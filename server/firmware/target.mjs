import{check}from'../../core/sources.mjs'
import{pinConfig,resolvePorts,targets}from'../../core/pin-config.mjs'
import{createTwoFilesPatch,applyPatch}from'diff'
import{sha}from'../eda.mjs'
import{jsonHash,snapshot}from'../agents/facts.mjs'
import{inspectTree,readTree}from'../native/tree.mjs'
import{parsePCB}from'../../core/board.mjs'
import{body}from'../agents/ledger.mjs'

import{attested}from'./attestation.mjs'
export function candidates(p){
 const src=p.fw?.text
 check(p.fw?.name==='board.h'&&p.files.fw?.name==='board.h'&&src,'请选择独立的 board.h 配置文件')
 const branches=pinConfig(src)
 return targets.filter(t=>branches.some(v=>v.key===t.key))
}
export function prepare(db,p,mode){
 check(mode==='repair'||mode==='baseline','SCOPE_DENIED · 未知固件动作')
 check(candidates(p).some(t=>t.key===p.fw.target),'MISSING_TARGET · 选择实际编译目标后再生成候选')
 check(p.keep==='pcb','SCOPE_DENIED · 已选择保留固件，不生成固件副本')
 check(!db.option('desktop-drift:'+p.id,null),'STALE_BASE · 已接管或未保存，需重新核对工作版本')
 let original
 try{original=db.get(p.files.fw.hash)}
 catch{throw Error('MISSING_INPUT · board.h 缺失或损坏。请恢复原件或重新导入同版配置再核对。')}
 check(sha(Buffer.from(p.fw.text))===sha(original),'UNSUPPORTED_CONFIG · 请保存为无 BOM 的 UTF-8 头文件')
 const source=original.toString('utf8')
 const select=text=>pinConfig(text).find(t=>t.key===p.fw.target)
 const target=select(source),proof=resolvePorts(attested(db,p),target)
 const rows=source.split('\n'),changes=[]
 for(const pin of proof.pins){
    if(pin.match||mode==='baseline')continue
    const {line,pin:old}=pin.source
    const from=rows[line-1],to=from.replace(old,pin.port)
    changes.push({file:'board.h',line,from,to})
    rows[line-1]=to
 }
 const next=rows.join('\n'),verified=select(next)
 if(mode==='repair')check(proof.pins.every(pin=>verified.pins.some(t=>t.signal===pin.signal&&t.pin===pin.port)),'VERIFY_FAILED · 修正后仍与原生端点冲突')
 const patch=changes.length?createTwoFilesPatch('a/board.h','b/board.h',source,next,'','',{context:2}):''
 check(!patch||applyPatch(source,patch)===next,'VERIFY_FAILED · 补丁无法无损应用')
 const input={project:p.id,board:p.board,doc:p.g.doc,revision:p.rev,variant:p.variant,seq:p.seq,base:snapshot(p).id,
  firmware:p.files.fw.hash,sch:p.files.sch.hash,pcb:p.files.geometry.hash,receipt:proof.receipt,archive:p.observation.source,
  key:target.key,mode,proof,patch,changes,result:sha(Buffer.from(next)),authorized:changes.length?['board.h']:[]}
 return {input,source,next}
}
export function hardware(db,p,job,verifyFiles=false){
 const head=db.one('SELECT * FROM bp_native_heads WHERE project=?',p.id)
 if(!job)return null
 check(head?.job===job,'STALE_BASE · 必须选当前已核验的几何评审副本')
 const j=body(db.one('SELECT body FROM bp_native_plans WHERE project=? AND id=?',p.id,job))
 check(j?.state==='review'&&j.grant?.used&&!j.grant.withdrawn&&j.receipt?.reopened&&!j.receipt.issues.length&&
    j.plan?.ops?.length&&j.plan.ops.every(t=>['move_component','move_text'].includes(t.kind))&&!j.plan.page&&!j.scope.previewOnly,
    'SCOPE_DENIED · 需要已批准并重开的几何副本')
 check(j.seq===p.seq&&j.base===snapshot(p).id&&j.tree.hash===p.observation?.source&&j.receipt.files.result===head.hash&&
    j.receipt.files.source===j.tree.hash&&new Set(j.receipt.fingerprints.pcbNets).size===1,'STALE_BASE · 硬件与固件基线不同，先重核再批准')
 const result={job:j.id,approval:j.grant.id,used:j.grant.used,source:j.tree.hash,hash:head.hash,version:j.version,ops:j.plan.ops.map(t=>({id:t.id,kind:t.kind,name:t.name,to:t.to})),drc:j.receipt.drc,rats:j.receipt.rats}
 if(!verifyFiles)return {result}
 const origin=readTree(j.entry),tree=readTree(j.copy)
 check(origin.hash===j.tree.hash&&origin.pathKey===(j.recovery?.sourcePathKey||j.tree.pathKey)&&tree.hash===head.hash&&tree.pathKey===(j.recovery?.copyPathKey||j.receipt.result.pathKey),'STALE_BASE · 工程或副本已改变，不能联合导出')
 const view=inspectTree(tree,{board:p.board,doc:p.g.doc})
 const {nets,board,g}=parsePCB(tree.data.get(view.name).toString('utf8').replace(/^\uFEFF/,''))
 const key=rows=>jsonHash(rows.map(t=>[t.ref,t.pin,t.name]).sort())
 check(board===p.board&&g.doc===p.g.doc&&key(nets)===key(p.pcb)&&p.index.pages.every(t=>tree.files.some(f=>f.name===t.path&&f.hash===t.hash)),'VERIFY_FAILED · 联合版端点或图纸已经变化')
 return {result,tree,nets,receipt:j.receipt}
}
export function currentHardware(db,p){
 const h=db.one('SELECT job FROM bp_native_heads WHERE project=?',p.id)
 if(!h)return null
 try{return hardware(db,p,h.job).result}catch(error){return {blocked:error.message}}
}
