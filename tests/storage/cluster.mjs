// A new, password-protected local cluster, never a service or inherited client.
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync,mkdirSync,mkdtempSync,writeFileSync,unlinkSync,rmSync,realpathSync} from 'node:fs'
import {join,resolve,parse,sep} from 'node:path'
import {createServer} from 'node:net'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const read=f=>readFileSync(f,'utf8')
async function portForTest(){
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const number=server.address().port
  await new Promise(r=>server.close(r))
  return number
}
export async function isolatedPostgres({sample,keep=false}={}){
  const win=process.platform==='win32'
  const bin=process.env.BP_PG_TEST_BIN||(win?join(process.env.ProgramFiles,'PostgreSQL','16','bin'):'/usr/lib/postgresql/16/bin')
  // Use ASCII directory names even if libpq was built with a different code page.
  const parent=win?join(parse(process.cwd()).root,'BoardPilot-Temporary-Tests'):resolve('lab/runs')
  mkdirSync(parent,{recursive:true})
  const dir=mkdtempSync(join(parent,'pg16-')),data=join(dir,'cluster')
  const port=await portForTest()
  assert(port>1024&&![5432,7426].includes(port))
  const host='127.0.0.1',user='bp_'+randomBytes(7).toString('hex')
  const password=randomBytes(30).toString('hex')
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)))
  const tool=(name,args,extra={})=>{
    const executable=join(bin,name+(win?'.exe':''))
    try{
      return String(execFileSync(executable,args,{env:{...env,...extra},windowsHide:true,encoding:'utf8',timeout:55000,stdio:name==='pg_ctl'?'ignore':['ignore','pipe','pipe']})||'').trim()
    }catch(e){
      const sanitized=String(e.stderr||e.message).replaceAll(password,'[hidden]').replaceAll(user,'[role]')
      throw Error(name+' failed · '+sanitized.slice(-1100))
    }
  }
  const version=tool('postgres',['--version'])
  assert.match(version,/\b16\.\d+/)
  const log=join(dir,'instance.log'),pw=join(dir,'temporary.pass')
  const pidFile=join(data,'postmaster.pid')
  const owns=()=>{
    if(!existsSync(pidFile))return false
    const lines=read(pidFile).trim().split(/\r?\n/)
    return Number(lines[0])>0&&realpathSync(lines[1])===realpathSync(data)&&Number(lines[3])===port&&lines[5]===host
  }
  const stop=()=>{
    if(!existsSync(pidFile))return
    assert(owns(),'Refuse to signal any unrecognized instance')
    tool('pg_ctl',['-D',data,'-m','fast','-w','stop'])
    assert(!existsSync(pidFile))
  }
  const start=()=>{
    assert(!existsSync(pidFile))
    tool('pg_ctl',['-D',data,'-l',log,'-o','-h '+host+' -p '+port+' -c log_statement=none -c log_min_error_statement=panic -c log_connections=off -c max_connections=24 -c shared_buffers=24MB','-w','start'])
    assert(owns(),'Isolated loopback server not confirmed')
  }
  const dbName=name=>{
    assert(/^[a-z][a-z0-9_]{0,40}$/.test(name))
    return name
  }
  const psql=(database,sql)=>{
    assert(owns())
    return tool('psql',['-X','-qAtw','-v','ON_ERROR_STOP=1','-h',host,'-p',String(port),'-U',user,'-d',dbName(database),'-c',sql],
      {PGPASSWORD:password,PGCONNECT_TIMEOUT:'4',PGCLIENTENCODING:'UTF8',PGSSLMODE:'disable'})
  }
  const create=name=>{
    psql('postgres','CREATE DATABASE '+dbName(name)+' TEMPLATE template0 ENCODING \'UTF8\'')
    return {host,port,user,password,database:name}
  }
  const close=()=>{
    stop()
    if(!keep){
      const real=realpathSync(dir)
      assert(real.startsWith(realpathSync(parent)+sep+'pg16-')&&resolve(real)===resolve(dir)&&!existsSync(pidFile))
      rmSync(real,{recursive:true,force:false,maxRetries:3})
    }
    if(sample)sample.closed=true
  }
  try{
    writeFileSync(pw,password+'\n',{flag:'wx',mode:0o600})
    try{
      tool('initdb',['-D',data,'-U',user,'--pwfile='+pw,'--encoding=UTF8','--no-locale','--auth=scram-sha-256','--no-instructions'])
    }finally{unlinkSync(pw)}
    start()
    assert.equal(psql('postgres',"SELECT host(inet_server_addr()) || ':' || inet_server_port()"),host+':'+port)
    if(sample)Object.assign(sample,{version,port,loopbackOnly:true,isolated:true,closed:false})
    return {version,port,create,psql,stop,start,close}
  }catch(e){close();throw e}
}
