// Explicit read-only import. No directory browsing, no enumeration of personal threads,
// no submission or resumption of work on the originating thread.
import{assertLatest,findReq,findItem,storeAttempt,storeItem,body,unique,event}from'./ledger.mjs'
import{CodexRun}from'./codex-run.mjs'
import{check}from'../../core/sources.mjs'
import{snapshot,verifyPins,jsonHash,extractFacts,inputKey}from'./facts.mjs'
import{id,now}from'../store.mjs'
const denial='SCOPE_DENIED · 找不到当前账号已授权、可读取且与目标板资料一致的工作台线程'
function owned(db,p,d){
 const t=findItem(db,p.id,d.item),r=findReq(db,p.id,t.request)
 assertLatest(db,p.id,r.id)
 check(d.thread===r.thread&&d.confirm===true&&d.epoch===t.epoch&&t.epoch===0&&t.role==='signal'&&t.provider==='codex'&&t.context&&jsonHash(t.context)===d.digest,'SCOPE_DENIED · 只可为新的引脚核对项显式选择授权线程')
 const account=body(db.one("SELECT * FROM bp_provider WHERE provider='codex'"))
 check(account?.status==='ready'&&account.account&&account.alias===d.alias&&Date.now()-Date.parse(account.at)<1800000,'AUTH_REQUIRED · 请先检测当前登录身份')
 check(!db.option('desktop-drift:'+p.id,null)&&inputKey(p,t.role,r.scope,r.plan)===t.input&&!extractFacts(p,r.scope,r.plan).missing.length,'STALE_BASE · 当前基线或图纸已变更')
 check(typeof d.remote==='string'&&/^[a-z0-9-]{15,95}$/i.test(d.remote),denial)
 const j=body(db.one("SELECT body FROM bp_attempts WHERE remote=? AND account=? AND provider='codex' AND json_extract(body,'$.binding') IS NULL ORDER BY rowid DESC LIMIT 1",d.remote,account.account))
 check(j?.role==='signal',denial)
 check(!db.one("SELECT id FROM bp_attempts WHERE remote=? AND provider='codex' AND state IN ('queued','paused','running','stopping','sending','unknown')",d.remote),'THREAD_BUSY · 此线程已被占用或状态未知，不能接管')
 check(j.state==='returned'&&j.contextHash===d.digest&&j.raw&&j.remote===d.remote&&j.turn&&j.workspace,denial)
 const a=findReq(db,j.project,j.request)
 const g=a.baseline.files.find(v=>v[0]==='geometry')
 const f=a.baseline.files.find(v=>v[0]==='fw')
 check(g?.[2]===p.files.geometry.hash&&f?.[2]===p.files.fw.hash&&a.baseline.slot[1]===p.board&&a.baseline.slot[2]===p.g.doc,denial)
 return {j,t,r}
}
export async function attach(work,p,seq,d){
 const db=work.db
 const key=p.id
 const old=db.one('SELECT hash FROM bp_commands WHERE id=?',d.requestId)
 if(old)return unique(db,key,seq,d,()=>{throw Error(denial)})
 const {j}=owned(db,p,d)
 const client=new CodexRun(db,j,{})
 const history=await client.reconcile({lastOnly:true})
 check(!work.closed&&history.turn===j.turn&&history.state==='returned'&&history.message?.item&&jsonHash(history.raw)===j.receiveHash,denial)
 return unique(db,key,seq,d,cur=>{
    const v=owned(db,cur,d)
    check(j.id===v.j.id&&j.account===v.j.account,denial)
    const {t,r}=v
    const result=verifyPins(cur,r.scope,history.raw,r.plan)
    const at=now(),a={id:id(),requirement:t.id,request:r.id,thread:r.thread,project:cur.id,role:t.role,provider:'codex',
      epoch:1,context:t.context,contextHash:d.digest,accept:true,input:t.input,baseline:snapshot(cur).id,created:at,ended:at,state:'returned',
      account:j.account,remote:j.remote,turn:j.turn,model:j.model,reasoningEffort:j.reasoningEffort,hostVersion:j.hostVersion,binding:{mode:'readOnly',at,checked:j.receiveHash},
      raw:history.raw,receiveHash:j.receiveHash,message:{...history.message,hash:j.receiveHash,verified:result.verified},cost:null}
    storeAttempt(db,a)
    storeItem(db,{...t,epoch:1,result,state:result.verified?'verified':'checking',reason:'只读关联已完成的宿主轮次，已用当前资料重新核对。未发起新轮次。'})
    event(db,cur.id,r.id,a.id,'thread.readonly',{remote:j.remote,turn:j.turn,message:a.message.item,proof:result.proof})
    return {attempt:a.id,proof:result.proof,at,readOnly:true}
 })
}
