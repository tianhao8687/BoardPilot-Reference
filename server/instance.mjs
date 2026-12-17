// Match the same installation, workspace, code and capability settings.
// This prevents accidental reuse. It is not an OS user or service identity check.
import {createHash,createHmac,randomBytes} from 'node:crypto'
import {lstatSync,readFileSync,readdirSync,realpathSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'

function directory(dir){
 const full=realpathSync.native(dir)
 const stat=statSync(full,{bigint:true})
 if(!stat.isDirectory())throw Error('需要实际目录')
 return [process.platform==='win32'?full.toLowerCase():full,String(stat.dev),String(stat.ino)]
}
function build(){
 const hash=createHash('sha256')
 const files=['package.json','dist/index.html','dist/app.js','dist/app.css','dist/logo.svg']
 for(const dir of ['server','core']){
   for(const path of readdirSync(dir,{recursive:true}).sort()){
     if(/\.(?:mjs|c|ld)$/.test(path))files.push(join(dir,path))
   }
 }
 for(const file of files){
   const content=readFileSync(file)
   hash.update(JSON.stringify([file,content.length])).update(content)
 }
 return hash.digest('hex')
}
export function fingerprint(data){
 if(lstatSync(data).isSymbolicLink())throw Error('请使用实际工作目录')
 const config=['BOARDPILOT_OFFLINE','BOARDPILOT_EDA','BOARDPILOT_CODEX','BOARDPILOT_CODEX_TEST',
   'BOARDPILOT_WB_GATEWAY','BOARDPILOT_ARM_BIN','BOARDPILOT_PAIR_QUOTES','BOARDPILOT_CATALOG_PORT',
   'CODEX_HOME','BOARDPILOT_MODELS','BOARDPILOT_QWEN','BOARDPILOT_PHI'].map(k=>process.env[k]||'')
 const work=JSON.stringify([directory(data),directory(process.cwd())])
 const release=JSON.stringify([build(),process.version])
 const digest=key=>createHash('sha256').update(key).digest()
 const keys=[digest(work),digest(work+release),digest(work+release+JSON.stringify(config))]
 return nonce=>keys.map(k=>createHmac('sha256',k).update(nonce).digest('hex'))
}
export function probe(req,res,sign){
 const value=req.headers['x-boardpilot-probe']
 if(!/^[a-f0-9]{48}$/.test(value||'')){
   res.writeHead(400)
 }else{
   res.writeHead(204,{'X-BoardPilot-Match':sign(value).join('.')})
 }
 res.end()
}
async function verifyRunning(data,port){
 let message='端口已被其他服务或旧版本占用。'
 try{
   const origin='http://127.0.0.1:'+port
   const nonce=randomBytes(24).toString('hex')
   const r=await fetch(origin+'/',{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(1800),
     headers:{origin,'x-boardpilot-probe':nonce}})
   const value=r.headers.get('x-boardpilot-match')
   if(r.status===204&&/^[a-f0-9]{64}(?:\.[a-f0-9]{64}){2}$/.test(value||'')){
      message='端口上是另一份安装或资料目录。'
      const expected=fingerprint(data)(nonce)
      const seen=value.split('.')
      const diff=expected.findIndex((x,i)=>x!==seen[i])
      if(diff===-1)return
      if(diff===1)message='运行中的工作台与当前代码版本不同。'
      if(diff===2)message='运行中的工作台连接模式或模型测试设置不同。'
   }
 }catch{}
 throw Object.assign(Error(message+'未切换工程。请保留原窗口，使用独立目录和端口，或在保存后关闭原服务再启动。'),{code:'BP_PORT_MISMATCH'})
}

// Bind first. An occupied port must never open or migrate the requested database.
export async function reserve(data,port){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('端口应为 1024 到 65535')
 const server=createServer()
 try{
    server.listen(port,'127.0.0.1')
    await once(server,'listening')
    return server
 }catch(e){
    if(e.code!=='EADDRINUSE')throw e
    await verifyRunning(resolve(data),port)
    return null
 }
}
