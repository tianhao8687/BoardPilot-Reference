import { check } from '../core/sources.mjs'
import { handoff } from './project.mjs'
import { finger } from './store.mjs'
import { compute, executionInput, taskDependencies } from './tasks.mjs'
// Portable read-only replay. Packet digests detect accidents and do not certify authorship.
export function packet(p) {
  const meta = handoff(p)
  const steps = p.tasks.filter(
    (j) => j.role !== 'model' && !['cancelled', 'superseded', 'done'].includes(j.state),
  )
  const toolInputs = steps.map((j) => {
    const payload = executionInput(p, j)
    return { id: j.id, round: j.run, input: payload, inputHash: finger(payload) }
  })
  const body = { ...meta, toolInputs }
  return { body, checksum: finger(body) }
}
export function recover(input, key) {
  const { body, checksum } = input
  check(body?.schema === 'boardpilot.handoff.1' && finger(body) === checksum, '交接版本或摘要不匹配')
  const step = check(
    body.toolInputs.find((r) => r.id === key),
    '没有可接手的只读任务',
  )
  const job = check(
    body.work.find((r) => r.id === key),
    '任务不存在',
  )
  check(
    job.role !== 'model' &&
      Object.hasOwn(taskDependencies, job.role) &&
      job.role === step.input.role &&
      step.inputHash === finger(step.input) &&
      step.round === job.run,
    '任务和基线不符',
  )
  return {
    scope: body.scope,
    baseline: body.baseline,
    decision: body.pending?.id,
    refusals: body.refusals.map((r) => ({ reason: r.why, id: r.id })),
    worker: job.worker === '独立复核' ? '本地规则' : '独立复核',
    payload: step.input,
  }
}
export function replay(input) {
  const out = []
  for (const t of input.body.toolInputs) {
    const piece = recover(input, t.id)
    const result = compute({ ...piece.payload, worker: piece.worker })
    out.push({
      id: t.id,
      scope: piece.scope,
      baseline: piece.baseline,
      decision: piece.decision,
      refusals: piece.refusals,
      worker: piece.worker,
      result,
      hash: finger(result),
    })
  }
  return { schema: 'boardpilot.handoff-results.1', checksum: input.checksum, out, writes: 0 }
}
