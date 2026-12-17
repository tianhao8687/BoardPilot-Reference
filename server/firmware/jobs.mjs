import{readFileSync}from'node:fs'
import{zipSync}from'fflate'
import{sha}from'../eda.mjs'
import{now,id}from'../store.mjs'
import{check}from'../../core/sources.mjs'
import{jsonHash,snapshot}from'../agents/facts.mjs'
import{unique,body}from'../agents/ledger.mjs'
import{checkedFields}from'../native/proposal.mjs'
import{candidates,prepare,hardware,currentHardware}from'./target.mjs'
import{compile,installed,digests}from'./compiler.mjs'
const save=(db,j)=>db.sql('INSERT INTO bp_fw_runs VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body',j.id,j.project,j.created,j.state,JSON.stringify(j))
const get=(db,project,job)=>body(check(db.one('SELECT body FROM bp_fw_runs WHERE project=? AND id=?',project,job),'SCOPE_DENIED · 任务不属于当前工程'))
const signature=j=>jsonHash([j.id,j.project,j.created,j.plan])
const summary=j=>({id:j.id,created:j.created,finished:j.finished,mode:j.plan.input.mode,target:j.plan.input.key,state:j.state,reason:j.reason,board:j.plan.hardware?.job,hash:j.artifact?.hash,linked:!!j.artifact,bytes:j.artifact?.bytes,production:false})
const fields=(d,allowed=[])=>checkedFields(d,['op','v','requestId',...allowed])
const buffer=v=>Buffer.from(JSON.stringify(v,null,2)+'\n')
function archive(j,m,board,build){
 const files={}
 for(const [name,b]of Object.entries(build.artifacts))files['firmware/'+name]=b
 const {input}=m
 files['before/board.h']=Buffer.from(m.source)
 if(input.patch)files['board.patch']=Buffer.from(input.patch)
 files['evidence/pins.json']=buffer(input.proof)
 if(board){
    for(const [n,b]of board.tree.data)files['hardware/'+n]=b
    files['evidence/reopen.json']=buffer(board.receipt)
    // Copy the upstream license when the local engineering example is used.
    const origin=JSON.parse(readFileSync('fixtures/refactor/qwiic/origin.json'))
    if(input.board===origin.board&&input.doc===origin.doc){
       files['origin/easyboard-LICENSE.txt']=readFileSync('fixtures/refactor/easyboard-LICENSE.txt')
       files['origin/engineering-source.json']=buffer({...origin,approvedChanges:board.result.ops,reviewOnly:true})
    }
 }
 const review={schema:'boardpilot.arm-review.1',stage:board?'joint-review':'firmware-review',job:j.id,approved:j.grant.id,used:j.grant.used,digest:j.digest,
   project:j.project,revision:input.revision,variant:input.variant,board:input.board,doc:input.doc,seq:input.seq,baseline:input.base,
   input:{sha256:input.firmware,source:input.archive,pcb:input.pcb,sch:input.sch,changed:input.authorized,after:input.result},
   hardware:board?.result||null,firmware:{profile:j.plan.profile,version:build.version,pins:build.active,target:input.key,compiled:true,flashed:false,communication:null},
   production:false,limitations:['仅供本机评审。禁止投产、自动烧录和下单。','诊断程序只采样输入电平。未验证物理器件、通信、供电和传感器。','原工程保持不变。恢复时请使用 before/board.h 并重新构建。']}
 files['请先阅读.txt']=Buffer.from(['BoardPilot · '+(board?'联合评审':'固件评审'),...review.limitations,
    'firmware 中包含诊断程序源码、编译日志、ELF 与 BIN。before 保留原配置。','请在 manifest.json 中核对板卡、版本、SHA-256、批准范围、规则检查和未验证项。',
    '日志中的命令仅记录本次受控构建步骤。请在隔离目录自行复核，不要运行来源不明的工程脚本。'].join('\r\n'))
 files['manifest.json']=buffer({...review,files:digests(files)})
 const zip=Buffer.from(zipSync(files,{level:4,mtime:new Date(2000,0,1)}))
 return {zip,review,manifest:sha(files['manifest.json'])}
}
function ready(db,p,desktop){
 check(!desktop?.summary(p.id)&&!db.option('desktop-drift:'+p.id,null),'SESSION_BUSY · 人工接管或正在编辑，先保存关闭再核对工作版本')
 check(!db.one("SELECT id FROM bp_native_plans WHERE project=? AND state IN ('staging','applying','saving','reopening','verifying','uncertain')",p.id),'LEASE_BUSY · 请先完成硬件副本写入或对账')
}
function material(db,p,j,desktop,files=false){
 ready(db,p,desktop)
 check(p.seq===j.plan.input.seq&&signature(j)===j.digest&&snapshot(p).id===j.plan.input.base,'STALE_BASE · 工程或提案发生变化，原批准不能沿用')
 const m=prepare(db,p,j.plan.input.mode)
 const board=hardware(db,p,j.plan.hardware?.job,files)
 check(jsonHash(j.plan.input)===jsonHash(m.input)&&jsonHash(j.plan.hardware)===jsonHash(board?.result||null),'STALE_BASE · 版本、引脚、配置或硬件副本发生变化')
 if(board&&files)for(const t of m.input.proof.pins){
    const ends=board.nets.filter(r=>r.name===t.net).map(r=>r.ref+'.'+r.pin).sort()
    check(jsonHash(ends)===jsonHash(t.ends),'VERIFY_FAILED · 硬件副本端点与编译目标不符')
 }
 return {m,board}
}
// Read the original, approved standalone build. A moved native copy needs a new
// manufacturing capture of that copy and must never borrow the original stack.
export function pilotBuild(db,p,job,desktop){
 check(typeof job==='string'&&job.length>0,'MISSING_TARGET · 请先批准并完成独立固件构建')
 const j=get(db,p.id,job)
 check(j.state==='review'&&j.artifact&&j.grant?.used&&!j.grant.withdrawn&&j.grant.digest===j.digest,
     'SCOPE_DENIED · 该构建未成功或批准无效')
 check(!j.plan.hardware,'STALE_BASE · 该固件关联另一硬件副本，需使用同版独立构建')
 const {m}=material(db,p,j,desktop,true)
 const blob=db.get(j.artifact.hash)
 check(sha(blob)===j.artifact.hash&&blob.length===j.artifact.bytes,'VERIFY_FAILED · 固件包已改变')
 return {j,input:m.input,blob}
}
export function pilotBuilds(db,p){
 return db.all("SELECT body FROM bp_fw_runs WHERE project=? AND state='review' ORDER BY rowid DESC LIMIT 80",p.id)
  .map(body).filter(j=>!j.plan.hardware&&j.plan.input.seq===p.seq&&j.plan.input.archive===p.observation?.source)
  .map(summary)
}
export class BuildJobs{
 constructor(db,desktop){
   this.db=db;this.desktop=desktop;this.runs=new Map()
   db.db.exec('CREATE TABLE IF NOT EXISTS bp_fw_runs(id TEXT PRIMARY KEY,project TEXT,created TEXT,state TEXT,body TEXT);')
   for(const row of db.all("SELECT body FROM bp_fw_runs WHERE state IN ('approved','building')")){
     const j=body(row)
     j.state=j.state==='building'?'interrupted':'revoked'
     j.reason='工作台已重启，原批准失效，未自动重发。请核对后另开一次。'
     j.grant.withdrawn=now();j.finished=now()
     save(db,j);db.audit(j.project,'firmware.interrupted',j.reason,j.digest)
   }
 }
 handle(key,seq,d){
    check(d.v===1&&typeof d.op==='string','不支持的构建协议')
    const db=this.db,p=db.read(key)
    if(d.op==='list'){
       fields(d)
       const jobs=db.all('SELECT body FROM bp_fw_runs WHERE project=? ORDER BY rowid DESC LIMIT 60',key).map(r=>summary(body(r)))
       let options=[],blocked='',profile,config
       try{options=candidates(p);config=prepare(db,p,'repair').input}catch(e){blocked=e.message}
       try{profile=installed().profile}catch(e){blocked=blocked||e.message}
       return {jobs,options,blocked,profile,config,hardware:currentHardware(db,p)}
    }
    if(d.op==='detail'||d.op==='export'){
       fields(d,['job'])
       const job=get(db,key,d.job)
       if(d.op==='detail')return {job}
       check(job.state==='review'&&job.artifact&&p.seq===seq,'SCOPE_DENIED · 本次没有可导出的评审包')
       material(db,p,job,this.desktop,true)
       const data=db.get(job.artifact.hash)
       return {name:'BoardPilot-'+(job.plan.hardware?'联合':'固件')+'评审-'+job.id.slice(0,8)+'.zip',base64:data.toString('base64'),sha256:job.artifact.hash}
    }
    if(d.op==='preview'){
       fields(d,['mode','hardware'])
       return unique(db,key,seq,d,cur=>{
          ready(db,cur,this.desktop)
          check(!d.hardware||typeof d.hardware==='string','SCOPE_DENIED · 需选择一个工程副本')
          const {input}=prepare(db,cur,d.mode)
          const board=hardware(db,cur,d.hardware,true)
          const j={id:id(),project:key,created:now(),state:'proposed',plan:{input,hardware:board?.result||null,profile:installed().profile,exec:'仅内置被动采样程序，不运行上传的工程脚本。',output:'本机新目录，禁止烧录和投产'}}
          j.digest=signature(j)
          save(db,j);db.audit(key,'firmware.preview','预览 '+input.key+'，预计修改 '+input.changes.length+' 行',j.digest)
          return {job:j.id,digest:j.digest}
       })
    }
    fields(d,['job','digest','approval','confirm'])
    let launch,stop
    const result=unique(db,key,seq,d,cur=>{
       const j=get(db,key,d.job)
       check(d.digest===j.digest&&signature(j)===j.digest&&d.confirm===true,'SCOPE_DENIED · 请确认该次提案，摘要必须匹配')
       if(d.op==='revoke'){
          check(['proposed','approved','building'].includes(j.state),'任务已结束')
          j.state='revoked';j.reason='工程师撤回，产物不进入评审。'
          if(j.grant)j.grant.withdrawn=now()
          j.finished=now();stop=j.id
          save(db,j);db.audit(key,'firmware.revoked',j.reason,j.digest)
          return {state:j.state}
       }
       const {m}=material(db,cur,j,this.desktop,true)
       check(jsonHash(installed().profile)===jsonHash(j.plan.profile),'STALE_BASE · 编译器或内置工程变化')
       if(d.op==='approve'){
          check(j.state==='proposed'&&!d.approval,'SCOPE_DENIED · 该提案已处理')
          j.state='approved';j.grant={id:id(),at:now(),expires:new Date(Date.now()+300000).toISOString(),digest:j.digest}
          save(db,j);db.audit(key,'firmware.approved','已批准新副本一次构建，五分钟有效',j.digest)
          return {approval:j.grant.id,expires:j.grant.expires}
       }
       check(d.op==='execute'&&j.state==='approved'&&d.approval===j.grant.id&&j.grant.digest===d.digest&&!j.grant.used&&!j.grant.withdrawn&&Date.parse(j.grant.expires)>Date.now(),'SCOPE_DENIED · 批准已用、无效或过期')
       check(!db.one("SELECT id FROM bp_fw_runs WHERE state='building'"),'LEASE_BUSY · 本机编译器正在处理另一项构建')
       j.grant.used=now();j.state='building'
       save(db,j);db.audit(key,'firmware.building','批准已消费，正在独立目录构建',j.digest)
       launch={j,m}
       return {job:j.id,state:j.state}
    })
    if(stop)this.runs.get(stop)?.ctl.abort()
    if(launch)this.start(launch)
    return result
 }
 start({j,m}){
    const db=this.db,ctl=new AbortController()
    const current=()=>get(db,j.project,j.id)
    const progress=log=>{
       check(!ctl.signal.aborted&&current().state==='building','REVOKED · 构建已撤销')
       j.log=log;save(db,j)
    }
    const promise=compile(db.root,j,m,ctl.signal,progress).then(build=>{
       db.transaction(()=>{
          const cur=current()
          check(cur.state==='building'&&!ctl.signal.aborted&&!cur.grant.withdrawn&&cur.grant.used&&signature(cur)===j.digest,'REVOKED · 已撤销')
          const {board}=material(db,db.read(j.project),cur,this.desktop,true)
          const {zip,review,manifest}=archive(cur,m,board,build)
          cur.artifact={hash:db.put(zip),bytes:zip.length,manifest,review}
          cur.state='review';cur.reason='目标已编译并核对引脚，未烧录。通信、规则与实物需另验。';cur.finished=now()
          save(db,cur);db.audit(j.project,'firmware.review',cur.reason,cur.artifact.hash)
       })
    }).catch(e=>{
       const cur=current()
       if(cur.state==='revoked')return
       cur.state='failed';cur.reason=e.message.replace(/[a-z]:\\[^\n]+/gi,'（本机目录）').slice(0,320)
       cur.finished=now();delete cur.artifact
       save(db,cur);db.audit(j.project,'firmware.failed',cur.reason,j.digest)
    }).finally(()=>this.runs.delete(j.id))
    this.runs.set(j.id,{ctl,promise})
 }
 async close(){
   const tasks=Array.from(this.runs.values())
   for(const t of tasks)t.ctl.abort()
   await Promise.allSettled(tasks.map(t=>t.promise))
 }
}
