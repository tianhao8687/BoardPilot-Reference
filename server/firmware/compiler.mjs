import{spawn}from'node:child_process'
import{readFileSync,writeFileSync,mkdirSync,realpathSync,lstatSync,existsSync}from'node:fs'
import{resolve,join,dirname,delimiter,isAbsolute}from'node:path'
import{fileURLToPath}from'node:url'
import{sha}from'../eda.mjs'
import{check}from'../../core/sources.mjs'
import{jsonHash}from'../agents/facts.mjs'
const trusted=fileURLToPath(new URL('./f103/',import.meta.url))
const suffix=process.platform==='win32'?'.exe':''
const names=['gcc','objcopy','readelf']
export const sources=()=>Object.fromEntries(['monitor.c','memory.ld'].map(n=>[n,readFileSync(join(trusted,n))]))
export const digests=files=>Object.fromEntries(Object.entries(files).map(([k,b])=>[k,sha(b)]))
export function installed(){
 const bin=process.env.BOARDPILOT_ARM_BIN||resolve('lab','arm','xpack-arm-none-eabi-gcc-15.2.1-1.1','bin')
 check(isAbsolute(bin)&&!/^[/\\]{2}/.test(bin),'本机工具目录应为绝对路径')
 const paths=Object.fromEntries(names.map(n=>[n,join(bin,'arm-none-eabi-'+n+suffix)]))
 for(const file of Object.values(paths))check(existsSync(file)&&lstatSync(file).isFile(),'BUILD_BLOCKED · 请在本机配置 BOARDPILOT_ARM_BIN，指向可信 GNU Arm Embedded 工具的 bin 目录')
 const hashes=digests(Object.fromEntries(names.map(n=>[n,readFileSync(paths[n])])))
 return {paths,profile:{driver:'GNU Arm Embedded',cpu:'cortex-m3',tools:hashes,sources:digests(sources()),format:'bp-f103.1'}}
}
const flags=['-std=gnu11','-mcpu=cortex-m3','-mthumb','-Os','-Wall','-Wextra','-Werror','-ffreestanding','-fno-builtin','-fno-unwind-tables','-fno-asynchronous-unwind-tables','-nostdlib','-nostartfiles','-nostdinc','-ffunction-sections','-fdata-sections','-fno-ident','-fno-common','-fno-stack-protector','-save-temps=obj']
const fold=s=>process.platform==='win32'?s.toLowerCase():s
function create(root,id){
 const path=resolve(root,'firmware-work')
 mkdirSync(path,{recursive:true})
 check(fold(realpathSync.native(path))===fold(path)&&!lstatSync(path).isSymbolicLink()&&/^[a-f0-9-]{36}$/.test(id),'UNSAFE_TREE · 编译目录或编号不安全')
 const dir=join(path,id)
 mkdirSync(dir)
 check(fold(realpathSync.native(dir))===fold(dir)&&!lstatSync(dir).isSymbolicLink(),'UNSAFE_TREE · 工作副本不能使用链接')
 return dir
}
async function run(path,args,cwd,signal){
 const env={TMP:cwd,TEMP:cwd,TMPDIR:cwd,LANG:'C',LC_ALL:'C',SOURCE_DATE_EPOCH:'946684800',PATH:dirname(path)}
 if(process.platform==='win32'){
   env.SystemRoot=process.env.SystemRoot
   env.WINDIR=env.SystemRoot
   env.PATH+=delimiter+join(env.SystemRoot,'System32')
 }else env.PATH+=delimiter+'/usr/bin'+delimiter+'/bin'
 return new Promise((done,reject)=>{
    const child=spawn(path,args,{cwd,env,shell:false,windowsHide:true,timeout:18000,signal,stdio:['ignore','pipe','pipe']})
    let log='',tooLong=false
    const collect=b=>{if(log.length<65536)log+=b.toString('utf8');else{tooLong=true;child.kill()}}
    child.stdout.on('data',collect);child.stderr.on('data',collect)
    child.on('error',reject)
    child.on('close',(code,reason)=>done({code:tooLong?-1:code,reason,text:log.replaceAll(cwd,'<build>').replaceAll(dirname(path),'<toolchain>').slice(0,8000)}))
 })
}
export async function compile(root,j,material,signal,progress){
 const {profile,paths}=installed()
 check(jsonHash(profile)===jsonHash(j.plan.profile),'STALE_BASE · 编译器或内置程序已经变化')
 const dir=create(root,j.id),header=Buffer.from(material.next)
 check(sha(header)===j.plan.input.result,'STALE_BASE · 配置摘要已变')
 const input={...sources(),'board.h':header}
 check(Object.entries(profile.sources).every(([n,h])=>sha(input[n])===h),'STALE_BASE · 固定工程内容变化')
 for(const [name,b] of Object.entries(input))writeFileSync(join(dir,name),b,{flag:'wx'})
 const read=name=>readFileSync(join(dir,name))
 const log=[]
 async function step(name,args){
   check(!signal.aborted,'REVOKED · 已撤销构建')
   const r=await run(paths[name],args,dir,signal)
   log.push({name,args,...r})
   progress(log)
   if(r.code!==0)throw Object.assign(Error('BUILD_FAILED · '+name+' 未通过，请查看编译日志并重新批准'),{buildLog:log})
   return r.text.trim()
 }
 const target=material.input.key
 check(['BP_I2C1','BP_I2C2'].includes(target),'UNSUPPORTED_CONFIG · 目标不在许可范围')
 const version=await step('gcc',['-dumpfullversion'])
 check(await step('gcc',['-dumpmachine'])==='arm-none-eabi','BUILD_BLOCKED · 需要 arm-none-eabi 编译器')
 await step('gcc',[...flags,'-D'+target+'=1','-c','monitor.c','-o','monitor.o'])
 await step('gcc',['-mcpu=cortex-m3','-mthumb','-nostdlib','-nostartfiles','monitor.o','-T','memory.ld','-Wl,--build-id=none,--gc-sections,-Map=monitor.map','-o','monitor.elf'])
 await step('objcopy',['-O','binary','monitor.elf','monitor.bin'])
 await step('objcopy',['--dump-section','.bp_pins=pin-map.txt','monitor.elf','checked.elf'])
 const report=await step('readelf',['-h','-S','monitor.elf'])
 const elf=read('monitor.elf'),bin=read('monitor.bin')
 const active=read('pin-map.txt').toString('ascii').replace(/\x00$/,'')
 const proof=material.input.proof
 const expected=proof.device+':'+proof.controller+':'+proof.pins.map(t=>t.signal+'='+t.port).join(':')
 check(elf.length>80&&elf.readUInt32LE(0)===0x464c457f&&elf.readUInt16LE(18)===40&&elf[4]===1&&elf[5]===1&&
   bin.length>320&&bin.length<=65536&&bin.readUInt32LE(0)===0x20005000&&bin.readUInt32LE(4)===elf.readUInt32LE(24)&&
   (bin.readUInt32LE(4)&1)===1&&bin.readUInt32LE(4)<0x08000000+bin.length&&bin.readUInt32LE(4)>=0x08000000&&
   active===expected&&bin.includes(Buffer.from(expected+'\x00'))&&report.includes('.bp_pins'),'VERIFY_FAILED · ELF、复位向量或引脚段与实际硬件不符')
 for(const [n,b] of Object.entries(input))check(sha(read(n))===sha(b),'STALE_BASE · 编译过程中输入改变')
 const artifacts={...input,'monitor.elf':elf,'monitor.bin':bin,'monitor.map':read('monitor.map'),'pin-map.txt':Buffer.from(active+'\n'),'readelf.txt':Buffer.from(report+'\n'),'compile.json':Buffer.from(JSON.stringify(log,null,2))}
 return {artifacts,version,log,active,linked:true,flashed:false,communication:null}
}
