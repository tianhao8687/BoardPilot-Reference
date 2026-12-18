import {execFileSync} from 'node:child_process'
import {join,dirname} from 'node:path'
import {existsSync,readFileSync,readdirSync,writeFileSync,cpSync,mkdirSync,renameSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {check,dir,folder,logs,api,running,details,connection,write,oldSeed,copySeed,official,refuse,version} from './helpers.mjs'
import {hash,unpack} from '../../server/updates/release.mjs'
import {binding,dbFile,discover,inspectLibrary} from '../../server/updates/library.mjs'
import {inventory} from '../../server/updates/safety.mjs'
import {claimWorkspace} from '../../server/owner.mjs'
import {isDeepStrictEqual as equal} from 'node:util'

function setup(name,baseline=false){
  const group=join(folder,name),profile=join(group,'profile')
  const {old,source,fixture}=oldSeed('0.6.0')
  const legacy=join(group,'BoardPilot-Reference-0.6.0')
  const root=join(legacy,'data-v06')
  cpSync(old,legacy,{recursive:true})
  cpSync(source,root,{recursive:true})
  const v=baseline?'0.8.0':version
  const install=join(group,'BoardPilot-Reference-'+v)
  const bytes=baseline?execFileSync('git',['archive','--format=zip','refs/tags/v0.8.0'],{cwd:dir,maxBuffer:32e6}):official().zip
  renameSync(unpack(bytes,group,'0.7.5',v).dir,install)
  return {profile,fixture,root,legacy,install,group}
}

import {candidates} from '../../server/updates/library.mjs'
import {readJSON} from '../../server/updates/release.mjs'
const stamp=root=>hash(readFileSync(dbFile(root)))
async function history(origin,seed){
  const call=await api(origin)
  const {p}=await call('launch')
  const group=await call('threads',p.id,p.seq)
  const turn=group.thread.turns?.find(t=>t.id===seed.turn)||group.turns?.find(t=>t.id===seed.turn)
  const link=await call('inspectReference',p.id,p.seq,{project:p.id,board:p.board,revision:p.rev,variant:p.variant,
    doc:p.g.doc,stamp:group.stamp,thread:group.thread.id,turn:seed.turn,geometry:seed.geometry,firmware:seed.firmware,
    net:'SCL1',line:4,kind:'pins',conflicts:true})
  const line=turn?.reply?.purchase?.rows?.[0]
  check('D5','原引脚仍回到 PB6 和 PB7，历史 C8 核算仍可读',link.boardPin==='PB6'&&link.firmwarePin==='PB7'&&
    line?.ref==='C8'&&line.lot===360&&line.rows[0].line===2&&line.file===p.files.parts.hash)
}
export async function siblings(){
  const {profile,root,fixture,install}=setup('versioned')
  const before=details(root,fixture),opens=[]
  check('D1','无指路变量的旧教学库为 3 项目、3 对话、1 草稿、22 份文件',
    !process.env.BOARDPILOT_DATA&&!process.env.BOARDPILOT_INSTALLS&&!process.env.BOARDPILOT_PROFILE&&
    [3,3,1,22].every((n,i)=>before.totals[['projects','threads','drafts','attachments'][i]]===n))
  for(let i=0;i<3;i++)await running({profile,dir:install,choose:()=>{throw Error('唯一可靠库不应弹窗')}},async origin=>{
    const bound=binding(profile)
    const after=details(root,fixture)
    check('D1','第 '+(i+1)+' 次从新版入口启动，旧库身份、内容、引用和文件摘要相符',bound.path===root&&
      !existsSync(join(profile,'data-v06'))&&bound.version===version&&equal(before.key,after.key)&&
      equal(before.totals,after.totals)&&equal(before.ui,after.ui)&&before.project===after.project&&
      before.thread===after.thread&&before.message===after.message&&before.attachment===after.attachment&&
      before.firmware===after.firmware&&before.snapshot===after.snapshot&&after.attempt===before.attempt)
    check('D5','旧授权作废，未知任务未被重新派发',after.history&&after.state==='unknown'&&!after.accepted&&!after.openGrants&&!after.outbox)
    if(!i)await history(origin,fixture)
    opens.push({id:bound.id,backup:bound.backup,after})
  })
  check('D1','重开两次没有重做备份、导入或重发',opens.every(t=>t.id===opens[0].id&&t.backup===opens[0].backup))
  write('continuity',{from:'0.6.0',to:version,before,opens})
}
async function capture(page,label){
  const data=await page.screenshot({animations:'disabled'})
  writeFileSync(join(folder,label+'.png'),data)
  logs.screens[label]=hash(data)
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function automatic(){
  const {profile,root,install,group,legacy}=setup('multiple')
  const alternate=join(group,'BoardPilot-v0.6.0')
  cpSync(legacy,alternate,{recursive:true})
  const other=join(alternate,'data-v06')
  cpSync(legacy,join(group,'BoardPilot-Reference-0.6.0-backup'),{recursive:true})
  const wrong=join(group,'BoardPilot-Reference-2.0.1')
  cpSync(legacy,wrong,{recursive:true})
  writeFileSync(join(wrong,'server/start.mjs'),"throw Error('never execute a candidate')")
  const before=[root,other].map(p=>[stamp(p),readdirSync(p)])
  const opts={profile,dir:install,choose:()=>{throw Error('不应要求用户选择资料库')}}
  // Equal, independent timestamps give no proof of which divergent copy is authoritative.
  connection(other,db=>db.exec("UPDATE bp_threads SET title='本地另一份记录' WHERE archived=1"),true)
  before[1]=[stamp(other),readdirSync(other)]
  await refuse('D3','两份来源无法区分时不猜、不弹选择框、不创建新库',()=>discover(opts),/无法安全接续/)
  check('D3','冲突不改绑定、项目或侧文件，忽略备份和伪装目录',!binding(profile)&&
    !existsSync(join(profile,'data-v06'))&&equal(before,[root,other].map(p=>[stamp(p),readdirSync(p)]))&&
    candidates(opts).rows.length===2)
  connection(other,db=>db.exec("UPDATE bp_threads SET updated='2001-01-01' ; UPDATE events SET time='2001-01-01'"),true)
  check('D3','能核对上次编辑位置时自动继续，解压时间不影响判断',(await discover(opts)).path===root)
  const bad=copySeed('newer')
  connection(bad.root,db=>db.exec('PRAGMA user_version=97'),true)
  const broken=join(group,'broken')
  mkdirSync(broken)
  writeFileSync(join(broken,'原件.txt'),'保留')
  const release=claimWorkspace(root)
  try{
    for(const [path,re,title] of [[bad.root,/对应新版/,'格式过新'],[broken,/不完整/,'目录残缺'],[root,/占用/,'原库被占用']]){
      await refuse('D4',title+'时明确说明恢复方法',()=>discover({...opts,explicit:path}),re)
    }
  }finally{release()}
  const unavailable=join(group,'missing')
  const {saveBinding}=await import('../../server/updates/library.mjs')
  saveBinding(profile,{...inspectLibrary(root),id:'missing',path:unavailable,version})
  await refuse('D4','原盘失联时提示重新连接，不询问使用哪个库',()=>discover(opts),/原磁盘/)
  check('D4','未自动换库或创建空目录',binding(profile).path===unavailable&&!existsSync(unavailable)&&!existsSync(join(profile,'data-v06')))
}

const newDraft='误入的新库里写下的中文草稿，别覆盖'
const oldDraft='找回原工程后补充一句，旧引用保留'
export async function switchBack(browser){
  const {profile,root,fixture,install,group}=setup('misbound',true)
  // Have the actual affected release create the erroneous binding, then keep it.
  for(let i=0;i<2;i++)await running({profile,dir:install},async origin=>{
    const b=binding(profile)
    const totals=inventory(b.path).totals
    const call=await api(origin)
    const {p}=await call('launch')
    const {thread}=await call('threads',p.id,p.seq)
    if(!i)await call('thread',p.id,p.seq,{op:'save',thread:thread.id,version:thread.version,ui:{...thread.ui,draft:newDraft}})
    else check('D2','错误绑定已在旧版本写入草稿，重启仍可读',thread.ui.draft===newDraft)
    write('baseline-'+(i+1),{version:b.version,totals,old:b.path===root})
    check('D1','同一组目录在 v0.8.0 第 '+(i+1)+' 次确实进入了新库',b.path!==root&&inventory(b.path).totals.projects===1)
  })
  const fresh=binding(profile).path,original=details(root,fixture)
  const latest=join(group,'BoardPilot-Reference-'+version)
  renameSync(unpack(official().zip,group,'0.8.0',version).dir,latest)
  const page=await browser.newPage({viewport:{width:1300,height:880}})
  page.setDefaultTimeout(13000)
  const draft=page.getByLabel('对话草稿')
  const project=id=>page.locator('[data-project="'+id+'"] .dProject')
  const submit=async (id,expected)=>{
    const nav=page.waitForEvent('domcontentloaded',{timeout:28000})
    await project(id).click()
    await nav
    await draft.waitFor()
    check('D2','项目打开后显示对应的草稿',await draft.inputValue()===expected)
  }
  page.on('pageerror',e=>logs.errors.push(e.message))
  page.on('request',r=>{
    if(r.method()!=='POST'||!r.url().endsWith('/api'))return
    const {cmd,body}=r.postDataJSON()
    if(cmd==='thread'&&body.op!=='save'||['copy','annotations','agent','fwBuild','threadPlan'].includes(cmd))logs.writes.push([cmd,body?.op])
  })
  let stage=''
  const fault=s=>{if(stage&&s===stage){stage='';throw Error('故障注入，启动校验失败')}}
  try{
    await running({profile,dir:latest,fault},async origin=>{
      await page.route('**/*',r=>{
        if(r.request().url().startsWith(origin+'/'))return r.continue()
        logs.network.push(new URL(r.request().url()).origin)
        return r.abort()
      })
      await page.goto(origin)
      await draft.waitFor()
      check('D2','新版首次打开已直接保留此前编辑的文字',await draft.inputValue()===newDraft)
      const b=binding(profile)
      check('D2','确实仍在已绑定的新库，未擅自改绑',b.path===fresh)
      const freshId=connection(fresh,db=>db.prepare('SELECT id FROM projects').get().id)
      check('D3','更新直接进入原对话，所有独立项目都在普通列表，不要求选择旧库',await page.locator('dialog[open]').count()===0&&
        await page.locator('.dProjects [data-project]').count()===4&&await project(fixture.project).isVisible()&&
        !/找回旧项目|选择资料库|选择旧库/.test(await page.locator('body').innerText()))
      await page.locator('.dOverlay').waitFor({state:'hidden'})
      await capture(page,'D2-automatic')
      await button(page,'本地工作区').click()
      check('D3','工作区设置没有选库入口',!/保存并切换|旧安装位置|选择旧库|找回旧项目/.test(await page.locator('dialog[open]').innerText()))
      await page.keyboard.press('Escape')
      check('D3','返回工程仍保留原稿和绑定',binding(profile).session===b.session&&await draft.inputValue()===newDraft&&equal(details(root,fixture).key,original.key))
      stage='startup'
      await submit(fixture.project,newDraft)
      const reverted=binding(profile)
      check('D5','目标启动校验故障后回到新库及已保存草稿',!stage&&!reverted.notice.ok&&reverted.path===fresh&&
        existsSync(join(reverted.backup,'恢复清单.json'))&&await draft.isEditable())
      await submit(fixture.project,fixture.ui.draft)
      const back=binding(profile)
      check('D5','双方都有切换前备份，原库历史仍完整',back.path===root&&
        [back.backup,back.notice.sourceBackup].every(p=>existsSync(join(p,'恢复清单.json')))&&back.backup!==back.notice.sourceBackup&&
        details(root,fixture).message===original.message)
      await history(origin,fixture)
      await page.locator('[data-turn="'+fixture.turn+'"]').getByRole('button',{name:'2 处引脚冲突',exact:true}).click()
      await page.locator('.ixLine[data-line="4"]').waitFor()
      await capture(page,'D5-previous-reference')
      await page.keyboard.press('Escape')
      await draft.fill(oldDraft)
      await submit(freshId,newDraft)
      check('D2','新草稿和旧库新增内容分属两个库，无自动合并',binding(profile).path===fresh&&inventory(fresh).totals.projects===1&&
        details(root,fixture).ui.draft===oldDraft&&details(root,fixture).totals.projects===3)
      await submit(fixture.project,oldDraft)
      const after=details(root,fixture)
      check('D2','再次回到原库，引用、任务及消息仍保留',after.ui.refs[0].fileHash===fixture.ref.fileHash&&
        after.message===original.message&&after.state==='unknown'&&after.attempt===original.attempt&&!after.openGrants&&!after.outbox)
      await capture(page,'D2-returned')
      write('two-libraries',{after,newContents:inventory(fresh).totals,notice:back.notice,recovery:reverted.notice})
    })
  }catch(e){
    await capture(page,'D2-error').catch(()=>{})
    console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-440))
    throw e
  }finally{await page.close()}
  // Exit a disposable supervisor after its source backup is complete but before activation.
  const beforeCrash=binding(profile)
  let code
  try{execFileSync(process.execPath,[join(dir,'tests/updates/interrupt.mjs'),profile,latest,fresh],
    {windowsHide:true,timeout:45000,stdio:'pipe'})}
  catch(e){code=e.status;if(code!==78)console.error(e.stderr?.toString().slice(-580))}
  const journal=readJSON(join(profile,'transition.json'))
  check('D5','中途退出留有可用备份和原绑定',code===78&&journal.pending&&existsSync(join(journal.backup,'恢复清单.json'))&&binding(profile).id===beforeCrash.id)
  await running({profile,dir:latest},async origin=>{
    const b=binding(profile)
    check('D5','重开自动回到最后已确认库，两份草稿都在，未重发或授权',b.path===root&&b.id===beforeCrash.id&&!b.notice.ok&&
      details(root,fixture).ui.draft===oldDraft&&details(root,fixture).state==='unknown'&&!details(root,fixture).openGrants&&
      connection(fresh,db=>db.prepare("SELECT ui FROM bp_threads").all().some(r=>JSON.parse(r.ui).draft===newDraft)))
    await history(origin,fixture)
  })
  check('D5','浏览器未请求外网、派单、写板或产生异常',!logs.writes.length&&!logs.network.length&&!logs.errors.length)
}
export async function recovery(){
  await siblings()
  const browser=await chromium.launch({channel:process.env.BP_BROWSER||'chrome',headless:true,handleSIGINT:false})
  logs.browser=browser.version()
  try{
    await automatic()
    await switchBack(browser)
  }finally{await browser.close()}
}
