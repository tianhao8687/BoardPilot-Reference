import {check} from '../../core/sources.mjs'
import {quoteTime,nextQuoteChange} from '../../core/pricing.mjs'
import {jsonHash as hash} from './facts.mjs'

const wrong='VERIFY_FAILED · 请核实原件、对象及固件目标。'
function materials(p,ref,value){
 const row=p.parts.find(x=>x.ref===ref.ref&&x.line===ref.line)
 check(row&&row.part===value.part,wrong)
 const time=quoteTime(row),deadline=nextQuoteChange([row])
 const unit='块板'
 return {type:'quote',version:p.rev,document:p.files.parts.hash,record:ref.line,object:hash([p.id,p.variant,p.board,ref.ref,row.part]),
   usage:hash([row.ref,row.part,row.qty,row.dnp,p.dnp,p.omitted,p.assembly,value.lot,unit,row.pool]),
   stock:hash([p.files.parts.hash,row.part,row.stock,row.quotedAt,row.expiresAt,row.date,row.status,row.quoteId,row.pack,row.pool,row.source,row.moq,row.multiple,row.lossBps,
     value.lot,unit,value.demand,value.gap]),unit,deadline,issue:value.issue||time.issue||null}
}
export function dependencyProof(db,p,ref,v){
 if(ref.type==='quote')return materials(p,ref,v)
 check(ref.type==='pin'&&ref.projectId===p.id&&ref.docId==='pcb:'+p.g.doc&&v.physical&&v.focus?.pad?.id===ref.pad.id,wrong)
 const row=v.code.find(x=>x.line===ref.line)
 check(v.hash===ref.firmware&&p.fw.target&&row&&hash(row)===ref.lineHash,wrong)
 for(const key of ['source','sch','geometry','fw'])db.get(p.files[key].hash)
 // The drawing viewer's key embeds the revision label. Verify that key
 // on every lookup, but compare physical pad identity and source bytes.
 const {source:viewer,...pad}=ref.pad
 check(viewer===ref.source,wrong)
 const object=hash([p.id,p.board,p.variant,p.g.doc,ref.ref,ref.number,ref.pad.id,ref.pad.component,ref.pad.footprint])
 const relation=hash([object,ref.net,v.net,p.fw.target,row.text.trim().split(/\s+/).slice(0,-1)])
 return {type:'pin',version:p.rev,object,relation,
    net:hash([relation,pad,ref.netlistHash,ref.fileHash,v.boardPin,ref.archiveHash]),
    line:hash([relation,ref.file,ref.firmware,ref.lineHash,ref.line,v.firmwarePin]),
    document:ref.docId,firmware:ref.firmware,target:p.fw.target}
}
