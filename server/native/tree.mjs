// Full local EDA folder. Separate from the deliberately reduced web viewer archive.
import{basename,dirname,isAbsolute,join,resolve,sep,relative}from'node:path'
import{openSync,closeSync,lstatSync,fstatSync,realpathSync,readdirSync,readFileSync,mkdirSync,writeFileSync,existsSync}from'node:fs'
import{setTimeout as wait}from'node:timers/promises'
import{memberName}from'../source-archive.mjs'
import{sha}from'../eda.mjs'
import{jsonHash}from'../agents/facts.mjs'
import{check}from'../../core/sources.mjs'
import{readEDADocuments}from'../../core/board.mjs'

export const capacity={files:600,bytes:90*1024*1024}
const fold=s=>process.platform==='win32'?s.toLowerCase():s
const allowed=/\.(?:eprj3|epcb2|esch2|evar|ecfg|epnl2|epanel|epanel2|epan2|enet|elib|esym|esym2|efoo|efoo2|emod|estp|efootprint|eprolib|step|stp|wrl|obj|mtl|png|jpg|jpeg|bmp|svg|json|csv|txt|md|ini|pdf|yaml|yml|xml|xlsx|zip|epsim|eblk|ecbb|lib|schlib|pcblib|edoc|epru|erule|esim|edat)$/i
const activeFile=/(?:^|\/)(?:\.git|\.env|\.ssh|auth\.json|\.codex|credentials?|secrets?|node_modules|\.config|.*\.(?:bat|exe|cmd|js|vbs|ps1|node|pfx|key|pem|dll|sh|lnk|url|py|html?))(?:$|\/)/i
function real(p,dir){
 const st=lstatSync(p)
 check(!st.isSymbolicLink()&&fold(realpathSync.native(p))===fold(resolve(p))&&
    (dir?st.isDirectory():st.isFile()&&st.nlink===1),'UNSAFE_TREE · 路径、链接、挂载点或硬链接未通过隔离检查')
 return st
}
export function normalizeEntry(path){
 check(typeof path==='string'&&isAbsolute(path)&&!/^[/\\]{2}/.test(path)&&/\.eprj3$/i.test(path)&&!path.slice(2).includes(':')&&path.length<=420&&!path.includes('\0'),'请提供本机 .eprj3 工程文件的完整绝对路径')
 const name=resolve(path)
 const dir=dirname(name)
 check(dir!==dirname(dir),'工程不能放在磁盘根目录')
 real(dir,true);real(name,false)
 return name
}
function revision(s){return [s.size,s.ino,s.dev,s.mtimeMs,s.ctimeMs].join('/')}
export function readTree(entry){
 entry=normalizeEntry(entry)
 const root=dirname(entry),names=new Set(),files=[],dirs=[],data=new Map()
 let bytes=0
 function walk(path,depth){
   check(depth<10,'工程层级超限')
   real(path,true)
   for(const ent of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
     const ref=join(path,ent.name),name=relative(root,ref).split(sep).join('/')
     check(name===memberName(name)&&!names.has(fold(name))&&!activeFile.test(name),'UNSAFE_TREE · 请使用只有工程资料的独立目录')
     names.add(fold(name))
     check(names.size<=capacity.files,'工程文件和目录超过 600 项')
     if(ent.isDirectory()){dirs.push(name);walk(ref,depth+1);continue}
     check(allowed.test(name),'UNSUPPORTED_FILE · 存在未识别的文件类型。请从客户端另存完整工程。')
     const st=real(ref,false)
     bytes+=st.size;check(bytes<=capacity.bytes,'完整工程超过 90 MiB')
     const fd=openSync(ref,'r')
     try{
       check(revision(st)===revision(fstatSync(fd)),'STALE_BASE · 文件在读取前变化')
       const b=readFileSync(fd)
       check(b.length===st.size&&revision(st)===revision(real(ref,false)),'STALE_BASE · 复制时源文件正在变化')
       files.push({name,hash:sha(b),size:b.length})
       data.set(name,b)
     }finally{closeSync(fd)}
   }
 }
 walk(root,0)
 check(files.filter(f=>/\.eprj3$/i.test(f.name)).length===1,'目录中必须有且只有一个 .eprj3 工程')
 const index=basename(entry),hash=jsonHash([index,dirs,files])
 return {entry,root,index,dirs,hash,pathKey:sha(fold(realpathSync.native(entry))),files,data,bytes}
}
export async function stableTree(entry,delay=230,between=null){
 const a=readTree(entry)
 if(between)await between(a)
 await wait(delay)
 const b=readTree(entry)
 check(a.hash===b.hash&&a.pathKey===b.pathKey,'STALE_BASE · 两次读取结果不同，请先完成保存并关闭源工程')
 return b
}
export function manifest(tree){const {files,dirs,index,bytes,hash,pathKey}=tree;return {files,dirs,index,bytes,hash,pathKey}}
export function copyTree(tree,base){
 check(isAbsolute(base)&&!existsSync(base)&&!fold(base).startsWith(fold(tree.root+sep)),'不能复用已有副本或嵌套在原工程中')
 real(dirname(base),true)
 mkdirSync(base)
 real(base,true)
 for(const name of tree.dirs)mkdirSync(join(base,...memberName(name).split('/')))
 for(const {name,hash}of tree.files){
    const dest=resolve(base,...memberName(name).split('/'))
    check(fold(dest).startsWith(fold(base+sep))&&sha(tree.data.get(name))===hash,'文件未包含在本次签收清单')
    real(dirname(dest),true)
    writeFileSync(dest,tree.data.get(name),{flag:'wx',flush:true})
 }
 const clone=readTree(join(base,tree.index))
 check(clone.hash===tree.hash&&clone.pathKey!==tree.pathKey,'副本未完整隔离')
 return clone
}

