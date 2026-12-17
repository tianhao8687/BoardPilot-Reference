import { generate } from '../scripts/coupon.mjs'
import { primary, second } from '../fixtures/kit.mjs'
import { session, cli } from './eda.mjs'
import { check } from '../core/sources.mjs'
import { join } from 'node:path'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { zipSync } from 'fflate'
import { finger, id, now } from './store.mjs'
import { importSource } from './project.mjs'
// Production must start without any acceptance fixtures. The independent test parser stays in tests/.
function readNet({ components }) {
  return Object.values(components).flatMap(({ props, pinInfoMap }) =>
    Object.values(pinInfoMap).filter(pin => pin.net).map(pin => pin.net + ' ' + props.Designator + '.' + pin.number),
  ).sort()
}
let running = false
export async function nativeExport(db, key, seq, options = {}) {
  const { uid = id(), progress = () => {}, signal } = options
  const step = (text, phase, proof) => {
    if (signal?.aborted) throw Error('已取消')
    progress(text, phase, proof)
  }
  const p = db.read(key)
  check(!running, '已有原生副本在生成，请稍后再试')
  check(
    p.seq === seq && p.g && !p.g.readOnly && ['K1', 'H1'].includes(p.kit),
    '仅支持当前已确认的练习板工作副本',
  )
  check(!p.pending || p.pending.state !== 'approved', '请先应用已批准的候选，或退回该候选')
  const kit = p.kit === 'K1' ? primary : second
  const events = []
  running = true
  try {
    step('准备独立的原生工程', 'before')
    const m = generate(kit, join(db.root, 'native', uid))
    const part = p.g.parts.find((r) => r.ref === p.g.ref)
    const tool = await cli(['format', 'validate', '--file', join(m.root, 'pcb', kit.doc + '.epcb2')])
    check(tool.ok, '原生格式检查失败')
    step('打开临时副本，按已应用的动作更新', 'prepared')
    let a,
      b,
      net,
      manufacturing = []
    await session(m, events, async (ctx) => {
      a = await ctx.inspect()
      if (signal?.aborted) throw Error('已取消')
      const port = a.parts.find((x) => x.id === part.id && x.ref === part.ref)
      check(port, '目标绑定失败')
      step('写入临时副本，等待保存回执', 'inflight', { doc: m.tab, ref: part.ref, x: part.x })
      if (Math.abs(port.x * 0.0254 - p.g.origin[0] - part.x) > 0.0005)
        check((await ctx.move(port, part.x + p.g.origin[0])).saved, '元件保存未核准')
      for (const key of p.g.parts.filter((c) => c.kind === 'key')) {
        const obj = check(
          a.parts.find((x) => x.id === key.id && x.ref === key.ref),
          '按键身份有误',
        )
        if (Math.abs(obj.x * 0.0254 - p.g.origin[0] - key.x) > 0.0005)
          check((await ctx.move(obj, key.x + p.g.origin[0])).saved, '按键保存未核准')
      }
      if (Math.abs(a.silk[0].x * 0.0254 - p.g.origin[0] - p.g.silk.x) > 0.0005)
        check((await ctx.move(a.silk[0], p.g.silk.x + p.g.origin[0], 'silk')).saved, '文字保存未核准')
    })
    step('关闭并重开，复核器件、钻孔与端点', 'saved')
    await session(m, events, async (ctx) => {
      b = await ctx.inspect()
      net = await ctx.sheet()
      step('读取练习板 BOM 和制造图层，禁止下单')
      manufacturing = await ctx.manufacturing()
    })
    step('核对差异并生成工程包')
    const order = (v, w) => v.id.localeCompare(w.id)
    check(
      finger(a.holes.sort(order)) === finger(b.holes.sort(order)) && a.parts.length === b.parts.length,
      '存在意外孔位或器件变化',
    )
    check(
      finger(readNet(a.nets)) === finger(readNet(b.nets)) &&
        finger(readNet(net)) === finger(readNet(b.nets)),
      '端点不符',
    )
    for (const part of p.g.parts) {
      const item = b.parts.find((v) => v.id === part.id)
      check(
        item &&
          item.ref === part.ref &&
          (item.angle - part.rotation) % 360 === 0 &&
          item.layer === 1 &&
          item.locked === part.locked &&
          Math.abs(item.x * 0.0254 - p.g.origin[0] - part.x) < 0.02 &&
          Math.abs(item.y * 0.0254 - p.g.origin[1] - part.y) < 0.02,
        '回读与预览不符 ' + part.ref,
      )
    }
    check(Math.abs(b.silk[0].x * 0.0254 - p.g.origin[0] - p.g.silk.x) < 0.02, '丝印回读不符')
    const report = {
      at: now(),
      uid,
      events,
      version: (await cli(['doctor'])).bridgeVersion,
      parts: b.parts,
      holes: b.holes,
      silk: b.silk,
      rules: b.rules,
      ratlines: b.rats,
      production: false,
    }
    const files = {
      'inspection.json': Buffer.from(JSON.stringify(report, null, 2)),
      'position.csv': Buffer.from(b.xy),
      'sch.enet': Buffer.from(JSON.stringify(net, null, 2)),
      'pcb.enet': Buffer.from(JSON.stringify(b.nets, null, 2)),
    }
    for (const entry of manufacturing)
      if (entry.bytes && ['bom', 'gerber'].includes(entry.kind))
        files[entry.kind === 'bom' ? 'bom.csv' : 'gerber.zip'] = Buffer.from(entry.bytes)
    for (const name of readdirSync(m.root, { recursive: true })) {
      const file = join(m.root, name)
      check(!lstatSync(file).isSymbolicLink(), '禁止外链')
      if (lstatSync(file).isFile() && /\.(eprj3|ecfg|epcb2|esch2)$/.test(file))
        files[kit.name + '/' + name.replaceAll('\\', '/')] = readFileSync(file)
    }
    const hash = db.put(Buffer.from(zipSync(files)))
    step('已回读，等待发布到工作台', 'verified', { hash })
    if (signal?.aborted) throw Error('已取消')
    db.update(key, seq, 'native', (current) => {
      current.native = {
        finger: finger(p.g),
        hash,
        at: now(),
        uid,
        version: report.version,
        ratlines: b.rats?.total ?? b.rats?.items?.length,
        outputs: Object.keys(files).filter((f) => !f.includes('/')),
      }
      importSource(db, current, 'placement', 'position.csv', files['position.csv'])
      importSource(db, current, 'drc', 'inspection.json', files['inspection.json'])
      current.externalRules = false
      return '仅练习板 · 新会话重开 ' + b.parts.length + ' 件 · DRC ' + b.rules.state
    })
    return key
  } catch (e) {
    if (!signal?.aborted) db.audit(key, 'native-error', '练习副本未发布，请检查重开结果 · ' + uid)
    throw e
  } finally {
    running = false
  }
}
