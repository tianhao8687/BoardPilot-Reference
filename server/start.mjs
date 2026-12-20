import {hash,versionAt,maxArchive} from './updates/release.mjs'
import {inspectReference} from './references.mjs'
import {reserve,fingerprint,probe} from './instance.mjs'
import{lessonAction}from'./lessons/run.mjs'
import{Production}from'./production/run.mjs'
import {conflictAction} from './agents/disputes.mjs'
import {BuildJobs} from './firmware/jobs.mjs'
import {claimWorkspace}from'./owner.mjs'
import { NativeJobs } from './native/jobs.mjs'
import { Work } from './agents/work.mjs'
import {CurrentSelection} from './native/current-selection.mjs'
import {VisibleSelection} from './native/visible-selection.mjs'
import { DesktopBridge } from './desktop.mjs'
import { drawing, saveAnnotations, viewerPage } from './drawing.mjs'
import { setupThreads, readThreads, editThread, threadPlan, threadContext, recordAction } from './threads.mjs'
import { check } from '../core/sources.mjs'
import { createServer } from 'node:http'
import { resolve, extname } from 'node:path'
import { readFileSync,existsSync } from 'node:fs'
import {marker,openPostgres} from './storage/connection.mjs'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { Controller } from './controller.mjs'
import { inspectArchiveProject } from './intake.mjs'
import { inspectFlow } from './workflow.mjs'
import { inspectHost } from './planner-client.mjs'
import { agenda } from './agenda.mjs'
import { reviewAction, reviewFile, reviewState } from './reviews.mjs'
import { Catalog, usage } from './catalog.mjs'
import { pairInfo } from './quote-desk.mjs'
const pairedCatalog = (root) => {
  const pair = pairInfo(root)
  return new Catalog(pair.port, 2200, pair.secret)
}
export function start(root = resolve('data-v06'), port = 7426, source = null) {
  const release=claimWorkspace(root)
  try{return startOwned(root,port,source,release)}
  catch(e){release();throw e}
}
export async function launchLocal(root,port,control=null){
  const server=await reserve(root,port)
  if(!server)return null
  let release
  try{
    release=claimWorkspace(root)
    control?.before(root)
    return startOwned(root,port,null,release,server,control)
  }catch(e){
    if(release)release()
    server.close()
    throw e
  }
}
function startOwned(root,port,source,release,bound=null,control=null) {
  const sign=fingerprint(root)
  const nonce = randomBytes(28).toString('hex')
  const html = readFileSync('dist/index.html', 'utf8').replace('SESSION_NONCE', nonce)
  const assets = new Map(
    ['/app.js', '/app.css', '/logo.svg'].map((name) => [name, readFileSync('dist' + name)]),
  )
  const runtime={version:versionAt(process.cwd()),js:hash(assets.get('/app.js')),css:hash(assets.get('/app.css'))}
  const engine=control?.engine
  check(engine||!existsSync(marker(root)),'工作区已绑定 PostgreSQL，请从启动工作台进入。')
  const app=new Controller(engine?.files||root,!engine&&!control,engine?()=>openPostgres(engine):undefined)
  control?.attach(app.db)
  setupThreads(app.db)
  const desktop = new DesktopBridge(app.db)
  const selected = new CurrentSelection(app.db,new VisibleSelection(desktop))
  const work = new Work(app.db,desktop)
  const native = new NativeJobs(app.db,desktop)
  const production = new Production(native)
  const firmware = new BuildJobs(app.db,desktop)
  let viewer
  let catalog = source || new Catalog()
  if (!source && process.env.BOARDPILOT_PAIR_QUOTES === '1') {
    try {
      catalog = pairedCatalog(app.db.root)
    } catch {
      catalog = new Catalog('')
      catalog.mark('unavailable', null, {
        source: '本机报价台',
        message: '未找到本工作区的报价台。请打开报价台后手动连接。可继续使用报价 CSV。',
      })
    }
  }
  const initial = catalog.init()
  const view = (id) => { const v = app.state(id); return { ...v, catalog: catalog.info, desktop: desktop.summary(v.p.id) } }
  let requests=0
  const server = bound || createServer()
  server.on('request', async (req, res) => {
    requests++
    res.once('close',()=>{requests--})
    const allowed = '127.0.0.1:' + server.address().port
    const origin = 'http://' + allowed
    const end = (status, content, mime = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': mime })
      res.end(Buffer.isBuffer(content) || typeof content === 'string' ? content : JSON.stringify(content))
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'",
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (
      req.headers.host !== allowed ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return end(403, { error: '只允许本地工作台' })
    try {
      const url = new URL(req.url, origin)
      if (req.method === 'HEAD' && req.url === '/') return probe(req,res,sign,runtime)
      if(req.method==='GET'&&req.url==='/ready')return end(200,{version:runtime.version,ready:!control||control.ready,session:control?.session})
      if(control&&!control.ready&&!['/app.js','/app.css','/logo.svg'].includes(url.pathname))return end(503,{error:'正在核对更新与资料库，请稍候'})
      if (req.method === 'GET' && url.pathname === '/viewer') {
        viewer ??= viewerPage()
        res.setHeader('Content-Security-Policy',viewer.csp)
        return end(200,viewer.html,'text/html; charset=utf-8')
      }
      if (req.method === 'GET' && url.pathname === '/') return end(200, html, 'text/html; charset=utf-8')
      if (req.method === 'GET' && ['/app.js', '/app.css', '/logo.svg'].includes(url.pathname))
        return end(
          200,
          assets.get(url.pathname),
          { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[extname(url.pathname)],
        )
      if (req.url !== '/api' || req.method !== 'POST') return end(404, { error: '无此入口' })
      if (
        req.headers['x-pilot'] !== nonce ||
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json'
      )
        return end(403, { error: '本地会话已更换，请刷新页面' })
      let length = 0,
        data = []
      for await (const block of req) {
        length += block.length
        if (length > (control&&req.headers['x-boardpilot-archive']==='1'?maxArchive*1.34:12000000)) return end(413, { error: '请求过大' })
        data.push(block)
      }
      const { cmd, id, seq, body = {}, threadId } = JSON.parse(Buffer.concat(data).toString('utf8'))
      if(control&&!control.ready)return end(503,{error:'更新期间暂停写入'})
      if (cmd==='updates'){
        if(!control)return end(200,{running:runtime,managed:false,online:false})
        const state=await control.handle(app.db,id,seq,body,()=>requests===1&&!native.running.size&&!firmware.runs.size&&!work.executors.size&&!work.reconciling?.size)
        if(control.next){
          const next=control.next
          res.once('finish',()=>control.onSwitch(next))
        }
        return end(200,state)
      }
      if (cmd === 'launch') {
        await initial
        const continuation=control?.launch()
        if(control?.empty&&!app.db.list().length)return end(200,{welcome:true,projects:[],runtime,...continuation})
        const state = {...view(),runtime,...continuation}
        if (state.entry === 'review') state.nav = { ...state.nav, page: 'decisions' }
        return end(200, state)
      }
      if(cmd==='openTeaching'){
        check(body.confirm===true&&id===app.db.option('current')&&app.db.read(id).seq===seq,'STALE_BASE · 请先回到当前项目。')
        const saved=app.db.option('boardpilot.teaching',null)
        const projects=app.db.list()
        // Older releases only recorded the first thread. Never infer identity from a project name alone.
        const first=app.db.option('boardpilot.firstThread',null)
        const legacy=!saved&&first&&projects.find(r=>app.db.data.threads.openKind(r.id,first)&&app.db.read(r.id).kit==='K1')
        const active=legacy?{project:legacy.id,thread:first}:saved
        const existing=active&&projects.find(r=>r.id===active.project)
        if(existing&&app.db.data.threads.openKind(existing.id,active.thread)){
          if(legacy)app.db.set('boardpilot.teaching',active)
          return end(200,active)
        }
        const project=existing?.id||app.create({name:'便携记录仪 · 教学示例',rev:'B',kit:'K1',prepare:false}).id
        const t=editThread(app.db,app.db.read(project),{op:'new',title:'开始核对'}).thread
        const target={project,thread:t.id}
        app.db.set('boardpilot.teaching',target)
        return end(200,target)
      }
      if(control?.empty&&cmd==='firstProject'){
        check(!app.db.list().length&&app.db.option('boardpilot.welcome')===control.id,'已有工程，请重新打开工作台。')
        check(['example','archive','question'].includes(body.op),'请先确认要打开的内容。')
        const draft=body.draft??''
        check(typeof draft==='string'&&draft.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(draft)&&(body.op!=='question'||draft.trim()),'请先写下问题，限 4000 字。')
        const key=body.op==='example'?app.create({name:'便携记录仪 · 教学示例',rev:'B',kit:'K1',prepare:false}).id:
          body.op==='question'?app.create({name:'我的草稿',rev:'A',prepare:false}).id:app.action(null,0,'commitArchive',body.archive)
        const p=app.db.read(key)
        const first=editThread(app.db,p,{op:'new',title:'开始核对'}).thread
        editThread(app.db,p,{op:'save',thread:first.id,version:first.version,ui:{right:false,draft}})
        if(body.op==='example')app.db.set('boardpilot.teaching',{project:key,thread:first.id})
        app.db.set('boardpilot.firstThread',first.id)
        app.db.set('boardpilot.welcome',null)
        return end(200,{project:key,thread:first.id})
      }
      if (cmd === 'inspectReference') return end(200,inspectReference(app.db,app.db.read(id),seq,body))
      if (cmd === 'state') return end(200, view(id))
      if (cmd === 'agendaSnapshot') {
        const p = app.db.read(id)
        check(p.seq === seq && !Object.keys(body).length, 'STALE_BASE · 请刷新当前工程')
        return end(200, agenda(app.db, app.db.list(), reviewState(app.db,p)))
      }
      if (cmd === 'copy') return end(200,await native.handle(id,seq,body))
      if (cmd === 'conflict') return end(200,conflictAction(app.db,id,seq,body,work.buddy))
      if (cmd === 'faultLesson') return end(200,lessonAction(app.db,id,seq,body))
      if (cmd === 'population') return end(200,await production.handle(id,seq,body))
      if (cmd === 'fwBuild') return end(200,firmware.handle(id,seq,body))
      if (cmd === 'work') return end(200,await work.handle(id,seq,body))
      if (cmd === 'selectedObject') return end(200,await selected.handle(id,seq,body))
      if (cmd === 'desktop') return end(200, await desktop.execute(id,seq,body))
      if(control&&cmd==='rememberPosition')return end(200,control.drafts.remember(app.db,id,body))
      if(control&&cmd==='recoverDraft'){
        const p=control.drafts.reconnect(app.db,id,body)
        return end(200,control.drafts.show(app.db,p,readThreads(app.db,p,{thread:body.thread}),control.index))
      }
      if(control&&cmd==='thread'&&body.op==='save'&&body.draftTicket){
        control.drafts.check(body.draftTicket,id,body.thread)
        try{
          const p=app.db.read(id)
          check(control.drafts.key(p,body.thread)===body.draftTicket,'草稿所属版次已改变。')
          return end(200,editThread(app.db,p,body))
        }catch(e){
          if(!e.lost&&!/断开|另一窗口|事务状态|连接已|空间不足|SQLITE_FULL|disk is full|I\/O error/i.test(e.message))throw e
          return end(200,control.drafts.save(id,body))
        }
      }
      if (['threads','thread','drawing','annotations','threadPlan'].includes(cmd)){
        const p=app.db.read(id)
        if(cmd==='threads'){
          const group=readThreads(app.db,p,body)
          return end(200,control?control.drafts.show(app.db,p,group,control.index):group)
        }
        if(cmd==='drawing') return end(200,drawing(app.db,p))
        if(cmd==='annotations') return end(200,saveAnnotations(app.db,p,body))
        if(cmd==='threadPlan' || ['check','cite','resolveEstimate','reviewRoute','previewBatch','keepBatch','exportBatch','previewLot','keepLot','previewEstimate','adoptEstimate','recalculateEstimate'].includes(body.op)) check(p.seq===seq,'工程已变化，请刷新再核对')
        if(cmd==='threadPlan') return end(200,threadPlan(app,p,body))
        const result=editThread(app.db,p,body)
        return end(200,control&&result.thread?.id?control.drafts.show(app.db,p,result,control.index):result)
      }
      if (cmd === 'reviewAction') {
        await reviewAction(app.db, id, seq, body)
        return end(200, view(id))
      }
      if (cmd === 'pairQuotes') {
        app.db.read(id)
        if (body.confirm !== true || source) throw Error('请明确确认切换报价来源')
        const target = body.disconnect === true ? new Catalog() : pairedCatalog(app.db.root)
        await target.init()
        catalog = target
        return end(200, view(id))
      }
      if (cmd === 'refreshCatalog') {
        app.db.read(id)
        await catalog.init()
        return end(200, view(id))
      }
      if (cmd === 'acceptCatalog') {
        const active = catalog
        if (active.info.paired) {
          await active.init()
          if (catalog !== active || active.info.state !== 'ready' || active.info.hash !== body.hash)
            throw Error('报价基线已变化或授权被撤回，请重新核对')
        }
        return end(200, view(app.action(id, seq, 'import', catalog.input(body.hash))))
      }
      if (cmd === 'inspectArchive') return end(200, inspectArchiveProject(app.db, id, seq, body))
      if (cmd === 'inspectFlow') {
        const p = app.db.read(id)
        if (p.seq !== seq) return end(409, { error: '原工程已变化，请刷新' })
        return end(200, inspectFlow(p, body.raw))
      }
      if (cmd === 'discover') {
        app.db.read(id)
        return end(200, await inspectHost())
      }
      if (cmd === 'usage') {
        const p = app.db.read(id)
        if (!p.parts.some((v) => v.part === body.part)) return end(400, { error: '本版未绑定该料号' })
        return end(200, usage(app.db, body.part))
      }
      if (cmd === 'download') {
        if (
          ['module', 'routePlan', 'fit', 'workflow', 'sourceMap', 'draft', 'patch','procurement','capacitor','retestPack','measureReport'].includes(body.type) &&
          app.db.read(id).seq !== seq
        )
          return end(409, { error: '工程已变化，请刷新并重新核对资料' })
        const [name, bytes] =
          body.type === 'reviewFile'
            ? await reviewFile(app.db, id, body.hash)
            : app.download(id, body.type, body.hash)
        res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"')
        return end(200, bytes, 'application/octet-stream')
      }
      if (cmd === 'agent') return end(200, app.action(id, seq, cmd, body))
      await desktop.guard(id,seq,cmd,body)
      const before=threadId ? app.db.read(id) : null
      const context=before && threadContext(app.db,before,threadId)
      const current = ['selection', 'reselect', 'unlink'].includes(cmd)
        ? await app.links.execute(id, seq, cmd, body)
        : app.action(id, seq, cmd, body)
      if(context && current===id) recordAction(app.db,before,context,cmd,body)
      if (
        cmd === 'navigate' &&
        body.compact === true &&
        body.page !== 'decisions' &&
        app.db.data.projects.revision(id)?.seq === seq
      ) {
        return end(200, { nav: app.db.option('nav:' + id), compact: true })
      }
      return end(200, view(current))
    } catch (e) {
      return end(400, {
        error: e.message.replace(/(?:[a-z]:\\|\/Users\/)[^\n]*/gi, '（本地路径）').slice(0, 360),
      })
    }
  })
  let closed=false
  const dispose=()=>{
    if(closed)return
    closed=true
    work.close()
    const finish=()=>{try{app.close()}finally{release()}}
    if(!native.running.size&&!firmware.runs.size)finish()
    else Promise.allSettled([native.close(),firmware.close()]).finally(finish)
  }
  server.once('close',dispose)
  server.once('error',()=>{if(!server.listening)dispose()})
  if(!bound)server.listen(port, '127.0.0.1')
  return server
}
if (fileURLToPath(import.meta.url) === process.argv[1]) {
  process.argv.push('--no-browser')
  await import('../scripts/launch.mjs')
}
