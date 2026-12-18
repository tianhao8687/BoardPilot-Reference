// Only the bundled teaching kit is used. The generated seed is kept outside git.
import {mkdirSync,cpSync,existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {sandbox} from '../http.mjs'
import {temp} from '../support.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

Object.assign(process.env,{BOARDPILOT_OFFLINE:'1',BOARDPILOT_CODEX:'off',BOARDPILOT_EDA:'off'})
for(const k of ['CATALOG_PORT','WB_GATEWAY','ARM_BIN','PAIR_QUOTES','DATA'])delete process.env['BOARDPILOT_'+k]
export const sha=b=>createHash('sha256').update(b).digest('hex')
export const version=JSON.parse(readFileSync('package.json')).version
export const button=(scope,name)=>scope.getByRole('button',{name,exact:true}).first()
export async function ask(app,p,text,op='check'){
  const {thread:t}=await app.act('threads',p.id,p.seq)
  const {version}=await app.act('thread',p.id,p.seq,{thread:t.id,op:'save',ui:{draft:text},version:t.version})
  return app.act('thread',p.id,p.seq,{thread:t.id,op,version})
}
export async function starter(){
  const base=resolve('lab/runs/ux-teaching-v1')
  if(!existsSync(base)){
    const root=temp(),app=await sandbox(root)
    try{
      const {p:first}=await app.act('state')
      let {p}=await app.act('create',first.id,first.seq,{kit:'QWIIC',name:'温湿度节点',rev:'A3',variant:'标准版'})
      const name='Qwiic-C8-exercise.csv'
      const base64=readFileSync('fixtures/refactor/'+name).toString('base64')
      p=(await app.act('import',p.id,p.seq,{kind:'parts',name,base64})).p
      p=(await app.act('firmware',p.id,p.seq,{target:'BP_I2C1',keep:'pcb'})).p
      await ask(app,p,'核对 I2C1 固件引脚，按 360 块板核算 C8 缺料。')
      const {thread:t}=await app.act('threads',p.id,p.seq)
      await app.act('thread',p.id,p.seq,{op:'save',thread:t.id,version:t.version,ui:{draft:'原方案的草稿，保留装配要求。',target:'C8',tab:'pcb',right:true}})
    }finally{await app.close()}
    renameSync(root,base)
  }
  const root=temp()
  cpSync(base,root,{recursive:true})
  return root
}
export async function run(label,fn,{width=1366,height=768,touch=false,zoom=1}={}){
  const root=await starter(),folder=join('lab/runs','ui-'+version+'-'+label+'-'+Date.now())
  mkdirSync(folder,{recursive:true})
  const receipt={version,label,at:new Date().toISOString(),mode:'isolated offline teaching data',bundle:sha(readFileSync('dist/app.js')),checks:[],shots:{},network:[],errors:[],mutations:[],reads:[]}
  const app=await sandbox(root)
  let browser,page
  try{
    const options={channel:process.env.BP_BROWSER||'chrome',headless:true}
    if(zoom!==1){
      // Exercise Chromium's own zoom in a throwaway profile, never the user's settings.
      const profile=temp()
      mkdirSync(join(profile,'Default'))
      writeFileSync(join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(zoom)/Math.log(1.2)}}}))
      browser=await chromium.launchPersistentContext(profile,{...options,viewport:null,args:['--disable-background-networking','--window-size='+width+','+height]})
      receipt.browser=browser.browser()?.version()
      page=browser.pages()[0]
    }else{
      browser=await chromium.launch(options)
      receipt.browser=browser.version()
      page=await browser.newPage({viewport:{width,height},hasTouch:touch})
    }
    page.setDefaultTimeout(6500)
    page.on('pageerror',e=>receipt.errors.push(e.message))
    await page.route('**/*',r=>{
      const url=r.request().url()
      if(url.startsWith(app.origin+'/')||/^(data|blob):/.test(url))return r.continue()
      receipt.network.push(new URL(url).origin)
      return r.abort()
    })
    page.on('request',r=>{
      if(r.method()!=='POST'||!r.url().endsWith('/api'))return
      const {cmd,body}=r.postDataJSON()
      if(body?.op==='list'&&['fwBuild','population'].includes(cmd)){
        receipt.reads.push([cmd,body.op])
        return
      }
      if(['copy','fwBuild','population','annotations'].includes(cmd)||cmd==='work'&&['start','attach','probe','permissionProbe','steer','continue'].includes(body?.op))receipt.mutations.push([cmd,body?.op])
    })
    const check=(id,what,result)=>{assert.ok(result,id+' '+what);receipt.checks.push([id,what])}
    const capture=zoom!==1?await page.context().newCDPSession(page):null
    const shot=async n=>{
      const data=capture?Buffer.from((await capture.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64'):
        await page.screenshot({animations:'disabled'})
      writeFileSync(join(folder,n+'.png'),data)
      receipt.shots[n]=sha(data)
    }
    const click=(name,scope=page)=>button(scope,name).click()
    const {p}=await app.act('state')
    const group=await app.act('threads',p.id,p.seq)
    const visit=async()=>{await page.goto(app.origin);await page.getByLabel('对话草稿').waitFor()}
    await fn({app,root,p,group,receipt,page,visit,check,shot,click,folder})
    assert.deepEqual(receipt.errors,[])
    assert.deepEqual(receipt.network,[])
    assert.deepEqual(receipt.mutations,[])
    receipt.pass=true
  }catch(e){
    receipt.pass=false
    receipt.error=e.message.slice(0,480)
    if(page)await page.screenshot({path:join(folder,'error.png')}).catch(()=>{})
    throw e
  }finally{
    if(browser)await browser.close()
    await app.close()
    writeFileSync(join(folder,'result.json'),JSON.stringify(receipt,null,2)+'\n')
    console.log(receipt.pass?'PASS':'FAIL',label,receipt.checks.length,[...new Set(receipt.checks.map(x=>x[0]))].join('/'),folder)
  }
}
