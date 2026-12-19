// A deliberately small, closed grammar. No general C preprocessing or includes.
function check(value,message){if(!value)throw Error(message)}
export const targets=[
 {key:'BP_I2C1',label:'I²C1 · 默认引脚',controller:'I2C1',pins:[['SCL','PB6','42',32],['SDA','PB7','43',32]]},
 {key:'BP_I2C2',label:'I²C2 · 默认引脚',controller:'I2C2',pins:[['SCL','PB10','21',30],['SDA','PB11','22',30]]}
]
const stop='UNSUPPORTED_CONFIG · 仅接受单层条件编译和唯一的 BP_SCL_PIN、BP_SDA_PIN。请另存为独立配置，不能含脚本、包含或其他代码。'
export function pinConfig(source){
 check(typeof source==='string'&&source.length>0&&source.length<12000&&!/[^\x20-\x7e\n\r\t]|\\|\?\?|\/\*|\r(?!\n)/.test(source),stop)
 const rows=source.split('\n'),branches=[]
 let stage='start',cur
 for(let i=0;i<rows.length;i++){
    const line=rows[i].split('//')[0].trim()
    if(!line)continue
    const head=/^#\s*(if|elif)\s+defined\s*\(\s*(BP_I2C[12])\s*\)$/.exec(line)
    if(head){
       check(stage===(head[1]==='if'?'start':'branch')&&!branches.some(t=>t.key===head[2]),stop)
       cur={key:head[2],at:i+1,pins:[]}
       branches.push(cur);stage='branch';continue
    }
    const set=/^#\s*define\s+BP_(SCL|SDA)_PIN\s+(PB(?:[6789]|10|11))$/.exec(line)
    if(set){
       check(stage==='branch'&&!cur.pins.some(t=>t.signal===set[1]),stop)
       cur.pins.push({signal:set[1],pin:set[2],line:i+1,text:line,controller:cur.key.slice(3)})
       continue
    }
    if(/^#\s*else$/.test(line)&&stage==='branch'){stage='fallback';continue}
    if(/^#\s*error\s+SELECT_ONE_TARGET$/.test(line)&&stage==='fallback'){stage='error';continue}
    if(/^#\s*endif$/.test(line)&&['error','branch'].includes(stage)){stage='done';continue}
    throw Error(stop)
 }
 check(stage==='done'&&branches.length>0&&branches.every(t=>t.pins.length===2),stop)
 return branches
}
export function activeConfig(p){
 if(!p.fw?.text||!targets.some(t=>t.key===p.fw.target)||p.fw.name!=='board.h')return null
 try{return pinConfig(p.fw.text).find(t=>t.key===p.fw.target)||null}catch{return null}
}
export function resolvePorts(p,branch){
 check(p.files.fw?.hash,'MISSING_INPUT · 缺少固件文件')
 const board=resolveBus(p,branch?.key)
 const pins=board.pins.map(row=>{
   const source=branch.pins.find(t=>t.signal===row.signal)
   check(source,'MISSING_INPUT · 缺少目标信号定义')
   return {...row,source,match:source.pin===row.port}
 })
 return {...board,pins}
}
// A wiring map does not assert which firmware branch was built or flashed.
export function resolveBus(p,key){
 const spec=targets.find(t=>t.key===key)
 check(spec,'MISSING_TARGET · 必须先选择一个实际构建目标')
 const a=p.observation
 check(p.g?.doc&&p.index?.origin==='professional-reopen'&&a?.receipt&&
     a.board===p.board&&a.doc===p.g.doc&&a.enet===p.files.sch?.hash&&a.index===p.files.source?.hash&&
     p.index.geometry===p.files.geometry?.hash,'MISSING_INPUT · 请先在工程副本中读取并确认已保存的专业版网表')
 check(!a.conflict?.length&&!a.properties?.length,'SPLIT · 原理图与板端尚未同步')
 const devices=p.g.parts.filter(t=>p.sch.some(r=>r.uid===t.uid&&r.ref===t.ref&&r.device==='STM32F103C8T6'&&/^LQFP-48(?:_|$)/.test(r.package)))
 check(devices.length===1,'UNMAPPED · 需要唯一 STM32F103C8T6 和 LQFP48 引脚名。旧记录请重新读取工作版本')
 const cpu=devices[0]
 check(!a.unmapped?.some(t=>t.uid===cpu.uid),'UNMAPPED · 控制器的图页与封装没有唯一对应')
 const pins=spec.pins.map(([signal,port,pin,page])=>{
    const matches=p.sch.filter(t=>t.uid===cpu.uid&&t.ref===cpu.ref&&t.pin===pin&&t.state==='connected')
    const native=matches[0]
    check(matches.length===1&&native.port===port&&native.name&&native.sourcePage&&native.sourceLine,'UNMAPPED · 原生图纸缺少 '+cpu.ref+'.'+pin+' 与 '+port+' 的对应')
    const net=native.name
    check(new RegExp('(?:^|[^A-Z])'+signal+'(?=$|[^A-Z])','i').test(net),'UNMAPPED · '+net+' 未能证明 '+signal+' 的用途')
    const pads=p.pcb.filter(t=>t.name===net),schematic=p.sch.filter(t=>t.name===net&&t.state==='connected')
    const list=rows=>JSON.stringify(rows.map(v=>[v.ref,v.pin]).sort())
    const target=pads.find(t=>t.ref===cpu.ref&&t.pin===pin)
    check(pads.length>=2&&target&&list(pads)===list(schematic),'SPLIT · '+net+' 有断脚或端点不符')
    return {signal,net,ref:cpu.ref,uid:cpu.uid,pin,port,page,pcbLine:target.line,sheet:native.sourceDocument,
      sourceLine:native.sourceLine,netlist:native.line,ends:pads.map(t=>t.ref+'.'+t.pin).sort()}
 })
 check(pins[0].net!==pins[1].net,'SPLIT · 两个信号落在同一网络')
 return {pins,controller:spec.controller,key:spec.key,device:'STM32F103C8T6',package:'LQFP48',doc:p.g.doc,board:p.board,receipt:a.receipt,
    datasheet:'https://www.st.com/resource/en/datasheet/stm32f103c8.pdf',revision:'DS5319 Rev 20',remap:false}
}
