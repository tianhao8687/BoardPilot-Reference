import {start,launchLocal} from '../../server/start.mjs'
import {fingerprint} from '../../server/instance.mjs'
import {runLog} from './log.mjs'
import {once}from 'node:events'
import {temp}from '../support.mjs'
import {uiCheck}from '../studio-support.mjs'
import {createServer} from 'node:http'
import {cpSync,mkdirSync,appendFileSync,existsSync,readdirSync,readFileSync} from 'node:fs'
import {join}from 'node:path'
import {execFile}from 'node:child_process'
import {promisify}from 'node:util'
const suite=runLog('M25','workspace-launch','node tests/refactor/launch.mjs')
const close=server=>new Promise(done=>{server.close(done);server.closeAllConnections()})
const run=async(port,root,env={},opts=[])=>{
 try{
  const {stdout}=await promisify(execFile)(process.execPath,['--no-warnings','scripts/launch.mjs','--no-browser',...opts],{
   env:{...process.env,BOARDPILOT_DATA:root,BOARDPILOT_PORT:String(port),...env},windowsHide:true,timeout:6500})
  return {rc:0,output:stdout}
 }catch(e){return {rc:e.code,output:e.stderr}}
}
if(!process.argv.includes('--ui-only'))await suite.test('A04-launch',async(expect,out)=>{
 const root=temp(),other=temp(),empty=join(other,'never-created')
 const service=start(root,0)
 await once(service,'listening')
 const {port}=service.address()
 try{
  const ok=await run(port,root)
  expect('同一资料库和模式复用已运行的工作台',!ok.rc&&ok.output.includes('已核实同一资料库')&&ok.output.includes('gpt-6.3-astra · medium'))
  const otherTry=await run(port,other),missing=await run(port,empty)
  expect('另一目录拒绝复用，未初始化其资料库',otherTry.rc===1&&otherTry.output.includes('另一份')&&readdirSync(other).length===0)
  expect('目标还不存在时不创建目录',missing.rc===1&&!existsSync(empty))
  const normal=await run(port,root,{BOARDPILOT_CODEX_TEST:''})
  const offline=await run(port,root,{BOARDPILOT_OFFLINE:'1'})
  expect('普通与离线模式均不能误入接入测试服务',[normal,offline].every(v=>v.rc===1&&v.output.includes('连接模式')))
  const explicit=await run(port,root,{BOARDPILOT_CODEX_TEST:''},['--test-codex'])
  expect('显式接入测试可复用固定型号的测试服务',!explicit.rc&&explicit.output.includes('6.3-astra · medium'))
  const req=(challenge,origin)=>fetch('http://127.0.0.1:'+port+'/',{method:'HEAD',headers:{'x-boardpilot-probe':challenge,...(origin?{origin}:{})}})
  const bad=await req('a'),cross=await req('b'.repeat(48),'https://example.invalid')
  expect('错误挑战和跨站探测被拒，均无回执',bad.status===400&&cross.status===403&&[bad,cross].every(x=>!x.headers.has('x-boardpilot-match')))
  const v1=await req('c'.repeat(48)),v2=await req('d'.repeat(48))
  const v=v1.headers.get('x-boardpilot-match')
  expect('每次返回不同摘要，不传路径和模式原文',/^[a-f0-9]{64}(?:\.[a-f0-9]{64}){2}$/.test(v)&&v!==v2.headers.get('x-boardpilot-match')&&(await v1.text())==='')
  expect('拒绝后原服务仍正常',(await fetch('http://127.0.0.1:'+port+'/')).status===200)
  out.results=[ok,otherTry,missing,normal,offline,explicit].map(x=>[x.rc,x.output.trim().replace(/127\.0\.0\.1:\d+/g,'本机')])
 }finally{await close(service)}
 const foreignRequests=[]
 const server=createServer((req,res)=>{foreignRequests.push(req.method+' '+req.url);res.end('<title>BoardPilot · 硬件工作台</title>')})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const recoveredPort=server.address().port
 try{
   const x=await run(recoveredPort,empty)
   expect('标题相同的旧服务不能被误认，没有创建用户库',x.rc===1&&x.output.includes('旧版本')&&!existsSync(empty))
   expect('只探测响应头，不向占用端口的服务发业务请求',JSON.stringify(foreignRequests)==='["HEAD /"]')
 }finally{await close(server)}
 const restarted=await launchLocal(root,recoveredPort)
 try{
   expect('端口释放后能正常打开同一资料库',restarted.listening&&(await fetch('http://127.0.0.1:'+recoveredPort+'/')).status===200)
   const duplicate=await launchLocal(root,recoveredPort)
   expect('二次调用没有再建写入者',duplicate===null)
 }finally{await close(restarted)}
 const tmp=temp(),cwd=process.cwd()
 for(const f of ['package.json','server','core','dist'])cpSync(f,join(tmp,f),{recursive:true})
 try{
   process.chdir(tmp)
   const n='e'.repeat(48)
   const prior=fingerprint(root)(n)
   appendFileSync('dist/app.js','\n')
   const ui=fingerprint(root)(n)
   appendFileSync('server/start.mjs','\n')
   const api=fingerprint(root)(n)
   expect('更换界面或服务端代码导致版本不匹配',prior[0]===ui[0]&&prior[1]!==ui[1]&&ui[1]!==api[1])
 }finally{process.chdir(cwd)}
 expect('开发快捷方式显式选择接入测试模式',readFileSync('接入测试.cmd','ascii').includes('launch.mjs --test-codex'))
 out.foreignRequests=foreignRequests
 out.submissions=0
})

await suite.test('C01-launch',async(expect,out)=>{
 const ui=await uiCheck('接入测试设置',async({page,click,test,shot,app})=>{
  await page.goto(app.origin)
  await click('连接与资料')
  await page.getByText(/Codex 接入测试指定/).waitFor()
  test('运行选项可见且中档不降级',await page.getByText('Codex 接入测试指定 6.3a · 中档。宿主未确认时停止。').isVisible())
  test('未检测时不会显示已登录',!(await page.getByRole('button',{name:'锁定本机 Codex 记录'}).isVisible()))
  test('页面无横向溢出',await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
  await shot('接入测试选项')
 },{evidence:suite.folder+'/'})
 out.ui=ui
 expect('不接触账号即可查看测试限制',ui.pass)
})
suite.done()
