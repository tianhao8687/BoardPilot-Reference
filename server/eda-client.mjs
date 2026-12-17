// Inspect the Windows program as a signed file before calling any subcommand.
// Unknown clients must never open a GUI or an editor session as a side effect of detection.
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {isAbsolute,join,resolve} from 'node:path'
import {lstatSync,realpathSync,createReadStream} from 'node:fs'
const known=new Map()
export const testedVersion='4.1.126.e878aa07'
const allowedFile='4.1.126'
const inspectCode=String.raw`
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:BOARDPILOT_FILE)
$signature = Get-AuthenticodeSignature -LiteralPath $env:BOARDPILOT_FILE
$who = if ($signature.SignerCertificate) { $signature.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false) } else { "" }
[PSCustomObject]@{version=$info.ProductVersion; filename=$info.OriginalFilename; signer=$who; result=$signature.Status.ToString()} | ConvertTo-Json -Compress
`
const identity=p=>{
  const s=lstatSync(p)
  if(!s.isFile()||s.isSymbolicLink()||realpathSync.native(p).toLowerCase()!==resolve(p).toLowerCase())throw Error('请选择真实的客户端文件')
  return JSON.stringify([resolve(p),s.ino,s.size,s.mtimeMs,s.ctimeMs])
}
export async function executableInfo(exe,env){
 try{
   const key=identity(exe)
   if(known.has(key))return known.get(key)
   if(process.platform!=='win32'){
      // Only the published 4.1.126 Linux x64 image is admitted for a read-only doctor query.
      let verified=false
      if(process.platform==='linux'&&process.arch==='x64'&&lstatSync(exe).size===196984632){
         const hash=createHash('sha256')
         for await(const piece of createReadStream(exe))hash.update(piece)
         verified=hash.digest('hex')==='2272fce190ffbd71def6ed2c506d97b2ef035357051d5ed863da45771d730e2a'&&key===identity(exe)
      }
      const value={platform:process.platform,ok:false,verified,diagnostic:verified,version:verified?allowedFile:null,
         message:verified?'Linux 专业版只开放本机诊断。修改副本须用已核验的 Windows 版本。':'未核验当前系统的客户端文件，仍可使用离线资料。'}
      known.set(key,value)
      return value
   }
   if(!process.env.SystemRoot||!isAbsolute(process.env.SystemRoot))throw Error('系统环境不完整')
   const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
   const result=await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(inspectCode,'utf16le').toString('base64')],{
      windowsHide:true,timeout:17000,env:{...env,BOARDPILOT_FILE:resolve(exe)},encoding:'utf8',maxBuffer:128000
   })
   const v=JSON.parse(result.stdout.trim())
   if(identity(exe)!==key)throw Error('版本变化')
   const verified=v.result==='Valid'&&v.filename?.toLowerCase()==='lceda-pro.exe'&&v.signer==='深圳嘉立创科技集团股份有限公司'
   const ok=verified&&v.version===allowedFile
   const value={platform:'win32',version:verified?v.version:null,verified,ok,
      message:!verified?'无法核验客户端签名或程序身份，未执行。':ok?'已核验专业版程序文件。':'检测到专业版 '+v.version+'，本版仅验证 '+allowedFile+'。保留本机只读功能，未启动该程序。'}
   if(known.size>=5)known.clear()
   known.set(key,value)
   return value
 }catch{
   return {platform:process.platform,ok:false,verified:false,message:'无法只读核实专业版文件或签名。请检查客户端安装与 Windows PowerShell。未运行该文件。'}
 }
}
