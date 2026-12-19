// Offline editor substitute only. Use the unmodified multi-board teaching
// directory, the production native ledger, real files and an independent reread.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,cpSync} from 'node:fs'
import {resolve,join,dirname,sep} from 'node:path'
import {readTree,inspectTree,bindTree} from '../../server/native/tree.mjs'
import {NativeJobs} from '../../server/native/jobs.mjs'
import {engineAt} from './workbench.mjs'
import {folder} from '../updates/helpers.mjs'

function observed(idx,fault){
  const parts=idx.components.map(({id,value:v})=>({id,ref:idx.names.get(id),x:v.x,y:v.y,angle:v.angle,locked:v.locked,layer:v.layerId}))
  const texts=idx.rows.filter(r=>r.type==='STRING').map(({id,value:v})=>({id,text:v.text,x:v.x,y:v.y,angle:v.angle,layer:v.layerId,locked:v.locked}))
  const holes=idx.rows.filter(r=>r.value.hole).map(r=>r.id)
  const components=idx.rows.filter(r=>r.type==='PAD_NET').map(r=>[r.id,r.value.padNet])
  const bom='Designator,Count\n'+parts.map(v=>v.ref+',1').join('\n')
  const position='Designator,Mid X,Mid Y\n'+parts.map(v=>[v.ref,v.x*.0254+'mm',v.y*.0254+'mm'].join(',')).join('\n')
  return {parts,texts,holes,nets:{components},bom,position,
    drc:{state:'passed',totalCount:0,violations:[],failedItems:0},rats:{total:0,items:[],hasMore:fault==='incomplete'}}
}
export function host(ctx,db,p){
  const expected=ctx.pg?engineAt(ctx.profile).files:ctx.root
  assert(process.env.BOARDPILOT_OFFLINE==='1'&&ctx.profile.startsWith(folder+sep)&&db.root===expected&&resolve(expected).startsWith(ctx.profile+sep))
  const dir=join(ctx.profile,'directory-for-offline-reopen')
  const sample=resolve('fixtures/refactor/qwiic/project')
  const entry=join(dir,'th-node-qwiic.eprj3')
  const original=readTree(join(sample,'th-node-qwiic.eprj3')).hash
  cpSync(sample,dir,{recursive:true,errorOnExist:true,force:false})
  const source=readTree(entry)
  assert.equal(source.hash,original)
  const idx=bindTree(source,p)
  const path=join(dir,idx.name)
  const h={entry,path,idx,original,source,sample,writes:0,opens:0,reads:0,clock:Date.now(),fault:''}
  function verifyRoot(file){
    assert(resolve(file).startsWith(join(db.root,'native-copies')+sep))
    assert.notEqual(file,entry)
  }
  async function editor({entry:file,board,doc},audit,visit){
    verifyRoot(file)
    const tree=readTree(file)
    const after=tree.hash!==original
    const index=inspectTree(tree,{board,doc})
    h.opens++
    if(after&&h.fault==='reopen')throw Error('无法重开教学副本')
    let action=null
    return visit({
      async inspect(){h.reads++;return observed(index,after?h.fault:'')},
      async apply(op){
        assert(!action&&!after&&op.kind==='move_text')
        if(h.fault==='fail')throw Error('离线执行失败')
        const t=index.rows.find(r=>r.type==='STRING'&&r.id===op.id)
        assert(t&&t.value.text===op.name)
        action={t,op}
        return {ok:true}
      },
      async save(){
        assert(action&&!after)
        const {t,op}=action
        const target=join(dirname(file),index.name)
        verifyRoot(target)
        const lines=readFileSync(target,'utf8').split('\n')
        function replace(r,fields){
          const line=lines[r.line-1],offset=line.indexOf('||')+2
          assert(offset>1&&JSON.parse(line.slice(0,offset-2)).id===r.id)
          lines[r.line-1]=line.slice(0,offset)+JSON.stringify({...r.value,...fields})
        }
        if(h.fault==='unchanged')lines[t.line-1]+=' '
        else replace(t,Object.fromEntries(op.fields.map(k=>[k,op.to[k]/25.4])))
        if(h.fault==='extra'){
          const row=index.rows.find(r=>r.type==='COMPONENT'&&r.id!==op.id&&Number.isFinite(r.value.x))
          assert(row,'教学板缺少用于故障注入的器件')
          replace(row,{x:row.value.x+1})
        }
        if(h.fault==='net')replace(index.rows.find(r=>r.type==='PAD_NET'&&r.value.padNet),{padNet:'UNEXPECTED'})
        writeFileSync(target,lines.join('\n'))
        h.writes++
        return {doc,saved:true}
      }
    })
  }
  h.start=()=>new NativeJobs(db,null,{editor,clock:()=>h.clock,
    checkpoint:async(step,j)=>h.checkpoint?.(step,j),
    silkHost:{probe:async()=>({status:'ready',version:'offline-editor-replay'}),aliveAt:async path=>h.busy===path?[{busy:true}]:[]}})
  return h
}
