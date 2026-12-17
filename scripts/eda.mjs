import { generate } from './coupon.mjs'
import { primary, second } from '../fixtures/kit.mjs'
import { session, cli, cliPath, sha } from '../server/eda.mjs'
import { report, placement } from '../tests/native-check.mjs'
import { writeFileSync, readFileSync, mkdirSync, readdirSync, cpSync, lstatSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import assert from 'node:assert/strict'
const hashTree = (root) =>
  Object.fromEntries(
    readdirSync(root, { recursive: true })
      .sort()
      .filter((p) => lstatSync(join(root, p)).isFile())
      .map((p) => [p.replaceAll('\\', '/'), sha(readFileSync(join(root, p)))]),
  )
const folder = resolve('evidence', 'native', new Date().toISOString().replaceAll(/[:.]/g, '-'))
const write = (dir, file, value) => writeFileSync(join(dir, file), JSON.stringify(value, null, 2))
const cases = process.argv[2] ? [process.argv[2]] : ['K1', 'K2', 'H1']
const results = { at: new Date().toISOString(), mode: 'headless', tests: [] }
mkdirSync(folder, { recursive: true })
if (!cliPath()) {
  console.error('未找到专业版客户端。参见 README。')
  process.exit(2)
}
results.executable = sha(readFileSync(cliPath()))
for (const mode of cases) {
  assert.ok(['K1', 'K2', 'H1'].includes(mode))
  const k = mode === 'H1' ? second : primary,
    dir = join(folder, mode),
    src = generate(k, join(dir, 'source')),
    digest = hashTree(src.root)
  const dest = join(dir, 'copy', k.name)
  cpSync(src.root, dest, { recursive: true, errorOnExist: true, force: false })
  assert.deepEqual(hashTree(dest), digest)
  const meta = { ...src, entry: join(dest, basename(src.entry)), root: dest }
  const test = { mode, status: 'failed', events: [], source: digest }
  results.tests.push(test)
  const pcb = join(dest, 'pcb', k.doc + '.epcb2')
  function save(tag, r) {
    const { xy, nets, ...state } = r
    write(dir, tag + '.json', state)
    write(dir, tag + '.enet', nets)
    writeFileSync(join(dir, tag + '-position.csv'), Buffer.from(xy))
    if (tag === 'before') console.log(mode, placement(xy).head, placement(xy).data.length)
  }
  try {
    for (const p of [pcb, join(dest, 'sch', k.schematic, k.page + '.esch2')]) {
      const r = await cli(['format', 'validate', '--file', p])
      assert.ok(r.ok)
      r.input.path = basename(p)
      write(dir, basename(p) + '.validation.json', r)
    }
    let before, sheet, after
    await session(meta, test.events, async (a) => {
      results.cli = await cli(['doctor'])
      results.clientMode = await cli(['mode', 'query'])
      before = await a.inspect()
      save('before', before)
      sheet = await a.sheet()
      write(dir, 'schematic.enet', sheet)
      const obj = before.parts.find((o) => o.ref === meta.ref)
      const wrong = await a.move(obj, 28)
      assert.equal(wrong.blocked, 'WRONG_DOCUMENT')
      await a.select(meta.tab)
      assert.equal((await a.move(obj, mode === 'H1' ? 34 : mode === 'K2' ? 29 : 28)).saved, true)
      if (mode === 'K2') {
        test.input = '自动化脚本代替人的改动，未计入人工试用'
        assert.equal((await a.move(obj, 28)).blocked, 'STALE_OR_LOCKED')
        assert.equal((await a.move(before.silk[0], 35, 'silk')).saved, true)
      }
    })
    await session(meta, test.events, async (a) => {
      after = await a.inspect()
      save('after', after)
    })
    test.copy = hashTree(dest)
    test.sourceAfter = hashTree(src.root)
    assert.deepEqual(test.sourceAfter, test.source)
    test.measurement = report(before, after, sheet, mode, pcb)
    test.status = 'passed'
    console.log(mode, JSON.stringify(test.measurement))
  } catch (e) {
    test.error = String(e.stack).slice(0, 2400)
    console.error(mode, test.error)
    process.exitCode = 1
  } finally {
    write(folder, 'run.json', results)
  }
}
console.log('Evidence:', folder)
if (!process.exitCode && cases.length === 3)
  write(resolve('evidence'), 'native-latest.json', {
    run: 'native/' + basename(folder) + '/run.json',
    sha256: sha(readFileSync(join(folder, 'run.json'))),
  })
