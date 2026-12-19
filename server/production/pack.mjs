import{readFileSync}from'node:fs'
import{zipSync}from'fflate'
import Papa from'papaparse'
import{sha}from'../eda.mjs'
import{check,csv,clean}from'../../core/sources.mjs'
import{parsePlacement}from'../project.mjs'
import{fabricationLayers,parseBom}from'../fabrication.mjs'
import{jsonHash}from'../agents/facts.mjs'
import{strictCsv}from'./inspect.mjs'
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n')
const zip=f=>Buffer.from(zipSync(f,{level:4,mtime:new Date(2000,0,1)}))
const table=(fields,data)=>Buffer.from('\ufeff'+Papa.unparse({fields,data},{newline:'\r\n',quotes:true})+'\r\n')
const columns=['Designator','Footprint','Mid X','Mid Y','Ref X','Ref Y','Layer','Rotation','SMD','Revision','Assembly','Plan']
const bomFields=['Designator','Quantity','Manufacturer Part','Supplier Part','Footprint','fitted','Revision','Assembly','Plan']
const digestFiles=files=>Object.fromEntries(Object.entries(files).map(([name,b])=>[name,{sha256:sha(b),bytes:b.length}]))
export function plan(p,c,review,d){
 const name=clean(d.name,'装配变体',40),note=clean(d.note,'工程依据',300)
 strictCsv([{name,revision:p.rev}])
 check(Array.isArray(d.dnp)&&d.dnp.length<review.rows.length,'DNP_INVALID · 请明确不装位号，至少保留一个实装件')
 const skip=new Set(d.dnp)
 check(d.dnp.length===skip.size&&d.dnp.every(ref=>review.rows.some(t=>t.ref===ref)),'DNP_INVALID · 不装位号有重复或不属于当前板')
 const all=review.rows.map(t=>({...t,fitted:!skip.has(t.ref)}))
 const manual=all.filter(t=>t.fitted&&!t.smd).map(t=>t.ref)
 const omit=n=>skip.size>0&&/\.(GTP|GBP)$/i.test(n)
 const layers=review.board.layers.filter(t=>!omit(t))
 const meta={project:p.id,seq:p.seq,board:p.board,doc:p.g.doc,revision:p.rev,variant:p.variant,name,note,dnp:[...skip].sort(),
   receipt:c.id,mode:c.mode,capturedAt:c.at,eda:c.version,source:c.source,files:c.files,pcb:p.files.geometry.hash,netlist:p.files.sch?.hash,
   boardCheck:review.board,drc:review.drc,connected:review.connected,layers,removedStencil:review.board.layers.filter(omit),
   total:all.length,fitted:all.length-skip.size,smt:all.length-skip.size-manual.length,manual,
   warnings:['只供评审。尚未实装、核对元件极性和贴片机旋转定义，禁止直接投产。','只附核验过的制板图层、钻孔与装配表，原始飞针数据、文档层和下单说明不随包导出。',
     ...(manual.length?['请人工复核非纯贴片位号及其工艺。']:[]),
     ...(skip.size?['此变体不随附钢网层。须按不装位号重新生成并复查钢网。']:[])],
   orderPlaced:false,production:false}
 return {...meta,rows:all,digest:jsonHash([meta,all])}
}
export function filesFor(a,gerber){
 const files={},mounted=a.rows.filter(t=>t.fitted),tag=[a.revision,a.name,a.digest]
 const xy=t=>[t.ref,t.pack,t.mx+'mm',t.my+'mm',t.x+'mm',t.y+'mm',t.side,t.angle,t.smd?'Yes':'No',...tag]
 const material=t=>[t.ref,1,t.mpn,t.supplier,t.pack,t.fitted?'yes':'DNP',...tag]
 files['BOM.csv']=table(bomFields,mounted.map(material))
 files['DNP.csv']=table(bomFields,a.rows.filter(t=>!t.fitted).map(material))
 files['position.csv']=table(columns,mounted.map(xy))
 files['position-smt.csv']=table(columns,mounted.filter(t=>t.smd).map(xy))
 files['manual.csv']=table(columns,mounted.filter(t=>!t.smd).map(xy))
 const layers=Object.fromEntries(fabricationLayers(gerber).filter(t=>a.layers.includes(t.name)).map(t=>[t.name,t.data]))
 check(Object.keys(layers).length===a.layers.length,'VERIFY_FAILED · 图层清单发生变化')
 files['Gerber.zip']=zip(layers)
 files['evidence.json']=json({unit:'mm',angle:'degrees, normalized to [0,360)',origin:'PCB Ref/Mid · EDA',rows:a.rows,layers:digestFiles(layers)})
 const upstream=JSON.parse(readFileSync('fixtures/refactor/qwiic/origin.json'))
 if(a.board===upstream.board&&a.doc===upstream.doc){
    files['origin/easyboard-LICENSE.txt']=readFileSync('fixtures/refactor/easyboard-LICENSE.txt')
    files['origin/engineering-source.json']=json({...upstream,changes:'专业版导出，按变体拆分装配表，去除附加资料，部分变体移除钢网。以 manifest.json 为准。'})
 }
 files['请先阅读.txt']=Buffer.from(['BoardPilot · 装配评审 · '+a.revision+' / '+a.name,'变体依据：'+a.note,
   '当前板 '+a.board+' · '+a.doc,'装配 '+a.fitted+' · 其中纯贴片 '+a.smt+' · 人工核对 '+(a.manual.join('、')||'无'),
   '不装 '+(a.dnp.join('、')||'无'),'position.csv 对应实装全集。position-smt.csv 仅列纯贴片，manual.csv 单列其余实装件，不可叠加采购。DNP.csv 数量指被省略件数。',...a.warnings,'摘要 '+a.digest].join('\r\n'))
 const {rows,files:origin,...meta}=a
 files['manifest.json']=json({schema:'boardpilot.assembly-review.1',...meta,origin,files:digestFiles(files)})
 const bytes=zip(files)
 check(bytes.length<=8*1024*1024,'评审包超过 8 MiB，请手动复核并拆分')
 return {bytes,manifest:sha(files['manifest.json'])}
}
const near=(x,y)=>Number.isFinite(x)&&Math.abs(x-y)<=0.002000001
const mm=v=>/^-?\d+(?:\.\d+)?mm$/.test(v)?Number.parseFloat(v):NaN
export function compare(a,type,contents){
 check(['position','bom'].includes(type)&&typeof contents==='string'&&Buffer.byteLength(contents)<=3000000,'仅支持 3 MB 内的坐标或 BOM 表')
 const table=csv(contents)
 const actual=type==='position'?parsePlacement(contents):parseBom(contents)
 const fitted=new Map(a.rows.filter(t=>t.fitted).map(t=>[t.ref,t]))
 const seen=new Set(),issues=[]
 const flag=(ref,field,line)=>issues.push({ref,field,line})
 for(const r of actual){
    const {ref,line}=r,t=fitted.get(ref),o=table[line-2]
    const issue=field=>flag(ref,field,line)
    if(seen.has(ref))issue('位号重复')
    seen.add(ref)
    if(!t){issue(a.dnp.includes(ref)?'应当不装':'多出的位号');continue}
    if(o.Revision!==a.revision||o.Assembly!==a.name||o.Plan!==a.digest)issue('版次、变体或计划摘要不符')
    if(r.pack!==t.pack)issue('封装')
    if(type==='position'){
       if(!near(mm(o['Ref X']),t.x)||!near(mm(o['Ref Y']),t.y))issue('元件坐标')
       if(!near(mm(o['Mid X']),t.mx)||!near(mm(o['Mid Y']),t.my))issue('吸取中心')
       if(r.side!==t.side)issue('面别')
       if(((r.angle%360)+360)%360!==t.angle)issue('角度')
       if(o.SMD!==(t.smd?'Yes':'No'))issue('贴装方式')
    }else if(r.mpn!==t.mpn||r.supplier!==t.supplier||!r.fitted||o.fitted!=='yes'||o.Quantity!=='1'||o.Designator!==t.ref)issue('实装数量、料号或供应商')
 }
 for(const ref of fitted.keys())if(!seen.has(ref))flag(ref,'缺少实装件',null)
 return {status:issues.length?'blocked':'matched',count:issues.length,issues:issues.slice(0,100),digest:a.digest,sha256:sha(Buffer.from(contents)),production:false}
}

