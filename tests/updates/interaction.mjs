import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,cpSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {chromium} from 'playwright-core'
import {bundle,isStable,compare,unpack,readJSON,hash,sameBundle} from '../../server/updates/release.mjs'
import {binding} from '../../server/updates/library.mjs'
import {verifyRunning,fingerprint} from '../../server/instance.mjs'
import {dir,folder,version,check,logs,write,details,copySeed,oldSeed,official,running,connection,refuse} from './helpers.mjs'

const value=label=>({name:label,exact:true})
const signature=async(page,zoom)=>page.locator('iframe').evaluate((frame,zoom)=>{
  const shell=frame.contentWindow.__ev.shell,viewer=frame.contentWindow.easyedaViewer
  if(zoom){
    shell.camera.zoomAt(200,120,1.38)
    const first=viewer.listLayers().find(t=>t.visible)
    viewer.setLayerVisible(first.id,false)
  }
  return {view:shell.camera.getView(),ref:shell.selected?.id,doc:viewer.getContext().currentDocument.id,
    layers:viewer.listLayers().map(t=>[t.id,t.visible])}
},zoom)
async function record(page,label){
  const data=await page.screenshot({animations:'disabled'})
  writeFileSync(join(folder,label+'.png'),data)
  logs.screens[label]=hash(data)
}
// Use the previous signed launcher, server and UI straight from local release history.
// Tests cannot silently substitute the current binary when the tag is absent.
function priorHost(){
  const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32e6,windowsHide:true})
  const older=git('tag','--list','v*').toString().trim().split(/\s+/).map(t=>t.slice(1))
    .filter(v=>isStable(v)&&compare(v,version)<0&&compare(v,'0.7.6')>=0).sort(compare).at(-1)
  if(!older)throw Error('请提供带有上一版签名标签的本地 Git 历史。')
  const sha=git('rev-parse','refs/tags/v'+older+'^{commit}').toString().trim()
  const {dir:previous}=unpack(git('archive','--format=zip',sha),folder,'0.7.5',older)
  logs.from={version:older,sha}
  return {older,previous}
}
export async function interaction(){
  const {profile,root,fixture}=copySeed('button')
  const {previous,older}=priorHost(),{zip}=official()
  const secondary=older==='0.8.0'?oldSeed('0.6.0'):null
  if(secondary){
    const sibling=join(folder,'BoardPilot-Reference-0.6.0')
    cpSync(secondary.old,sibling,{recursive:true})
    cpSync(secondary.source,join(sibling,'data-v06'),{recursive:true})
  }
  // Exercise the real lockfile transition. Never preinstall a new driver
  // into the old release when testing an upgrade that adds dependencies.
  if(older==='0.8.2'){
    const cli=process.env.npm_execpath||join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
    execFileSync(process.execPath,[cli,'ci','--offline','--ignore-scripts','--no-fund','--no-audit','--include=dev'],{cwd:previous,windowsHide:true})
    check('P5','签名旧版按原锁文件独立离线安装，无 PostgreSQL 驱动',!existsSync(join(previous,'node_modules/pg')))
  }else cpSync(join(dir,'node_modules'),join(previous,'node_modules'),{recursive:true})
  mkdirSync(join(previous,'dist'))
  writeFileSync(join(previous,'dist/app.js'),'STALE-JS')
  writeFileSync(join(previous,'dist/app.css'),'STALE-CSS')
  const browser=await chromium.launch({channel:process.env.BP_BROWSER||'chrome',headless:true,handleSIGINT:false})
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  page.setDefaultTimeout(13500)
  logs.browser=browser.version()
  logs.button='previous signed tag, offline signed upgrade ZIP and real server restarts'
  let attempts=0
  const fault=stage=>{if(stage==='startup'&&++attempts===2){throw Error('离线演练，新版启动校验失败')}}
  try{
    await running({profile,dir:previous,fault},async origin=>{
      const draft=page.getByLabel('对话草稿')
      const local=page.getByRole('button',value('本地工作区'))
      const modal=page.locator('dialog[open]')
      const install=modal.getByRole('button',value('更新并重启'))
      const pick=async bytes=>page.getByLabel('本地更新包',{exact:true}).setInputFiles({name:'boardpilot.zip',mimeType:'application/zip',buffer:bytes})
      const close=async()=>{await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'})}
      const waitView=async()=>{
        await page.locator('.dDrawing:not(.dOff) .dSpotText b').filter({hasText:'C8'}).waitFor()
        await page.locator('.dOverlay').waitFor({state:'hidden'})
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
      }
      page.on('pageerror',e=>logs.errors.push(e.message))
      await page.route('**/*',r=>{
        if(r.request().url().startsWith(origin+'/'))return r.continue()
        logs.network.push(new URL(r.request().url()).origin)
        return r.abort()
      })
      page.on('request',r=>{
        if(r.method()!=='POST'||!r.url().endsWith('/api'))return
        const {cmd,body}=r.postDataJSON()
        if(cmd==='thread'&&body?.op!=='save'||cmd==='work'&&body?.op!=='list'||['copy','annotations','agent','fwBuild','population','threadPlan'].includes(cmd))logs.writes.push([cmd,body?.op])
      })
      await page.goto(origin)
      await draft.waitFor()
      // Unpinned historic drawings are now opened on demand. Explicitly
      // open the board once. Restoration must not require a second click.
      const show=page.getByRole('button',value('打开工程区'))
      if(await show.isVisible())await show.click()
      await waitView()
      check('A1','从旧对话打开工程区，仍能定位原器件 C8',await page.getByRole('button',value('收起工程区')).isVisible())
      const before=details(root,fixture)
      const liveFirst=await verifyRunning(root,Number(new URL(origin).port))
      check('A3','已存在的旧脚本和样式均被构建替换',liveFirst.js!==hash('STALE-JS')&&liveFirst.css!==hash('STALE-CSS'))
      const sign=fingerprint(root)
      const server=createServer((req,res)=>{
        if(req.method==='HEAD'){
          res.writeHead(204,{'x-boardpilot-version':liveFirst.version,'x-boardpilot-js':liveFirst.js,'x-boardpilot-css':liveFirst.css,
            'x-boardpilot-match':sign(req.headers['x-boardpilot-probe']).join('.')})
          return res.end()
        }
        if(req.url==='/app.js')return res.end(readFileSync(join(previous,'dist/app.js')))
        res.end('STALE-CSS')
      })
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
      try{
        await refuse('A3','仅 HTTP 样式返回旧文件也拒绝复用',()=>verifyRunning(root,server.address().port),/脚本、样式/)
      }finally{await new Promise(r=>server.close(r))}
      await local.click()
      await pick(zip.subarray(0,90))
      await modal.getByText(/更新包损坏/).waitFor()
      check('A5','损坏包显示可重试原因，保留当前入口',await modal.getByRole('button',value('重新选择本地包')).isVisible())
      const submitted=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api')&&r.postDataJSON().body?.op==='local')
      await pick(zip)
      await modal.getByText(/正在校验并准备/).waitFor()
      // On older releases, wait for the upload request to leave the browser,
      // not just the earlier FileReader progress label.
      if(compare(older,'0.8.2')<0)await submitted
      await close()
      const finalDraft='正在准备更新时输入的中文，保留 SCL1。'
      await draft.fill(finalDraft)
      await draft.evaluate(e=>e.setSelectionRange(2,9))
      await local.click()
      await submitted
      await install.waitFor({timeout:65000})
      const text=await modal.locator('.bpUpgrade').innerText()
      check('A3','区分旧服务、离线未检查与已准备的目标版本',text.includes('v'+older)&&text.includes('v'+version)&&text.includes('离线未检查'))
      check('A8','使用本地签名包，准备期间没有切换程序',binding(profile).version===older&&!logs.network.length)
      await record(page,'01-ready')
      await modal.getByRole('button',value('稍后')).click()
      await draft.waitFor()
      check('A7','稍后仍能继续编辑原稿',await draft.inputValue()===finalDraft)
      const top=await page.locator('.dScroll').evaluate(e=>{e.scrollTop=54;return e.scrollTop})
      const original=await signature(page,true)
      await local.click()
      await install.waitFor()
      // Simulate a stale final-save version. The server must refuse handoff.
      const stop=async route=>{
        const {cmd,body}=route.request().postDataJSON()
        if(cmd==='updates'&&body.op==='switch'){
          await route.continue({postData:JSON.stringify({...route.request().postDataJSON(),body:{...body,version:body.version+1}})})
        }else await route.fallback()
      }
      await page.route('**/api',stop)
      await install.click()
      await modal.getByText(/草稿未保存/).waitFor()
      await page.unroute('**/api',stop)
      check('A7','草稿版本不一致时暂停切换',binding(profile).version===older&&details(root,fixture).ui.draft===finalDraft)
      await record(page,'02-save-refused')
      await close()
      await draft.focus()
      await draft.evaluate(e=>e.setSelectionRange(2,9))
      const button=page.locator('[data-turn="'+fixture.turn+'"]').getByRole('button',value('2 处引脚冲突'))
      await button.click()
      await page.locator('.ixLine[data-line="4"]').waitFor()
      await local.click()
      await install.click()
      await page.waitForFunction(v=>document.body.innerText.includes('已恢复 v'+v),older,{timeout:65000})
      await draft.waitFor()
      const fallback=binding(profile)
      check('A5','新服务开放前校验失败自动回到原程序，原稿仍可编辑',fallback.version===older&&fallback.path===root&&
        await draft.isEditable()&&await draft.inputValue()===finalDraft&&!fallback.notice.ok&&details(root,fixture).attempt===before.attempt)
      write('startup-recovered',{notice:fallback.notice,version:fallback.version,after:details(root,fixture)})
      await page.locator('.ixLine[data-line="4"]').waitFor()
      await local.click()
      await install.waitFor()
      await record(page,'03-rollback')
      await install.click()
      await page.waitForFunction(v=>document.querySelector('.dLocal')?.textContent.includes('v'+v),version,{timeout:65000})
      await draft.waitFor()
      await page.locator('.ixLine[data-line="4"]').waitFor()
      const after=details(root,fixture)
      const state=binding(profile)
      check('A1','一次点击后进入新版本和原来的对话，恢复同一条冲突',state.version===version&&state.path===root&&
        await button.isVisible()&&(await page.locator('.ixHead').innerText()).includes('SCL1'))
      check('A7','最后保存的草稿、选区和工程引用得到保留',await draft.inputValue()===finalDraft&&
        await draft.evaluate(e=>e.selectionStart===2&&e.selectionEnd===9)&&after.ui.refs[0].fileHash===fixture.ref.fileHash)
      await record(page,'03-resumed')
      await page.keyboard.press('Escape')
      await waitView()
      const returned=await signature(page)
      check('A1','关闭依据恢复选中器件、图页、视野和图层',JSON.stringify(original)===JSON.stringify(returned))
      check('A7','旧报价继续标过期，未发消息、未写板或重放任务',/报价过期|已过有效期/.test(await page.locator('.dScroll').innerText())&&
        !logs.writes.length&&before.message===after.message&&before.attempt===after.attempt&&after.state==='unknown'&&!after.openGrants)
      const live=await verifyRunning(root,Number(new URL(origin).port))
      check('A3','重启后的服务、JS 和 CSS 正是已准备的版本',sameBundle(live,bundle(state.program)))
      if(older==='0.8.2'){
        const lock=readJSON(join(state.program,'package-lock.json'))
        check('P5','旧启动入口失败回退后成功升级，驱动按新版签名锁文件安装，未切换数据源',
          !fallback.notice.ok&&state.path===root&&!state.engine&&readJSON(join(state.program,'node_modules/pg/package.json')).version===lock.packages['node_modules/pg'].version)
      }
      write('button',{before,after,original,returned,top,live,mode:logs.button})
      await local.click()
      await modal.getByText('查看核对结果').click()
      await record(page,'04-verified')
      if(compare(version,'0.8.2')>=0){
        const paused=Promise.withResolvers(),resume=Promise.withResolvers()
        const hold=async route=>{
          const r=route.request()
          if(r.method()==='POST'&&r.postDataJSON().body?.op==='local'){paused.resolve();await resume.promise}
          await route.fallback()
        }
        await page.route('**/api',hold)
        try{
          await pick(zip.subarray(0,120))
          await paused.promise
          await close()
          await local.click()
          await modal.getByText('正在准备新版…',{exact:true}).waitFor()
          resume.resolve()
          await modal.getByText(/更新包损坏/).waitFor()
          check('A5','读取文件时关掉并重开面板，仍显示同一次校验的真实结果',await modal.getByRole('button',value('重新选择本地包')).isVisible())
        }finally{resume.resolve();await page.unroute('**/api',hold)}
      }
      if(secondary){
        await close()
        for(const [id,text] of [[secondary.fixture.project,secondary.fixture.ui.draft],[fixture.project,finalDraft]]){
          const ready=page.waitForEvent('domcontentloaded',{timeout:36000})
          await page.locator('[data-project="'+id+'"] .dProject').click()
          await ready
          await draft.waitFor()
          check('D2','原版一键更新后直接从项目栏打开对应工程，未弹选库窗口',await draft.inputValue()===text&&
            !await page.locator('dialog[open]').count()&&binding(profile).managed&&binding(profile).version===version)
        }
      }
    })
  }catch(e){
    console.log('browser failure',e.message.slice(0,180),await page.locator('body').innerText({timeout:1500}).then(s=>s.slice(-730)).catch(()=>'closed'))
    await record(page,'error').catch(()=>{})
    throw e
  }finally{await browser.close()}
  await running({profile,dir:previous},async origin=>{
    const live=await verifyRunning(root,Number(new URL(origin).port))
    const bound=binding(profile)
    check('A3','从原入口重开仍使用已核验版本，未覆盖本地旧程序',live.version===version&&bound.managed&&bound.program!==previous&&
      readJSON(join(previous,'package.json')).version===older&&details(root,fixture).ui.draft.includes('正在准备更新时输入'))
  })
  check('A8','浏览器没有外部请求、异常或额外执行',!logs.network.length&&!logs.writes.length&&!logs.errors.length)
}
