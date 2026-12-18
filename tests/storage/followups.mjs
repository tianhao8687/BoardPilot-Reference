// npm run verify:followups. Same signed upgrade and exercise on both stores.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {cpSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {dir,folder,version,check,logs,running,official,write} from '../updates/helpers.mjs'
import {bundle,unpack,verifyFolder} from '../../server/updates/release.mjs'
import {isolatedPostgres} from './cluster.mjs'
import {fixtureAt,transition} from './workbench.mjs'
import {originalCase,matrix,reopen,changes,interfaceCheck} from './estimates.mjs'

Object.assign(process.env,{BOARDPILOT_OFFLINE:'1',BOARDPILOT_EDA:'off',BOARDPILOT_CODEX:'off',BOARDPILOT_NO_BROWSER:'1'})
for(const key of ['DATA','PROFILE','INSTALLS','CATALOG_PORT','PAIR_QUOTES','WB_GATEWAY','ARM_BIN','CODEX_TEST'])delete process.env['BOARDPILOT_'+key]
console.log('evidence',folder)
try{
  logs.build=bundle()
  verifyFolder(dir,version)
  const git=(...args)=>execFileSync('git',args,{cwd:dir,maxBuffer:32e6,windowsHide:true})
  const sha=git('rev-parse','refs/tags/v0.8.3^{commit}').toString().trim()
  const old=unpack(git('archive','--format=zip',sha),folder,'0.8.2','0.8.3')
  logs.previous={version:old.version,sha}
  cpSync(join(dir,'node_modules'),join(old.dir,'node_modules'),{recursive:true})
  const {zip}=official()
  const results={}
  for(const kind of ['sqlite','postgres']){
    const pg=kind==='postgres'
    const {profile}=await fixtureAt('study-'+kind)
    const cluster=pg?await isolatedPostgres({sample:logs.instance={}}):null
    try{
      await running({profile,dir:old.dir},async origin=>{
        if(pg)await transition(origin,'postgres',cluster.create('followups'))
        await originalCase(origin,kind,zip,version)
      })
      const receipt=await running({profile},origin=>matrix(origin,kind))
      results[kind]=receipt.rows
      await running({profile},async origin=>{
        await reopen(origin,kind,receipt)
        await interfaceCheck(origin,kind)
        await changes(origin,kind)
      })
      if(pg){
        const total=cluster.psql('followups',"SELECT count(*) FROM boardpilot.bp_requests WHERE body::json->'estimate' IS NOT NULL")
        check('E4','独立 psql 读回，接口和界面各只生成一笔后续委托',total==='2')
      }
    }finally{cluster?.close()}
  }
  assert.deepEqual(results.sqlite,results.postgres)
  check('E1','两端同一报价文件与 12 组输入，位号、单位数量、差额与出处逐条一致',results.sqlite.length===12)
  check('E4','临时实例已关闭，浏览器无外部调用或未处理异常',logs.instance.closed&&!logs.errors.length&&!logs.network.length)
  logs.pass=true
}catch(e){
  logs.pass=false
  logs.error=String(e.message).split('\n')[0].slice(0,250).replace(/bp_[a-f0-9]{14}|[a-f0-9]{60}/ig,'[redacted]')
  console.error(logs.error,e.stack.split('\n').filter(v=>v.includes('.mjs:')).map(v=>v.slice(v.lastIndexOf('/')+1)).slice(0,6))
  process.exitCode=1
}finally{
  write('result',logs)
  console.log(logs.pass?'PASS':'FAIL',logs.checks.length,folder)
}
