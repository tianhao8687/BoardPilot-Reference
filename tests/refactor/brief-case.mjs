import{readFileSync}from'node:fs'
import{desk}from'./helpers.mjs'
import{sha}from'../../server/eda.mjs'
import assert from'node:assert/strict'
export const goal='请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。请 Codex 核对 I2C1 固件引脚，让 WorkBuddy 查 C8 两个候选的手册。本地算 360 块板的 C8 缺料。只给我看方案。不要改固件。'
export const scope={controller:'I2C1',nets:['SCL1','SDA1'],parts:['CL05A105KA5NQNC','CL05A105KA5NNNC']}
export const sig='f2d20538eea7607d22cc47adf8b3bcda844c6f97062290ffccf62ad1872ff2dd'
export const pick=(q,name)=>q.items.find(t=>t.role===name)
export async function briefCase(app,plan=true,incomplete=false){
  const {p:prev}=await app.act('state')
  let {p}=await app.act('create',prev.id,prev.seq,{name:'温湿度节点 · 交接验证',kit:'QWIIC',rev:'A3',variant:'标准版'})
  const name='Qwiic-C8-'+(incomplete?'incomplete':'exercise')+'.csv'
  const bom=readFileSync('fixtures/refactor/qwiic-production/bom.csv')
  assert.equal(sha(bom),'9809a955dfad2ff0b33b027a01d4954ad8f23956c9e92c5e1a438d3ef587acf8')
  assert.ok(bom.toString('utf16le').includes('\tC5,C8,C9\tC0402\t1uF\tCL05A105KA5NQNC\t'))
  for(const [action,params]of [['import',{kind:'parts',name,base64:readFileSync('fixtures/refactor/'+name).toString('base64')}],['firmware',{target:'BP_I2C1',keep:'pcb'}]]){
    p=(await app.act(action,p.id,p.seq,params)).p
  }
  const d=await desk(app,p)
  const request=plan?await d.plan(goal,scope):null
  return {prev,p,d,request}
}
