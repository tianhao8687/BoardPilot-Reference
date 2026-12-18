import {join} from 'node:path'
import {cpSync,writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {starter} from '../ux/support.mjs'
import {api,folder,logs} from '../updates/helpers.mjs'
import {hash} from '../../server/updates/release.mjs'
import {binding,inspectLibrary} from '../../server/updates/library.mjs'
import {activeEngine} from '../../server/storage/connection.mjs'

export async function fixtureAt(name){
  const profile=join(folder,name),root=join(profile,'data-v06')
  cpSync(await starter(),root,{recursive:true})
  return {profile,root}
}
export const engineAt=profile=>{
  const saved=binding(profile)
  return activeEngine(profile,inspectLibrary(saved.path),saved)
}
export async function current(origin){
  const act=await api(origin),state=await act('launch'),{p}=state
  const call=(cmd,args)=>act(cmd,p.id,p.seq,args)
  const update=(op,options={})=>call('updates',{op,...options})
  const group=await call('threads')
  return {act,state,p,call,group,update}
}
export async function transition(origin,action,connection){
  const {update,group}=await current(origin),t=group.thread
  const plan=await update('storagePreview',{action,connection})
  const {session}=await update('storageMove',{token:plan.token,thread:t.id,version:t.version,draft:t.ui.draft,point:{top:0}})
  const end=Date.now()+65000
  do{
    await wait(120)
    const status=await fetch(origin+'/ready',{signal:AbortSignal.timeout(1000)}).then(v=>v.json()).catch(()=>null)
    if(status?.ready&&status.session===session)return {...await current(origin),plan}
  }while(Date.now()<end)
  throw Error('没有收到同一请求的就绪回执')
}
export async function localPage(origin,fn,{welcome=false,viewport={width:1366,height:800},touch=false,record=false}={}){
  const browser=await chromium.launch({channel:process.env.BP_BROWSER||'chrome',headless:true,handleSIGINT:false,
    args:['--disable-background-networking','--disable-save-password-bubble']})
  logs.browser=browser.version()
  try{
    const page=await browser.newPage({viewport,hasTouch:touch,...(record?{recordVideo:{dir:folder,size:viewport}}:{})})
    page.setDefaultTimeout(14000)
    page.on('pageerror',e=>logs.errors.push(e.message.slice(0,180)))
    await page.route('**/*',route=>{
      const url=route.request().url()
      if(url.startsWith(origin+'/')||/^(data|blob):/.test(url))return route.continue()
      logs.network.push(new URL(url).origin)
      return route.abort()
    })
    const shot=async name=>{
      const data=await page.screenshot({animations:'disabled',mask:[page.locator('input[type="password"],input[name="user"]')]})
      writeFileSync(join(folder,name+'.png'),data)
      logs.screens[name]=hash(data)
    }
    await page.goto(origin)
    if(welcome)await page.locator('textarea').first().waitFor()
    else await page.getByLabel('对话草稿').waitFor()
    try{return await fn(page,shot)}finally{if(record)await page.context().close()}
  }finally{await browser.close()}
}
