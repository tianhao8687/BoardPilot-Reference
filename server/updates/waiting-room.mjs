import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {parse} from 'node:path'
import {activeEngine,openPostgres} from '../storage/connection.mjs'
import {checkSource} from '../storage/transfer.mjs'
import {binding,inspectLibrary,sameLibrary,confirmLibrary} from './library.mjs'
import {latestBackup,readBackup,renderBackup,layout,localTime,noticeText} from './backup-view.mjs'

// This endpoint runs without the business service. It has no project commands,
// no task engine and no credential or path selection from the browser.
export async function waitingRoom({profile,port,open,previous,reason}){
  const address='127.0.0.1:'+port
  const nonce=randomBytes(24).toString('hex')
  const server=createServer()
  const drive=parse(previous.path).root
  let archive=null,reading=null,confirmed=false,attempt=0
  try{archive=latestBackup(profile,previous)}catch{}
  const approved=()=>{
    let pg
    try{
      const state=binding(profile)
      if(state?.session!==previous.session||!sameLibrary(state,previous))return false
      const row=inspectLibrary(previous.path,{preview:true})
      if(!sameLibrary(previous,row))return false
      confirmLibrary({...row,restored:true})
      const engine=activeEngine(profile,row,previous)
      if(engine?.token!==previous.engine)return false
      if(engine){checkSource(engine);pg=openPostgres(engine)}
      return true
    }catch{return false}finally{pg?.close()}
  }
  const landing=()=>layout('正在等待原工作区',
    '<section><p>'+noticeText(previous.engine?'正在等待原 PostgreSQL 连接。':'请接回原磁盘 '+drive+'，工作台会自动重试。')+
    '</p><small>'+noticeText(/身份/.test(reason)?'工作区身份未通过核对，原连接恢复前不会写入。':'核对通过后会自动打开上次使用的工程。')+'</small>'+
    '<p>原项目、草稿和设置均保留，不会自动切换到其他资料。</p></section>'+
    (archive?'<section>最近完整备份　'+noticeText(localTime(archive.at))+
      '<p>只读查看，不会改写工程、启用审批或重发任务。</p><form action="/backup" method="post" target="_blank">'+
      '<input type="hidden" name="access" value="'+nonce+'"><button>查看上次备份</button></form></section>':
      '<p>暂时没有核验通过的完整备份。请检查原磁盘、附件或备份目录。</p>')+
    '<script src="/wait.js"></script>')
  const poll=`setInterval(async()=>{try{const s=await fetch('/ready',{cache:'no-store'}).then(x=>x.json());if(s.ready)location.replace('/')}catch{}},1700)`
  let timer
  const done=Promise.withResolvers()
  const stop=retry=>{clearInterval(timer);done.resolve(retry)}
  const interrupt=()=>stop(false)
  server.on('request',async(req,res)=>{
    function end(code,type,content){
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
      res.end(content)
    }
    const reject=()=>end(403,'text/plain','当前仅可在本机查看。')
    const origin='http://'+address
    if(req.headers.host!==address||req.headers.origin&&req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')return reject()
    if(req.method==='GET'){
      if(req.url==='/')return end(200,'text/html',landing())
      if(req.url==='/ready')return end(200,'application/json',JSON.stringify({ready:false,reconnecting:true}))
      if(req.url==='/wait.js')return end(200,'text/javascript',poll)
    }
    if(req.method!=='POST'||req.url!=='/backup'||req.headers.origin!==origin||!archive)return reject()
    try{
      let form=''
      for await(const chunk of req){form+=chunk;if(form.length>256)return reject()}
      if(new URLSearchParams(form).get('access')!==nonce)return reject()
      reading??=readBackup(profile,archive).then(renderBackup)
      end(200,'text/html',await reading)
    }catch(e){
      reading=null
      end(409,'text/html',layout('备份未能打开',noticeText(e.message.includes('空间')?'磁盘空间不足。请腾出空间后重试。':'备份、附件或工作区身份变化。请重新核对。')+'原资料未动。'))
    }
  })
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  process.on('SIGINT',interrupt)
  process.on('SIGTERM',interrupt)
  try{
    open()
    timer=setInterval(()=>{
      if(!confirmed&&Date.now()>=attempt){
        confirmed=approved()
        if(confirmed)stop(true)
        attempt=Date.now()+3200
      }
    },1400)
    return await done.promise
  }finally{
    process.off('SIGINT',interrupt)
    process.off('SIGTERM',interrupt)
    clearInterval(timer)
    await new Promise(resolve=>server.close(resolve))
  }
}
