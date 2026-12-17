import{parsePlacement,raw}from'../project.mjs'
import{parseBom,inspectArchive}from'../fabrication.mjs'
import{check,csv,netDiff,parseNet}from'../../core/sources.mjs'
import{jsonHash}from'../agents/facts.mjs'
import{bindTree}from'../native/tree.mjs'
import{sha}from'../eda.mjs'

const mm=mil=>Number((mil*0.0254).toFixed(6))
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=0.002000001
const orient=a=>(a%360+360)%360
const coords=r=>[r.ref,r.pin,r.name]
const edgeSet=rows=>jsonHash(rows.filter(t=>t.name&&t.state==='connected').map(coords).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))
export function outlineRectangle(d){
 const outlines=d.rows.filter(t=>t.type==='POLY'&&t.value.layerId===11)
 check(outlines.length===1,'UNSUPPORTED_OUTLINE · 只核验单个矩形板框')
 const path=outlines[0].value.path
 if(path[0]==='R'&&path.length>=5&&path.slice(1,5).every(Number.isFinite)&&path[3]>0&&path[4]>0)
    return {x:mm(path[1]),y:mm(path[2]-path[4]),width:mm(path[3]),height:mm(path[4])}
 check(path.length===11&&path[2]==='L','UNSUPPORTED_OUTLINE · 板框不是四段闭合直线')
 const values=path.filter((_,i)=>i!==2)
 const points=Array.from({length:5},(_,i)=>values.slice(i*2,i*2+2))
 const xs=points.map(pair=>pair[0]),ys=points.map(pair=>pair[1])
 check(values.every(Number.isFinite)&&new Set(xs).size===2&&new Set(ys).size===2&&new Set(points.slice(0,4).map(t=>t.join())).size===4&&xs[0]===xs[4]&&ys[0]===ys[4]&&
   points.slice(1).every(([x,y],i)=>(x===xs[i])!==(y===ys[i])),'UNSUPPORTED_OUTLINE · 板框曲线或没有闭合')
 return {x:mm(Math.min(...xs)),y:mm(Math.min(...ys)),width:mm(Math.max(...xs)-Math.min(...xs)),height:mm(Math.max(...ys)-Math.min(...ys))}
}
function cutouts(d){
 const holes=[]
 function add(t,part,x,y){
   const c=part?.value||{layerId:1,x:0,y:0,angle:0}
   check(c.layerId===1&&[x,y,c.x,c.y,c.angle].every(Number.isFinite),'UNSUPPORTED_HOLE · 非顶面定位孔需人工复核')
   const a=c.angle*Math.PI/180
   holes.push({id:t.id,ref:part?d.names.get(part.id):null,line:t.line,
      x:mm(c.x+x*Math.cos(a)-y*Math.sin(a)),y:mm(c.y+x*Math.sin(a)+y*Math.cos(a))})
 }
 function read(rows,part){
    for(const t of rows){
       const v=t.value
       if(!v)continue
       if(t.type==='FILL'&&v.layerId===12){
          for(const p of v.path){
             check(p[0]==='CIRCLE'&&p.length===4&&p[3]>0,'UNSUPPORTED_HOLE · 只支持圆形挖空')
             add(t,part,p[1],p[2])
          }
       }
       if(t.type==='PAD'&&v.plated===false&&v.hole?.width>0){
          check(v.hole.holeType==='ROUND'&&!v.padOffsetX&&!v.padOffsetY,'UNSUPPORTED_HOLE · 只支持同心圆孔')
          add(t,part,v.centerX,v.centerY)
       }
    }
 }
 read(d.rows,null)
 for(const c of d.components)read(d.bundle.get(d.footprints.get(c.id)).atoms.values(),c)
 return holes
}
function gerber(d,bytes){
 const parsed=inspectArchive(bytes),rect=outlineRectangle(d),holes=cutouts(d)
 check(!parsed.error&&!parsed.missing.length&&parsed.layers.every(t=>t.mm&&t.end),'VERIFY_FAILED · 制板层、单位、文件终止符或校验不符')
 check(parsed.rect&&Object.keys(rect).every(k=>near(rect[k],parsed.rect[k])),'VERIFY_FAILED · 制板图与板框不匹配')
 check((parsed.holes?.length??0)===holes.length&&holes.every(t=>parsed.holes.filter(([x,y])=>near(t.x,x)&&near(t.y,y)).length===1),'VERIFY_FAILED · 非金属化孔的中心坐标或数量不同')
 return {rect,holes,layers:parsed.layers.map(t=>t.name),comparison:parsed.rect,drills:parsed.holes||[],toleranceMM:0.002}
}
export const strictCsv=rows=>{
 for(const row of rows)for(const s of Object.values(row))
   check((Number.isFinite(s)||!/^[=+@-]/.test(String(s).trimStart()))&&!/[\x00-\x1f]/.test(String(s)),'UNSAFE_CSV · 表内含公式或不可导出的控制字符')
 return rows
}
const only=(list,key,label)=>{
  const m=new Map()
  for(const v of list){
    const k=v[key]
    check(k&&!m.has(k),'VERIFY_FAILED · '+label+' 位号或唯一标识缺失或重复 '+k)
    m.set(k,v)
  }
  return m
}
function millimetres(n){
 check(/^-?\d+(?:\.\d+)?mm$/.test(n),'VERIFY_FAILED · 中心坐标缺少 mm 单位')
 return Number.parseFloat(n)
}
export function reviewPopulation(p,tree,files){
 const d=bindTree(tree,p)
 check(p.g.doc===d.doc&&p.board===d.board&&p.files.geometry.hash===sha(tree.data.get(d.name)),'WRONG_BOARD · 工程或 PCB 不符')
 const {parts,drc,rats,nets}=JSON.parse(files['read.json'])
 check(drc?.state==='passed'&&drc.totalCount===0&&drc.failedItems===0&&drc.violations?.length===0,'DRC_BLOCK · 原生规则未通过或结果不完整')
 check(rats?.total===0&&rats.hasMore===false&&rats.items?.length===0,'VERIFY_FAILED · 飞线未清零或未完整回读')
 const net=parseNet(JSON.stringify(nets),{board:p.board,page:p.g.doc})
 check(p.sch?.length&&!p.sch.some(t=>t.issue)&&netDiff(p.sch,p.pcb,p.board)?.length===0&&edgeSet(net)===edgeSet(p.pcb),'VERIFY_FAILED · 必须确认同版原理图与 PCB 端点')
 const bom=parseBom(raw(files['bom.csv'])),contents=raw(files['position.csv'])
 const pos=parsePlacement(contents),opts=csv(contents)
 const byRef=only(pos,'ref','坐标表'),byBom=only(bom,'ref','BOM'),byId=only(parts,'id','原生回读')
 const n=d.components.length
 check(n>0&&n<=3000&&byRef.size===n&&byBom.size===n&&byId.size===n&&Object.keys(nets.components).length===n&&p.g.parts.length===n,'VERIFY_FAILED · 未取得单板完整数量的 BOM、坐标与原生网表')
 const rows=d.components.map(c=>{
    const ref=d.names.get(c.id),a=byId.get(c.id),b=byBom.get(ref),r=byRef.get(ref),v=c.value
    const fail=label=>'VERIFY_FAILED · '+ref+' '+label
    check(a&&b&&r&&a.ref===ref&&a.uid&&a.uid===v.attrs?.['Unique ID'],'WRONG_BOARD · 位号、唯一标识或 PCB 对象不一致 '+ref)
    const props=nets.components[a.uid]?.props
    check(props&&props.Designator===ref&&props['Unique ID']===a.uid&&props.Footprint===d.footprints.get(c.id),fail('原生网表器件或封装身份不同'))
    check(b.fitted&&b.pack&&b.mpn&&b.pack===r.pack&&b.pack===props.FootprintName&&b.mpn===props['Manufacturer Part']&&
      (props['Supplier Part']||'')===b.supplier,fail('原生制造商料号、封装、供应商或装配状态不同'))
    const side=v.layerId===1?'T':v.layerId===2?'B':''
    check(side&&side===r.side&&a.layer===v.layerId&&orient(a.angle)===orient(v.angle)&&orient(r.angle)===orient(v.angle),fail('面别或方向不一致'))
    check(near(mm(v.x),r.x)&&near(mm(v.y),r.y)&&near(mm(a.x),r.x)&&near(mm(a.y),r.y),fail('坐标与原生器件不一致'))
    const o=opts[r.line-2],mx=millimetres(o['Mid X']),my=millimetres(o['Mid Y'])
    check(o.Designator===ref&&['Yes','No'].includes(o.SMD)&&near(mx,r.x)&&near(my,r.y),fail('吸取中心与器件原点不一致或装配方式未知，须核对贴片基准'))
    return {ref,id:c.id,uid:a.uid,mpn:b.mpn,supplier:b.supplier,pack:b.pack,x:r.x,y:r.y,mx,my,angle:orient(r.angle),side,smd:o.SMD==='Yes',pcbLine:c.line,bomLine:b.line,positionLine:r.line}
 })
 only(rows,'uid','元件')
 strictCsv(rows)
 const board=gerber(d,files['gerber.zip'])
 return {board,rows,drc:{checked:drc.checkedAt,violations:drc.violations.length,rats:rats.total},connected:net.filter(t=>t.name).length}
}
