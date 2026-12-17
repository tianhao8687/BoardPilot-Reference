import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {sha} from '../../server/eda.mjs'
import {write}from'../support.mjs'
import assert from 'node:assert/strict'
export const doc='evidence/refactor'
export function codeHash(){
 const all=['package.json','package-lock.json',...['server','core','src','services/workbuddy'].filter(root=>existsSync(root)).flatMap(root=>readdirSync(root,{recursive:true}).filter(x=>!x.split(/[\\/]/).includes('node_modules')&&/\.(?:css|jsx|mjs|c|ld)$/.test(x)).map(n=>join(root,n)))].sort()
 return sha(JSON.stringify(all.map(n=>[n.replaceAll('\\','/'),sha(readFileSync(n))])))
}
export function runLog(stage,name,cmd){
 const id=new Date().toISOString().replaceAll(/[:.]/g,'-')
 const folder=join(doc,stage,id+'-'+name)
 const base={at:new Date().toISOString(),command:cmd,version:JSON.parse(readFileSync('package.json')).version,
  environment:[process.platform,process.arch,process.version],code:codeHash(),reviewer:'BoardPilot 本机自动断言，未代替独立人员签字'}
 const items=[]
 async function test(id,fn){
   const o={...base,id,status:'未测',checks:[],actual:{}}
   const expect=(name,value)=>{assert.ok(value,name);o.checks.push(name)}
   try{
      await fn(expect,o.actual)
      o.status='通过'
   }catch(e){
     o.status=e.blocked?'受阻':'失败'
     o.error=e.message.slice(0,360);o.line=e.stack?.split('\n')[1]?.split('/').at(-1)
     if(!e.blocked)process.exitCode=1
   }
   console.log(o.status,id,o.checks.length,o.error||'')
   items.push(o)
   write(join(folder,id+'.json'),o)
   return o
 }
 function done(){write(join(folder,'index.json'),{...base,results:items.map(r=>[r.id,r.status,r.checks.length])});console.log(folder)}
 return {folder,test,done}
}
export function blocked(reason){throw Object.assign(new Error(reason),{blocked:true})}
