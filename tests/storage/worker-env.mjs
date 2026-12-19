// Workers receive case-sensitive copies, even in Windows Node.
export function workerEnv(i){
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toLowerCase()!=='systemroot'))
 const name=i%2?'SystemRoot':'SYSTEMROOT'
 if(process.platform==='win32')env[name]=process.env.SystemRoot
 return {env,name}
}
export function verifyRoot(name){
 if(process.platform==='win32'&&(!process.env[name]||
    Object.keys(process.env).filter(k=>k.toLowerCase()==='systemroot').length!==1))throw Error('系统目录变量与测试要求不一致')
}