const expectKey=(value,why)=>check(value,'MISSING_DEPENDENCY · '+why)
export function readIndex(tree){
 const index=JSON.parse(tree.data.get(tree.index).toString('utf8').replace(/^\uFEFF/,''))
 check(index.format==='folder'&&index.profile,'只支持本机文件夹化工程')
 const p=index.profile, docs=new Map()
 const selected=new Map()
 for(const [name,b] of tree.data){
   if(!/\.(?:eprj3|esch2|epcb2|ecfg|epnl2|epan2|epanel2?|efoo2?|esym2?|json|ini|wrl|obj|mtl|xml|svg)$/i.test(name))continue
   const text=b.toString('utf8')
   if(/(?:file:[\\\/]{2,}|["'](?:[a-zA-Z]:[\\\/]|\\\\\\\\|(?:\.\.[\\\/])+)|"(?:externalFile|localPath|libraryPath|filePath|sourceFile|modelFile|resourceUrl|scriptUrl)"\s*:\s*"(?:https?:|\/))/i.test(text))throw Error('EXTERNAL_DEPENDENCY · 存在外部引用，无法确认副本独立性')
   for(const m of text.matchAll(/"(?:externalFile|localPath|libraryPath|filePath|sourceFile|modelFile|resourceUrl)"\s*:\s*"([^"]+)"/ig)){
      const ref=m[1].replaceAll('\\','/')
      expectKey(tree.data.has(ref)||tree.data.has(join(dirname(name),ref).split(sep).join('/')),'缺少本地依赖')
   }
   if(!/\.(?:ecfg|epcb2|esch2|epnl2|epan2|epanel2?)$/i.test(name))continue
   const part=readEDADocuments(text)
   for(const doc of part.values())if(['PCB','SCH','SCH_PAGE','PANEL','PANELIZATION','PANELIZE'].includes(doc.docType)){
     check(!selected.has(doc.uuid),'同一文档 UUID 出现多次，请整理工程')
     selected.set(doc.uuid,{name,doc})
   }
   docs.set(name,part)
 }
 for(const [label,type]of [['pcbs','PCB'],['schematics','SCH'],['sheets','SCH_PAGE'],['panels','PANEL']]){
   for(const [uuid,row]of Object.entries(p[label]||{})){
      const hit=selected.get(uuid)
      expectKey(uuid===row.uuid&&hit&&(type==='PANEL'?hit.doc.docType.startsWith('PANEL'):hit.doc.docType===type),'工程索引缺少文件或 ID 不匹配 · '+uuid.slice(0,24))
      if(row.board)expectKey(p.boards?.[row.board]?.uuid===row.board,'索引中的板卡丢失')
      if(row.schematic_uuid)expectKey(p.schematics?.[row.schematic_uuid]?.uuid===row.schematic_uuid,'原理图父文档丢失')
   }
 }
 return {index,docs,selected}
}
export function inspectTree(tree,identity){
 const {index,selected,docs}=readIndex(tree)
 const {doc,board}=identity
 const found=selected.get(doc)
 check(found&&index.profile.pcbs[doc]?.board===board&&index.profile.boards?.[board]?.uuid===board,'WRONG_BOARD · 工程不含选定板卡或同名 PCB')
 return inspectBoardAtoms(found,board,doc,docs.get(found.name),index)
}
export function inspectBoardSnapshot(p,bytes){
 const {board,g,index}=p
 const doc=g?.doc,name=p.files.geometry.name,digest=sha(bytes)
 check(board&&doc&&index?.board===board&&index?.doc===doc&&index.files.some(t=>t.hash===digest&&/\.epcb2$/i.test(t.path)),'WRONG_BOARD · 当前 PCB 与导入时的板卡不符')
 const bundle=readEDADocuments(bytes.toString('utf8'))
 const selected=bundle.get(doc)
 check(selected?.docType==='PCB','WRONG_BOARD · 未在此原件找到选定的 PCB')
 return inspectBoardAtoms({doc:selected,name},board,doc,bundle,index)
}
function inspectBoardAtoms(found,board,doc,bundle,index){
 const rows=[...found.doc.atoms.values()].filter(r=>r.value)
 const meta=rows.find(r=>r.type==='META')?.value
 check(meta?.board===board,'WRONG_BOARD · PCB 头与板卡不相符')
 const attrs=rows.filter(v=>v.type==='ATTR')
 const names=new Map(),footprints=new Map()
 for(const r of attrs){
   const a=r.value
   if(a.key==='Designator'){check(!names.has(a.parentId),'AMBIGUOUS_TARGET · 重复位号字段');names.set(a.parentId,a.value)}
   if(a.key==='Footprint')footprints.set(a.parentId,a.value)
 }
 const components=rows.filter(r=>r.type==='COMPONENT')
 const types={}
 for(const row of bundle.values())types[row.docType]=(types[row.docType]||0)+1
 for(const c of components){
    const id=footprints.get(c.id)||c.value.attrs?.Footprint
    if(id)expectKey(bundle.get(id)?.docType==='FOOTPRINT','存在未随板保存的封装，请先嵌入依赖')
    if(!names.has(c.id))names.set(c.id,c.value.attrs?.Designator)
    expectKey(names.get(c.id),'存在缺少位号的器件')
 }
 check(new Set(names.values()).size===names.size,'AMBIGUOUS_TARGET · 多个对象共享同一位号')
 return {name:found.name,board,doc,rows,bundle,components,names,footprints,types,index}
}
export function bindTree(tree,p){
 check(p.index?.files&&p.g?.doc&&p.index.doc===p.g.doc&&p.index.board===p.board,'MISSING_INPUT · 请先从完整嘉立创工程导入当前板卡')
 const idx=inspectTree(tree,{doc:p.g.doc,board:p.board})
 const root=p.index.files.find(v=>/\.eprj3$/i.test(v.path))?.path||''
 const prefix=root.slice(0,root.lastIndexOf('/')+1)
 for(const f of p.index.files){
    if(/\.enet$/i.test(f.path))continue
    check(f.path.startsWith(prefix)&&tree.files.some(v=>v.name===f.path.slice(prefix.length)&&v.hash===f.hash),'STALE_BASE · 该目录与看板中的工程原件不同，请导入新版')
 }
 check(tree.files.some(v=>v.name===idx.name&&v.hash===p.files.geometry.hash),'选中的 PCB 与资料版本不同')
 return idx
}
