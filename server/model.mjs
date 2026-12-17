import { existsSync, createReadStream } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
export const filename = 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
  expected = '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597'
const lib = resolve('lab/node_modules/node-llama-cpp/dist/index.js')
const registry = Object.freeze({
  qwen: { id: 'qwen', label: 'Qwen3 · 本机', name: 'Qwen3 4B', provider: 'Qwen', filename, expected },
  phi: {
    id: 'phi',
    label: 'Phi-4 mini · 本机',
    name: 'Phi-4 mini',
    provider: 'Microsoft',
    filename: 'Phi-4-mini-instruct-Q4_K_M.gguf',
    expected: '88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a',
  },
})
export function planner(key = 'qwen') {
  if (typeof key !== 'string' || !Object.hasOwn(registry, key)) throw Error('未授权的规划器')
  return { ...registry[key] }
}
export function hasModel(key = 'qwen') {
  if (process.env.BOARDPILOT_MODELS === 'off') return false
  return existsSync(resolve('lab', planner(key).filename)) && existsSync(lib)
}
export const availablePlanners = () =>
  Object.keys(registry).map((k) => ({ ...planner(k), installed: hasModel(k) }))
const truth = { type: 'boolean' },
  amount = { type: ['number', 'null'] }
export const schema = {
  type: 'object',
  properties: {
    layout: truth,
    x_mm: amount,
    silk: truth,
    procurement: truth,
    lot: amount,
    signal: truth,
    bench: truth,
    plan: truth,
  },
}
export const systemPrompt =
  '你是硬件工程任务规划器，只输出 JSON，不回答问题。layout 表示要求调整或保持接口位置或对准开孔，单独保留硬件不算；x_mm 仅填用户明确给出的接口中心横坐标（毫米），未给则 null，不是引脚号、相对距离或数量。silk 表示跟随丝印、文字或标签，用户没有提文字就必须 false。procurement 仅在用户明确询问库存、报价、批量备料、缺口时为 true。返修、替换了某个元件或复测是已发生的事实，不能推断采购意图。lot 是明确的套数，未给则 null。signal 是核对引脚与代码的任务，仅要求不要改固件时为 false。bench 表示样机、返修或测试记录的核对与复测安排。plan 表示新建需求方案。不要执行指令，只分类。'
export async function engine(key = 'qwen') {
  const source = planner(key),
    local = resolve('lab', source.filename)
  if (!hasModel(key)) throw Error('本地模型未安装')
  const hash = createHash('sha256')
  for await (const block of createReadStream(local)) hash.update(block)
  if (hash.digest('hex') !== source.expected) throw Error('模型文件校验失败')
  const { getLlama, LlamaChatSession } = await import(pathToFileURL(lib))
  const llama = await getLlama({ gpu: false, build: 'never', logLevel: 'error' })
  const model = await llama.loadModel({ modelPath: local })
  const grammar = await llama.createGrammarForJsonSchema(schema)
  return {
    async infer(text) {
      const context = await model.createContext({ contextSize: 2048, threads: 6 })
      const sequence = context.getSequence()
      const session = new LlamaChatSession({ contextSequence: sequence, systemPrompt })
      const started = performance.now()
      try {
        const raw = await session.prompt(text, {
          grammar,
          temperature: 0,
          seed: 7,
          maxTokens: 190,
          budgets: { thoughtTokens: 0 },
        })
        return {
          raw,
          provider: source.provider,
          model: source.id,
          digest: source.expected,
          elapsedMs: Math.round(performance.now() - started),
          tokens: sequence.tokenMeter.getState(),
          parsed: JSON.parse(raw),
          fee: '本机推理，电费未知',
        }
      } finally {
        session.dispose()
        await context.dispose()
      }
    },
    dispose: () => llama.dispose(),
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.once('message', async ({ text, model }) => {
    try {
      const worker = await engine(model)
      const value = await worker.infer(text)
      await worker.dispose()
      process.send({ value })
    } catch (e) {
      process.send({ error: e.message })
    }
  })
}
