import {setupThreads}from'../server/threads.mjs'
import {install}from'../server/agents/ledger.mjs'
import { setup } from './support.mjs'
import { finger } from '../server/store.mjs'
import { sha } from '../server/eda.mjs'
export const keys = (t) => Object.fromEntries(t.c.db.list().map((r) => [r.id, finger(t.c.db.read(r.id))]))
export const stage = () => {
  const t = setup({ name: '便携记录仪', kit: 'K1', prepare: true })
  try {
    setupThreads(t.c.db)
    install(t.c.db)
    const main = t.key
    t.act('decide', { choice: 'defer', reason: '等面板图号' })
    const other = t.add({ name: '环境感知节点', rev: 'B', kit: 'H1', prepare: true })
    const sample = t.add({ name: '温度记录仪 · 复测', rev: 'B', kit: null, prepare: false })
    t.setKey(sample)
    for (const sid of ['B02', 'B01'])
      t.act('sample', { sample: sid, part: 'A', ref: 'C8', build: 'fw-b.3' })
    t.load('log', 'samples.csv', t.file('samples.csv'))
    t.act('rework', { sample: 'B01', part: 'B', build: 'fw-b.3', note: '本板更换 C8，原条件再测' })
    const lot = t.act('mountDemo', { mode: 'full', confirm: true })
    t.setKey(lot)
    t.act('mount', {
      base: t.v().analysis.mount.base,
      confirm: true,
      omit: ['C8'],
      qty: 500,
      batch: 'EVT-B',
      variant: '低功耗',
      reason: '装配文件独立核对',
    })
    const mismatch = t.act('mountDemo', { mode: 'negative', confirm: true })
    t.setKey(main)
    t.act('navigate', { page: 'decisions', selected: 'J3', signal: 'SDA' })
    const inputs = Object.fromEntries(
      ['cases.json', 'K1/before.json', 'samples.csv', 'mount/full.zip', 'mount/negative.zip'].map((f) => [
        f,
        sha(t.file(f)),
      ]),
    )
    return { t, main, other, sample, lot, mismatch, inputs }
  } catch (e) {
    t.stop()
    throw e
  }
}
