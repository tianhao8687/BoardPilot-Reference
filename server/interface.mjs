import { unzipSync } from 'fflate'
import { check, clean, netDiff } from '../core/sources.mjs'
import { fixture, importSource, makeProject, scope } from './project.mjs'
import { sha } from './eda.mjs'
import { now } from './store.mjs'

export const matchesBlock = (p) =>
  !!p.block && Object.entries(p.block.sources).every(([kind, hash]) => p.files[kind]?.hash === hash)
export function useInterface(db, key, seq, d) {
  return db.transaction(() => {
    const src = db.read(key)
    check(src.seq === seq, '工程基线已变化')
    check(d.confirm === true, '需确认使用此自绘接口练习模块')
    const mode = d.mode
    const first = mode === 'base'
    check(first || mode === 'swap' || mode === 'disconnected', '未知模块')
    if (!first) {
      check(matchesBlock(src), '工程资料已变化，需在独立练习工程中对比')
      check(mode === 'swap' ? src.block.mode === 'base' : src.block.mode === 'swap', '版本顺序不符')
    }
    const catalog = JSON.parse(fixture('blocks/catalog.json')),
      ref = catalog.results[mode]
    const read = (name) => {
      const bytes = fixture('blocks/' + mode + '-' + name)
      check(sha(bytes) === ref.files[name], '模块证据与索引不符，停止导入')
      return bytes
    }
    const revision = first ? 'A' : mode === 'swap' ? 'B' : 'B-断线对照'
    const p = makeProject(db, {
      name: first ? clean(d.name, '工程名') : src.name,
      rev: revision,
      variant: '信号接口试验',
    })
    p.slot = '信号板'
    p.family = first ? p.id : src.family || src.id
    if (!first) {
      p.parent = src.id
      p.parentInputs = structuredClone(src.files)
      p.sourceSeq = src.seq
    }
    const archive = read('BP-Interface.zip')
    const files = unzipSync(archive)
    for (const [name, digest] of Object.entries(ref.source))
      check(files[name] && sha(files[name]) === digest, '原生资料缺失或版本不符')
    importSource(
      db,
      p,
      'geometry',
      'SignalBoard.epcb2',
      Buffer.from(files['BP-Interface/pcb/SignalBoard.epcb2']),
    )
    importSource(db, p, 'sch', 'SensorBus.enet', read('schematic.enet'), { page: 'SensorBus' })
    importSource(db, p, 'pcb', 'SignalBoard.enet', read('pcb.enet'), { page: 'SignalBoard' })
    importSource(db, p, 'source', 'BP-Interface.zip', archive)
    const rules = JSON.parse(read('rules.json'))
    check(rules.violations.length === ref.count && rules.strict === ref.strict, '原理图规则记录不一致')
    const countBefore = first ? null : src.block.rules.violations.length
    const delta = countBefore == null ? null : rules.violations.length - countBefore
    const sensor = Object.values(JSON.parse(read('schematic.enet')).components).find(
      (t) => t.props.Designator === 'U4',
    )
    check(sensor?.props.Device === ref.sensor.Device, '模块器件身份不一致')
    if (!first) {
      check(
        src.block.sensor.Footprint === ref.sensor.Footprint &&
          src.block.sensor.Symbol === ref.sensor.Symbol,
        '符号或封装已变',
      )
      if (mode === 'swap')
        check(
          src.block.sensor.Device !== ref.sensor.Device && netDiff(p.sch, p.pcb, p.board)?.length === 0,
          '替换未完成或网络不一致',
        )
    }
    p.block = {
      mode,
      when: catalog.at,
      from: !first ? scope(src) : null,
      sensor: ref.sensor,
      rules,
      delta,
      pcbRules: ref.pcbRules,
      ratlines: ref.ratlines,
      simulation: catalog.simulation,
      production: false,
      sources: Object.fromEntries(Object.entries(p.files).map(([key, v]) => [key, v.hash])),
    }
    p.plan.interfaces = ['SDA · U1.GPIO8 ↔ TP2.1 ↔ U4.SDA', 'SCL · U1.GPIO9 ↔ TP3.1 ↔ U4.SCL']
    p.plan.notes =
      'BoardPilot 自绘的双信号模块。接口为设计预期。没有真实电源、上拉、电气模型或可采购型号。需重新设计并实测。'
    p.decisions.unshift({
      at: now(),
      choice: 'module',
      scope: scope(p),
      source: 'BoardPilot · ' + ref.sha.slice(0, 12),
      reason: first
        ? '新建双信号练习板'
        : mode === 'swap'
          ? '保留符号与封装，U4 改为 BP-SEN-B'
          : '断开 SCL 作为负例，禁止生产',
    })
    db.save(p, 'module', p.decisions[0].reason)
    db.set('current', p.id)
    db.set('nav:' + p.id, {
      page: 'signals',
      selected: 'U4',
      signal: mode === 'disconnected' ? 'SCL' : 'SDA',
    })
    return p.id
  })
}
