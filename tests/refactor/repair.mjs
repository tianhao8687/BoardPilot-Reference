import {readFileSync,readdirSync}from 'node:fs'
import {join}from'node:path'
import {randomUUID}from'node:crypto'
import {DatabaseSync}from'node:sqlite'
import {sandbox}from'../http.mjs'
import {runLog}from'./log.mjs'
import {desk}from'./helpers.mjs'
import {requestedBus}from'../../core/signal-scope.mjs'
import {sha}from'../../server/eda.mjs'
import {inputKey}from'../../server/agents/facts.mjs'
const suite=runLog('M26','repair','node tests/refactor/repair.mjs')
process.env.BOARDPILOT_OFFLINE='1'
process.env.BOARDPILOT_CODEX='off'
process.env.BOARDPILOT_EDA='off'
const text='请把 J2 左移 0.080 mm，丝印 BUS2 右移 0.120 mm，安装孔别动。请 Codex 核对 I2C1 固件引脚。本地算 360 块板的 C8 缺料。只给我看方案。不要改固件。'
const parts={name:'Qwiic-C8-exercise.csv',base64:readFileSync('fixtures/refactor/Qwiic-C8-exercise.csv').toString('base64')}
const other={name:'其他.csv',base64:Buffer.from(Buffer.from(parts.base64,'base64').toString().replace('C8,','C7,')).toString('base64')}
const fw={name:'board.h',base64:readFileSync('fixtures/refactor/qwiic/board.h').toString('base64')}
const role=(req,k)=>req.items.find(t=>t.role===k)
const state=async(app,id)=>(await app.act('state',id)).p
const create=async app=>{
 const p=await state(app)
 return (await app.act('create',p.id,p.seq,{kit:'QWIIC',name:'同名 Qwiic',rev:'A3',variant:'标准版'})).p
}
const names=app=>readdirSync(join(app.root,'objects')).sort().join('|')
const inputs=async (d,r,materials)=>({previous:r.id,base:(await d.list()).base,materials})
const preview=(d,payload)=>d.work('reviewInputs',payload,true)
const commit=(d,payload,ticket,requestId=randomUUID())=>d.work('commitInputs',{...payload,ticket,requestId,confirm:true},true)
const refused=(r,reason)=>r.httpStatus===400&&reason.test(r.error)
const app=await sandbox()
const db=new DatabaseSync(join(app.root,'boardpilot.sqlite'))
const count=sql=>db.prepare(sql).get().n
try{
 await suite.test('Q10-bus',async(expect,out)=>{
   const p=await create(app),d=await desk(app,p)
   const opts=await d.work('inputs')
   expect('两个编译分支来自 board.h 和原生网表',opts.controllers.join()==='I2C1,I2C2'&&opts.branches[0].nets.join()==='SCL1,SDA1'&&opts.branches[1].nets.join()==='SCL2,SDA2')
   for(const alias of ['I2C1','I²C1','i2c 1','Ｉ２Ｃ１','I2C_1','I2C-1']){
     expect('识别 '+alias,requestedBus('核对 '+alias+' 固件引脚').controllers.join()==='I2C1')
   }
   const start=await d.plan(text)
   expect('缺目标不生成可发给宿主的配置',role(start,'signal').state==='blocked'&&!role(start,'signal').context)
   const p2=(await app.act('firmware',p.id,p.seq,{keep:'pcb',target:'BP_I2C2'})).p
   const d2=await desk(app,p2,d.thread)
   const updated=await d2.work('revise',{previous:start.id,base:(await d2.list()).base,change:'refresh',confirm:true})
   const r=(await d2.list()).list.find(v=>v.id===updated.request)
   const blocked=role(r,'signal')
   expect('原要求 I2C1 后选 BP_I2C2，不能出现错误外发片段',blocked.state==='blocked'&&!blocked.context&&!blocked.digest&&/I2C1.+I2C2/.test(blocked.reason))
   expect('禁止直接按轮次发送',refused(await d2.work('start',{item:blocked.id,epoch:0,consent:true},true),/MISSING_INPUT/))
   const controls=[
    ['核对 I2C1 与 I2C2 固件引脚',{}],
    ['核对 I²C1 固件引脚',{controller:'I2C2'}],
    ['核对 I2C2 固件引脚',{controller:'I2C1'}],
    ['核对 SCL1 与 SDA1 固件引脚',{controller:'I2C2'}],
    ['核对 I2C2 固件引脚',{nets:['SCL2','SDA1']}],
   ]
   for(const [msg,scope]of controls){
     const bad=await d2.plan('Codex '+msg,scope)
     expect(msg+' · 冲突不得送出',role(bad,'signal').state==='blocked'&&!role(bad,'signal').context)
   }
   const valid=await d2.plan('请 Codex 核对 I2C2 固件引脚',{controller:'I2C2'})
   const selected=role(valid,'signal')
   expect('明确选对 I2C2 只列 2 号总线和第 7、8 行',selected.context.networks.map(n=>n.net).sort().join()==='SCL2,SDA2'&&selected.context.lines.map(n=>n.line).join()==='7,8')
   // Exercise the old authorization path in an isolated database only. No host connection.
   const prior=JSON.parse(db.prepare('SELECT body FROM bp_requests WHERE id=?').get(valid.id).body)
   prior.plan.source='请 Codex 核对 I2C1 固件引脚'
   db.prepare('UPDATE bp_requests SET body=? WHERE id=?').run(JSON.stringify(prior),prior.id)
   const legacy=(await d2.list()).list.find(v=>v.id===valid.id)
   expect('隔离注入旧版不匹配原话，原可执行项立即过期',role(legacy,'signal').state==='stale')
   expect('原版本摘要不能穿过新校验',refused(await d2.work('start',{item:selected.id,epoch:0,consent:true,digest:selected.digest},true),/STALE_BASE/))
   expect('正确与错误范围的任务指纹不同',selected.input!==inputKey(p2,'signal',prior.scope,prior.plan))
   out.source=sha(text);out.target=p2.fw.target;out.explicit=selected.context.networks.map(n=>n.net);out.denied=blocked.reason
   out.external=count("SELECT COUNT(*) n FROM bp_attempts WHERE provider='codex'")
   expect('宿主派单为零',out.external===0)
 })
 await suite.test('R06-inputs',async(expect,out)=>{
   const p=await create(app),d=await desk(app,p),r=await d.plan(text)
   const files=names(app)
   const request=await inputs(d,r,{parts,target:'BP_I2C1'})
   const rev=await preview(d,request)
   const summary=rev.review,one=summary.quote[0].rows[0]
   expect('预览逐行回到真实公开板和隔离报价',one.demand===360&&one.stock===200&&one.gap===160&&one.line===2&&one.source.includes('离线练习'))
   expect('原生端点对应两条线上第 4、5 行',summary.selection.nets.join()==='SCL1,SDA1'&&summary.selection.lines.join()==='4,5')
   expect('同一版预览一致，无写入',rev.ticket===(await preview(d,request)).ticket&&names(app)===files&&(await state(app,p.id)).seq===p.seq)
   for(const [bad,why]of [
     [{target:'BP_I2C2'},/I2C1.+I2C2/],[{target:'BP_I2C3'},/分支/],
     [{target:'BP_I2C1',nets:['SCL2','SDA2']},/网络/],[{target:'BP_I2C1',controller:'I2C2'},/I2C1/],
     [{parts:other},/C8/],[{parts:{...parts,extra:true}},/SCOPE_DENIED/],
     [{parts:{...parts,name:'../C8.csv'}},/文件名/],[{fw:{...fw,name:'setup.cmd'}},/纯文本/],
     [{parts,command:'unsupported'},/SCOPE_DENIED/],[{fw},/DUPLICATE_INPUT/],
   ]){
     const failed=await preview(d,{...request,materials:bad})
     expect('拒绝无效资料 · '+Object.keys(bad).join('/')+' · '+String(why),refused(failed,why))
   }
   const replaced={...parts,base64:Buffer.from(Buffer.from(parts.base64,'base64').toString().replace(',200,',',201,')).toString('base64')}
   expect('改价表库存后不能消费已有预览',refused(await commit(d,{...request,materials:{...request.materials,parts:replaced}},rev.ticket),/STALE_BASE/))
   expect('未确认拒绝保存',refused(await d.work('commitInputs',{...request,ticket:rev.ticket,confirm:false},true),/SCOPE_DENIED/))
   expect('多个错误后仍无工程写入或上传文件残留',names(app)===files&&(await state(app,p.id)).seq===p.seq)
   const second=await create(app),foreign=await desk(app,second)
   expect('同名同版不同工程也不得接续',refused(await commit(foreign,request,rev.ticket),/SCOPE_DENIED/))
   const id=randomUUID()
   const [a,b]=await Promise.all([commit(d,request,rev.ticket,id),commit(d,request,rev.ticket,id)])
   expect('同一票据重复点击只产生一次新请求',a.httpStatus===200&&b.httpStatus===200&&a.request===b.request&&(!!a.replay!==!!b.replay))
   expect('旧窗口重新提交被拒',refused(await commit(d,request,rev.ticket),/STALE_BASE/))
   expect('复用请求编号更改参数被拒',refused(await commit(d,request,'different',id),/STALE_ATTEMPT/))
   const now=await state(app,p.id),dc=await desk(app,now,d.thread)
   const rows=(await dc.list()).list,newest=rows.find(t=>t.id===a.request),old=rows.find(t=>t.id===r.id)
   expect('原委托原文、执行者、约束和已选板原样，旧窗口指向新版',now.seq===p.seq+1&&rows.length===2&&old.successor===a.request&&newest.plan.source===text&&newest.plan.preview&&JSON.stringify(newest.plan.constraints)===JSON.stringify(old.plan.constraints)&&newest.items.map(t=>t.provider).join()===r.items.map(t=>t.provider).join())
   expect('仅补充报价和选择目标，原始 PCB、网表、源码指纹不变',now.fw.target==='BP_I2C1'&&Object.keys(p.files).every(k=>now.files[k].hash===p.files[k].hash))
   expect('保存资料没有继承执行或授权',newest.items.every(t=>!t.epoch&&!t.attempts.length)&&!count('SELECT COUNT(*) n FROM bp_grants'))
   const buyer=role(newest,'procurement')
   await dc.work('start',{item:buyer.id,epoch:0})
   const {item}=await dc.end(buyer.id)
   expect('原始明细与独立采购复算一致',item.state==='verified'&&item.result.rows[0].rows[0].gap===160)
   expect('原委托不能重开派单',refused(await dc.work('start',{item:role(old,'signal').id,epoch:0},true),/STALE_ATTEMPT/))
   out.summary=summary;out.link={old:old.id,new:newest.id};out.attempts=count('SELECT COUNT(*) n FROM bp_attempts')
 })
 await suite.test('Q07-independent',async(expect,out)=>{
   const p=await create(app),d=await desk(app,p),r=await d.plan(text)
   const first=await inputs(d,r,{parts})
   const v=await preview(d,first)
   const a=await commit(d,first,v.ticket)
   const p1=await state(app,p.id),d1=await desk(app,p1,d.thread),r1=(await d1.list()).list.find(x=>x.id===a.request)
   const buyer=role(r1,'procurement')
   expect('可以仅补报价，固件保持待处理',buyer.state==='planned'&&role(r1,'signal').state==='blocked'&&!p1.fw.target)
   await d1.work('start',{item:buyer.id})
   const {job}=await d1.end(buyer.id)
   const target=await inputs(d1,r1,{target:'BP_I2C1'})
   const selected=await preview(d1,target)
   const b=await commit(d1,target,selected.ticket)
   const p2=await state(app,p.id),d2=await desk(app,p2,d.thread),r2=(await d2.list()).list.find(x=>x.id===b.request)
   const after=role(r2,'procurement'),signal=role(r2,'signal')
   expect('只补构建目标，复核并沿用已完成采购',after.inherited?.attempt===job.id&&after.result.rows[0].rows[0].gap===160&&!after.attempts.length)
   expect('引脚外发前只能查看允许的两行及同一总线',signal.context.lines.map(x=>x.line).join()==='4,5'&&signal.context.networks.map(x=>x.net).join()==='SCL1,SDA1')
   const newQty=await d2.work('revise',{change:'batch',lot:480,previous:r2.id,base:(await d2.list()).base,confirm:true})
   const q=(await d2.list()).list.find(t=>t.id===newQty.request)
   expect('改成 480 块不沿用原采购，新预览缺 280，保留几何与固件原文',!role(q,'procurement').inherited&&q.plan.supply.rows[0].rows[0].gap===280&&q.plan.source===text.replace('360','480'))
   expect('填写报价或目标没有增加任何宿主调用',count("SELECT COUNT(*) n FROM bp_attempts WHERE provider!='local'")===0)
   out.carried=r2.revision.carried;out.newGap=q.plan.supply.rows[0].rows[0].gap;out.files=[p2.files.geometry.hash,p2.files.parts.hash,p2.files.fw.hash]
 })
}finally{suite.done();db.close();await app.close()}
