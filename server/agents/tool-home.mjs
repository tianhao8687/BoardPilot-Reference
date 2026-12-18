// Only these packaged Windows assets have been verified. Never learn trust
// from the user's first launch. Disable bundled skills even when they match.
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,readdirSync,readFileSync,realpathSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,isAbsolute,relative,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'

export const edition=Object.freeze({
  version:'0.179.0-alpha.5.1',
  binary:'3f3cf63676a1904bdaeebd3cfa55e6d112f81b3612f4eb1244ac6995a488a9bd',
  system:'7acff0db0c00309faefb3ab86f98a77c601751b401c1768cc436e8495a4ebbfe'
})
const hash=v=>createHash('sha256').update(v).digest('hex')
const deny=()=>{throw Error('SCOPE_DENIED · 专用目录、程序或内置资源未通过隔离检查。')}
const equal=(a,b)=>a.toLowerCase()===b.toLowerCase()
const folder=/^(?:skills|tmp(?:\/arg0-windows(?:\/codex-arg0[a-zA-Z0-9]{6})?)?|\.sandbox)$/
const runtime=/^(?:auth\.json|installation_id|(?:state_5|logs_2|goals_1|memories_1|queue_1)\.sqlite(?:-wal|-shm)?|\.sandbox\/sandbox\.\d{4}-\d\d-\d\d\.log)$/
const shim=/^tmp\/arg0-windows\/codex-arg0[a-zA-Z0-9]{6}\/(\.lock|apply_?patch\.bat)$/
const sameTree=(root,file)=>!relative(root,file).startsWith('..')&&!isAbsolute(relative(root,file))
const valid=(path,dir)=>{
 const s=lstatSync(path)
 if(s.isSymbolicLink()||dir!==s.isDirectory()||(!dir&&(!s.isFile()||s.nlink!==1))||
   !equal(realpathSync.native(path),resolve(path)))deny()
 return s
}
// Windows can report non-symlink reparse points as ordinary files. Check
// attributes without following any of them or accepting command fragments.
function nativeAttributes(root){
 const command="$ErrorActionPreference='Stop';function Test-PlainEntry([string]$p){$a=[IO.File]::GetAttributes($p);if($a -band 1024){exit 4};if($a -band 16){foreach($child in [IO.Directory]::EnumerateFileSystemEntries($p)){Test-PlainEntry $child}}};Test-PlainEntry $env:BP_CHECK_ROOT"
 execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
   ['-NoLogo','-NonInteractive','-NoProfile','-Command',command],
   {cwd:process.env.SystemRoot,env:{SystemRoot:process.env.SystemRoot,BP_CHECK_ROOT:root},windowsHide:true,stdio:'ignore',timeout:5000})
}
export function inspectHome(exe,value=process.env.BOARDPILOT_CODEX_TOOLS_HOME){
 if(process.platform!=='win32'||!exe||!value||!isAbsolute(value)||!(/^[a-z]:\\/i.test(value)))deny()
 const root=resolve(value)
 for(const personal of [process.env.CODEX_HOME,join(homedir(),'.codex')].filter(Boolean)){
   const p=existsSync(personal)?realpathSync.native(personal):resolve(personal)
   if(sameTree(root,p)||sameTree(p,root))deny()
 }
 valid(root,true)
 const system=[]
 let count=0,bytes=0
 function walk(path,key=''){
   for(const entry of readdirSync(path,{withFileTypes:true})){
     if(++count>200)deny()
     const name=key+entry.name,dir=entry.isDirectory(),file=join(path,entry.name)
     const stat=valid(file,dir)
     if(name.startsWith('skills/')){
       if(name.length>215||name.split('/').length>10||(bytes+=stat.size)>1000000)deny()
       system.push([name.slice(7),dir?'/':hash(readFileSync(file))])
     }else if(dir){
       if(!folder.test(name))deny()
     }else if(!runtime.test(name)){
       const match=name.match(shim)
       if(!match||stat.size>2048)deny()
       if(match[1]!=='.lock'&&readFileSync(file,'utf8')!=='@echo off\n"'+exe+'" --codex-run-as-apply-patch %*\n')deny()
     }
     if(dir)walk(file,name+'/')
   }
 }
 walk(root)
 system.sort(([a],[b])=>a<b?-1:a>b?1:0)
 if(existsSync(join(root,'skills'))&&hash(JSON.stringify(system))!==edition.system)deny()
 nativeAttributes(root)
 return root
}
export function verifiedProgram(exe){
 if(process.platform!=='win32'||!exe||!equal(realpathSync.native(exe),resolve(exe)))deny()
 const path=relative(join(process.env.ProgramFiles||'C:\\Program Files','WindowsApps'),exe)
 if(!/^OpenAI\.Codex_26\.1215\.2850\.0_x64__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i.test(path)||
   hash(readFileSync(exe))!==edition.binary)deny()
 return exe
}
