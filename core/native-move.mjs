// Imported boards carry native object ids. A horizontal displacement is independent of the
// mechanical centre offset. Absolute casing dimensions still require a measured datum.
import {check} from './sources.mjs'
const word=c=>!!c&&/[A-Z0-9_]/i.test(c)
const norm=t=>String(t||'').normalize('NFKC').toUpperCase().trim()
const bounded=(line,name)=>{
  const key=norm(name)
  if(!key)return false
  for(let pos=line.indexOf(key);pos!==-1;pos=line.indexOf(key,pos+1)){
    if(word(key[0])&&word(line[pos-1])||word(key.at(-1))&&word(line[pos+key.length]))continue
    return true
  }
  return false
}
const labels=/丝印|文字|印字|标注/
const direction=/(?:向|往)?(左|右)(?:平移|移|移动|挪|挪动|偏移|调整)?\s*(\d+(?:\.\d+)?)\s*(MM|毫米|ΜM|微米)(?![A-Z\d])/g
const motion=/(?:向|往)?(?:左|右)(?:平移|移|移动|挪|偏移|\s*\d)|平移|移动|挪动|中心|横坐标|坐标|对齐|随动|跟着|跟随|(?:X|Y)\s*(?:=|为|至)/
const denied=/不应|不可以|不能|不需|无需|别|勿|不许|否决|不用|暂不|不要|不必|不用|不许|不准|不移|不改|不动|别动|别移|不跟|禁[止用]|取消|撤销|暂缓|保留原|除了|先别|别把|不要动/
const vertical=/上移|下移|向上|向下|往上|往下|纵坐标|偏转|旋转|翻面|翻转|镜像|[XY]\s*[=+-]/
const missing='请在每个分句中写清唯一位号或丝印原文、左移或右移和距离。绝对位置请另外核对实测基准。'
function target(g,line,isText){
 const items=isText?g.texts:g.parts
 const selected=(items||[]).filter(t=>bounded(line,isText?t.text:t.ref))
 check(selected.length===1,isText?'丝印未指定、同名或不唯一。请核对原始文字。':'器件位号未指定、重复或与本板不符。')
 const t=selected[0]
 check(t.id&&Number.isFinite(t.x)&&Number.isFinite(t.y),'缺少原生图元身份或坐标')
 if(!isText)check(t.side==='top'&&t.locked===false,'目标锁定、板面不明或非顶层。请在专业版核对。')
 return t
}
export function nativeMove(p,source){
 try{
  const g=p.g
  check(g?.readOnly&&p.index?.doc===g.doc&&g.doc&&p.index.board===p.board&&p.files.geometry?.hash,'请先确定板图和文档')
  const text=norm(source)
  check(!/(?:[A-Z]+\d+|丝印|标注|文字)\s*(?:、|与|和|或|,|，|\/|\+)\s*(?:[A-Z]+\d+|丝印|标注|文字).{0,30}(?:[左右上下]|跟随|移动|偏移|挪)/.test(text),missing)
  const lines=text.split(/[,，、;；。!！?？\n]/).map(s=>s.trim()).filter(Boolean)
  let part=null,silk=null
  const frozen=[]
  for(const line of lines){
    if(denied.test(line)){
       frozen.push(line)
       continue
    }
    if(!motion.test(line)){
       if(/保持|锁定|固定|不变|原位/.test(line))frozen.push(line)
       check(!vertical.test(line)&&!/(上|下)\s*\d+(?:\.\d+)?\s*(?:MM|毫米|ΜM|微米)/.test(line),missing)
       continue
    }
    const isText=labels.test(line)
    const commands=[...line.matchAll(direction)]
    const follow=isText&&/跟着|跟随|随动/.test(line)
    check(!vertical.test(line)&&!/(?:还是|或[者是]?|约|大约|左右|不少于|不超过|范围|至少|至多|差不多|改成|改为|到达|从板框|参照|对齐|取代)/.test(line),missing)
    check(commands.length===(follow?0:1),missing)
    check([...line.matchAll(/\d+(?:\.\d+)?\s*(?:MM|毫米|ΜM|微米)/g)].length===commands.length,missing)
    const obj=target(g,line,isText)
    const name=isText?obj.text:obj.ref
    // An explicit second identifier in one motion clause needs its own reviewed action.
    const rest=norm(line).replace(norm(name),'').replace(direction,'')
    check(!/[A-Z][A-Z0-9_-]*\d|(?:上|下|左|右)\s*\d|另外|同时|一起|分别|顺带|不(?:再|要)?动/.test(rest),missing)
    // Leave unrecognised language in the draft for people to resolve. Especially never
    // treat a condition, a second target, a comparison or a negation as permission.
    const residue=rest.replace(/(?:请|帮我|先|然后|接着|再|把|将|让|在副本上|在副本|器件|元件|连接器|插座|接口|位置|丝印|文字|印字|标注|跟着|跟随|随动|移动|平移|挪动|挪|向|往|只|的|[「」“”"'\s])/g,'')
    check(!residue,missing)
    let dx
    if(follow){
      check(part,'请先指定跟随的器件与位移')
      dx=part.x
    }else{
      const [,dir,size,unit]=commands[0]
      const mm=unit==='MM'||unit==='毫米'
      check((size.split('.')[1]||'').length<=(mm?3:0),'位移精度限整微米，不自动舍入')
      dx=(dir==='左'?-1:1)*Math.round(Number(size)*(mm?1000:1))
    }
    check(Number.isSafeInteger(dx)&&Math.abs(dx)>=2&&Math.abs(dx)<=1000000,'位移范围或精度超限')
    const action={kind:isText?'move_text':'move_component',id:obj.id,name,mode:'relative',x:dx,y:0,from:Math.round(obj.x*1000),yBefore:Math.round(obj.y*1000),line}
    if(isText){check(!silk,'请只给一处丝印位移，改口请重新确认');silk=action}
    else{check(!part,'请只给一处器件位移，改口请重新确认');part=action}
  }
  check(part||silk,missing)
  const actions=[part,silk].filter(Boolean)
  for(const line of frozen)check(!actions.some(v=>bounded(line,v.name))&&!(silk&&labels.test(line))&&!(part&&/元件|器件|插座|连接器|位置|全部|整板|整块板|PCB|板子|任何|所有|都不|都别/.test(line)),'同一对象还有禁止修改的要求，请先确认')
  const anchor=part||silk
  return {kind:'native-relative',axis:'pcb-x-right',mode:'relative',board:p.board,doc:g.doc,pcb:p.files.geometry.hash,actions,
     object:part?.id,center:anchor.from/1000,target:(anchor.from+anchor.x)/1000,delta:anchor.x/1000,
     silk:silk?{id:silk.id,text:silk.name,from:silk.from/1000,to:(silk.from+silk.x)/1000}:null}
 }catch(e){return {error:e.message}}
}
