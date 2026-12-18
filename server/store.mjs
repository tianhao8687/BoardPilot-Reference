import {attested}from'./firmware/attestation.mjs'
import {WorkspaceStorage} from './storage/index.mjs'
import {afterSuccess} from './storage/transaction.mjs'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from './eda.mjs'
import { check } from '../core/sources.mjs'
import { randomUUID } from 'node:crypto'
export const now = () => new Date().toISOString(),
  id = () => randomUUID(),
  finger = (v) => sha(JSON.stringify(v) ?? 'undefined')
export class Store extends WorkspaceStorage {
  constructor(root,open) {
    super(root,open)
    try{
      for(const folder of ['objects','staged','review','quarantine'])
        mkdirSync(join(this.root,folder),{recursive:true})
      this.recover()
    }catch(e){this.close();throw e}
  }
  option(k, def) {
    const r = this.data.settings.read(k)
    return r ? JSON.parse(r.json) : def
  }
  set(k, d) {
    this.data.settings.write(k,d)
  }
  list() {
    return this.data.projects.list()
  }
  read(key) {
    const r = this.data.projects.read(key)
    check(r, '找不到工程，请重新绑定')
    const project=JSON.parse(r.json)
    if(project.fw?.name==='board.h'&&project.observation?.receipt&&project.files?.sch?.hash===project.observation.enet&&
       project.sch?.length&&!project.sch.some(t=>t.port)){
      try{return attested(this,project)}catch{/* Missing archived detail must not prevent reading the project. */}
    }
    return project
  }
  events(key) {
    return this.data.projects.events(key)
  }
  audit(key, kind, note, hash = '') {
    this.data.projects.record(key,now(),kind,note,hash)
  }
  put(bytes) {
    const hash = sha(bytes),
      file = join(this.root, 'objects', hash)
    if (!existsSync(file)) {
      const tmp = file + '.' + id()
      writeFileSync(tmp, bytes, { flag: 'wx' })
      renameSync(tmp, file)
    }
    check(sha(readFileSync(file)) === hash, '本地资料摘要不符，请从原文件重新导入')
    return hash
  }
  get(hash) {
    check(/^[0-9a-f]{64}$/.test(hash), '无效的资料标识')
    let bytes
    try { bytes = readFileSync(join(this.root, 'objects', hash)) }
    catch (e) {
      const why=e.code==='ENOENT'?'缺少原件':e.code==='EACCES'||e.code==='EPERM'?'没有读取权限':'不能读取本机资料'
      throw Error('MISSING_INPUT · '+why+' '+hash.slice(0,10)+'。请从完整备份恢复或重新导入同版资料。')
    }
    check(sha(bytes) === hash, '文件指纹不符，需重新导入')
    return bytes
  }
  save(p, kind, note) {
    return this.tx.join(()=>this.persistProject(p,kind,note))
  }
  persistProject(p, kind, note) {
    const old=p.seq
    this.tx.onRollback(()=>{p.seq=old})
    p.seq = old + 1
    const bytes = JSON.stringify(p)
    check(Buffer.byteLength(bytes) < 20 * 1024 * 1024, '工程数据超过原型容量，请拆分资料')
    if (old)
      check(
        this.data.projects.update(bytes,p.seq,p.id,old).changes,
        '工程已变化，请刷新后重新比较',
      )
    else this.data.projects.create(p.id,1,bytes)
    this.audit(p.id, kind, note, this.put(bytes))
    return p
  }
  update(key, seq, kind, fn) {
    return this.transaction(() => {
      const p = this.read(key)
      check(seq === p.seq, '基线已经变化，旧操作被拦截。请刷新并核对当前版本')
      return afterSuccess(fn(p),note=>this.save(p,kind,note||'记录更新'))
    })
  }
  jobPath(job, where) {
    return join(this.root, where, job.ticket + '.json')
  }
  publish(key, seq, token, fn, checkpoint = (_stage) => {}) {
    check(typeof token === 'string' && /^[0-9a-f]{64}$/.test(token), '无效审批')
    const prepared=this.transaction(()=>{
      const previous=this.data.copies.forApproval(token,key)
      if(previous){
        check(previous.state==='published','上次结果尚未确认，请查隔离记录，重新预览')
        return null
      }
      const p=this.read(key)
      check(seq===p.seq,'基线已经变化，请刷新')
      check(!this.data.copies.inProgress(key),'写队列繁忙，稍后重新读取')
      const {data,note}=fn(p)
      const bytes=JSON.stringify(data)
      const job={ticket:id(),project:key,seq,approval:token,hash:sha(bytes)}
      this.data.copies.stage(job.ticket,key,seq,token,job.hash)
      return {job,bytes,p,note}
    })
    if(!prepared)return this.read(key)
    const {job,bytes,p,note}=prepared
    checkpoint('before')
    const file = this.jobPath(job, 'staged')
    writeFileSync(file, bytes, { flag: 'wx', flush: true })
    checkpoint('unacknowledged')
    check(sha(readFileSync(file)) === job.hash, '工作副本写入异常')
    check(this.data.copies.check(job.ticket).changes===1,'副本状态已改变，暂停发布')
    renameSync(file, this.jobPath(job, 'review'))
    checkpoint('unpublished')
    return this.transaction(() => {
      const value = readFileSync(this.jobPath(job, 'review'))
      check(sha(value) === job.hash, '副本回读不同')
      p.copies.push({ ticket: job.ticket, hash: this.put(value), time: now(), note })
      check(this.data.copies.publish(job.ticket).changes===1,'审批已使用，禁止重复发布')
      return this.save(p, 'apply', note)
    })
  }
  recover() {
    for (const job of this.data.copies.interrupted()) {
      const from = ['staged', 'review'].map((k) => this.jobPath(job, k)).find((f) => existsSync(f))
      const state = from
        ? sha(readFileSync(from)) === job.hash
          ? job.state === 'checked'
            ? 'unpublished'
            : 'unacknowledged'
          : 'damaged'
        : 'before'
      if (from) renameSync(from, this.jobPath(job, 'quarantine'))
      this.transaction(() => {
        this.data.copies.quarantine(state,job.ticket)
        const p = this.read(job.project)
        if (p.pending?.approval === job.approval) {
          p.pending.state = 'quarantined'
          p.pending.approval = null
        }
        this.save(p, 'recovery', '中断点 ' + state + ' · ' + job.ticket + ' · 未发布，需重新预览')
      })
    }
    for (const { id: key } of this.list()) {
      const p = this.read(key)
      let changed = false
      for (const j of p.tasks)
        if (j.state === 'running') {
          j.state = 'paused'
          j.reason = '重启后等待复核，未自动重发'
          changed = true
        }
      if (changed) this.save(p, 'restart', '已暂停未完成任务')
    }
  }
}
