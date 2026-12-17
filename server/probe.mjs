// Read a fixed SDK build receipt. Never run uploaded firmware, makefiles or shell commands.
import { readFileSync } from 'node:fs'
import { applyPatch } from 'diff'
import { zipSync } from 'fflate'
import { check, patchText, trace } from '../core/sources.mjs'
import { sha } from './eda.mjs'
import { now, finger } from './store.mjs'
const read = (name) => readFileSync('fixtures/pico/' + name)
const stamp = (p) =>
  finger([
    p.id,
    p.rev,
    p.variant,
    p.board,
    p.files.sch?.hash,
    p.files.pcb?.hash,
    p.files.fw?.hash,
    p.fw.target,
    p.keep,
    p.g?.doc,
  ])
const mux = (sda, scl) => ({
  sda,
  scl,
  valid: [0, 4, 8, 12, 16, 20, 24, 28].includes(sda) && scl === sda + 1,
})
const sourceFiles = ['board_config.h', 'CMakeLists.txt', 'main.c', 'NOTES.md']
const names = [
  ...sourceFiles,
  'build.json',
  'PICO_SDK_LICENSE.txt',
  'COPYING.NEWLIB',
  'COPYING.LIBGLOSS',
  'COPYING3',
  'COPYING.RUNTIME',
  'bp_probe.elf',
]
export function probeView(p) {
  const build = JSON.parse(read('build.json'))
  const before = mux(build.originalMux.SDA, build.originalMux.SCL)
  const after = mux(build.patchedMux.SDA, build.patchedMux.SCL)
  const label = 'RP2040-' + build.patched.elf.slice(0, 12)
  const basis = stamp(p)
  const current = p.probe && p.probe.input === basis && p.probe.elf === build.patched.elf
  const mapped = trace(p)
  let reason = ''
  if (!p.kit || p.kit !== 'K1' || p.block || p.rev !== 'B') reason = '只可关联 K1 的 Rev.B 练习板'
  else if (p.keep !== 'pcb' || p.fw.target !== 'Rev.C draft')
    reason = '需选择保留硬件并使用 K3 的 Rev.C draft 目标'
  else if (p.files.fw?.hash !== build.before['board_config.h'] || p.fw.name !== 'board_config.h')
    reason = '源头文件与参考构建不一致'
  else if (
    !['SDA', 'SCL'].every((name, i) => {
      const row = mapped.find((t) => t.name === name)
      return (
        row?.mismatch &&
        row.pin === 8 + i &&
        row.value === 9 - i &&
        row.tests.length === 1 &&
        row.tests[0] === 'TP' + (2 + i) &&
        row.ends.some((t) => t.ref === 'U1' && t.pin === 'GPIO' + (8 + i))
      )
    })
  )
    reason = '两侧网表、引脚或测试点不匹配'
  return {
    input: basis,
    id: label,
    elf: build.patched.elf,
    original: build.original.elf,
    before,
    after,
    source: build.source,
    tools: build.tools,
    state: current && !reason ? 'bound' : p.probe ? 'stale' : 'unbound',
    compiled: build.pass && build.patched.compiled,
    physical: 'unchecked',
    reason,
    allowed: !reason && !current,
    production: false,
  }
}
export function packFirmware() {
  const source = Object.fromEntries(names.map((n) => [n, read(n)])),
    record = JSON.parse(source['build.json'])
  const elf = source['bp_probe.elf']
  check(
    record.pass &&
      record.sdk.startsWith('pico-sdk-') &&
      record.platform === 'rp2040' &&
      record.bus === 'I2C0' &&
      !record.flashed &&
      !record.production,
    '没有可用的参考构建',
  )
  check(
    sha(elf) === record.patched.elf &&
      elf.subarray(0, 6).toString('hex') === '7f454c460101' &&
      elf.readUInt16LE(16) === 2 &&
      elf.readUInt16LE(18) === 40,
    'ARM 构建摘要或目标不一致',
  )
  for (const f of sourceFiles)
    check(
      sha(source[f]) === record.after[f] &&
        (f === 'board_config.h' || record.before[f] === record.after[f]),
      '工程源文件超出允许变动范围',
    )
  return Buffer.from(zipSync(source, { level: 6, mtime: new Date('2025-05-02T00:00:00Z') }))
}
export function bindProbe(db, p, d) {
  const meta = probeView(p)
  check(d.confirm === true && d.input === meta.input && d.elf === meta.elf, '请先核对目标、文件和构建摘要')
  check(meta.allowed, meta.reason || '已经关联此构建')
  const changed = applyPatch(p.fw.text, patchText(p))
  check(
    meta.compiled &&
      meta.after.valid &&
      typeof changed === 'string' &&
      read('board_config.h').equals(Buffer.from(changed)),
    'K3 补丁与已构建文件不一致',
  )
  const hash = db.put(packFirmware())
  p.probe = {
    id: meta.id,
    at: now(),
    hash,
    elf: meta.elf,
    input: meta.input,
    acceptedFile: 'board_config.h',
    original: p.files.fw.hash,
    patched: sha(changed),
    sourceTarget: p.fw.target,
    referenceBoard: 'pico',
    mcu: 'RP2040',
    peripheral: 'I2C0',
    physical: 'unchecked',
    production: false,
  }
  p.decisions.unshift({
    choice: 'linkProbe',
    source: meta.id,
    reason: '只关联独立构建副本，源头文件未改，样机通信未检查',
    at: now(),
  })
  return '核对并关联 ' + meta.id + ' · 未烧录'
}
