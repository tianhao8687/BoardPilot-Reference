import {chromium} from 'playwright-core'
import {write,temp} from './support.mjs'
import {sandbox} from './http.mjs'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {sha} from '../server/eda.mjs'
import {zipSync} from 'fflate'
import assert from 'node:assert/strict'
export const out='evidence/redesign/'
export async function uiCheck(id,fn,{width=1440,height=900,scale=1,root=temp(),evidence=out}={}){
 const browser=await chromium.launch({channel:process.env.BP_BROWSER||'chrome',headless:true})
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:scale})
 const page=await context.newPage()
 const log={id,at:new Date().toISOString(),os:process.platform,chrome:browser.version(),bundle:sha(readFileSync('dist/app.js')),css:sha(readFileSync('dist/app.css')),checks:[],errors:[],external:[],shots:{},pass:false}
 let app=await sandbox(root)
 const frame=()=>page.frames().find(f=>f.url()===app.origin+'/viewer')
 const shot=async name=>{const bytes=await page.screenshot({path:evidence+name+'.png',animations:'disabled'});log.shots[name]=sha(bytes)}
 const restart=async()=>{await page.goto('about:blank');await app.close();app=await sandbox(root);await page.goto(app.origin)}
 const click=(name,inPage=page)=>inPage.getByRole('button',{name,exact:true}).first().click()
 const wait=s=>page.locator(s).first().waitFor()
 const spot=async ref=>page.locator('.dSpotText b').filter({hasText:ref}).first().waitFor()
 const verify=async(cmd,options={})=>{
   const {p}=await app.act('state');return app.act(cmd,p.id,p.seq,options)
 }
 const test=(name,value)=>{assert.ok(value,name);log.checks.push(name)}
 const settled=async()=>{await page.waitForFunction(()=>document.querySelector('.dDrawing .dSpotText b')&& !document.querySelector('.dDrawing .dOverlay'))}
 const unwrap=async()=>frame().evaluate(()=>{const v=window.easyedaViewer;return {version:v.version,docs:v.getContext(),notes:v.exportAnnotations().annotations}})
 page.on('pageerror',e=>log.errors.push(e.message))
 await page.route('**/*',r=>{const url=r.request().url();if(url.startsWith(app.origin+'/') ||/^(data|blob):/.test(url))return r.continue();log.external.push(new URL(url).origin);return r.abort()})
 page.setDefaultTimeout(7000)
 try{
   const ctx={page,log,frame,click,wait,shot,restart,spot,verify,test,settled,unwrap,get app(){return app},root}
   await fn(ctx)
   assert.deepEqual(log.errors,[])
   assert.deepEqual(log.external,[])
   log.pass=true
   console.log('PASS',id,log.checks.length,'checks',Object.keys(log.shots).join(', '))
 }catch(e){
   log.error=e.stack
   console.error('FAIL',id,e.message.slice(0,520),log.errors,log.checks.at(-1))
   await shot(id+'-attempt-'+Date.now()).catch(()=>{})
   process.exitCode=1
 }finally{
   await browser.close();await app.close()
   write(evidence+id+(log.pass?'':'-attempt-'+Date.now())+'.json',log)
 }
 return log
}
export async function importZip(app,bytes,name,net='sch.enet'){
 const state=await app.act('state'),p=state.p,base64=bytes.toString('base64')
 const v=await app.act('inspectArchive',p.id,p.seq,{base64}), doc=v.boards[0].doc
 return app.act('commitArchive',p.id,p.seq,{base64,doc,ticket:v.ticket,name,net,rev:'B',variant:'装配 1',mode:'sheets',confirm:true})
}
