// Passive evidence only. Never render, evaluate or fetch code in an imported document.
import{check,clean,number,int}from'../core/sources.mjs'
import{finger,now}from'./store.mjs'
import{checkedFields}from'./native/proposal.mjs'
const numeric=(v,label,min=0,max=1e6)=>number(v,label,min,max)
const partId=n=>check(/^[a-z0-9][a-z0-9./_+-]{2,79}$/i.test(n)&&n,'需要不带通配符的完整料号')
const packages=/^\d{4}$/
const voltage=(v,label)=>numeric(v,label,0,5000)
const temp=(v,label='温度')=>numeric(v,label,-100,300)
const qty=(v,label)=>numeric(v,label,0.000001,500000)
const normalizeCap=v=>{
 const m=String(v||'').trim().match(/^(\d+(?:\.\d+)?)\s*(u|µ|μ|n|p|m)F$/i)
 return m?Number(m[1])*({n:0.001,p:0.000001,m:1000}[m[2].toLowerCase()]||1):null
}
function http(s){
 const link=new URL(clean(s,'手册原页',500))
 check(link.protocol==='https:'&&!link.username&&!link.password&&!link.search&&link.hostname.includes('.'),'请使用不含账号、查询参数的 HTTPS 原页网址')
 return link.toString()
}
function record(data){
 const {part,pack,url,sourceHash,delta,minimum,maximum}=data
 check(typeof part==='string'&&packages.test(pack)&&/^[a-f0-9]{64}$/.test(sourceHash),'封装或原文 SHA-256 格式有误')
 const min=temp(minimum),max=temp(maximum)
 check(min<=max,'手册温度范围错误')
 const rated=qty(data.rated,'额定电压')
 check(Array.isArray(delta)&&delta.length<=2048,'需要有限数量的偏压数据点，也可用空数组表示缺曲线')
 const seen=new Set()
 const points=delta.map(t=>{
    const v=voltage(t.v,'曲线电压'),c=temp(t.temp),hz=qty(t.hz,'曲线频率'),signal=qty(t.signal,'测试激励')
    const key=[v,c,hz,signal].join('/')
    check(v<=rated+1e-9&&!seen.has(key),'曲线超出额定电压或同工况数据重复')
    seen.add(key)
    return {v,temp:c,hz,signal,deltaPct:numeric(t.deltaPct,'容量变化百分比',-100,200),line:int(t.line,'曲线行号',1)}
 })
 return {part:partId(part),pack:String(pack),uf:qty(data.uf,'标称电容'),rated,minimum:min,maximum:max,
   dielectric:clean(data.dielectric,'温度特性',12),tolerance:numeric(data.tolerance,'容量容差',0,100),
   locator:clean(data.locator,'页码或定位行',220),revision:clean(data.revision,'资料版本或日期',80),
   url:http(url),sourceHash,delta:points,channel:data.channel,verified:false}
}
function samsung(text,hash,parts){
 const lines=text.split(/\r?\n/)
 const family=text.match(/<div class="package_code">[\s\S]{1,12000}?<ul class="partlist">([\s\S]{1,6000}?)<\/ul>/)?.[1]
 check(family,'仅支持公开三星 MLCC 英文产品页面源码或结构化资料')
 const codes=[...family.matchAll(/<li>(CL[A-Z0-9]{10,32})<\/li>/g)].map(v=>v[1])
 const matched=parts.filter(x=>codes.includes(x))
 check(matched.length,'原厂页面的完整料号与所选位号不符，未绑定')
 const index=key=>{
   const i=lines.findIndex(t=>t.includes('<th scope="row">'+key+'</th>'))
   check(i>=0&&lines[i+1]?.includes('<td>'),'数据表缺少 '+key)
   return i+1
 }
 const cell=k=>lines[index(k)].trim().replace(/^<td>|<\/td>$/g,'')
 const rated=cell('Rated Voltage').match(/^([\d.]+)Vdc$/)?.[1]
 const thermal=cell('Temperature Characteristic').match(/^(\w+)\(([-+\d]+) ~ ([-+\d]+)\)$/)
 const tolerance=cell('Tolerance').match(/^±([\d.]+)%$/)?.[1]
 const uf=normalizeCap(cell('Capacitance')),pack=cell('Size Code').split(' ')[0]
 check(rated&&thermal&&tolerance&&uf,'温度、电容、电压或容差未能可靠解析')
 const marker='var datasheetData = ',begin=text.indexOf(marker),end=text.indexOf('; // MLCC datasheet data',begin)
 check(begin>=0&&end>begin&&text.lastIndexOf(marker)===begin,'找不到唯一的公开曲线数据表')
 let data
 try{data=JSON.parse(text.slice(begin+marker.length,end))}catch{throw Error('曲线不是只读数据，已拒绝')}
 check(Array.isArray(data)&&data.length<=50,'无法读取数据表')
 const group=data.filter(r=>r.graphType==='DCBias')
 check(group.length<=1,'重复的偏压曲线组，请人工核对')
 const delta=[]
 let offset=lines.findIndex(t=>t.includes('"graphType" : "DCBias"'))
 for(const row of group[0]?.selectPartsList||[]){
    check(row.graphType==='DCBias'&&matched.every(p=>p.slice(0,-1)===row.partsName),'曲线和完整料号的系列不符')
    const sets=row.chartList.filter(t=>t.asixYOption==='DeltaC')
    check(sets.length===1&&offset>0,'未找到唯一的偏压变化百分比')
    while(offset<lines.length&&!lines[offset].includes('"asixYOption" : "DeltaC"'))offset++
    for(const d of sets[0].data){
      while(offset<lines.length&&lines[offset].trim()!=='"x" : "'+d.x+'",')offset++
      check(lines[offset+1]?.trim()==='"y" : "'+d.y+'"','偏压点无法定位回原页')
      delta.push({v:d.x,temp:row.degC,hz:row.dsDcFre,signal:row.dsDcSign,deltaPct:d.y,line:offset+1})
      offset+=2
    }
 }
 return matched.map(part=>record({part,uf,pack,rated,minimum:thermal[2],maximum:thermal[3],dielectric:thermal[1],tolerance,
    delta,url:'https://product.samsungsem.com/mlcc/'+part.slice(0,-1)+'.do',sourceHash:hash,channel:'本机导入原页，网站身份待人工复核',
    revision:'本机快照 '+hash.slice(0,12),
    locator:'原页行 '+['Size Code','Temperature Characteristic','Capacitance','Tolerance','Rated Voltage'].map(k=>index(k)+1).join('、')}))
}
export function importElectrical(p,text,ref){
 const parts=p.parts.filter(r=>r.ref===p.ref).map(r=>r.part)
 check(p.ref&&p.files.parts&&parts.length,'请先导入报价快照，选择需要复核的位号')
 check(text.length<=2000000,'单次资料限 2 MB')
 let docs
 if(text.trimStart().startsWith('{')){
   const d=JSON.parse(text)
   check(d.schema==='boardpilot.mlcc.1'&&Array.isArray(d.records)&&d.records.length&&d.records.length<=40,'需要结构化电容证据文本')
   docs=d.records.map(r=>record({...r,channel:'人工摘录，需核对原页'}))
 }else docs=samsung(text,ref.hash,parts)
 const ids=new Set(docs.map(t=>t.part))
 check(ids.size===docs.length&&docs.every(d=>parts.includes(d.part)),'同一料号不能重复，全部证据必须来自所选位号')
 const identity={board:p.board,rev:p.rev,variant:p.variant,ref:p.ref,quote:p.files.parts.hash}
 const prior=p.electrical||[]
 const remaining=prior.filter(t=>!(t.ref===p.ref&&ids.has(t.part)))
 check(remaining.length+docs.length<=80,'资料超过 80 个料号，请分项目复核')
 p.electrical=[...remaining,...docs.map(d=>({...identity,...d,hash:ref.hash,imported:ref.at}))]
 // Bytes remain in the local object store. Neither frozen reports nor the in-app viewer execute markup.
 if(!text.trimStart().startsWith('{'))ref.name=ref.name.slice(0,95)+'.source.txt'
}
export function saveCondition(p,d){
 checkedFields(d,['ref','confirm','voltage','peak','minimum','maximum','minUF','nominal','package','hz','signal','source','proof'])
 check(d.confirm===true&&d.ref===p.ref&&p.files.parts?.hash&&p.files.parts.hash===d.proof,'请重新确认当前报价和位号')
 const v=voltage(d.voltage,'工作电压'),peak=voltage(d.peak,'峰值电压')
 const lo=temp(d.minimum),hi=temp(d.maximum)
 check(peak>=v&&lo<=hi,'峰值不能低于工作电压，请核对温度上下限')
 check(typeof d.package==='string'&&packages.test(d.package),'请输入四位英制封装，例如 0805')
 const c={ref:p.ref,board:p.board,rev:p.rev,variant:p.variant,quote:d.proof,voltage:v,peak,minimum:lo,maximum:hi,
    minUF:qty(d.minUF,'工作容量下限'),nominal:qty(d.nominal,'标称容量'),pack:d.package,hz:qty(d.hz,'测量频率'),
    signal:qty(d.signal,'测试激励'),source:clean(d.source,'工况依据',240),at:now()}
 p.capConditions=[c,...(p.capConditions||[]).filter(t=>t.ref!==p.ref)]
 return '已记录 '+p.ref+' 的工况，不会变更设计料号或实装'
}
export function electrical(p,ref=p.ref){
 const rows=p.parts.filter(r=>r.ref===ref)
 const current=t=>t.ref===ref&&t.board===p.board&&t.rev===p.rev&&t.variant===p.variant&&t.quote===p.files.parts?.hash
 const c=p.capConditions?.find(current)
 const prior=p.capConditions?.find(t=>t.ref===ref)
 const bound=p.electrical?.filter(current)||[]
 const items=rows.map((row,i)=>{
    const d=bound.find(t=>t.part===row.part)
    const missing=[],reject=[],warnings=[]
    let point=null,typical=null
    if(!c)missing.push('缺本版工作条件')
    if(!d)missing.push('缺精确料号、额定条件和偏压曲线')
    if(d&&c){
       if(d.rated<c.peak)reject.push('额定 '+d.rated+' V 低于峰值 '+c.peak+' V')
       if(c.minimum<d.minimum||c.maximum>d.maximum)reject.push('温度范围超出手册')
       if(c.pack!==d.pack||Math.abs(c.nominal-d.uf)>1e-9)reject.push('标称或封装与设计要求不符')
       if(!row.nominal||!row.pack)missing.push('报价缺标称或封装')
       else if(row.pack!==d.pack||normalizeCap(row.nominal)!==d.uf)reject.push('报价的标称或封装与原页不符')
       if(!d.delta.length)missing.push('缺直流偏压曲线')
       else if(c.voltage<=d.rated){
          const matches=d.delta.filter(t=>Math.abs(t.v-c.voltage)<1e-9&&t.hz===c.hz&&t.signal===c.signal&&t.temp>=c.minimum&&t.temp<=c.maximum)
          if(matches.length!==1)missing.push('缺唯一同电压、温度和激励的曲线点，不插值或外推')
          else{
             point=matches[0]
             typical=Math.round(d.uf*(100+point.deltaPct)*1e8)/1e10
             if(point.temp!==c.minimum||point.temp!==c.maximum)missing.push('曲线温度未覆盖全部工况')
             if(typical<c.minUF)warnings.push('按典型曲线估算低于容量下限，需另选或实测')
          }
       }
    }
    const doc=d?((({delta,...source})=>({...source,points:delta.length}))(d)):null
    return {ref,part:row.part,role:i?'备选':'设计参考',line:row.line,doc,point,typical,missing,reject,warnings,
      state:reject.length?'不满足':missing.length?'缺证':warnings.length?'典型值不足':'待复核',allowed:false}
 })
 return {ref,quote:p.files.parts?.hash||null,condition:c||null,stale:!!prior&&!c,items,
    source:finger([ref,c,bound]),automatic:false,production:false,notes:'曲线为典型值。未保证全温、容差、老化、纹波、机械可靠性和批次实测。仅可作为候选，不会自动换料。'}
}
