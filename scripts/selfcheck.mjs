// Offline acceptance via the same localhost HTTP entry as the browser.
// Always use new workspaces, even when BOARDPILOT_DATA points at an existing project.
import{start}from'../server/start.mjs'
import{packFirmware}from'../server/probe.mjs'
import{sha}from'../server/eda.mjs'
import{readFileSync,writeFileSync,mkdirSync,mkdtempSync}from'node:fs'
import{join,resolve,basename}from'node:path'
import{once}from'node:events'
import{randomUUID}from'node:crypto'
import{unzipSync}from'fflate'
import assert from'node:assert/strict'
const encode=doc=>JSON.stringify(doc,null,2)+'\n'
const buffer=x=>Buffer.from(x,'base64')
const writable=(path,data)=>writeFileSync(path,data,{flag:'wx'})
export async function scenarios(info){
 assert.equal(process.env.BOARDPILOT_OFFLINE,'1')
 assert.equal(process.env.BOARDPILOT_EDA,'off')
 const home=resolve('验收结果')
 mkdirSync(home,{recursive:true})
 const folder=mkdtempSync(join(home,'D12-'))
 const results={version:info.version,manifest:info.sha256,files:info.files,at:new Date().toISOString(),runtime:[process.platform,process.arch,process.version],operator:'离线自检',source:'本机原始样例及归档的专业版历史导出',physical:false,liveAgent:false,liveEditor:false,records:[],pass:false}
 const record=(file,data)=>writable(join(folder,file),encode(data))
 async function step(name,fn){
    const dir=join(folder,name)
    const result={name,checks:[],files:{},pass:false}
    results.records.push(result)
    const ok=(s,v)=>{assert.ok(v,name+' · '+s);result.checks.push(s)}
    const save=(n,data)=>{writable(join(folder,n),data);result.files[n]=sha(data)}
    const server=start(dir,0)
    try{
       await once(server,'listening')
       const origin='http://127.0.0.1:'+server.address().port
       const html=await(await fetch(origin)).text()
       const key=html.match(/name="?session"? content="([a-f0-9]+)"/)?.[1]
       ok('独立工作区和页面密钥',!!key&&html.includes('BoardPilot'))
       const api=async(cmd,current,data={},negative=false)=>{
          const response=await fetch(origin+'/api',{method:'POST',headers:{'Content-Type':'application/json','X-Pilot':key,Origin:origin},body:JSON.stringify({cmd,id:current?.id,seq:current?.seq,body:data})})
          const o=await response.json()
          if(response.status!==(negative?400:200))throw Error(name+' · '+cmd+' · '+(o.error||'未按预期拒绝请求'))
          return o
       }
       const first=await api('state')
       ok('未发现专业版时仍可读项目',!first.available.eda&&first.projects.length===1)
       const clean=async()=> (await api('create',first.p,{kit:'QWIIC',name,rev:'A',variant:'评审件'}))
       await fn({ok,save,api,first,clean,result,origin})
       result.pass=true
       console.log('通过',name,result.checks.length+' 项')
    }catch(e){
       result.error=e.message.slice(0,290)
       console.error('未通过',name,result.error)
    }finally{
       const closed=once(server,'close')
       server.close()
       server.closeAllConnections()
       await closed
    }
 }
 try{
 await step('01-查库存',async({api,ok,save,first,result,origin})=>{
   const csv=readFileSync('fixtures/refactor/T1.csv')
   result.type='固定教学数据，不能当作供应商报价'
   result.sourceHash=sha(csv)
   const imported=await api('import',first.p,{kind:'parts',name:'T1.csv',base64:csv.toString('base64')})
   const p=imported.p
   const ask=async text=>{
      const {thread:t}=await api('threads',p)
      const r=await api('thread',p,{op:'save',thread:t.id,version:t.version,ui:{draft:text,target:'C8'}})
      await api('thread',p,{op:'check',thread:t.id,version:r.version})
      const {purchase:v}=(await api('threads',p)).turns.at(-1).reply
      return {text,rows:v.rows.map(a=>[a.ref,a.lot,a.rows[0].demand,a.rows[0].stock,a.rows[0].gap]),error:v.error}
   }
   const a=await ask('360 套，查 R1 和 C8 库存')
   ok('360 套分别缺 R1 0 颗和 C8 160 颗',JSON.stringify(a.rows)===JSON.stringify([['R1',360,360,400,0],['C8',360,360,200,160]]))
   const b=await ask('查 C8 库存，分别算 100 套和 500 套')
   ok('独立估算，后一批不扣前一批',JSON.stringify(b.rows)===JSON.stringify([['C8',100,100,200,0],['C8',500,500,200,300]]))
   const c=await ask('查 R99 库存，按 360 套')
   ok('R99 缺资料，不能用 C8 代替',!c.rows.length&&c.error?.includes('R99'))
   save('教学缺料明细.csv',Buffer.from('\uFEFF位号,板数,用量,库存,缺口\r\n'+[...a.rows,...b.rows].map(r=>r.join(',')).join('\r\n')+'\r\n'))
   save('独立估算.json',Buffer.from(encode({source:result.type,questions:[a,b,c]})))
   const viewer=await fetch(origin+'/viewer')
   ok('能读取离线查看器',viewer.ok&&(await viewer.arrayBuffer()).byteLength>100000)
   const {thread}=await api('threads',p)
   const proof=await api('work',p,{v:1,op:'probe',thread:thread.id,requestId:randomUUID()})
   result.hosts=proof.providers.map(t=>[t.provider,t.status])
   ok('离线状态不显示外部代理可用',result.hosts.some(([k,v])=>k==='codex'&&v==='offline')&&!result.hosts.some(([,v])=>v==='ready'))
   const pack=packFirmware()
   ok('K3 参考固件包可以按记录取回',!!pack)
 })
 await step('02-图纸和固件',async({api,ok,save,clean,result})=>{
    const o=await clean()
    ok('同一块板的三页原理图、140 个原理图端点和 104 个 PCB 端点',o.p.index.pages.length===3&&o.p.sch.length===140&&o.p.pcb.length===104&&o.p.observation.recorded)
    const {p,analysis}=await api('firmware',o.p,{target:'BP_I2C1',keep:'pcb'})
    const pins=analysis.trace.filter(t=>t.mismatch).map(t=>[t.name,t.pin,t.value,t.line])
    ok('固件有意反接的两行可定位',JSON.stringify(pins)===JSON.stringify([['SCL1','PB6','PB7',4],['SDA1','PB7','PB6',5]]))
    const send=(op,d={},negative=false)=>api('copy',p,{v:1,op,requestId:randomUUID(),...d},negative)
    const bad=await send('probe')
    ok('未连接不授予准备或写入权限',bad.status==='missing'&&bad.canWrite===false&&bad.canPrepareCopy===false)
    const routing=JSON.parse(readFileSync('fixtures/refactor/routing/qwiic-enclosure.json'))
    const rejected=await send('routeSketch',{routing:{...routing,geometry:'a'.repeat(64)}},true)
    ok('拒绝套用不同版本的结构约束',rejected.error.includes('WRONG_BOARD'))
    const answer=await send('routeSketch',{routing})
    const plan=answer.plan.route,gaps=plan.groups.map(t=>[t.net,t.after.zones[0].gapMM])
    ok('两组网络的净距和固定图元数可重复核对',answer.previewOnly&&plan.actions.length===6&&plan.unchanged===293&&plan.vias===101&&Math.abs(gaps[0][1]-.1631633)<.00001&&Math.abs(gaps[1][1]-.1432605)<.00001)
    ok('预览没有改板或签发生产许可',!(await send('history')).jobs.length&&plan.shell.physicalFit==='unchecked')
    result.board=p.board
    result.snapshot=p.observation.receipt
    save('图纸检查.json',Buffer.from(encode({board:p.board,doc:p.g.doc,snapshot:p.observation.receipt,firmware:p.files.fw.hash,target:p.fw.target,errors:pins,columns:['网络','硬件引脚','示例固件引脚','行号'],gaps,unit:'mm',previewOnly:true,physical:false,rejected:rejected.error})))
 })
 await step('03-核对装配',async({api,ok,save,clean,result})=>{
    const {p}=await clean()
    const op=(op,d={},negative=false)=>api('population',p,{v:1,op,requestId:randomUUID(),...d},negative)
    const {capture:c}=await op('capture',{mode:'archive',confirm:true})
    ok('来源明确为历史导出，30 个位号和 104 个 PCB 端点',c.mode==='archive'&&c.count===30&&c.connected===104)
    const opts={receipt:c.id,name:'去掉指示灯',note:'离线装配评审，禁止直接投产',dnp:['LED1','R7']}
    const {plan}=await op('preview',opts)
    ok('去灯版 28 件实装，3 个非纯贴片件单列，已排除全装钢网',plan.fitted===28&&plan.smt===25&&plan.manual.length===3&&plan.removedStencil.length===1)
    const proposal={...opts,digest:plan.digest}
    const reject=await op('export',proposal,true)
    ok('未确认不能导出',reject.error.includes('SCOPE_DENIED'))
    const {job}=await op('export',{...proposal,confirm:true})
    const {base64}=await op('download',{job:job.id})
    const bytes=buffer(base64)
    const files=unzipSync(bytes)
    const m=JSON.parse(Buffer.from(files['manifest.json']))
    ok('每份交付文件和整包摘要均匹配',Object.entries(m.files).every(([name,f])=>sha(files[name])===f.sha256)&&sha(bytes)===job.sha256)
    const verified=await op('verify',{job:job.id,base64})
    ok('整包回读通过，未下单、未投产',verified.status==='matched'&&m.dnp.join()==='LED1,R7'&&!m.production&&!m.orderPlaced)
    result.dataSource=c.mode
    save('去灯版装配评审.zip',bytes)
 })
 results.pass=results.records.length===3&&results.records.every(t=>t.pass)
 }finally{
   record('自检结果.json',results)
   console.log('复核记录位于 验收结果/'+basename(folder)+'/自检结果.json')
 }
 if(!results.pass)throw Error('有场景未通过。请查看自检结果中的原因，保留本次记录。')
 console.log('BP-RESULT',JSON.stringify({id:'D12',version:info.version,files:info.files,manifest:info.sha256,checks:results.records.map(t=>t.checks.length),platform:process.platform,node:process.version,pass:true,liveEditor:false,liveAgent:false,physical:false,report:sha(encode(results))}))
}
