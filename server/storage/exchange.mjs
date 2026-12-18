// SQLite is used as an offline, portable archive format. No shadow business DB
// is kept open, and no SQL from an archive is executed in a target database.
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {columns} from './postgres-schema.mjs'
import {statements} from './sqlite-statements.mjs'
import {ensure} from '../updates/release.mjs'

const names=cols=>cols.map(c=>'"'+c+'"').join(',')
export function sqliteRows(root){
  const path=join(root,'boardpilot.sqlite')
  const db=new DatabaseSync(path,{readOnly:true})
  try{
    db.exec('BEGIN')
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(x=>x.name)
    ensure(tables.every(name=>Object.hasOwn(columns,name)),'源库包含未识别的表，已停止复制。请使用匹配的新版。')
    ensure(tables.includes('bp_sessions')===tables.includes('bp_session_turns'),'会话表不完整，已停止复制。')
    const result={}
    for(const [table,cols] of Object.entries(columns)){
      result[table]=[]
      if(!tables.includes(table))continue
      const found=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name)
      ensure(JSON.stringify(cols)===JSON.stringify(found),'原资料字段不兼容，已停止复制。')
      const stmt=db.prepare('SELECT '+names(cols)+' FROM '+table+' ORDER BY rowid')
      stmt.setReturnArrays(true)
      result[table]=stmt.all()
    }
    return result
  }finally{db.close()}
}
export function saveArchiveRows(root,rows){
  const path=join(root,'boardpilot.sqlite')
  ensure(!existsSync(path),'归档不能覆盖已有资料')
  const db=new DatabaseSync(path)
  try{
    for(const name of ['installCore','installThreads','installLedger','installChecks','installNative','installFirmware'])
      db.exec(statements['schema.'+name][1])
    db.exec('BEGIN IMMEDIATE; PRAGMA user_version=6')
    db.exec('CREATE TABLE bp_upgrade_log(source TEXT PRIMARY KEY, at TEXT, oldVersion INTEGER, newVersion INTEGER, coverage TEXT);CREATE TABLE bp_legacy(kind TEXT, id TEXT, digest TEXT, PRIMARY KEY(kind,id))')
    for(const [table,cols] of Object.entries(columns)){
      const stmt=db.prepare('INSERT INTO '+table+'('+names(cols)+') VALUES('+cols.map(()=>'?').join(',')+')')
      for(const row of rows[table])stmt.run(...row)
    }
    db.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)')
  }finally{db.close()}
}
