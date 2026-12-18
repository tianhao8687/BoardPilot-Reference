// A release can straddle two installations. Keep projects visible in the ordinary
// project list, but never splice database rows, attachments or approvals together.
import {join} from 'node:path'
import {historicalDraft} from '../storage/sqlite.mjs'
import {activeEngine,openPostgres} from '../storage/connection.mjs'
import {existsSync} from 'node:fs'
import {candidates,confirmLibrary,inspectLibrary,pathKey,sameLibrary,binding,dbFile} from './library.mjs'
import {readJSON,writeRecord,ensure} from './release.mjs'

const pointer=({path,identity,id})=>({path,identity,id})
export function projectIndex({profile,entry,autoIndex,anchor},store){
  const file=join(profile,'project-origins.json')
  const current=binding(profile)
  ensure(current&&pathKey(current.path)===pathKey(anchor||store.root),'工作台尚未完成核对，请刷新。')
  const root=pointer(current)
  const legacyLauncher=!entry&&(existsSync(file)||pathKey(root.path)===pathKey(join(profile,'data-v06')))
  const empty={projects:[],find:()=>null}
  if(!autoIndex&&!legacyLauncher)return empty
  const roots=existsSync(file)?readJSON(file).roots:[]
  if(current.predecessors?.length&&!roots.some(t=>sameLibrary(t,root))){
    const previous=roots.findIndex(t=>current.predecessors.some(a=>a.identity===t.identity))
    if(previous!==-1){roots[previous]=root;writeRecord(file,{roots})}
  }
  const summary=row=>{
    const engine=activeEngine(profile,row,current)
    if(!engine)return row.projects
    const db=openPostgres(engine)
    try{return db.perform('projects.list',[]).map(({id,name,slot,board,rev,variant})=>({id,name,slot,board,rev,variant}))}
    finally{db.close()}
  }
  const saved=[...roots]
  if(!saved.some(t=>sameLibrary(t,root)))saved.unshift(root)
  // A previous empty scan is not evidence that a removable disk stayed gone.
  // Recheck only known installations and validated siblings once per launch.
  const known=new Set(saved.map(t=>pathKey(t.path)))
  const {rows,issues}=candidates({profile,dir:entry||process.cwd(),current,old:current})
  let unavailable=issues.filter(a=>!known.has(pathKey(a.path))).length
  for(const row of rows){
    if(known.has(pathKey(row.path))||current.predecessors?.some(t=>sameLibrary(t,row)||pathKey(t.path)===pathKey(row.path)))continue
    saved.push(pointer(row))
    known.add(pathKey(row.path))
  }
  const overlaps=[]
  const entries=new Map(),projects=[],active=new Set(store.list().map(p=>p.id))
  let changed=saved.length!==roots.length||!existsSync(file)
  for(const ref of saved){
    if(sameLibrary(ref,root)){
      if(!ref.id){ref.id=root.id;changed=true}
      continue
    }
    try{
      const row=inspectLibrary(ref.path,{preview:true})
      ensure(sameLibrary(ref,row),'工程资料身份已变化。')
      const origin=confirmLibrary(row)
      const items=summary(origin)
      if(items.some(i=>active.has(i.id))&&!activeEngine(profile,origin,current))overlaps.push(origin)
      for(const item of items){
        if(active.has(item.id))continue
        if(entries.has(item.id)){
          entries.set(item.id,null)
          unavailable++
        }else{
          entries.set(item.id,origin)
          projects.push(item)
        }
      }
    }catch{unavailable++}
  }
  if(changed)writeRecord(file,{roots:saved})
  return {projects:projects.filter(p=>entries.get(p.id)),unavailable,
    drafts(project,thread){
      const answers=[]
      for(const origin of overlaps){
        if(!origin.projects.some(i=>i.id===project.id))continue
        try{
          const row=confirmLibrary(origin)
          const draft=historicalDraft(dbFile(row.path),project,thread)
          if(draft)answers.push(draft)
        }catch{/* Unavailable or changed copies must not replace the open text. */}
      }
      return answers
    },
    find(project){
      const row=entries.get(project)
      ensure(row,'项目不可用。请重新连接原磁盘，再重新启动。')
      const verified=confirmLibrary(row)
      ensure(summary(verified).some(p=>p.id===project),'项目位置发生变化。请重新启动。')
      return verified
    }}
}
