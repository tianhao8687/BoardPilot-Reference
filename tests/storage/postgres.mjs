// npm run verify:postgres. Never use an existing cluster or environment login.
import {existsSync,readFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {isolatedPostgres} from './cluster.mjs'
import {operations} from './operations.mjs'
import {failures,recovery} from './resilience.mjs'
import {current} from './workbench.mjs'
import {PgChannel} from '../../server/storage/pg-channel.mjs'
import {statements} from '../../server/storage/postgres-statements.mjs'
import {statements as prior} from '../../server/storage/sqlite-statements.mjs'
import {schema} from '../../server/storage/postgres-schema.mjs'
import {verifyFolder,bundle,hash,readJSON,unpack} from '../../server/updates/release.mjs'
import {read,save} from './scenarios.mjs'
import {api,folder,dir,version,check,official,logs,write,running} from '../updates/helpers.mjs'

Object.assign(process.env,{BOARDPILOT_OFFLINE:'1',BOARDPILOT_EDA:'off',BOARDPILOT_CODEX:'off',BOARDPILOT_NO_BROWSER:'1'})
for(const key of ['DATA','PROFILE','INSTALLS','CATALOG_PORT','PAIR_QUOTES','WB_GATEWAY','ARM_BIN','CODEX_TEST'])delete process.env['BOARDPILOT_'+key]
function signed(){
  const manifest=verifyFolder(dir,version),lock=readJSON(join(dir,'package-lock.json'))
  const unpacked=unpack(official().zip,join(folder,'package'),'0.8.2',version)
  const required=['package-lock.json','package.json','scripts/upgrade.mjs','scripts/host.mjs','src/Storage.jsx',
    ...['connection','transfer','exchange','pg-channel','pg-worker','postgres','postgres-schema','postgres-statements'].map(n=>'server/storage/'+n+'.mjs')]
  const driver=lock.packages['node_modules/pg']
  check('P5','锁文件、驱动入口、迁移与恢复代码纳入签名包，解包后逐个复核',
    driver.integrity&&lock.packages[''].dependencies.pg===driver.version&&required.every(f=>manifest.files[f]===hash(readFileSync(join(unpacked.dir,f)))))
  logs.package={count:Object.keys(manifest.files).length,driver:driver.version,required}
}
function prepare(cluster){
  const c=new PgChannel(cluster.create('statements_test'))
  try{
    c.begin()
    c.query('CREATE SCHEMA boardpilot')
    c.query(schema)
    const list=Object.entries(statements)
    for(const [index,[name,[,sql]]] of list.entries()){
      try{c.query('PREPARE verify'+index+' AS '+sql)}catch(e){throw Error(name+' · '+e.message)}
    }
    check('P1','真实数据库全部预编译 '+list.length+' 个业务操作，覆盖 SQLite 仓储接口',
      Object.keys(prior).every(k=>k.startsWith('schema.')||statements[k])&&
      c.one("SELECT count(*) AS n FROM pg_prepared_statements WHERE name LIKE 'verify%'").n===list.length)
    c.rollback()
    c.assertEmpty()
  }finally{c.close()}
}
async function noService(){
  const path=process.env.PATH
  process.env.PATH=dirname(process.execPath)
  const profile=join(folder,'sqlite-offline')
  try{
    await running({profile},async origin=>{
      const call=await api(origin)
      const initial=await call('launch')
      check('P5','空白安装先进入欢迎页，不要求连接外部服务',initial.welcome&&!initial.p&&logs.instance.closed)
      await call('firstProject',null,0,{op:'question',draft:'刚打开'})
      const v=await current(origin)
      const text='无外部服务也能编辑'
      await save(v,text,v.group.thread.ui.target||'')
      const g=await read(v)
      check('P5','测试实例已停止，工具不可见，默认 SQLite 仍能离线启动并编辑',logs.instance.closed&&v.state.storage.kind==='sqlite'&&
        g.thread.id===v.group.thread.id&&g.thread.ui.draft===text&&!g.turns.length&&existsSync(join(profile,'data-v06','boardpilot.sqlite')))
    })
  }finally{process.env.PATH=path}
}
console.log('evidence',folder)
try{
  logs.build=bundle()
  signed()
  logs.instance={}
  const cluster=await isolatedPostgres({sample:logs.instance})
  try{
    prepare(cluster)
    await operations(cluster)
    await failures(cluster)
    await recovery(cluster)
  }finally{cluster.close()}
  await noService()
  check('P5','仅使用一次性实例，未连外网且无界面异常',logs.instance.closed&&logs.instance.isolated&&!logs.errors.length&&!logs.network.length)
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
