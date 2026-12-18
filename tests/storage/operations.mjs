import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {desk} from '../refactor/helpers.mjs'
import {logs,check,running,write,refuse} from '../updates/helpers.mjs'
import {hash} from '../../server/updates/release.mjs'
import {binding} from '../../server/updates/library.mjs'
import {current,localPage,fixtureAt,engineAt,transition} from './workbench.mjs'
import {sqliteRows} from '../../server/storage/exchange.mjs'
import {rowHash} from '../../server/storage/postgres.mjs'

const draft='温度采集板 · 跨版本继续确认 ±5% 的装配要求'
export async function inspectPin({call,p,group},net,line,turn){
  return call('inspectReference',{project:p.id,board:p.board,revision:p.rev,variant:p.variant,
    doc:p.g.doc,stamp:group.stamp,thread:group.thread.id,turn:turn||group.turns.find(t=>t.reply?.trace?.length)?.id,
    geometry:p.files.geometry.hash,firmware:p.files.fw.hash,net,line,kind:'pins',conflicts:true})
}
async function exercise(origin,kind){
  const view=await current(origin),{act,p,state,call,group}=view
  assert.equal(state.storage.kind,kind)
  const created=(await call('create',{kit:'K1',name:'传感器验证板',rev:'B'})).p
  await act('switch',p.id,p.seq,{})
  const back=(await act('switch',created.id,created.seq,{})).p
  await act('switch',p.id,p.seq,{})
  check('P1',kind+' 新建项目，跨工程切换并重开',back.id===created.id&&back.name==='传感器验证板'&&(await act('state')).p.id===p.id)
  const pins=await Promise.all([inspectPin(view,'SCL1',4),inspectPin(view,'SDA1',5)])
  check('P1',kind+' 读回同一固件和 U1 第 42、43 脚的真实焊盘',pins.every((r,i)=>
    r.focus?.pad&&r.focus.ref==='U1'&&Number(r.focus.pin)===42+i&&r.line===4+i&&r.hash===p.files.fw.hash))
  const d=await desk({act},p,group.thread.id)
  const q=await d.plan('本地算 360 块板的 C8 缺料。',{},'local')
  const t=q.items.find(i=>i.role==='procurement')
  assert.equal(t.provider,'local')
  await d.work('start',{item:t.id,epoch:t.epoch})
  await d.end(t.id)
  const inbox=await d.work('inbox',{filter:'attention'})
  const buyer=inbox.list.find(r=>r.id===q.id)?.tasks.find(k=>k.role==='procurement')
  const saved=await d.list()
  check('P1',kind+' 本机委托、历史和待办均可读，C8 缺 160 颗',buyer?.assessment?.stock?.[0]?.gap===160&&
    saved.events.length&&saved.list.find(r=>r.id===q.id)?.items.find(i=>i.id===t.id)?.state==='verified')
  const th=await call('threads'),now=th.thread
  const ref={projectId:p.id,revision:p.rev,variant:p.variant,board:p.board,type:'file',fileHash:p.files.fw.hash}
  const note=await call('thread',{op:'save',version:now.version,thread:now.id,ui:{...now.ui,draft:'请保留本次引用的固件原件。',refs:[ref]}})
  const sent=await call('thread',{op:'note',thread:now.id,version:note.version})
  await call('thread',{op:'save',version:sent.version,thread:now.id,ui:{...now.ui,draft,refs:[ref]}})
  const after=await call('threads'),history=await act('state')
  check('P1',kind+' 保存中文草稿、写入对话并引用固件附件',after.thread.ui.draft===draft&&after.thread.ui.refs[0]?.fileHash===p.files.fw.hash&&
    after.turns.length>group.turns.length&&after.turns.at(-1).refs[0].fileHash===p.files.fw.hash&&history.events.length>0)
  return {created:created.id,id:p.id,thread:now.id,request:q.id,history:saved.events.length,
    evidence:{qty:buyer.assessment.stock[0].gap,pins:pins.map(x=>[x.net,x.focus.pin,x.line,x.focus.pad.id]),draft:hash(draft),
      turns:after.turns.length,attachments:after.thread.ui.refs.map(r=>r.fileHash),projects:history.projects.length}}
}
async function verifyReopened(origin,kind,outcome,id='P1'){
  const {state,p,act,group}=await current(origin)
  const req=await desk({act},p,group.thread.id)
  check(id,kind+' 重启后绑定、项目、对话、草稿、委托和附件仍在',state.storage.kind===kind&&p.id===outcome.id&&
    state.projects.some(k=>k.id===outcome.created)&&group.thread.id===outcome.thread&&group.thread.ui.draft===draft&&
    group.thread.ui.refs[0].fileHash===p.files.fw.hash&&(await req.list()).list.some(r=>r.id===outcome.request)&&
    group.turns.length===outcome.evidence.turns)
}
const click=(page,name)=>page.getByRole('button',{name,exact:true}).click()
async function settings(page){
  await page.locator('.dLocal').click()
  const summary=page.locator('.bpStorage summary')
  await summary.click()
  return summary.innerText()
}
async function browserConnect(origin,cfg,profile){
  await localPage(origin,async(page,shot)=>{
    const label=await settings(page)
    assert.match(label,/SQLite/)
    await click(page,'配置 PostgreSQL')
    const fields=page.locator('.bpDbFields')
    const input=name=>fields.locator('input[name="'+name+'"]')
    await input('database').fill(cfg.database)
    await input('port').fill(String(cfg.port))
    await input('user').fill(cfg.user)
    await input('password').fill(cfg.password+'no')
    await click(page,'验证连接与空库')
    const alert=page.locator('.bpStorage [role="alert"]')
    await alert.waitFor()
    check('P3','认证失败显示当前 SQLite，清掉密码，无连接串或密码回显',/认证失败.*SQLite/.test(await alert.innerText())&&
      !((await alert.innerText()).includes(cfg.password))&&await input('password').inputValue()===''&&!engineAt(profile))
    await input('password').fill(cfg.password)
    await click(page,'验证连接与空库')
    const review=page.locator('.bpStorageReview')
    await review.waitFor()
    const text=await review.innerText()
    check('P2','高级设置先显示空库、资料数量与备份位置，确认前不换库',text.includes(cfg.database)&&text.includes('2 个项目')&&
      text.includes('backups')&&!text.includes(cfg.user)&&!text.includes(cfg.password)&&!engineAt(profile))
    await shot('storage-review')
    await Promise.all([page.waitForEvent('load',{timeout:55000}),click(page,'备份并切换到 PostgreSQL')])
    await page.getByLabel('对话草稿').waitFor()
    check('P1','界面确认后实际进入 PostgreSQL，沿用草稿',/PostgreSQL/.test(await settings(page))&&
      (await page.getByLabel('对话草稿').inputValue()).includes('保留装配要求'))
    await shot('storage-active')
  })
}
export async function operations(cluster){
  const result={}
  for(const kind of ['sqlite','postgres']){
    const {profile,root}=await fixtureAt('operations-'+kind)
    const pg=kind==='postgres',cfg=pg?cluster.create('catalogue_test'):null
    let frozen
    await running({profile},async origin=>{
      if(pg){
        await browserConnect(origin,cfg,profile)
        frozen=rowHash(sqliteRows(root))
      }
      result[kind]=await exercise(origin,kind)
    })
    const out=result[kind]
    await running({profile},origin=>verifyReopened(origin,kind,out))
    if(!pg)continue
    const {created,request,thread}=out
    const independent=cluster.psql(cfg.database,"SET search_path TO boardpilot; SELECT (SELECT count(*) FROM projects WHERE id='"+created+"'),(SELECT count(*) FROM bp_requests WHERE id='"+request+"'),(SELECT count(*) FROM bp_turns WHERE thread='"+thread+"'),(SELECT position('温度采集板' in ui)>0 FROM bp_threads WHERE id='"+thread+"')")
    logs.independent=independent
    check('P1','独立 psql 直接读回新增项目、委托、消息和中文草稿',independent==='1|1|'+out.evidence.turns+'|t')
    const e=engineAt(profile)
    check('P2','无双写，原 SQLite 完整可读，附件独立',rowHash(sqliteRows(root))===frozen&&
      !existsSync(join(e.files,'boardpilot.sqlite'))&&hash(readFileSync(join(e.files,'objects',out.evidence.attachments[0])))===out.evidence.attachments[0])
    const record=readFileSync(join(e.files,'..','connection.json'),'utf8')
    check('P3','配置和回执无明文密码、用户名和完整连接串',![record,JSON.stringify(binding(profile)),JSON.stringify(logs)].some(
      v=>v.includes(cfg.password)||v.includes(cfg.user)||/postgres(?:ql)?:\/\//i.test(v)))
    await running({profile},async origin=>{
      const {update,act}=await current(origin)
      await refuse('P2','重复复制到非空目标被拒绝',()=>update('storagePreview',{action:'postgres',connection:cfg}),/不是空数据库/)
      await localPage(origin,async(page,shot)=>{
        cluster.stop()
        try{
          await refuse('P3','使用中断开，业务操作停止且不降级写回',()=>act('state'),/PostgreSQL.*断开/)
          await settings(page)
          const alert=page.locator('.bpStorage [role="alert"]')
          await alert.waitFor()
          // The draft can be saved locally while the database is offline.
          // Check both the recovery guidance and the original SQLite rows.
          check('P3','界面明确显示断线并保留 PostgreSQL 绑定',/PostgreSQL 已断开.*原连接恢复后核对.*没有改用 SQLite/.test(await alert.innerText())&&
            engineAt(profile).token===e.token&&rowHash(sqliteRows(root))===frozen)
          await shot('storage-disconnected')
        }finally{cluster.start()}
      })
    })
    await running({profile},async origin=>{
      await verifyReopened(origin,kind,out,'P3')
      const switched=await transition(origin,'sqlite')
      check('P3','保护新工作后转回独立 SQLite，无覆盖',switched.state.storage.kind==='sqlite'&&
        rowHash(sqliteRows(root))===frozen&&binding(profile).path!==root&&existsSync(join(switched.plan.backup,'文件核验.json')))
      await verifyReopened(origin,'sqlite',out,'P3')
    })
    process.env.BOARDPILOT_DATA=root
    try{await running({profile},origin=>verifyReopened(origin,'sqlite',out,'P3'))}
    finally{delete process.env.BOARDPILOT_DATA}
  }
  write('parity',result)
  assert.deepEqual(result.sqlite.evidence,result.postgres.evidence)
  check('P1','两端工程数、对话数、缺料、焊盘与原件摘要相同',true)
}
