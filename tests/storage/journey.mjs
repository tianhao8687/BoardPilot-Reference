import {join} from 'node:path'
import {stageFile} from '../../server/updates/control.mjs'
import {binding} from '../../server/updates/library.mjs'
import {verifyFolder,readJSON} from '../../server/updates/release.mjs'
import {rebindRecord} from '../../scripts/recovery.mjs'
import {restoreExport} from '../../scripts/upgrade.mjs'
// Offline end-to-end release gate. The test runner requires the six preceding
// local tags, the prepared teaching snapshot and an isolated PostgreSQL binary.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {check,refuse,running,folder,version} from '../updates/helpers.mjs'
import {current,localPage,transition,fixtureAt} from './workbench.mjs'
import {fresh,read,save,readyAt,records} from './scenarios.mjs'
import {suite,select,count,click,button} from './gates.mjs'
import {firstRun,accounts,screens,search} from './journey-page.mjs'
import {upgradeChain} from './journey-chain.mjs'

const D='0.8.14-4'
const copy=(v,op,d)=>v.call('copy',{op,v:1,requestId:randomUUID(),...d})
async function before(v,ctx){
  const thread=await fresh(v,'老版审批记录')
  const draft='检查接口后再决定要不要派发。'
  await save(v,draft)
  const catalog=await copy(v,'silkCatalog',{thread})
  const ref=catalog.objects.find(o=>o.citation.ref==='BUS2').citation
  const {proposal}=await copy(v,'silkPreview',{thread,ref,move:{dx:1,dy:0,unit:'mm'}})
  const {job}=await copy(v,'detail',{job:proposal})
  check(D,ctx.kind+' · 上版保存丝印预览和草稿，无宿主批准',job.scope.previewOnly&&job.state==='proposed')
  return {thread,draft,proposal,digest:job.digest,hash:job.tree.hash}
}
async function upgraded(v,ctx,s,origin){
  const previous=v.group.thread.id
  await select(v,s.thread)
  const {job}=await copy(v,'detail',{job:s.proposal})
  check(D,ctx.kind+' · 原对话、提案、工程摘要和权限不变',
    job.digest===s.digest&&job.tree.hash===s.hash&&job.state==='revoked'&&job.scope.previewOnly&&job.scope.silk.thread===s.thread)
  await refuse(D,ctx.kind+' · 本机不能用旧记录获得新写入权',
    ()=>copy(v,'approve',{job:job.id,digest:job.digest,confirm:true}),/仅预览|SCOPE_DENIED/)
  const size=()=>[count(ctx,'bp_requests'),count(ctx,'bp_attempts'),count(ctx,'bp_native_plans')]
  const baseline=size()
  await localPage(origin,async(page,shot)=>{
    const draft=page.getByLabel('对话草稿')
    const open=async word=>{
      await page.keyboard.press('Control+k')
      const kw=page.getByLabel('搜索内容')
      await kw.fill(word)
      await kw.press('Enter')
      await kw.waitFor({state:'hidden'})
    }
    try{
      await open('移动丝印')
      const panel=page.locator('.bpSilk')
      await panel.getByText('本对话的提案记录',{exact:true}).click()
      await panel.locator('details button').filter({hasText:'BUS2'}).first().click()
      const proof=panel.getByLabel('丝印位移对照')
      await proof.locator('summary').click()
      const content=await proof.innerText()
      check(D,ctx.kind+' · 从旧提案读到原图元和第 3680 行，不开放批准',
        content.includes(s.digest)&&content.includes(s.hash)&&content.includes('3680')&&content.includes('已取消')&&
        !await proof.getByRole('button',{name:/批准|执行/}).count())
      await shot(ctx.kind+'-legacy-approval')
      await click(page,'关闭丝印预览')
      const modal=page.locator('dialog[open]')
      for(const how of ['menu','search']){
        if(how==='menu'){
          await click(page,'添加引用或资料')
          await click(page,'手动派发任务')
        }else await open('分配任务')
        const field=modal.locator('textarea').first()
        await field.waitFor()
        check(D,ctx.kind+' · '+how+' 到协作任务，核对工程版本、改写后可取消',
          (await modal.innerText()).includes('Rev.'+v.p.rev)&&(how!=='menu'||await field.inputValue()===s.draft))
        await field.fill('只试填，不执行。')
        await click(modal,'关闭')
        await modal.waitFor({state:'hidden'})
        assert.equal(await draft.inputValue(),s.draft)
      }
      await click(page,'本地工作区')
      await modal.locator('tbody tr').first().waitFor()
      const event=v.state.events.find(e=>e.hash)
      check(D,ctx.kind+' · 工作区仍可读取上版操作记录和快照',
        (await modal.innerText()).includes(event.hash.slice(0,10))&&await button(modal,'关闭').isVisible())
      await click(modal,'关闭')
    }catch(e){await shot(ctx.kind+'-legacy-fault');throw e}
  })
  assert.deepEqual(size(),baseline)
  assert.equal((await read(v)).thread.ui.draft,s.draft)
  await select(v,previous)
}
// The immutable v0.8.13 SQLite launcher expects every stored proposal
// to have a complete .eprj3 tree. Exercise that exact old failure, then the
// supported direct signed launch, without changing the old program or data.
export async function legacySQLite(old,zip){
  const {profile,root}=await fixtureAt('legacy-preview')
  const ctx={kind:'sqlite',profile,root,dbname:'journey'}
  const oldOpts={profile,dir:old.dir}
  let s,prepared,previous
  await running(oldOpts,async origin=>{
    const v=await current(origin)
    previous=binding(profile)
    s=await before(v,ctx)
    const status=await v.update('local',{zip:zip.toString('base64')})
    assert.equal(status.prepared,version)
    prepared=readJSON(stageFile(profile)).dir
    verifyFolder(prepared,version)
    const t=(await read(v)).thread
    const {session}=await v.update('switch',{versionTo:status.prepared,thread:t.id,version:t.version,draft:t.ui.draft,point:{top:0}})
    const n=await readyAt(origin,session)
    const notice=n.state.updateNotice
    const job=(await copy(n,'detail',{job:s.proposal})).job
    check(D,'复现 v0.8.13 旧启动器对单板预览的拒绝，保留提案、原库和原稿',
      !notice.ok&&notice.text.includes('工程索引不能安全恢复')&&n.state.runtime.version===old.version&&
      binding(profile).path===root&&n.group.thread.ui.draft===s.draft&&job.state==='proposed'&&job.digest===s.digest)
  })
  await running({profile,dir:prepared},async origin=>{
    const v=await current(origin),now=binding(profile)
    check(D,'直接启动已签名的新版，不用选库，自动核验旧工程和丝印预览',
      v.state.runtime.version===version&&v.group.thread.id===s.thread&&now.id===previous.id&&now.path===root&&
      !v.state.welcome&&now.managed&&now.program===prepared&&now.backup&&v.state.updateNotice.ok)
    await upgraded(v,ctx,s,origin)
    const raw=records(root,null,'journey','bp_native_plans').find(r=>r.id===s.proposal)
    assert.equal(rebindRecord(raw,root,root).entry,null)
    for(const invalid of [{state:'approved'},{grant:{used:true}},{copy:'not-a-copy'},
      {digest:'0'.repeat(64)},{tree:{...raw.tree,index:'../untrusted.epcb2'}},
      {scope:{...raw.scope,previewOnly:false}}]){
      assert.throws(()=>rebindRecord({...raw,...invalid},root,root),/丝印预览/)
    }
    check(D,'不能借预览绑定目录、携带批准或混用摘要',!raw.entry&&!raw.copy&&!raw.grant)
  })
  let backup
  await running(oldOpts,async origin=>{
    const v=await current(origin)
    const n=await transition(origin,'backup')
    const j=(await copy(n,'detail',{job:s.proposal})).job
    backup=n.plan.backup
    check(D,'回到旧快捷方式仍启动已验证新版，并可在原预览存在时备份',
      v.state.runtime.version===version&&n.state.runtime.version===version&&j.digest===s.digest&&j.state==='revoked'&&
      binding(profile).managed&&binding(profile).path===root&&n.group.thread.ui.draft===s.draft)
  })
  const restored=join(folder,'legacy-restored','data-v06')
  await restoreExport(backup,restored)
  const j=records(restored,null,'journey','bp_native_plans').find(r=>r.id===s.proposal)
  check(D,'从备份另行恢复，丝印预览仅可读，绝不重放',j.state==='revoked'&&j.digest===s.digest&&!j.grant&&!j.entry&&!j.copy)
}
async function run(ctx){
  if(!ctx.pg){await legacySQLite(ctx.old,ctx.zip);await firstRun()}
  await search(ctx)
  await screens(ctx)
  await accounts(ctx)
  if(ctx.pg)await upgradeChain(ctx.pg)
}
await suite('0.8.13','0.8.12','journey',{before:(v,ctx)=>ctx.pg?before(v,ctx):null,upgraded:(v,ctx,s,origin)=>s&&upgraded(v,ctx,s,origin),run})
