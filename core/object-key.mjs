// Deliberately small, unambiguous object addresses. No intent routing.
const normalized=value=>String(value||'').normalize('NFKC').toUpperCase().trim()
export function pinAddress(value,embedded=false){
 const text=normalized(value)
 const match=/(?<![A-Z0-9_])([A-Z][A-Z0-9_-]*\d[A-Z]?)(?:\s*[.·]\s*|\s*第\s*|\s+)(\d{1,5})\s*(?:引脚|脚)?(?![A-Z0-9_]|块|板|颗|套|片|台|个)/g
 const terms=[...text.matchAll(match)]
 if(terms.length===1&&(embedded||terms[0][0].trim()===text)){
   const [all,ref,pin]=terms[0]
   if(embedded&&!/[.·第脚]/.test(all)&&!/固件|焊盘|引脚|网络/.test(text))return null
   return {ref,pin}
 }
 const number=!embedded&&/^(?:第\s*)?(\d{1,5})\s*(?:脚|引脚)$/.exec(text)
 return number?{ref:'',pin:number[1]}:null
}
export function pinMatches(p,{ref,pin}){
 const seen=new Set()
 return (p.pcb||[]).filter(t=>{
   if(t.board!==p.board||t.scope==='local'||!t.name||!t.ref||pin!=null&&String(t.pin)!==pin||ref&&t.ref.toUpperCase()!==ref.toUpperCase())return false
   const key=JSON.stringify([t.ref,t.pin,t.name])
   if(seen.has(key))return false
   seen.add(key)
   return true
 })
}
export const pinPointer=(p,t)=>({kind:'pins',geometry:p.files.geometry?.hash,firmware:p.files.fw?.hash,lookup:{ref:t.ref,pin:String(t.pin)}})
export const quotePointer=(p,t)=>({kind:'price',key:t.ref,hash:p.files.parts?.hash,part:t.part,record:t.line,lookup:true})
export function suggestion(p,source){
 const text=normalized(source)
 if(!text||text.length>400||/https?:|禁止|不要|别查|外发|下单|不查|改板/i.test(text))return
 const names=[...new Set(Array.from(text.matchAll(/(?<![A-Z0-9_])[A-Z]{1,7}\d+[A-Z]?(?![A-Z0-9_])/g),v=>v[0]))]
 if(names.length!==1)return
 const addr=pinAddress(text,true)
 if(addr){
   const a=pinMatches(p,addr)
   if(a.length===1&&p.files.fw&&p.files.geometry)return {pointer:pinPointer(p,a[0]),label:a[0].ref+'.'+addr.pin+' 的焊盘和固件原行'}
   return
 }
 if(!p.files.parts||!/还差|库存|还缺|缺口|报价|缺料|用量|够不够/.test(text))return
 const rows=p.parts.filter(r=>r.ref.toUpperCase()===names[0])
 if(rows.length===1)return {pointer:quotePointer(p,rows[0]),label:rows[0].ref+' 的用量和'+(/练习|教学|示例|样例/.test(rows[0].source)?'教学库存':'库存快照')}
}
