import {readFileSync} from 'node:fs'
import { availablePlanners, planner, schema } from './model.mjs'
import { validPlan, checkModel } from './intent.mjs'
import { check, clean } from '../core/sources.mjs'
import { finger } from './store.mjs'
export const build = JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version
export const version = '2025-11-25'
export const modelTool = (key) => 'boardpilot_plan_' + planner(key).id
const planSchema = { ...schema, additionalProperties: false, required: Object.keys(schema.properties) }
const text = { type: 'string', minLength: 1, maxLength: 750 }
const priorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['origin', 'plan'],
  properties: { origin: { type: 'string', enum: ['qwen', 'phi'] }, plan: planSchema },
}
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}
const object = (properties, required) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
export function tools() {
  return [
    {
      name: 'boardpilot_check_plan',
      title: '核对工程任务参数',
      description:
        'Check an eight-field hardware task proposal against its original Chinese prompt. No file input or EDA write.',
      inputSchema: object({ text, plan: planSchema }, ['text', 'plan']),
      annotations: { ...annotations, idempotentHint: true },
    },
    ...availablePlanners()
      .filter((p) => p.installed)
      .map((p) => ({
        name: modelTool(p.id),
        title: p.name,
        description:
          'Propose read-only tasks from explicit prompt text. Needs one local session grant for ' +
          p.id +
          '. No project data, EDA write, shell or network.',
        inputSchema: object({ text, prior: priorSchema }, ['text']),
        annotations,
      })),
  ]
}
const strict = (v, allowed) =>
  check(
    v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => allowed.includes(k)),
    '不接受额外字段或工具授权',
  )
export function parameters(name, args, grant) {
  const verify = name === 'boardpilot_check_plan'
  const selected = tools().find((t) => t.name === name)
  check(selected, '当前无此能力或模型未安装')
  strict(args, verify ? ['text', 'plan'] : ['text', 'prior'])
  const text = clean(args.text, '任务说明', 750)
  if (verify) return { checked: checkModel(validPlan(args.plan), text) }
  check(grant && modelTool(grant) === name, '未授权这个规划器，本次不会调用模型')
  let prior
  if (Object.hasOwn(args, 'prior')) {
    strict(args.prior, ['origin', 'plan'])
    const origin = planner(args.prior.origin).id
    check(args.prior.origin === origin && origin !== grant, '只能核对另一规划器的明确提案')
    prior = { origin, plan: validPlan(args.prior.plan) }
  }
  const prompt = prior
    ? text +
      '\n上一位规划器的候选 JSON 如下，只用于比对。如果和任务原文有冲突，按第一行任务原文独立判断。\n' +
      JSON.stringify(prior.plan)
    : text
  return { model: grant, text: prompt, prior }
}
export function explain(input, observation) {
  const value = validPlan(observation.parsed),
    provider = planner(input.params.model)
  check(observation.model === provider.id && observation.digest === provider.expected, '模型来源不匹配')
  check(JSON.stringify(JSON.parse(observation.raw)) === JSON.stringify(value), '模型原始结果与提案不一致')
  const result = checkModel(value, input.text, input.params.targets)
  const prior = input.params.prior
  const review = prior
    ? {
        from: prior.origin,
        to: provider.id,
        source: finger(prior),
        different: Object.keys(schema.properties).filter((k) => prior.plan[k] !== value[k]),
      }
    : null
  return {
    ...result,
    observed: observation,
    review,
    transport: { protocol: version, tool: modelTool(provider.id), grant: 'one-request', writes: 0 },
  }
}