// The change list deliberately omits archives, fabrication layers and raw
// tables. Record their digests and physical line numbers for local review.
export function changePackage(report,review){
 const {prior,current,scope,ref,count,rows,tables,files,follow,limits,diff}=report
 const cleanText=s=>String(s).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ')
 const label=(r,k)=>r.lines[k]&&tables[k]?.name?cleanText(tables[k].name)+' 第 '+r.lines[k]+' 行':null
 const txt=['BoardPilot · 本批变化清单 · 只供评审',review.historic?'历史快照，不能按当前工程认领。':'对应导出时的工程快照。',
   '本批 '+cleanText(current.revision)+' / '+cleanText(current.variant),
   '本批 PCB '+(current.pcb||'待补')+' · 制板原件 '+(current.gerber||'待补'),
   (review.amendment?'对照修订稿 ':'对照原资料 ')+cleanText(prior.name||'来源待补')+' · '+cleanText(prior.revision||'版本未确认')+' / '+cleanText(prior.variant||'装配未确认'),
   '对照 PCB '+(prior.pcb||'待补')+' · 制板原件 '+(prior.gerber||'待补'),
   ...(prior.reviewGerber?['评审包内制板文件 '+prior.reviewGerber+'，单独记录，不判定与制板原件相同。']:[]),
   scope==='site'?'只检查 '+ref+'。其余位置未检查。':'本板 '+count.positions+' 个坐标位置 · '+count.lines+' 行物料 · '+count.smd+' 处纯贴片标记 · '+count.fitted+' 处计划实装',
   '有变化的位号　'+(report.affected.join('、')||'在可比范围内未发现'),
   '仍待核实　'+(report.pending.join('、')||'请核对以下范围限制'),
   '需重出或复核　'+(files.join('、')||'请结合工艺与范围确认'),...follow,limits.bare,limits.assembly,
   '未提交订单，未批准生产。']
 if(diff)txt.push('已复核消除　'+(diff.cleared.map(d=>d.ref+' '+d.field).join('、')||'无'),
   '缺证据未解除　'+(diff.unverified.map(d=>d.ref+' '+d.field).join('、')||'无'))
 for(const r of rows){
   txt.push('',r.ref+'　'+({same:'已查字段一致',changed:'有变化',pending:'待核对'}[r.status]),
      '本批　'+(['bom','position'].map(k=>label(r,k)).filter(Boolean).join('、')||'未列'),
      '对照　'+(['oldBom','oldPosition','skipped'].map(k=>label(r,k)).filter(Boolean).join('、')||'未列或待补'))
   for(const d of r.changes)txt.push('  '+d.field+'　'+cleanText(d.from)+' → '+cleanText(d.to)+
      (d.unit?' mm（'+(d.delta>0?'+':'')+d.delta+' mm）':''))
   if(r.files.length)txt.push('  处理　'+r.files.join('、'))
   for(const s of r.notes)txt.push('  待查　'+s)
   if(r.checked.length)txt.push('  一致　'+r.checked.join('、'))
 }
 const data={'本批变化清单.txt':Buffer.from('\uFEFF'+txt.join('\r\n')+'\r\n'),'review.json':json({...report,review})}
 data['manifest.json']=json({schema:'boardpilot.assembly-changes.1',...review,files:digestFiles(data),
    production:false,orderPlaced:false})
 const result=zip(data)
 check(result.length<=8*1024*1024,'资料超过评审包大小限制，请按范围拆分。')
 return result
}
