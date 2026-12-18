import {PgChannel,pgError} from './pg-channel.mjs'
import {statements} from './postgres-statements.mjs'
import {columns,schema,sessionSchema} from './postgres-schema.mjs'
import {ensure,hash} from '../updates/release.mjs'

const seqTables=['events','bp_events','bp_native_log']
const columnList=names=>names.map(v=>'"'+v+'"').join(',')
const noDDL=new Set(['installCore','installThreads','installLedger','installChecks','installFirmware','installNative','markCurrent'].map(k=>'schema.'+k))
export const rowHash=rows=>hash(JSON.stringify(rows))
// A pre-session database may be read for an offline backup before its
// first v0.8.16 startup. Never create tables from a read-only inspection.
function layout(channel){
  const tables=new Map()
  for(const {table_name,column_name} of channel.all("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='boardpilot' ORDER BY table_name,ordinal_position")){
    if(!tables.has(table_name))tables.set(table_name,[])
    tables.get(table_name).push(column_name)
  }
  for(const [name,actual] of tables){
    const names=name==='bp_workspace'?['token','library','revision','source']:Object.hasOwn(columns,name)?[...columns[name],'_bp_order']:null
    ensure(names&&JSON.stringify(names)===JSON.stringify(actual),'PostgreSQL 业务表或字段与当前版本不符，已停止。')
  }
  const legacy=!tables.has('bp_sessions')&&!tables.has('bp_session_turns')
  for(const name of Object.keys(columns))ensure(tables.has(name)||legacy&&['bp_sessions','bp_session_turns'].includes(name),
    'PostgreSQL 业务表不完整，未切换资料。')
  return tables
}
export function postgresRows(channel){
  const tables=layout(channel)
  const result={}
  for(const [table,names] of Object.entries(columns)){
    if(!tables.has(table)){result[table]=[];continue}
    const data=channel.all('SELECT '+columnList(names)+' FROM '+table+' ORDER BY _bp_order')
    result[table]=data.map(row=>names.map(k=>row[k]))
  }
  return result
}
export function compareRows(expected,actual){
  for(const k of Object.keys(columns)){
    ensure(expected[k].length===actual[k].length&&rowHash(expected[k])===rowHash(actual[k]),'核对 '+k+' 的行数、顺序或原文失败。未切换。')
  }
}
function insertRows(channel,rows){
  for(const [table,names] of Object.entries(columns)){
    const values=rows[table]
    for(let from=0;from<values.length;){
      const tuples=[],params=[]
      let size=0
      while(from<values.length&&tuples.length<150&&size<2e6){
        const row=values[from++]
        ensure(row.length===names.length,'备份字段与当前版本不一致')
        tuples.push('('+row.map(v=>{
          if(typeof v==='string')size+=v.length
          return '$'+params.push(v)
        }).join(',')+')')
      }
      channel.query('INSERT INTO '+table+'('+columnList(names)+') VALUES '+tuples.join(','),params)
    }
    if(seqTables.includes(table)&&values.length)
      channel.query("SELECT setval(pg_get_serial_sequence('"+table+"','seq'),(SELECT max(seq) FROM "+table+"),true)")
  }
}
export function stageDatabase(channel,{token,library,stamp},rows,fault=(_s)=>{}){
  channel.begin()
  try{
    ensure(channel.identity().stamp===stamp,'目标数据库身份变化，请重新验证。')
    channel.assertEmpty()
    channel.query('CREATE SCHEMA boardpilot')
    channel.query(schema)
    channel.query('CREATE TABLE bp_workspace(token TEXT PRIMARY KEY, library TEXT NOT NULL, revision INTEGER NOT NULL, source TEXT NOT NULL)')
    channel.query('INSERT INTO bp_workspace VALUES($1,$2,6,$3)',[token,library,rowHash(rows)])
    insertRows(channel,rows)
    fault('pg-copy')
    compareRows(rows,postgresRows(channel))
    ensure(channel.one("SELECT json FROM options WHERE key='boardpilot.library'")?.json===JSON.stringify(library),'工作区身份不符。')
    ensure(channel.one('SELECT version FROM bp_versions WHERE version=6')&&rows.projects.length,'未确认完整工程或版本。')
    fault('pg-verified')
  }catch(e){channel.rollback();throw e}
}
// Upgrade revocations are made on an offline checkpoint, then applied to the
// still locked database only after verifying the exact before and after bytes.
export function applyRetirement(channel,before,after){
  compareRows(before,postgresRows(channel))
  const keys={projects:'id',options:'key',bp_requirements:'id',bp_attempts:'id',bp_outbox:'attempt',
    bp_session_turns:'attempt',bp_grants:'id',bp_commands:'id',bp_native_plans:'id',bp_fw_runs:'id',bp_tool_checks:'id'}
  for(const [table,names] of Object.entries(columns)){
    if(rowHash(before[table])===rowHash(after[table]))continue
    if(table==='bp_provider'&&!after[table].length){
      channel.query('DELETE FROM bp_provider')
      continue
    }
    if(table==='events'&&after.events.length>before.events.length){
      ensure(rowHash(before.events)===rowHash(after.events.slice(0,before.events.length)),'原有历史发生变化，已停止。')
      insertRows(channel,{...Object.fromEntries(Object.keys(columns).map(k=>[k,[]])),events:after.events.slice(before.events.length)})
      continue
    }
    ensure(keys[table]&&before[table].length===after[table].length,'授权停用范围发生变化，已暂停升级。')
    const pk=keys[table],idx=names.indexOf(pk)
    for(const [i,row] of after[table].entries()){
      const old=before[table][i]
      if(rowHash(old)===rowHash(row))continue
      ensure(old[idx]===row[idx],'记录顺序已改变，未切换。')
      const sets=names.map((name,k)=>'"'+name+'"=$'+(k+1))
      channel.query('UPDATE '+table+' SET '+sets.join(',')+' WHERE '+pk+'=$'+(idx+1),row)
    }
  }
  compareRows(after,postgresRows(channel))
}
export class Postgres {
  kind='postgres'
  constructor(config,expected){
    const channel=this.channel=new PgChannel(config)
    try{
      const row=channel.one('SELECT token,library,revision FROM bp_workspace')
      ensure(row&&row.revision===6&&row.token===expected.token&&row.library===expected.library,
        'PostgreSQL 工作区身份不符。未切换数据源，请检查原服务。')
      const saved=channel.one("SELECT json FROM options WHERE key='boardpilot.library'")
      ensure(saved?.json===JSON.stringify(row.library)&&channel.one('SELECT id FROM projects LIMIT 1'),
        'PostgreSQL 业务数据不完整，未新建工程。')
      if(expected.exclusive)ensure(channel.one("SELECT pg_try_advisory_lock(115396,hashtext(current_database())) AS ok").ok,
        '另一工作台正在使用此 PostgreSQL 目标。请先保存并关闭原窗口。')
    }catch(e){channel.close();throw e}
  }
  begin(){this.channel.begin()}
  commit(){this.channel.commit()}
  rollback(){this.channel.rollback()}
  close(){this.channel.close()}
  pendingWrites(){
    return this.channel.one("SELECT EXISTS(SELECT 1 FROM bp_native_leases WHERE job IS NOT NULL) OR EXISTS(SELECT 1 FROM jobs WHERE state IN ('staged','checked')) AS leased, EXISTS(SELECT 1 FROM bp_attempts WHERE state IN ('sending','running','stopping')) OR EXISTS(SELECT 1 FROM bp_fw_runs WHERE state='building') OR EXISTS(SELECT 1 FROM bp_tool_checks WHERE state='running') AS running")
  }
  perform(name,args){
    if(this.channel.lost)throw pgError('08006')
    if(name==='schema.installLedger'&&!layout(this.channel).has('bp_sessions'))this.channel.query(sessionSchema)
    if(noDDL.has(name))return
    const def=statements[name]
    ensure(def,'未找到 PostgreSQL 业务操作')
    const [op,sql]=def
    if(name==='threads.finishPlan'){
      const t=this.channel.one('SELECT ui FROM bp_threads WHERE id=$1 AND version=$2',args[2],args[3])
      if(!t)return {changes:0}
      args.push(JSON.stringify({...JSON.parse(t.ui),draft:'',refs:[]}))
    }
    const result=this.channel.query(sql,args)
    if(op==='sql')return {changes:result.changes}
    for(const row of result.rows)delete row._bp_order
    return op==='one'?result.rows[0]:result.rows
  }
}
