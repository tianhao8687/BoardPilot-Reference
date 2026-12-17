import React, { useState } from 'react'
import { Button, Field, Notice, Tag, KeyVal, Table, useApp, short } from './shared'
import { ArrowRightLeft, ListChecks } from 'lucide-react'
export function LocalTools() {
  const { inspect, planners, toast } = useApp()
  const [host, H] = useState(),
    [waiting, W] = useState(false)
  const scan = async () => {
    W(true)
    try {
      H(await inspect('discover'))
    } catch (e) {
      H(null)
      toast(e.message, true)
    } finally {
      W(false)
    }
  }
  return (
    <>
      <KeyVal k="自然语言拆分">
        {planners
          .filter((t) => t.installed)
          .map((x) => x.name)
          .join(' / ') || '未配置，可以手动分工'}
      </KeyVal>
      <KeyVal k="工具执行">本地规则 · 按任务独立运行</KeyVal>
      <KeyVal k="写入权限">仅人工批准的本地副本</KeyVal>
      <p className="muted">
        可在规划结果里指定另一模型复核。两位规划器都只读任务文字和选中的提案，不能决定坐标是否有效。
      </p>
      <div className="actions wrap">
        <Button icon={ListChecks} disabled={waiting} onClick={scan}>
          检查本地工具
        </Button>
        {host && <Tag>MCP · {host.version}</Tag>}
      </div>
      {host && (
        <div className="teamBlock">
          <b>已发现 {host.tools.length} 项能力</b>
          {host.tools.map((tool) => (
            <div className="heading wrap" key={tool.name}>
              <span>{tool.title}</span>
              <code>{tool.name}</code>
            </div>
          ))}
          <small>发现工具不会运行推理。每次调用只授权一个模型，取消后授权失效。</small>
        </div>
      )}
    </>
  )
}
const show = (v) => (v == null ? '未提供' : typeof v === 'boolean' ? (v ? '是' : '否') : String(v))
export function PlannerResult({ job: j }) {
  const { planners, roles, p, run, open, busy } = useApp()
  const [accepted, A] = useState(false)
  const r = j.result,
    observed = r.observed
  if (!observed?.parsed) return <Notice>旧记录缺少规划原文，请重新核对资料。</Notice>
  const other = planners.find((t) => t.installed && t.id !== (j.params.model || 'qwen'))
  const prior = j.params.prior,
    peer = planners.find((t) => t.id === prior?.origin)
  const ask = async () => {
    const next = await run(
      'task',
      { op: 'peer', model: other.id, id: j.id, budget: 1, hash: j.resultHash, confirm: accepted },
      '已发给另一位本地规划器',
      p.id,
      true,
    )
    if (next) open('task', { id: next.p.tasks[0].id })
  }
  const warnings = [...(r.warnings || []), ...(r.missing?.length ? ['请确认' + r.missing.join('、')] : [])]
  const different = r.review?.different || []
  const names = { ...roles, x_mm: '接口 X / mm', lot: '批量 / 套' }
  return (
    <>
      <div className="heading wrap">
        <b>任务提案</b>
        <Tag>{observed.elapsedMs} ms · 本机电费未知</Tag>
      </div>
      {prior && (
        <Notice tone={different.length ? 'warn' : 'info'}>
          {different.length
            ? '两次提案有 ' + different.length + ' 处不同，请逐项决定。'
            : '两次提案一致。执行前仍需核对工程基准。'}
          　{peer?.name} → {j.worker}
        </Notice>
      )}
      {prior && (
        <Table heads={['内容', peer?.name, '本轮', '核对后建议']}>
          {Object.keys(observed.parsed).map((k) => (
            <tr key={k}>
              <td>{names[k]}</td>
              <td>{show(prior.plan[k])}</td>
              <td>
                {different.includes(k) ? (
                  <Tag tone="warn">{show(observed.parsed[k])}</Tag>
                ) : (
                  show(observed.parsed[k])
                )}
              </td>
              <td>{show(k === 'lot' ? r.lot : k === 'x_mm' ? r.x : r.steps.includes(k))}</td>
            </tr>
          ))}
        </Table>
      )}
      {!prior && (
        <KeyVal k="数值核对">
          X {show(r.x)}　·　批量 {show(r.lot)}
        </KeyVal>
      )}
      {warnings.length > 0 && <Notice tone="warn">{warnings.join('。')}</Notice>}
      <Button tone="primary" onClick={() => open('dispatch', { plan: r, goal: j.goal })}>
        复核并派发
      </Button>
      {other && !prior && (
        <div className="teamBlock">
          <label className="reviewConsent">
            <input type="checkbox" checked={accepted} onChange={(e) => A(e.target.checked)} />
            仅将原文和上方候选交给 {other.name}，单次推理，保留两份记录。
          </label>
          <Button
            icon={ArrowRightLeft}
            disabled={
              !accepted || !!busy || p.tasks.some((t) => t.role === 'model' && t.state === 'running')
            }
            onClick={ask}
          >
            交给 {other.name} 复核
          </Button>
        </div>
      )}
      <small>
        原始结果 {short(j.resultHash)}　·　{r.transport?.tool || '旧版记录'}
      </small>
    </>
  )
}
