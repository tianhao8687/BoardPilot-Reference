// A local copy of a real project and dated, byte-bound EDA observations.
// It never asserts that an editor, toolchain or account is live on the receiving PC.
import{readFileSync}from'node:fs'
import{resolve,join}from'node:path'
import{zipSync}from'fflate'
import{sha}from'./eda.mjs'
import{check}from'../core/sources.mjs'
import{inspectArchiveProject,commitArchiveProject}from'./intake.mjs'
import{matchFolder,compareRevision}from'./native/refresh.mjs'
import{readTree}from'./native/tree.mjs'
import{importSource}from'./project.mjs'
import{finger}from'./store.mjs'

export function newQwiic(db,key,seq,d){
 const root=resolve('fixtures/refactor/qwiic')
 const read=(n,h)=>{
   const content=readFileSync(join(root,n))
   check(sha(content)===h,'STALE_BASE · 样例文件摘要已变化，请恢复已校验的安装包')
   return content
 }
 const origin=JSON.parse(read('origin.json','49d461020adb3837b2ea675ad28a700b5827951e1ef5d57338bff0ac65128121'))
 const receipt=read('native-receipt.json','0e54e4dec568b7444f90b7bd9c69ba284a4129e8241d57e2c5790072269c7b6c')
 const fw=read('board.h','22d8b6d3a24c0501af432c5ada65045584a62e2445be9d82fa3ddff174d2c978')
 const tree=readTree(join(root,'project','th-node-qwiic.eprj3'))
 const {pcb,sheet,files}=JSON.parse(receipt)
 check(files.hash===tree.hash&&tree.files.every(t=>origin.files[t.name]===t.hash),'STALE_BASE · 多板工程已改变，不使用旧网表')
 const parts=Object.fromEntries([...tree.data].filter(([n])=>/\.(eprj3|epcb2|esch2|ecfg)$/.test(n)))
 const base64=Buffer.from(zipSync(parts,{mtime:new Date(2000,0,1)})).toString('base64')
 const {ticket}=inspectArchiveProject(db,key,seq,{base64})
 return commitArchiveProject(db,key,seq,{ticket,base64,confirm:true,doc:origin.doc,mode:'sheets',name:d.name,rev:d.rev,variant:d.variant},p=>{
    const data=matchFolder(tree,p)
    const result=compareRevision(p,data,pcb,sheet)
    const at='2026-12-17T13:01:03.236Z',version='4.1.126.e878aa07'
    const enet=db.put(Buffer.from(sheet.netlist))
    p.files.sch={name:'native-schematic.enet',hash:enet,size:Buffer.byteLength(sheet.netlist),board:p.board,rev:p.rev,variant:p.variant,at}
    p.sch=result.rows
    Object.assign(p.index,{archive:tree.hash,origin:'professional-reopen',recordedAt:at,enet})
    p.observation={...result.report,at,version,project:p.id,board:p.board,doc:p.g.doc,source:tree.hash,files:data.files,
       index:p.files.source.hash,enet,receipt:db.put(receipt),recorded:true}
    p.rules=pcb.drc;p.ruleInput=finger(p.g);p.externalRules=true
    importSource(db,p,'fw','board.h',fw)
    p.exampleSource={label:'TH-Node-Qwiic',commit:origin.commit,source:origin.source,at,recorded:true}
 })
}
