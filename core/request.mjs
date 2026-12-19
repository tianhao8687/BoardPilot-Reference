import {nativeMove} from './native-move.mjs'
import{ledger,assemblyOf,omitted}from'./pricing.mjs'
import { quote,check } from './sources.mjs'
import { inspectMove } from './board.mjs'

// Explicit quantities are separate estimates. Preserve original UTF-16 spans for review.
const supplySignal=/供货|库存|采购|缺料|缺口|[料物]价|单价|替代|替换料|备料|报价|多少钱|物料|下单|批量|用量|料号|用料|缺几|够不够|够吗|还差(?:几|多少)颗|还缺|需求量|\d\s*(?:套|块板|整拼)/
const refPattern=/(?<![a-z0-9_])([a-z]{1,7}\d+[a-z]?)(?![a-z0-9_])/ig
const numberPattern=/(?<![A-Za-z0-9_.])([+−负\-]?\s*\d+(?:,\d+)*(?:\.\d+)?)\s*(整拼|块板|单机|套|片|台|块|板|颗|个|张|箱|盘|件|批|只|pcs|sets?)?/gi
const unitSet=new Set(['套','块板','整拼','台','单机','块','板','片'])
const unique=x=>[...new Set(x)]
// Keep original offsets. Text inside a URL must never select a part, lot or provider.
export const engineeringText=text=>text.replace(/(?:https?:\/\/|www\.)[^\s<>"'，；。！？、）】]+/gi,v=>' '.repeat(v.length))
export function normalize(source){
 source=engineeringText(source)
 let text='',map=[]
 for(let i=0;i<source.length;){
    const char=String.fromCodePoint(source.codePointAt(i))
    const form=char.normalize('NFKC').replace(/、/g,';')
    text+=form
    for(let j=0;j<form.length;j++)map.push(i)
    i+=char.length
 }
 map.push(source.length)
 return {text:engineeringText(text),map}
}
function negative(text,offset,end){
 const left=text.slice(0,offset).split(/[,;。！？\n]/).at(-1)
 const right=text.slice(end).split(/[,;。！？\n]/)[0]
 return /(?:不必|不要|别|不需要|不用|无需|排除|不查|不算|不改|禁止|撤销|取消)(?:再|去|先|给|核对|计算|查|算|移动|改)?\s*$/.test(left)||
  /^\s*(?:先)?(?:别|不必|不需要|不用|不要|不|无需)(?:再)?(?:查|算|核对|改|动|移)/.test(right)
}
const clauseAt=(text,pos)=>text.slice(0,pos).replace(/[^,;。！？\n]/g,'').length
const roleTerms={
 layout:/左移|右移|向左|向右|平移|挪|移动|调到|横坐标|中心.{0,13}\d|\bX\s*(?:=|为|改到|至|设为)\s*[\d.]+|对齐开孔|布局/i,
 silk:/丝印|文字跟|标注跟|印字|标识跟/,
 procurement:/库存|采购|缺料|缺口|备料|报价|物料|用量|单价|核价|算料|算价|备货|还缺|够不够|够吗|还差(?:几|多少)颗/,
 signal:/引脚|固件|软硬件|I[²2]C|[Ss][Dd][Aa]|[Ss][Cc][Ll]|[Gg][Pp][Ii][Oo]|线序|管脚|脚位|接线|测试点/,
 datasheet:/手册|规格书|数据表|datasheet|替代料|等效替换/i,
 bench:/样机|板号|复测|实测|波形|串口记录/,
 plan:/方案设计|续航|整理需求|电源预算|功耗预算/,
}
export const roleNames={layout:'定位器件',silk:'跟随丝印',procurement:'核算采购',signal:'核对固件引脚',datasheet:'核对料号手册',bench:'样机与复测',plan:'需求与方案',review:'审查工程',question:'工程问答'}
function limits(text,map,source){
 const rows=[]
 for(const [key,rx] of [['preview',/只(?:给我|做|给|要|出)?(?:看)?(?:预览|建议|提案|方案|读|差异)|仅(?:供)?(?:预览|提案|评审|只读)|不要(?:写|改板)|禁止写|不落盘/],['holes',/安装孔.{0,4}(?:不动|固定|不变|别动|不要移)|(?:不要|别|不)(?:动|改|移)安装孔|保留(?:原)?孔位/],['firmware',/不(?:要)?改(?:动)?(?:代码|固件)|固件(?:别|不)动|禁止写固件/],['board',/板子?别动|PCB 不改|不(?:要)?改板|禁止改板/]]){
   const m=rx.exec(text)
   if(m)rows.push({key,text:source.slice(map[m.index],map[m.index+m[0].length]),start:map[m.index],end:map[m.index+m[0].length]})
 }
 return rows
}
function normalizedUnits(unit){
 if(['板','块板','块','片'].includes(unit))return 'boards'
 if(unit==='整拼')return 'panel'
 return 'sets'
}
const refusal=(reason,trace={})=>({error:reason,rows:[],total:0,...trace})
function quantities(text){
 const out=[]
 if(/(?:^|[^a-z0-9])(?:\.\d+|\d+[.,][.,\s]+\d+|\d+\s+(?:,\s*)?\d+|\d+(?:,\d+)*\.(?!\d))\s*(?:套|台|块|片|板|整拼|颗)/i.test(text))
   return [{n:NaN,index:0,unit:'块板',clause:0}]
 for(const m of text.matchAll(numberPattern)){
   const i=m.index,end=i+m[0].length,unit=m[2]||''
   if(/^(?:\s*(?:mm|毫米|mil|V\b|mA\b|h\b|小时|度|°|%|[Ωμ]))/i.test(text.slice(end)))continue
   if(/(?:^|[^\d])(?:Rev\.?|第)\s*$/i.test(text.slice(0,i))&&!unit)continue
   const literal=m[1].replace(/\s/g,'').replace(/[负−]/,'-')
   const valid=/^\+?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(literal)&&!/(?:[.+\-−]|(?:^|[^a-z\d])\d+[,，])\s*$/i.test(text.slice(0,i))&&
     !/^[.,]\s*\d/.test(text.slice(end))&&!/(?:^|\s)\d+\s+$/.test(text.slice(0,i))
   out.push({n:valid?Number(literal.replaceAll(',','')):NaN,index:i,unit,clause:clauseAt(text,i)})
 }
 return out
}
// Preserve the operation independently of how the user spelled the number.
function relation(text,m){
 const prefix=text.slice(0,m.index).trimEnd()
 if(/(?:加|减|增加|减少|改|换|调整|增|降|提高|扩大|补)(?:到|至|成|为)|(?:合计|总共|一共|总量|改按|按总数|只算这批)$/.test(prefix.slice(-5)))return 'total'
 if(/(?:减|减少|减去|减掉|少做|少生产|少算|少要|少备|缩减|少|扣除|去掉|取消掉)(?:了|做)?$/.test(prefix))return 'subtract'
 if(/(?:加|增加|追加|加上|多做|多生产|多算|多要|多备|多|增|补做|增做|再做)(?:了|做)?$/.test(prefix))return 'add'
 if(/(?:新|另|追加的)一?批/.test(prefix)&&!/单独|只算|独立|分开/.test(prefix))return 'ask'
 return 'total'
}
export function boardCount(input){
 const s=String(input).normalize('NFKC').trim()
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return null
 const n=Number(s.replaceAll(',',''))
 return Number.isSafeInteger(n)&&n>0&&n<=1000000?n:null
}
// A terse quantity is meaningful only within a verified conversation.
// Reuse the same token rules as purchase(), including URL removal and units.
export function estimateIntent(source,refs=[]){
 const {text}=normalize(source)
 if(!text.trim()||text.length>400||/下单|外发|发给|改板|报价时间|不要|不算|不查|取消|排除|不改|无需|禁止|codex|workbuddy/i.test(text)||
   Object.entries(roleTerms).some(([role,re])=>role!=='procurement'&&re.test(text)))return null
 const mentions=unique(Array.from(text.matchAll(refPattern),m=>m[0].toUpperCase()))
 const cited=unique(refs.filter(r=>['object','quote','anchor'].includes(r.type)&&r.ref).map(r=>r.ref.toUpperCase()))
 const q=quantities(text)
 const relative=q.some(m=>relation(text,m)!=='total')
 const next=relative||/^(?:\s*(?:(?:增|减|加|增大|增加|减少|降低)(?:到|至|为)|那么?|再|如果|改|换|还是|继续|接着|上(?:一|次)|这次|按原|同样|也算|只算))|呢\s*[?？。]*$/.test(text)
 if(!q.length&&!(next&&mentions.length))return null
 // A bare ref or number can continue a purchase. A question about a pin,
 // package, voltage or another attribute must still reach its own handler.
 if(!relative&&!roleTerms.procurement.test(text)&&!q.some(x=>x.unit)){
   const rest=text.replace(refPattern,'').replace(/那么?|如果|(?:增|减|加|增大|增加|减少|降低)(?:到|至|为)|改成|改为|改按|换成|改|换|还是|或者|继续|接着|这次|上次|一样|同样|按原|批量|数量|试算|核算|再|也|只|算|按|和|或|呢|吗|吧|[+\-负−\d\s,.。?、]/g,'')
   if(rest)return null
 }
 if(!next&&!roleTerms.procurement.test(text)&&!q.some(x=>x.unit)&&!cited.length)return null
 if(!next&&!roleTerms.procurement.test(text)&&!mentions.length&&!/^\s*(?:按|算|核算|试算|做)?\s*[+\-负−]?\s*[\d.,]+\s*(?:套|块板|块|板|片|整拼|颗|台|单机)\s*[?？。]*$/.test(text))return null
 // Keep deliberately paired or combined requests in the full purchase parser.
 if((mentions.length>1||q.length>1)&&/分别|各自|两批|两种|分批|每批|合并|对比|比较|每种|各按/.test(text))return null
 if(q.length===2&&q.every(m=>Number.isSafeInteger(m.n))&&/(?:改为|改成|改按|最终按|更正为)\s*$/.test(text.slice(q[0].index,q[1].index)))q.shift()
 const amounts=q.map((a,i)=>({quantity:a.n,unit:a.unit||q[i+1]?.unit||'',operation:relation(text,a)}))
 const invalid=amounts.some(a=>!Number.isSafeInteger(a.quantity)||a.quantity<1||a.quantity>1000000)
 const pieces=amounts.some(a=>a.unit&&!unitSet.has(a.unit))
 return {mentions,cited,amounts,next,invalid,pieces}
}
export function unitKind(unit){return unitSet.has(unit)?normalizedUnits(unit):null}
function getSelection(p,refs){
 return unique(refs.filter(r=>['object','quote','anchor'].includes(r.type)&&r.ref).map(x=>x.ref))
}
export function purchase(p,source,refs=[],selected=''){
 const {text,map}=normalize(source)
 if(engineeringText(source)!==source&&!refs.length)selected=''
 const parts=p.parts||[],inventory=new Map(parts.map(t=>[t.ref.toUpperCase(),t.ref]))
 const all=Array.from(text.matchAll(refPattern)).map(m=>({
   ref:m[0].toUpperCase(),start:map[m.index],end:map[m.index+m[0].length],index:m.index,clause:clauseAt(text,m.index),
   denied:negative(text,m.index,m.index+m[0].length)
 })).filter(t=>!['I2C','R7REV'].includes(t.ref)&&!/^GPIO\d+$/.test(t.ref))
 const clauses=text.split(/[,;。！？\n]/)
 const focus=getSelection(p,refs)
 const byRef=all.some(t=>inventory.has(t.ref)&&/(?:^|[,;。！？\n])\s*(?:请|帮我|再|只)?查(?:询|一下)?\s*$/i.test(text.slice(0,t.index))&&/^\s*(?:[?？。！,;]|$)/.test(text.slice(t.index+t.ref.length)))
 if(!supplySignal.test(text)&&!byRef&&!/查料|查(?:询)?价格/.test(text))return null
 const relevant=all.filter(t=>!t.denied&&!(
   (roleTerms.layout.test(clauses[t.clause])||roleTerms.signal.test(clauses[t.clause]))&&
    !roleTerms.procurement.test(clauses[t.clause])&&!inventory.has(t.ref)
 ))
 const specified=unique(relevant.map(t=>t.ref))
 const denied=all.filter(t=>t.denied).map(t=>t.ref)
 const targets=specified.length?specified:all.length?[]:focus.length?focus:selected?[selected]:[]
 const binding=specified.length?'正文':focus.length?'引用':'当前对象'
 const info={binding,denied,mentions:all,targets}
 if(!targets.length)return refusal(denied.length?'已排除 '+denied.join('、')+'，未选择其他物料。':'请指定需要查料的位号。',info)
 if(targets.length>36)return refusal('位号过多，请按 36 个以内拆开核对。',info)
 if(focus.length&&specified.length&&focus.some(k=>!specified.includes(k)&&!denied.includes(k))&&
    !specified.some(k=>!inventory.has(k))&&!roleTerms.layout.test(text)&&!roleTerms.signal.test(text))
    return refusal('引用 '+focus.join('、')+' 与正文 '+specified.join('、')+' 不一致，请先确认对象。',info)
 const qty=quantities(text)
 if(qty.some(m=>relation(text,m)!=='total'))return refusal('请先在原对话核对增减后的总量，或明确要算的总批量。',info)
 if(!qty.length&&/数量|批量|几套|[一二三四五六七八九十百千万]+\s*(套|台|块板)/.test(text))return refusal('请确认数量和单位，未使用默认批量。',info)
 if(qty.some(m=>!Number.isSafeInteger(m.n)||m.n<1||m.n>1000000))return refusal('每批数量须为 1 到 100 万的整数。',info)
 if(qty.some((m,i)=>!m.unit)){
   for(const [i,m] of qty.entries()){
     const next=qty[i+1]
     if(!m.unit&&next?.unit&&/^[\s,和与及或、到]*$/.test(text.slice(m.index+String(m.n).length,next.index)))
         m.unit=next.unit
   }
 }
 if(qty.some(m=>!unitSet.has(m.unit)))return refusal('数量的单位缺失或不支持，请明确套数、板数或整拼。',info)
 if(qty.length>1&&(/还是|或(?:者|是)?\s*\d|到底|不确定|二选一|\d+\s*(?:套|块板)?\s*(?:至|到|~|-)\s*\d+/.test(text)||
    (qty.length===2&&targets.length===1&&!/(分别|各|两批|分批|两种|和|与|及|对比|比较|再算|另[一]?批|、|改为|改成|改按)/.test(source))))
   return refusal('批量有多个解释，请确认是独立批次还是改口。',info)
 if(qty.length>1&&/(?:改为|改成|改按|最终按|更正为)/.test(text))qty.splice(0,qty.length-1)
 if(!qty.length){
   if(!p.lot||!p.parts?.length)return refusal('尚未指定批量与装配关系。',info)
   qty.push({n:p.lot,index:-1,unit:'套',clause:-1,default:true})
 }
 const mode=targets.length>1&&qty.length>1?
    (targets.length===qty.length&&(/分别(?:按|算|是|为)?\s*\d/.test(text)&&!/各|每[个种料]|各自/.test(text)||
      relevant.length===targets.length&&relevant.every((t,i)=>qty[i].index>t.index&&(i===targets.length-1||qty[i].index<relevant[i+1].index)))?'paired':
      /各|每[个种料]|各自|每批|两料都|均按/.test(text)?'cross':'ambiguous'):'series'
 if(mode==='ambiguous')return refusal('请说明两种料是逐一配对，还是每种都计算各批数量。',info)
 if((mode==='cross'?targets.length*qty.length:Math.max(targets.length,qty.length))>80)return refusal('组合超过 80 项，请拆单。',info)
 const rows=[],errors=[]
 const assembly=assemblyOf(p),byBatch=new Map()
 for(const [idx,ref]of targets.entries()){
    if(!inventory.has(ref)){errors.push(ref+' 缺少本版本物料行或报价，不代查其他位号。');continue}
    const exact=inventory.get(ref)
    for(const m of mode==='paired'?[qty[idx]]:qty){
       const unit=normalizedUnits(m.unit)
       const factor=unit==='boards'?1:unit==='panel'?assembly?.panel:assembly?.boards
       if(!Number.isSafeInteger(factor)||factor<1){errors.push(ref+' 的每'+m.unit+'装配板数未知，请先确认装配关系。');continue}
       const lot=factor*m.n
       if(!Number.isSafeInteger(lot)||lot>1000000){errors.push('换算后超出 100 万块板，请分批。');continue}
       const q=quote(parts,exact,lot,omitted(p,exact))
       if(!q.length){errors.push(ref+' 没有本版报价。');continue}
       const key=qty.indexOf(m)
       if(!byBatch.has(key))byBatch.set(key,[])
       byBatch.get(key).push(rows.length)
       rows.push({ref:exact,lot,quantity:m.n,unit:m.unit,factor,default:!!m.default,
         use:q[0].qty,source:unit==='boards'?'直接按板计数':assembly.source||'工程师确认',binding,
         file:p.files?.parts?.hash,rows:q.map(x=>({...x,netGap:x.stock==null?null:Math.max(0,x.demand-x.stock)}))})
    }
 }
 const combined=[]
 for(const [index,positions]of byBatch){
    if(positions.length<2)continue
    const selected=positions.map(i=>rows[i])
    const order=ledger(p,{refs:selected.map(x=>x.ref),quantity:selected[0].lot,unit:'板'})
    for(const group of order.lines){
       if(group.rows.length<2&&!group.sharedSMT)continue
       const n=combined.push({...group,batch:index+1,boards:selected[0].lot})
       if(group.invalid)errors.push(group.issue)
       for(const split of group.rows){
          const row=selected.find(t=>t.ref===split.ref)
          row.group=n
          row.assigned=split
       }
    }
 }
 return {...info,rows,total:rows.length,error:unique(errors).join(' ')||null,mode,quantities:qty,...(combined.length?{combined}:{})}
}

export function proposePosition(p,source){
 if(p.g?.readOnly&&p.index?.doc)return nativeMove(p,source)
 try{
  const text=normalize(source).text
  const rel=[...text.matchAll(/(?:(?:向|往)?(左|右)(?:平|挪|移|动|移到|移动|边|边移)*|(?:移动|挪动)(?:向|往)?(左|右))\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/ig)].at(-1)
  const abs=[...text.matchAll(/(?:横坐标|中心|X\b|移到|放到|对齐|改为|改成)[^\d,。;\n]{0,15}(\d+(?:\.\d+)?)\s*(?:mm|毫米)/ig)].at(-1)
  if(!rel&&!abs)return {error:'请确认目标横坐标、单位和开孔基准。'}
  const g=p.g,c=check(g?.parts.find(t=>t.ref===g.ref),'没有明确的定位器件')
  const ports=[...text.matchAll(/(?<![A-Z0-9])(?:J|P|CN)\d+(?![A-Z0-9])/gi)]
  check(ports.length===0||ports.every(t=>t[0].toUpperCase()===c.ref.toUpperCase()),'请明确本板需要移动的对象，未自动改用默认接口。')
  check(g.frame==='front-left'&&c.side==='top'&&Number.isFinite(c.dx)&&Number.isFinite(c.dy),'基准、板面或中心偏置没有核实，请先校准。')
  const offset=[c.dx,-c.dy,-c.dx,c.dy][c.rotation/90]
  check(Number.isFinite(offset),'未标定旋转角度')
  const from=c.x+offset,relative=rel&&(!abs||rel.index>abs.index||abs.index+abs[0].length>=rel.index+rel[0].length)
  const target=Math.round(1000*(relative?from+Number(rel[3])*((rel[1]||rel[2])==='左'?-1:1):Number(abs[1])))/1000
  const result=inspectMove(g,target)
  return {...result,mode:relative?'relative':'absolute',center:from,target,axis:'front-left',object:c.id,
    silk:g.silk?{text:g.silk.text,from:g.silk.x,to:Math.round((g.silk.x+result.delta)*1000)/1000}:null}
 }catch(e){return {error:e.message}}
}
export function requirements(p,source,refs=[],selected=''){
 const {text,map}=normalize(source)
 const constraints=limits(text,map,source)
 const request=[],excluded=[],unknown=[],byRole=new Map()
 const providers=unique((text.match(/codex|workbuddy/ig)||[]).map(s=>s.toLowerCase()))
 const fragments=[...text.matchAll(/[^,;。！？\n]+/g)].map(m=>({value:m[0],pos:m.index}))
 const add=(role,provider,part)=>{
    const k=role+'|'+provider
    const s={start:map[part.pos],end:map[part.pos+part.value.length]}
    s.text=source.slice(s.start,s.end)
    if(!byRole.has(k)){
       const r={key:k,role,provider,title:roleNames[role],spans:[],state:'planned',required:true}
       byRole.set(k,r);request.push(r)
    }
    const r=byRole.get(k)
    if(!r.spans.some(v=>v.start===s.start))r.spans.push(s)
 }
 let named=[]
 for(const part of fragments){
   const clause=part.value
   const localNames=unique((clause.match(/codex|workbuddy/gi)||[]).map(t=>t.toLowerCase()))
   const actors=localNames.length?localNames:named
   named=[]
   let count=0
   for(const [role,re] of Object.entries(roleTerms)){
     const m=re.exec(clause)
     if(!m)continue
     if(role==='layout'&&p.g?.readOnly&&/丝印|文字|印字|标注/.test(clause)&&!/(?:J|CN|P)\d+.*(?:和|与|另)/i.test(clause))continue
     if(negative(clause,m.index,m.index+m[0].length)||role==='signal'&&/不(?:要)?改固件|固件不改/.test(clause)&&!/核对|查|确认/.test(clause)||
        role==='silk'&&/丝印.{0,4}(别动|不动|不跟|不要|不改)/.test(clause)||
        role==='layout'&&/安装孔.{0,3}(不动|不移动|不要移动)/.test(clause)){
       excluded.push({role,text:clause});count++;continue
     }
     if(role==='signal'&&/控制器|引脚|固件|线序|管脚|脚位|接线|[Ss][Dd][Aa]|[Ss][Cc][Ll]|[Ii][2²][Cc]|GPIO|测试点/.test(clause)===false)continue
     const assigned=actors.length?actors:['layout','silk','procurement','signal','plan','bench'].includes(role)?['local']:['human']
     for(const provider of assigned)add(role,provider,part)
     count++
   }
   if(!count&&/评审|审查|看看.*板|复核 PCB/.test(clause)){
      for(const provider of actors.length?actors:['human'])add('review',provider,part)
      count++
   }
   if((!count||!/核对|复核|改动|修改|查库存/.test(clause))&&/为什么|怎么接|原因|上一版|前一版|和之前|区别|发生了什么|改了什么|有哪些变化|哪里变了/.test(clause)){
      for(const provider of actors.length?actors:['local'])add('question',provider,part)
      count++
   }
   if(!count&&localNames.length)named=localNames
   if(!count&&!localNames.length&&!constraints.some(t=>t.start>=map[part.pos]&&t.start<map[part.pos+part.value.length])&&
       !/^(?:请|好|谢谢|先|然后|以下|再|接着|最后|另外|\s|[.])+$/.test(clause))unknown.push(clause)
 }
 for(const name of providers)if(!request.some(v=>v.provider===name))add('review',name,fragments.find(v=>v.value.toLowerCase().includes(name)))
 const supply=purchase(p,source,refs,selected)
 if(!request.length&&supply&&!excluded.length){add('procurement','local',fragments[0]);unknown.length=0}
 const move=request.some(r=>r.role==='layout'||p.g?.readOnly&&r.role==='silk')?proposePosition(p,source):null
 if((/另一[个块张]|其他板|别的板|换一块板|隔壁板/.test(text))&&refs.length)throw Error('AMBIGUOUS_TARGET · 对话引用的是当前工程，请先切到目标板并重新引用。')
 for(const r of request){
   r.constraints=constraints.map(c=>c.key)
   r.dependencies=r.role==='silk'?request.filter(i=>i.role==='layout').map(i=>i.key):[]
   const error= r.role==='procurement'?(supply?.error||(!supply?.total?'没有可核对的采购条件':''))
      :r.role==='layout'?move?.error||(move?.kind==='native-relative'&&!move.object?'需要明确器件位号和位移':''):r.role==='silk'&&!move?.silk?move?.error||'需要明确关联的文字与位移':''
   if(error){r.state='blocked';r.reason=error}
 }
 return {source,normalized:text,offsets:map,requirements:request,constraints,excluded,unknown,move,supply,
   preview:constraints.some(c=>c.key==='preview'),complete:false}
}
export function coverage(plan,proposed){
 const seen=new Set(proposed||[])
 return plan.requirements.map(r=>({role:r.role,title:r.title,source:r.spans.map(v=>v.text),present:seen.has(r.role),state:seen.has(r.role)?'待执行':'模型漏项，仍待安排'}))
}
