import {Worker,MessageChannel,receiveMessageOnPort} from 'node:worker_threads'
import {createHash} from 'node:crypto'

const offline='PostgreSQL 已断开或不可用。仍绑定原数据库，未切换到 SQLite。请恢复服务后重启工作台，核对最后一次保存。'
const reasons={
  '28P01':'PostgreSQL 认证失败，请检查用户名和密码。',
  '28000':'PostgreSQL 拒绝登录，请检查账号与访问权限。',
  '3D000':'目标数据库不存在。请先建立单独的空数据库。',
  '42501':'PostgreSQL 权限不足。请核对目标库的连接和建表权限。',
  '23505':'记录已经存在，本次写入没有重复生效。',
  '23503':'关联记录不完整，已阻止写入。',
  '55P03':'资料正在被其他连接修改，请重新读取后继续。',
  '40001':'另一连接已保存新版本，请刷新后核对。',
  '42P07':'目标已包含同名记录，未覆盖。',
  '42P01':'PostgreSQL 资料结构不完整，请核对目标身份或从独立备份恢复。',
  'ERR_MODULE_NOT_FOUND':'缺少 PostgreSQL 驱动，请按随附锁文件安装依赖。',
}
export function pgError(code){
  const lost=/^(?:ECONN|ETIMED|57P0|08|PG_FAILURE|57014)/.test(code)
  return Object.assign(Error(reasons[code]||(lost?offline:'PostgreSQL 无法完成操作。请核对资料和数据库状态。')+' ['+code+']'),{code,lost})
}
export function configOf(input){
  const {host,port,user,database,password}=input||{}
  const valid=s=>typeof s==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(s)
  if(host!=='127.0.0.1'||!Number.isInteger(port)||port<1024||port>65535||
     !valid(user)||!valid(database)||/^(postgres|template[01])$/i.test(database)||
     typeof password!=='string'||!password||password.length>1024||password.includes('\0'))
    throw Error('请输入本机端口、独立数据库名、用户名和密码。名称请用字母、数字或下划线。')
  return {host,port,user,database,password}
}
export class PgChannel{
  constructor(input){
    const config=configOf(input)
    const {port1,port2}=new MessageChannel()
    const signal=new SharedArrayBuffer(4)
    this.flag=new Int32Array(signal)
    this.port=port1
    this.worker=new Worker(new URL('./pg-worker.mjs',import.meta.url),{workerData:{port:port2,signal,config},
      transferList:[port2],execArgv:[],env:{SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH||''}})
    this.worker.on('error',()=>{this.lost=true})
    this.worker.unref()
    port1.unref()
    try{this.call({type:'connect'})}catch(e){this.destroy();throw e}
  }
  call(request){
    if(this.lost||!this.worker)throw pgError('08006')
    Atomics.store(this.flag,0,0)
    this.port.postMessage(request)
    const timeout=request.type==='connect'?8500:request.type==='close'?2500:29000
    if(Atomics.wait(this.flag,0,0,timeout)==='timed-out'){
      this.destroy()
      throw pgError('ETIMEDOUT')
    }
    const result=receiveMessageOnPort(this.port)?.message
    if(!result||result.error){
      const err=pgError(result?.error||'08006')
      if(err.lost)this.lost=true
      throw err
    }
    return result
  }
  query(text,values=[]){return this.call({type:'query',text,values})}
  one(text,...args){return this.query(text,args).rows[0]}
  all(text,...args){return this.query(text,args).rows}
  begin(){
    this.query('BEGIN')
    try{this.query("SELECT pg_advisory_xact_lock(115395,hashtext(current_database()))")}
    catch(e){this.rollback();throw e}
  }
  rollback(){if(!this.lost)this.query('ROLLBACK')}
  commit(){if(this.query('COMMIT').command!=='COMMIT')throw pgError('25P02')}
  destroy(){
    this.lost=true
    this.port.close()
    this.worker?.terminate()
    this.worker=null
  }
  close(){
    if(!this.lost&&this.worker)try{this.call({type:'close'})}catch{}
    this.destroy()
  }
  identity(){
    const t=this.one("SELECT current_database() AS db, current_user AS role, current_setting('server_version_num')::integer AS version, current_setting('server_encoding') AS encoding, oid, pg_postmaster_start_time()::text AS since FROM pg_database WHERE datname=current_database()")
    if(t.version<160000||t.encoding!=='UTF8')throw Error('请选择 PostgreSQL 16 或以上、UTF8 编码的数据库。')
    return {version:Math.floor(t.version/10000)+'.'+t.version%10000,
      stamp:createHash('sha256').update(JSON.stringify(t)).digest('hex')}
  }
  assertEmpty(){
    const row=this.one("SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_') OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='public') OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid WHERE n.nspname='public') OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON t.typnamespace=n.oid WHERE n.nspname='public') OR EXISTS (SELECT 1 FROM pg_extension WHERE extname<>'plpgsql') OR EXISTS (SELECT 1 FROM pg_publication) AS occupied, has_database_privilege(current_database(),'CREATE') AS writable")
    if(row.occupied)throw Error('目标不是空数据库，未复制或覆盖任何记录。请先准备独立空库。')
    if(!row.writable)throw pgError('42501')
  }
}
