import {fixtureAt,current,transition} from './workbench.mjs'
import {ask} from './scenarios.mjs'
import {logs,write,folder,check,running} from '../updates/helpers.mjs'
import {bundle} from '../../server/updates/release.mjs'
const {profile}=await fixtureAt('missing')
logs.build=bundle()
await running({profile},async origin=>{
  const v=await current(origin)
  const columns='ref,part,package,nominal,qty,fitted,stock,unit_fen,source,status,quote_id,quoted_at,expires_at'
  const csv=[columns,'C8,CL05A105KA5NQNC,C0402,1uF,3,yes,200,12,教学库存,denied,exercise_A,2026-01-01T00:00:00Z,'].join('\n')
  await v.call('import',{kind:'parts',name:'denied.csv',base64:Buffer.from(csv).toString('base64')})
  const t=await ask(await current(origin),'C8 每板用量是多少？')
  check('0.8.6-3','报价撤权仍可只查实装量，不返回库存或核算',t.reply.usage.count===3&&!t.reply.purchase&&!t.reply.calculation&&!JSON.stringify(t.reply).includes('stock'))
  const next=await transition(origin,'backup')
  const at=await next.update('backupInfo')
  const view=await next.update('viewBackup',{receipt:at.receipt})
  check('0.8.6-4','只读备份同样隐藏撤权报价',view.html.includes('无权查询')&&!view.html.includes('exercise_A'))
  check('0.8.6-4','SQLite 主动备份后保留原工程，独立查看器显示时间和只读提示',
    next.state.storage.kind==='sqlite'&&next.p.id===v.p.id&&!!at.at&&view.html.includes('上次备份 · 只读'))
})
logs.pass=true
write('result',logs)
console.log(folder)
