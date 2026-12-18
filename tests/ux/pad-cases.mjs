// Build alternate saved snapshots in memory. No import, physical board or firmware operation.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {unzipSync,zipSync} from 'fflate'
import {parsePCB} from '../../core/board.mjs'
import {resolvePorts,activeConfig} from '../../core/pin-config.mjs'
import {padLocation} from '../../server/native/pad-location.mjs'
import {sha,button} from './support.mjs'

function edited(bytes,transform){
  const lines=bytes.toString().split(/\r?\n/)
  const modify=(n,fn)=>{
    const line=lines[n-1],mid=line.indexOf('||')
    const head=JSON.parse(line.slice(0,mid)),v=JSON.parse(line.slice(mid+2,-1))
    fn(v,head)
    lines[n-1]=JSON.stringify(head)+'||'+JSON.stringify(v)+'|'
  }
  transform(modify,lines)
  return Buffer.from(lines.join('\n'))
}
function variant(p,store,transform){
  const q=structuredClone(p),i=q.index,a=q.observation,f=q.files
  const bytes=edited(store.get(i.geometry),transform)
  const geometry=sha(bytes),archive=unzipSync(store.get(i.source))
  const path=i.files.find(v=>v.hash===i.geometry).path
  archive[path]=bytes
  const zip=Buffer.from(zipSync(archive,{level:1}))
  for(const list of [i.files,a.files])Object.assign(list.find(v=>v.path===path),{hash:geometry,size:bytes.length})
  f.geometry.hash=i.geometry=geometry
  f.source.hash=i.source=a.index=sha(zip)
  f.source.size=zip.length
  f.geometry.size=bytes.length
  const parsed=parsePCB(bytes.toString())
  q.pcb=parsed.nets
  q.g=parsed.g
  for(const row of i.mapping)row.pcbLine=q.g.parts.find(v=>v.id===row.pcbId)?.line
  return {q,files:{get:key=>key===geometry?bytes:key===i.source?zip:store.get(key)}}
}
const address=(p,files)=>{
  const mapped=resolvePorts(p,activeConfig(p)).pins.find(r=>r.net==='SCL1')
  return padLocation(files,p,mapped,p.pcb.find(v=>v.ref===mapped.ref&&v.pin===mapped.pin))
}
export async function padCases({page,p,app,group,root,receipt,visit,click,check,shot}){
  const store={get:key=>readFileSync(join(root,'objects',key))}
  const mark=page.locator('.bpPadMark:not([hidden])')
  const frame=page.locator('iframe').first()
  const initial=address(p,store)
  const marker=initial.pad
  check('C3','正常教学资料含封装和两条引用',marker.id==='e145'&&marker.padLine===974&&marker.linkLine===2476)
  const changed=variant(p,store,(modify,lines)=>{
    modify(2483,v=>{v.x+=91;v.y-=33})
    modify(974,(v,h)=>{v.centerX+=2.25;h.id='rebound'})
    modify(2476,(v,h)=>{const key=JSON.parse(h.id);key[3]='rebound';h.id=JSON.stringify(key)})
    lines.unshift('')
  })
  const moved=address(changed.q,changed.files)
  check('C1','变更器件位置、封装局部坐标、ID 与行号后按原件重算',
    moved.pad?.id==='rebound'&&moved.pad.padLine===975&&moved.pad.linkLine===2477&&
    Math.abs(moved.pad.x-marker.x-93.25)<1e-6&&Math.abs(moved.pad.y-marker.y+33)<1e-6&&moved.pad.source!==marker.source)
  receipt.variant={old:marker,updated:moved.pad}
  receipt.fallback=[]
  function degraded(name,value,why){
    receipt.fallback.push({name,reason:value.reason})
    check('C3',name+' · 拒绝精确定位',!value.pad&&why.test(value.reason))
  }
  for(const [name,change,why] of [
    ['封装未嵌入',(_,lines)=>{
      const n=lines.findIndex(s=>s.startsWith('{"type":"DOCHEAD"')&&s.includes('"uuid":"'+marker.footprint+'"'))
      if(n<0)throw Error('样例中未找到封装头')
      lines[n]=lines[n].replace(marker.footprint,'0000000000000abc')
    },/封装/],
    ['封装脚号匹配两次',(_,lines)=>lines.splice(974,0,lines[973].replace('e145','extra-pad')),/唯一/],
    ['旋转 45 度',modify=>modify(2483,v=>{v.angle=45}),/旋转/],
    ['底面镜像',modify=>modify(2483,v=>{v.layerId=2;v.mirror=true}),/镜像/],
    ['顶层反转',modify=>modify(2483,v=>{v.mirror=true}),/镜像/],
    ['焊盘旋转 17 度',modify=>modify(974,v=>{v.padAngle=17}),/旋转/],
    ['焊盘号与绑定不一致',modify=>modify(974,v=>{v.num='99'}),/唯一/],
    ['特殊焊盘',modify=>modify(974,v=>{v.specialPad=[{layerId:1}]}),/形状/],
  ]){
    const {q,files}=variant(p,store,change)
    degraded(name,address(q,files),why)
  }
  for(const [name,change] of [
    ['另一同名工程',q=>{q.id='other-project'}],
    ['另一同位号板卡',q=>{q.index.board='other-board'}],
    ['旧图页',q=>{q.index.doc='previous-document'}],
    ['旧版次',q=>{q.index.rev='old'}],
    ['旧来源',q=>{q.index.source='old'}],
    ['不同装配版本',q=>{q.files.geometry.variant='other'}],
    ['旧网表原件',q=>{q.index.enet='old'}]
  ]){
    const q=structuredClone(p)
    change(q)
    degraded(name,address(q,store),/来源/)
  }
  const endpoint=p.pcb.find(v=>v.ref==='U1'&&v.pin==='42')
  degraded('只依据网络名',padLocation(store,p,null,endpoint),/网络提示/)
  degraded('几何快照内容变化',address(p,{get:k=>k===p.files.geometry.hash?Buffer.from('obsolete'):store.get(k)}),/来源/)
  const request={project:p.id,board:p.board,revision:p.rev,variant:p.variant,doc:p.g.doc,stamp:group.stamp,kind:'pins',
    thread:group.thread.id,turn:group.turns.at(-1).id,geometry:p.files.geometry.hash,firmware:p.files.fw.hash,net:'SCL1',line:4,conflicts:true}
  for(const extra of [{board:'foreign'},{doc:'another-page'},{pad:'e146'},{x:1,y:1},{net:'SDA1'}]){
    const bad=await app.request('inspectReference',p.id,p.seq,{...request,...extra})
    check('C3','拒绝由链接指定不匹配的板、图页、坐标或引脚 · '+Object.keys(extra)[0],bad.httpStatus===400&&!bad.focus&&!bad.code)
  }
  await visit()
  if(await button(page,'打开工程区').isVisible())await click('打开工程区')
  await page.locator('.dSpotText b').filter({hasText:'C8'}).waitFor()
  const link=button(page.locator('[data-turn="'+request.turn+'"]'),'2 处引脚冲突')
  await link.click()
  await mark.waitFor()
  await frame.evaluate(el=>el.contentWindow.easyedaViewer.setLayerVisible('1',false))
  await page.getByText('焊盘图层已隐藏').waitFor()
  check('C3','隐藏顶层时清除高亮',!await mark.count())
  await frame.evaluate(el=>el.contentWindow.easyedaViewer.setLayerVisible('1',true))
  await mark.waitFor()
  // Perturb only the disposable index. Geometry, sources, pin mappings and all files stay unchanged.
  const db=new DatabaseSync(join(root,'boardpilot.sqlite'))
  const original=db.prepare('SELECT json FROM projects WHERE id=?').get(p.id).json
  const update=db.prepare('UPDATE projects SET json=? WHERE id=?')
  try{
    const missing=JSON.parse(original)
    delete missing.index.mapping.find(t=>t.ref==='U1').pack
    update.run(JSON.stringify(missing),p.id)
    await click('下一处')
    await page.locator('.ixLine[data-line="5"]').waitFor()
    await page.getByText('仅定位到 U1，焊盘待确认').waitFor()
    const current=await app.request('inspectReference',p.id,p.seq,{...request,net:'SDA1',line:5})
    check('C3','同一窗口从精确标记回退，器件和代码行仍有依据，旧标记已删除',
      current.focus?.reason&&!current.focus.pad&&!current.citation&&
      !await page.getByRole('button',{name:'带回草稿'}).count()&&current.focus.ref==='U1'&&current.line===5&&
      !await page.locator('.bpPadMark').count()&&await frame.evaluate((el,id)=>el.contentWindow.__ev.shell.selected?.id===id,marker.component))
    await shot('01-component-only')
    update.run(original,p.id)
    await click('上一处')
    await mark.waitFor()
    check('C3','恢复正确来源后重新核对并显示正确焊盘',await mark.getAttribute('data-pad')===marker.id)
  }finally{update.run(original,p.id);db.close()}
  // A superseded source link must not keep the last target on screen.
  await page.route('**/api',async route=>{
    const msg=route.request().postDataJSON()
    if(msg.cmd!=='inspectReference')return route.fallback()
    await route.continue({postData:JSON.stringify({...msg,body:{...msg.body,geometry:'0'.repeat(64)}})})
  })
  await click('下一处')
  await page.locator('.ixHead [role="alert"]').waitFor()
  check('C3','跨版本指针被拒绝，清理旧标记与旧原行',!await page.locator('.bpPadMark,.ixLine').count())
  await shot('02-source-rejected')
  check('C4','异常回退未写板或固件，未保存批注或派发任务',!receipt.mutations.length&&!receipt.network.length&&
    (await app.act('state',p.id)).p.seq===p.seq&&['geometry','source','fw'].every(k=>sha(store.get(p.files[k].hash))===p.files[k].hash))
}
