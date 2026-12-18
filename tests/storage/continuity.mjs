// Offline upgrade, draft recovery, first use and read-only evidence.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {cpSync,renameSync,readFileSync,writeFileSync,existsSync,readdirSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright-core'
import {hash,unpack,readJSON} from '../../server/updates/release.mjs'
import {binding,dbFile} from '../../server/updates/library.mjs'
import {DraftVault} from '../../server/updates/drafts.mjs'
import {latestBackup,readBackup,renderBackup} from '../../server/updates/backup-view.mjs'
import {folder,logs,check,refuse,api,oldSeed,version,running,connection,details} from '../updates/helpers.mjs'
import {pair,read,ask,upgrade,pinDraft} from './scenarios.mjs'
import {current,localPage} from './workbench.mjs'

const [A,B,C,D]=[1,2,3,4].map(i=>'0.8.6-'+i)
const fingerprint=path=>hash(readFileSync(path))
const draft='断开后新写的草稿，暂时保留 C8 与 U1 的装配要求。'
const other='另一窗口暂存的独立文字。'
async function pageAt(origin,fn){
  const browser=await chromium.launch({channel:process.env.BP_BROWSER||'chrome',headless:true,handleSIGINT:false})
  try{
    const context=await browser.newContext({viewport:{width:1280,height:800}})
    await context.route('**/*',r=>{
      if(r.request().url().startsWith(origin+'/')||/^(?:blob|data):/.test(r.request().url()))return r.continue()
      logs.network.push(new URL(r.request().url()).origin)
      return r.abort()
    })
    context.on('page',p=>p.on('pageerror',e=>logs.errors.push(e.message.slice(0,150))))
    const page=await context.newPage()
    page.setDefaultTimeout(10000)
    const shot=async(name,p=page)=>{logs.screens[name]=hash(await p.screenshot({path:join(folder,name+'.png'),animations:'disabled'}))}
    await page.goto(origin)
    await fn(page,shot)
  }finally{await browser.close()}
}
function setup(area,zip){
  const parent=join(folder,area),profile=join(parent,'profile')
  const install=join(parent,'BoardPilot-Reference-'+version)
  renameSync(unpack(zip,parent,'0.8.5',version).dir,install)
  const {old,source,fixture}=oldSeed('0.6.0')
  const add=name=>{
    const base=join(parent,name),root=join(base,'data-v06')
    cpSync(old,base,{recursive:true})
    cpSync(source,root,{recursive:true})
    return root
  }
  return {opts:{dir:install,profile},profile,add,fixture}
}
async function firstAndLate(zip){
  const {opts,profile,add,fixture}=setup('late',zip)
  await running(opts,async origin=>{
    const v=await (await api(origin))('launch')
    check(C,'首次安装没有隐式项目或待审批',v.welcome&&!v.projects.length)
  })
  let id
  await running(opts,async origin=>{
    await pageAt(origin,async(page,shot)=>{
      const example=page.getByRole('button',{name:'试用示例'})
      await example.waitFor()
      await shot('welcome')
      await page.getByRole('button',{name:'打开工程'}).click()
      await page.getByLabel('选择工程目录').waitFor({state:'attached'})
      await page.getByRole('button',{name:'关闭',exact:true}).click()
      check(C,'真实目录读取入口可达，取消不创建项目',(await (await api(origin))('launch')).welcome)
      await example.click()
      const input=page.getByLabel('对话草稿')
      await input.waitFor()
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='对话草稿')
      const v=await current(origin)
      id=v.p.id
      const q=page.locator('.dWelcome button').first()
      check(C,'点示例后才创建，光标在草稿，建议问题来自当前资料',!v.p.pending&&!v.p.tasks.length&&
        v.p.parts.some(p=>p.ref===v.p.ref)&&(await q.innerText()).includes(v.p.ref))
      await q.click()
      await input.press('Enter')
      await page.locator('article[data-turn] .bpEstimate').waitFor()
      await input.fill('误入示例后另写的中文稿')
      await page.waitForTimeout(680)
      await shot('sample')
    })
  })
  const path=binding(profile).path,root=add('BoardPilot-Reference-0.6.0 (1)'),before=fingerprint(dbFile(root))
  for(let i=0;i<2;i++)await running(opts,async origin=>{
    const v=await current(origin)
    check(B,'晚出现的合规 (1) 目录第 '+(i+1)+' 次重开已在项目栏，无重复和选库',
      binding(profile).path===path&&v.p.id===id&&v.group.thread.ui.draft==='误入示例后另写的中文稿'&&
      v.state.continuedProjects.filter(p=>p.id===fixture.project).length===1&&fingerprint(dbFile(root))===before)
  })
}
async function alongside(zip){
  const {opts,profile,add,fixture}=setup('twins',zip)
  const original=add('BoardPilot-Reference-0.6.0 (1)')
  const twin=add('BoardPilot-v0.6.0')
  connection(twin,db=>{
    const t=db.prepare('SELECT ui FROM bp_threads WHERE id=?').get(fixture.thread)
    db.prepare('UPDATE bp_threads SET ui=? WHERE id=?').run(JSON.stringify({...JSON.parse(t.ui),draft:other}),fixture.thread)
    db.exec("UPDATE bp_threads SET updated='2001-01-01';UPDATE events SET time='2001-01-01'")
  },true)
  const b=fingerprint(dbFile(twin))
  await running(opts,async origin=>{
    const v=await current(origin)
    check(B,'(1) 与不同版本解压目录并存，回到可信原工程',binding(profile).path===original&&
      v.p.id===fixture.project&&v.group.thread.id===fixture.thread&&v.group.thread.ui.draft===fixture.ui.draft)
    check(B,'同一编号的另一份文字可见，不复制任务与批准',v.group.alternates?.length===1&&v.group.alternates[0].draft===other)
    await localPage(origin,async(page,shot)=>{
      await page.getByText(/另有一份草稿/).click()
      const view=page.locator('.bpDraftCopies')
      await view.getByText(other,{exact:true}).waitFor()
      await shot('alternative')
      const file=page.waitForEvent('download')
      await view.getByRole('button',{name:'另存这份草稿'}).click()
      const copy=await file
      assert.equal(readFileSync(await copy.path(),'utf8'),other)
      await page.getByText(/另有一份草稿/).click()
      check(B,'从原处查看和另存，关闭后两份原文均未改变',
        await page.getByLabel('对话草稿').inputValue()===fixture.ui.draft&&b===fingerprint(dbFile(twin)))
    })
  })
  check(C,'旧工程引用、原授权和未知运行保持保护',details(original,fixture).state==='unknown'&&
    !details(original,fixture).openGrants&&details(original,fixture).ui.refs[0].fileHash===fixture.ref.fileHash)
}
function capacity(){
  const profile=join(folder,'capacity')
  mkdirSync(profile)
  const args={profile,id:randomUUID(),engine:{token:randomUUID()},session:randomUUID()}
  const p={id:randomUUID(),rev:'A',variant:'M',board:'B'}
  const t={id:randomUUID(),version:5,ui:{draft:'上次',refs:[]},archived:false}
  const db={option:k=>k==='current'?p.id:t.id}
  const a=new DraftVault(args,'甲',()=>({bsize:1,bavail:0}))
  const g=a.show(db,p,{thread:t})
  const saved=a.save(p.id,{thread:t.id,version:5,writer:randomUUID(),draftTicket:g.draftTicket,ui:{draft,refs:[]}})
  check(A,'注入空间为零，明确失败且不声称已保存',saved.localDraft===false&&saved.reason.includes('磁盘空间不足'))
  const key=a.key(p,t.id)
  check(A,'本机稿按用户、库、工程、板、版次、装配和对话隔离',
    ['id','rev','variant','board'].every(f=>a.key({...p,[f]:'different'},t.id)!==key)&&a.key(p,'other')!==key&&
    new DraftVault(args,'乙').key(p,t.id)!==key&&new DraftVault({...args,id:randomUUID()},'甲').key(p,t.id)!==key&&
    new DraftVault({...args,engine:{token:randomUUID()}},'甲').key(p,t.id)!==key)
}
async function disconnected({pg,root,profile,latest,rows}){
  const state=binding(profile),original=fingerprint(dbFile(root)),attempts=rows('bp_attempts').length
  const docs=()=>readdirSync(join(profile,'drafts'),{recursive:true}).filter(f=>f.endsWith('.json')).map(f=>readJSON(join(profile,'drafts',f)).record)
  // Close the entire instance before the original service comes back.
  try{
    await latest(async(origin,v)=>{
      await localPage(origin,async(page,shot)=>{
        const input=page.getByLabel('对话草稿')
        await page.waitForTimeout(470)
        pg.stop()
        await input.fill(draft.slice(0,10))
        await page.locator('.dUnder').getByText('已保存在本机').waitFor()
        await input.fill(draft)
        await page.locator('.dUnder').getByText('已保存在本机').waitFor()
        check(A,'真实断连，中文续写已落本机文件并可独立读回',docs().length===1&&docs()[0].draft===draft&&
          state.engine===binding(profile).engine&&original===fingerprint(dbFile(root)))
        await shot('draft-disconnected')
        const download=page.waitForEvent('download')
        await page.getByRole('button',{name:'另存草稿',exact:true}).click()
        assert.equal(readJSON(await (await download).path()).ui.draft,draft)
        check(A,'另存文件与断线时的输入一致，页面保留原文',await input.inputValue()===draft)
      })
    })
  }finally{pg.start()}
  await latest(async(origin,v)=>{
    check(A,'隔离服务重开后核对同一连接并恢复中文稿、旧引用和选区',
      v.group.thread.ui.draft===draft&&v.group.thread.ui.refs[0]?.fileHash===v.p.files.parts.hash&&
      v.group.thread.ui.target==='U1'&&state.engine===binding(profile).engine&&docs().length===0)
    await localPage(origin,async(page,shot)=>{
      const input=page.getByLabel('对话草稿')
      assert.equal(await input.inputValue(),draft)
      await page.waitForTimeout(480)
      pg.stop()
      try{
        await input.fill('这份稿子需要在原窗口自动重连。')
        await page.locator('.dUnder').getByText('已保存在本机').waitFor()
      }finally{pg.start()}
      await page.locator('.dUnder').getByText('本机查资料 · 不外发').waitFor()
      check(A,'自动重连仅校验草稿，原连接已恢复',(await read(v)).thread.ui.draft===await input.inputValue())
      const next=await read(v)
      pg.stop()
      try{
        await input.fill(other)
        await page.locator('.dUnder').getByText('已保存在本机').waitFor()
      }finally{pg.start()}
      pg.psql('continuity',"UPDATE boardpilot.bp_threads SET version=version+1, ui=jsonb_set(ui::jsonb,'{draft}',to_jsonb('服务恢复后另一端的新稿'::text))::text WHERE id='"+next.thread.id+"'")
      await page.getByText(/另有一份草稿/).click()
      await page.locator('.bpDraftCopies').getByText(other).waitFor()
      check(A,'另一端也写了新内容，两份保留且不抢写',await input.inputValue()==='服务恢复后另一端的新稿'&&docs()[0].draft===other)
      await shot('draft-diverged')
    })
  })
  await latest(async(origin,v)=>{
    check(A,'重启后双方文字仍在，无重复派发或暗中写入 SQLite',v.group.thread.ui.draft==='服务恢复后另一端的新稿'&&
      v.group.alternates.some(a=>a.draft===other)&&attempts===rows('bp_attempts').length&&original===fingerprint(dbFile(root)))
  })
  await latest(async(origin,v)=>{
    const id=v.group.thread.id
    const key=v.group.draftTicket
    const args={thread:id,draftTicket:key}
    const initial=(await read(v)).thread.ui.draft
    const holder=join(profile,'drafts'),parked=join(profile,'drafts-kept')
    await localPage(origin,async(page,shot)=>{
      const input=page.getByLabel('对话草稿')
      await page.waitForTimeout(500)
      renameSync(holder,parked)
      writeFileSync(holder,'intentional file error',{flag:'wx'})
      pg.stop()
      try{
        await input.fill('磁盘故障演练，必须可以另存。')
        // The connection button is now a sibling of the status text. Require
        // the exact text and the visible recovery action independently.
        const status=page.locator('.dUnder > span').first()
        await status.filter({hasText:/^未保存/}).waitFor()
        assert.equal(await status.evaluate(el=>[...el.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.nodeValue).join('').trim()),'未保存')
        await page.locator('.dCaution[role="status"]').getByRole('button',{name:'另存草稿',exact:true}).waitFor()
        await shot('unsaved')
        const download=page.waitForEvent('download')
        await page.getByRole('button',{name:'另存草稿',exact:true}).click()
        check(A,'本机文件写入失败，界面明确未保存，另存仍可读',
          readJSON(await (await download).path()).ui.draft===await input.inputValue())
      }finally{
        pg.start()
        renameSync(holder,join(profile,'blocked-file'))
        renameSync(parked,holder)
      }
    })
    const swap=(to,from)=>pg.psql('continuity',"UPDATE boardpilot.bp_workspace SET token='"+to+"' WHERE token='"+from+"'")
    const changed=randomUUID()
    swap(changed,state.engine)
    try{
      await refuse(A,'连接指向不同的工作区时拒绝续写',()=>v.call('recoverDraft',args),/身份不符/)
    }finally{swap(state.engine,changed)}
    const returned=await v.call('recoverDraft',args)
    check(A,'核对同一目标后才读回，未拿未保存的文本覆盖原连接',returned.thread.ui.draft===initial)
  })
}
async function backupCases({profile,kind,pg,rows}){
  const b=binding(profile),at=latestBackup(profile),workspace=join(profile,'workspace.json')
  assert(at)
  const id=hash(readFileSync(workspace)),bundle=fingerprint(dbFile(join(at.path,'v06')))
  const unchanged=()=>fingerprint(workspace)===id&&bundle===fingerprint(dbFile(join(at.path,'v06')))
  await refuse(D,kind+' · 空间不足时不生成半份查看结果',()=>readBackup(profile,at,{free:()=>({bavail:0,bsize:1})}),/空间不足/)
  await refuse(D,kind+' · 目标身份不符时拒绝打开',()=>readBackup(profile,{...at,owner:'other-workspace'}),/身份|工作区/)
  await refuse(D,kind+' · 复制中断保留原备份和原绑定',()=>readBackup(profile,at,{fault:stage=>{if(stage==='after-copy')throw Error('中断')}}),/中断/)
  assert(unchanged())
  const held=join(at.path,'v06','objects',at.snapshot.objects[0])
  renameSync(held,held+'.offline')
  try{
    check(D,kind+' · 缺少附件的备份不会出现在可用入口',latestBackup(profile)?.path!==at.path)
    await refuse(D,kind+' · 已打开的旧入口也要再次校验附件',()=>readBackup(profile,at),/附件|文件|内容|备份|原件|缺失|改变|工程|消息/)
  }finally{renameSync(held+'.offline',held)}
  const backup=await readBackup(profile,at)
  assert(backup.copy!==b.path&&unchanged())
  const html=renderBackup(backup)
  check(D,kind+' · 独立只读目录含原始报价、固件、旧任务状态和已停用的授权',
    existsSync(join(backup.copy,'未启用.json'))&&html.includes('board.h')&&html.includes('CL05A105KA5NQNC')&&
    html.includes('历史授权已停用')&&html.includes('报价第 2 行')&&!/<form|<script|<button/i.test(html))
  const oldAttempts=rows('bp_attempts').length
  const path=b.path,offline=path+'-disconnected'
  if(pg)pg.stop()
  else renameSync(path,offline)
  let missing=true
  const reconnect=()=>{if(missing){if(pg)pg.start();else renameSync(offline,path);missing=false}}
  try{
    await running({profile},async origin=>{
      await pageAt(origin,async(page,shot)=>{
        const open=page.getByRole('button',{name:'查看上次备份'})
        await open.waitFor()
        const text=await page.locator('body').innerText()
        check(C,kind+' · 主服务不可用不冒充首次使用，提示原连接和时间',
          !text.includes('试用示例')&&text.includes(new Date(at.at).toLocaleDateString('zh-CN'))&&
          text.includes(pg?'原 PostgreSQL':'原磁盘')&&unchanged())
        await shot(kind+'-unavailable')
        const popup=page.context().waitForEvent('page')
        await open.click()
        const copy=await popup
        await copy.waitForLoadState()
        const body=await copy.locator('body').innerText()
        check(D,kind+' · 原服务失联仍可查 board.h 第 5 行、报价第 2 行和停用授权，拒绝写入',
          (await copy.locator('ol li:nth-child(5)').allTextContents()).some(t=>t.includes('SDA'))&&
          body.includes('报价第 2 行')&&body.includes('历史授权已停用')&&
          (await fetch(origin+'/api',{method:'POST',body:'{}'})).status===403&&unchanged())
        await shot(kind+'-read-only',copy)
        await copy.close()
        reconnect()
        await page.getByLabel('对话草稿').waitFor({timeout:42000})
        const v=await current(origin)
        check(C,kind+' · 恢复原连接后自动打开原项目和原存储，未切到其他库',
          v.state.storage.kind===kind&&binding(profile).id===b.id&&binding(profile).identity===b.identity&&
          binding(profile).engine===b.engine&&oldAttempts===rows('bp_attempts').length)
      })
    })
  }finally{reconnect()}
}
async function stores(s){
  const {older,latest,kind,zip}=s
  const saved=await older(async(origin,v)=>{
    const init=await ask(v,'按 360 块板核算 C8 缺料')
    await pinDraft(v,'更新前的中文草稿')
    const old=await read(v)
    const after=await upgrade(origin,v,zip,C)
    const c=init.reply.calculation
    const preview=await after.call('inspectReference',{project:v.p.id,board:v.p.board,revision:v.p.rev,variant:v.p.variant,
      doc:v.p.g?.doc??null,thread:old.thread.id,stamp:old.stamp,kind:'price',turn:init.id,key:c.ref,
      hash:c.file,lot:c.quantity,record:c.line,part:c.part})
    check(C,kind+' · v0.8.5 的消息、原始附件和权限均能在新版核对',preview.line===2&&preview.gap===160&&preview.text.includes('CL05A105KA5NQNC'))
    return {thread:old.thread.id,turn:init.id}
  })
  await latest(async(origin,v)=>{
    check(C,kind+' · 重开保留对话、引用和实体记录',saved.thread===v.group.thread.id&&v.group.turns.some(t=>t.id===saved.turn)&&
      v.group.thread.ui.refs[0].fileHash===v.p.files.parts.hash&&v.group.thread.ui.draft==='更新前的中文草稿')
    await localPage(origin,async(page,shot)=>{
      const input=page.getByLabel('对话草稿')
      await input.focus()
      await input.evaluate(el=>el.setSelectionRange(1,5))
      await page.waitForTimeout(880)
      await page.reload()
      await input.waitFor()
      check(C,kind+' · 普通重开也能回到原光标选区',await input.evaluate(el=>el.selectionStart===1&&el.selectionEnd===5))
      await shot(kind+'-position')
    })
  })
  if(s.pg)await disconnected(s)
  await backupCases(s)
}
await pair('0.8.5','0.8.4','continuity',stores,{
  before:async({zip})=>{capacity();await firstAndLate(zip);await alongside(zip)},
  after:()=>check(D,'临时实例已关闭，浏览器无外部请求、未处理异常及额外派发',
    logs.instance.closed&&!logs.network.length&&!logs.errors.length&&!logs.writes.length)
})
