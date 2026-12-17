import{readFileSync,mkdirSync,lstatSync,realpathSync}from'node:fs'
import{resolve,join}from'node:path'
import{sha}from'../eda.mjs'
import{id,now}from'../store.mjs'
import{check}from'../../core/sources.mjs'
import{jsonHash,snapshot}from'../agents/facts.mjs'
import{unique,publicError}from'../agents/ledger.mjs'
import{checkedFields}from'../native/proposal.mjs'
import{readTree,stableTree,copyTree,normalizeEntry,bindTree}from'../native/tree.mjs'
import{nativeProbe,aliveAt}from'../native/bridge.mjs'
import{reviewPopulation}from'./inspect.mjs'
import{pilot}from'./pilot.mjs'
import{filesFor,plan,compare}from'./pack.mjs'
const names={'bom':'bom.csv',position:'position.csv',gerber:'gerber.zip'}
const folder='fixtures/refactor/qwiic-production'
const archiveEntry=()=>resolve('fixtures/refactor/qwiic/project/th-node-qwiic.eprj3')
const fields=(d,more=[])=>checkedFields(d,['op','v','requestId',...more])
const key=p=>'assembly-review:'+p.id
const record=(db,p)=>db.option(key(p),{capture:null,history:[]})
const brief=c=>c&&({mode:c.mode,id:c.id,version:c.version,at:c.at,source:c.source,seq:c.seq,count:c.count,manual:c.manual,drc:c.drc,connected:c.connected})
function identity(db,native,p){
 native.guard(p)
 check(p.index?.mode==='sheets'&&p.files.geometry&&p.g?.doc&&p.index.board===p.board&&p.g.doc===p.index.doc,'MISSING_INPUT · 需要完整工程、图页和 PCB')
 check(!native.desktop?.summary(p.id),'SESSION_BUSY · 先保存并断开专业版现场')
 check(!db.one('SELECT j.id FROM bp_native_leases l JOIN bp_native_plans j ON j.id=l.job WHERE j.project=?',p.id),'LEASE_BUSY · 请先完成硬件写入或对账')
 check(!db.one('SELECT job FROM bp_native_heads WHERE project=?',p.id),'STALE_BASE · 已有新版评审副本，请将选定版本导入为独立工程并取得同版原理图网表')
 check(['conflict','unknown','unmapped','properties'].every(k=>p.observation?.[k]?.length===0),'VERIFY_FAILED · 原理图和 PCB 仍有未解决冲突')
 return jsonHash([p.id,p.seq,p.board,p.g.doc,p.rev,p.variant,p.files,p.index,snapshot(p).id,p.observation?.source])
}
function archiveReceipt(){
 const bytes=readFileSync(join(folder,'receipt.json'))
 check(sha(bytes)==='ddad13e04e8e152e219ead7efd896665be9169723effaa2cf97d0a17d2ddb154','VERIFY_FAILED · 历史导出清单已改变')
 return JSON.parse(bytes)
}
function original(p,r){
 return p.board===r.board&&p.g?.doc===r.doc&&p.observation?.source===r.hash
}
function loadArchive(p){
 const r=archiveReceipt(),tree=readTree(archiveEntry())
 check(original(p,r)&&tree.hash===r.hash,'WRONG_BOARD · 只可在相同工程、索引和 PCB 使用原始回执')
 const files={}
 for(const [name,info]of Object.entries(r.files)){
   const bytes=readFileSync(join(folder,name))
   check(bytes.length===info.bytes&&sha(bytes)===info.hash,'VERIFY_FAILED · 历史导出文件损坏 '+name)
   files[name]=bytes
 }
 return {tree,files,version:r.version,at:r.at}
}
async function live(native,p,d,job){
 check(d.saved===true,'DIRTY_UNKNOWN · 请确认已保存、关闭此工程并允许另建只读核验副本')
 const entry=normalizeEntry(d.entry)
 const probe=await nativeProbe()
 check(probe.status==='ready','READ_ONLY · '+probe.message)
 check(!(await aliveAt(entry)).length,'SESSION_BUSY · 工程仍在打开，请先保存关闭')
 const tree=await stableTree(entry)
 bindTree(tree,p)
 check(p.observation?.source===tree.hash,'STALE_BASE · 先在变更中读取并确认同版原理图和 PCB')
 const root=join(native.db.root,'native-reads')
 mkdirSync(root,{recursive:true})
 check(!lstatSync(root).isSymbolicLink()&&realpathSync.native(root).toLowerCase()===root.toLowerCase(),'UNSAFE_TREE · 存储目录存在链接')
 const copy=copyTree(tree,join(root,'mfg-'+job))
 const files={}
 await native.editor({entry:copy.entry,board:p.board,doc:p.g.doc},(type,v)=>native.db.audit(p.id,'assembly.'+type,job,jsonHash(v)),async n=>{
   const r=await n.inspect()
   const out=await n.manufacturing()
   for(const f of out){
      const name=names[f.kind]
      check(name&&f.bytes&&!files[name],'MISSING_INPUT · 专业版制造文件未完整返回 '+String(f.kind))
      files[name]=Buffer.from(f.bytes)
   }
   check(Object.keys(files).length===3&&r.bom&&r.position&&sha(Buffer.from(r.bom))===sha(files['bom.csv'])&&sha(Buffer.from(r.position))===sha(files['position.csv']),'VERIFY_FAILED · 前后两次 BOM 或贴装坐标不一致')
   const {parts,drc,rats,nets}=r
   files['read.json']=Buffer.from(JSON.stringify({parts,drc,rats,nets}))
 })
 check(readTree(copy.entry).hash===tree.hash&&!(await aliveAt(entry)).length&&readTree(entry).hash===tree.hash,'STALE_BASE · 导出期间副本或原件发生变化')
 return {tree,files,version:probe.version,at:now()}
}
function verify(p,tree,files){
 check(tree.hash===p.observation?.source&&p.files.sch?.hash===p.observation?.enet,'STALE_BASE · 原理图原生回执与工程不同，请先刷新')
 for(const [kind,name]of Object.entries({bom:'bom.csv',placement:'position.csv',manufacture:'gerber.zip'}))
    check(!p.files[kind]||p.files[kind].hash===sha(files[name]),'STALE_BASE · 已导入的 '+name+' 与原生导出不同，请先核对或使用独立工程')
 return reviewPopulation(p,tree,files)
}
const required=p=>[...new Set([...(p.omitted||[]),...(p.ref&&p.dnp?[p.ref]:[]),...(p.parts||[]).filter(t=>t.dnp).map(t=>t.ref)])].sort()
const reviewer=(p,c,tree,files,d)=>{
 const v=plan(p,c,verify(p,tree,files),d)
 check(required(p).every(ref=>v.dnp.includes(ref)),'DNP_INVALID · 不可覆盖项目里已指定的不装位号 '+required(p).join('、'))
 return v
}
export class Production{
 constructor(native){
    this.native=native;this.db=native.db;this.locations=new Map();this.busy=new Map()
 }
 summary(p){
    const r=record(this.db,p),c=r.capture
    let archive=null,reason=''
    try{const a=archiveReceipt();if(original(p,a))archive={at:a.at,version:a.version}}catch(e){reason=publicError(e)}
    let current=false
    if(c)try{
       current=c.base===identity(this.db,this.native,p)&&(c.mode==='archive'||this.locations.has(c.id))
       if(!current)reason='工程状态有变化或本机连接已结束。需重新读取原件。'
    }catch(e){reason=publicError(e)}
    return {archive,reason,capture:brief(c),required:required(p),current,busy:this.busy.has(p.id),history:r.history.map(t=>({...t,current:current&&c?.id===t.receipt&&p.seq===t.seq})),production:false}
 }
 async handle(project,seq,d){
    check(d.v===1,'不支持的装配协议')
    const db=this.db,n=this.native,p=db.read(project)
    check(p.seq===seq,'STALE_BASE · 工程版本改变，请刷新')
    if(typeof d.op==='string'&&d.op.startsWith('pilot-'))return pilot(this,p,d,record,reviewer)
    if(d.op==='list'){fields(d);return this.summary(p)}
    if(d.op==='capture'){
       fields(d,d.mode==='live'?['mode','entry','confirm','saved']:['mode','confirm'])
       check(['archive','live'].includes(d.mode)&&d.confirm===true,'SCOPE_DENIED · 需明确选择并批准原件来源')
       const base=identity(db,n,p)
       const start=unique(db,project,seq,d,()=>{
          check(!this.busy.has(project),'SESSION_BUSY · 已经在读取本项目')
          const job=id()
          db.audit(project,'assembly.read-started',d.mode+' · '+job,base)
          return {job}
       })
       if(start.replay)return {...this.summary(p),replay:true,requestJob:start.job}
       const job=start.job
       this.busy.set(project,job)
       const pending=this.capture(p,d,job,base).catch(e=>{
         db.audit(project,'assembly.read-blocked',publicError(e),base);throw e
       }).finally(()=>{n.running.delete(job);this.busy.delete(project)})
       n.running.set(job,pending)
       await pending
       return this.summary(db.read(project))
    }
    const r=record(db,p),c=r.capture
    if(d.op==='download'||d.op==='verify'){
       fields(d,d.op==='download'?['job']:['job','base64'])
       const t=check(r.history.find(t=>t.id===d.job&&t.project===p.id),'SCOPE_DENIED · 找不到本工程的导出')
       const bytes=db.get(t.sha256)
       if(d.op==='download')return {name:'BoardPilot-review-'+t.id.slice(0,8)+'.zip',sha256:t.sha256,base64:bytes.toString('base64'),production:false}
       check(typeof d.base64==='string'&&d.base64.length<=11200000&&/^[A-Za-z0-9+/]+={0,2}$/.test(d.base64),'请提供 8 MiB 以内的完整 ZIP')
       const submitted=Buffer.from(d.base64,'base64')
       const match=submitted.length===bytes.length&&sha(submitted)===t.sha256&&submitted.toString('base64')===d.base64
       let stale=''
       try{
          check(t.receipt===c?.id&&t.seq===p.seq,'STALE_BASE · 历史版本，不能按现版认领')
          await this.read(p,c)
       }catch(e){stale=publicError(e)}
       const result={status:match&&!stale?'matched':'blocked',match,reason:!match?'与此版本和变体签发的 ZIP 不符，可能混入旧坐标、错面或替换文件':stale,sha256:sha(submitted),expected:t.sha256,production:false}
       db.audit(p.id,'assembly.'+result.status,t.id+' · '+result.reason,result.sha256)
       return result
    }
    const options=['name','note','dnp','receipt']
    const allow={preview:[],compare:['digest','type','contents'],export:['digest','confirm']}
    check(Object.hasOwn(allow,d.op),'不支持的装配操作')
    fields(d,[...options,...allow[d.op]])
    check(c&&c.id===d.receipt,'STALE_BASE · 当前导出来源已经改变，请重新核对')
    const {tree,files}=await this.read(p,c)
    const a=reviewer(p,c,tree,files,d)
    if(d.op==='preview')return {plan:a}
    check(d.digest===a.digest,'STALE_BASE · 变体、不装位号或依据改变，请重新核对')
    if(d.op==='compare'){
       const result=compare(a,d.type,d.contents)
       db.audit(p.id,'assembly.compare',result.status+' · '+result.count+' 处差异',result.sha256)
       return result
    }
    check(d.confirm===true,'SCOPE_DENIED · 请逐项核对后确认只导出评审资料')
    return unique(db,p.id,p.seq,d,cur=>{
       const r=record(db,cur)
       check(r.capture?.id===c.id,'STALE_BASE · 原件更换')
       const existing=r.history.find(t=>t.digest===a.digest)
       if(existing)return {job:existing,reused:true}
       const {bytes,manifest}=filesFor(a,files['gerber.zip'])
       const job={id:id(),created:now(),project:p.id,name:a.name,note:a.note,dnp:a.dnp,revision:p.rev,seq:p.seq,receipt:c.id,source:c.source,
        digest:a.digest,mode:c.mode,fitted:a.fitted,manual:a.manual,sha256:db.put(bytes),manifest,bytes:bytes.length,production:false}
       r.history.unshift(job)
       db.set(key(p),r);db.audit(p.id,'assembly.issued',a.name+' · 仅供评审 · '+job.id,job.sha256)
       return {job}
    })
 }
 async read(p,c){
    check(!this.busy.has(p.id),'SESSION_BUSY · 正在读取，请稍后再核验')
    const entry=c.mode==='live'?this.locations.get(c.id):archiveEntry()
    check(entry,'STALE_BASE · 已断开本机目录，请重新读取')
    if(c.mode==='live')check(!(await aliveAt(entry)).length,'SESSION_BUSY · 专业版仍在使用原件')
    const tree=c.mode==='live'?await stableTree(entry):readTree(entry)
    const cur=this.db.read(p.id)
    check(tree.hash===c.source&&(!c.pathKey||c.pathKey===tree.pathKey)&&record(this.db,cur).capture?.id===c.id&&identity(this.db,this.native,cur)===c.base,'STALE_BASE · 当前工程、目录或文件已经改变')
    return {tree,files:Object.fromEntries(Object.entries(c.files).map(([n,h])=>[n,this.db.get(h)]))}
 }
 async capture(p,d,job,base){
    const {tree,files,version,at}=d.mode==='archive'?loadArchive(p):await live(this.native,p,d,job)
    const verified=verify(p,tree,files),db=this.db
    const capture={id:job,at,mode:d.mode,base,version,source:tree.hash,seq:p.seq,pathKey:d.mode==='live'?tree.pathKey:null,
       files:Object.fromEntries(Object.entries(files).map(([n,b])=>[n,db.put(b)])),count:verified.rows.length,
       drc:verified.drc,connected:verified.connected,manual:verified.rows.filter(t=>!t.smd).map(t=>t.ref)}
    const prev=db.transaction(()=>{
       check(identity(db,this.native,db.read(p.id))===base,'STALE_BASE · 读取期间工作版本已改变，请重试')
       const old=record(db,p)
       db.set(key(p),{...old,capture})
       db.audit(p.id,'assembly.captured',capture.mode+' · '+capture.count+' 个元件 · '+job,tree.hash)
       return old.capture?.id
    })
    this.locations.delete(prev)
    if(d.mode==='live')this.locations.set(job,tree.entry)
 }
}
