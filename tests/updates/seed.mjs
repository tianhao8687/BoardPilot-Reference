// Run with the historical checkout as cwd. Only the offline exercise is imported.
import {DatabaseSync} from 'node:sqlite'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {desk} from '../refactor/helpers.mjs'
import assert from 'node:assert/strict'
const root=process.argv[2]
assert(process.env.BOARDPILOT_OFFLINE==='1'&&root)
const old=JSON.parse(readFileSync('package.json')).version
const {sandbox}=await import(pathToFileURL(resolve('tests/http.mjs')))
const app=await sandbox(root)
let seed
try{
  const {p:first}=await app.act('state')
  let {p}=await app.act('create',first.id,first.seq,{kit:'QWIIC',name:'温湿度节点',rev:'A2',variant:'标准版'})
  const csv=readFileSync('fixtures/refactor/Qwiic-C8-exercise.csv','utf8').trim().split(/\r?\n/)
  const text=csv[0]+',valid_until\n'+csv[1]+',2020-01-01\n'
  p=(await app.act('import',p.id,p.seq,{kind:'parts',name:'已过期报价.csv',base64:Buffer.from(text).toString('base64')})).p
  p=(await app.act('firmware',p.id,p.seq,{target:'BP_I2C1',keep:'pcb'})).p
  const {thread}=await app.act('threads',p.id,p.seq)
  const d=await desk(app,p,thread.id)
  const archived=await d.call('thread',{op:'new',title:'已归档的方向核对'})
  await d.call('thread',{op:'archive',thread:archived.thread.id})
  await d.call('thread',{op:'pin',thread:d.thread})
  await d.call('threads',{thread:d.thread,select:true})
  const work=await d.plan('本机核对 I2C1 固件引脚。',{controller:'I2C1',nets:['SCL1','SDA1']},'local')
  const item=work.items.find(t=>t.role==='signal')
  const active=async()=>(await d.call('threads',{thread:d.thread})).thread
  const save=async ui=>d.call('thread',{op:'save',thread:d.thread,version:(await active()).version,ui})
  const {version}=await save({draft:'核对 I2C1 固件引脚，按 360 块板核算 C8 缺料。'})
  const answer=await d.call('thread',{op:'check',thread:d.thread,version})
  const ref=await d.call('thread',{op:'cite',thread:d.thread,ref:{type:'net',ref:'SCL1'}})
  await save({draft:'中文草稿，请先核对传感器。',refs:[ref],model:'local-test',target:'C8',right:true,split:.48,tab:'pcb',scroll:60})
  const {p:twin}=await app.act('fork',p.id,p.seq,{rev:'A3',name:p.name})
  assert(twin.parent===p.id&&twin.rev!==p.rev&&twin.name===p.name)
  await app.act('navigate',p.id,p.seq,{page:'board',selected:'C8',signal:'SCL1'})
  await d.call('threads',{thread:d.thread,select:true})
  seed={old,project:p.id,twin:twin.id,seq:p.seq,board:p.board,thread:d.thread,turn:answer.turn,archived:archived.thread.id,
    task:item.id,request:work.id,ref,ui:(await active()).ui,geometry:p.files.geometry.hash,firmware:p.files.fw.hash}
}finally{await app.close()}
const db=new DatabaseSync(join(root,'boardpilot.sqlite'))
try{
  // Synthetic interruption and approval, never dispatched to a provider.
  const q=JSON.parse(db.prepare('SELECT body FROM bp_requirements WHERE id=?').get(seed.task).body)
  q.state='blocked';q.epoch=1;q.reason='离线样例，外部终态未知'
  const attempt={id:randomUUID(),project:seed.project,request:seed.request,requirement:q.id,role:q.role,
    provider:'codex',epoch:1,state:'unknown',accept:false,input:q.input,at:new Date().toISOString(),reason:q.reason}
  db.prepare('UPDATE bp_requirements SET epoch=1,state=?,body=? WHERE id=?').run(q.state,JSON.stringify(q),q.id)
  db.prepare("INSERT INTO bp_attempts VALUES(?,?,1,'codex','unknown',NULL,NULL,NULL,?,?)").run(attempt.id,q.id,q.input,JSON.stringify(attempt))
  db.prepare("INSERT INTO bp_grants VALUES(?,?,?,?,?,NULL)").run(randomUUID(),seed.project,attempt.id,q.input,'2099-01-01T00:00:00.000Z')
  const twin=JSON.parse(db.prepare('SELECT json FROM projects WHERE id=?').get(seed.twin).json)
  twin.pending={id:randomUUID(),state:'approved',approval:'a'.repeat(64),epoch:1,action:{ref:'J2',kind:'move'}}
  seed.pending=twin.pending.id
  db.prepare('UPDATE projects SET json=? WHERE id=?').run(JSON.stringify(twin),twin.id)
}finally{db.close()}
for(const [folder,file] of [['attachments','核对说明.txt'],['working-copies','原版副本.txt']]){
  mkdirSync(join(root,folder))
  writeFileSync(join(root,folder,file),'离线核对 · '+seed.project)
}
writeFileSync(process.argv[3],JSON.stringify(seed,null,2))
console.log('seeded',seed.old,seed.thread)
