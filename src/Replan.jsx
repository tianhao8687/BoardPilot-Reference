import React, { useState } from 'react'
import { Button, Field, Tag, Modal, Notice, KeyVal, Table, useApp, Sect, short, stamp } from './shared'
import { ArrowRight, Check, RefreshCw, Hand } from 'lucide-react'
const mode = { blocked: '拦下', skip: '略过', pending: '单独审批', run: '新计算', reuse: '沿用' }
function Outcomes({ r }) {
  const { roles, open } = useApp()
  return (
    <div className="rerunOutcomes">
      {r.outcomes.map((j, i) => (
        <button type="button" key={j.job} onClick={() => open('task', { id: j.job })}>
          <Tag tone={j.current ? 'blue' : 'warn'}>
            {j.current ? mode[r.links[i].mode] : j.state === 'running' ? '执行中' : '需复核'}
          </Tag>
          <span>
            <b>
              {roles[j.role]}
              {r.manual?.includes(j.role) ? ' · 人工补选' : ''}
            </b>
            {j.summary || '等待工具返回'}
          </span>
          <ArrowRight size={15} />
        </button>
      ))}
    </div>
  )
}
export function ReplanHistory() {
  const { replanHistory } = useApp()
  if (!replanHistory?.length) return null
  return (
    <Sect title="接管后的分工记录">
      {replanHistory.map((r) => (
        <details key={r.id} className="scopeHistory">
          <summary>
            {r.base.port} 固定 {r.base.x} mm · {r.links.length} 项 · {stamp(r.at)}
          </summary>
          <p>{r.request.text}</p>
          <KeyVal k="确认依据">{r.reason}</KeyVal>
          <p className="muted">
            按当时的输入记录。{r.request.model || '手动'} · {r.base.text} {r.base.to} mm 当时需单独审批。
          </p>
          <Outcomes r={r} />
        </details>
      ))}
    </Sect>
  )
}
function ScopeRows({ v }) {
  const { run, p, busy, open } = useApp()
  const [selected, S] = useState([])
  const [reason, R] = useState('')
  const choose = (role, value) => {
    A(false)
    S((old) => (value ? [...old, role] : old.filter((k) => k !== role)))
  }
  const [agreed, A] = useState(false)
  const manual = v.rows.filter((r) => r.cue && selected.includes(r.role))
  const send = () =>
    run(
      'replan',
      {
        op: 'confirm',
        manual: manual.map((r) => r.role),
        base: v.base.inputs,
        token: v.token,
        steps: selected,
        reason,
        confirm: true,
      },
      null,
      p.id,
      true,
    )
  const fresh = v.rows.filter((r) => r.mode === 'run' && selected.includes(r.role)).length
  return (
    <>
      <p className="scopeQuote">{v.draft.text}</p>
      <div className="heading">
        <h3>逐项选择要继续的工作</h3>
        {v.draft.job ? (
          <button className="link" onClick={() => open('task', { id: v.draft.job })}>
            查看模型原文
          </button>
        ) : (
          <Tag>手动分工</Tag>
        )}
      </div>
      <Table heads={['继续', '工作', v.draft.job ? '模型建议' : '来源', '核对结果']}>
        {v.rows.map((r) => {
          const enabled = ['run', 'reuse'].includes(r.mode)
          return (
            <tr key={r.role} data-role={r.role}>
              <td>
                <input
                  type="checkbox"
                  aria-label={'继续' + r.label}
                  checked={selected.includes(r.role)}
                  onChange={(e) => choose(r.role, e.target.checked)}
                  disabled={!enabled}
                />
              </td>
              <td>{r.label}</td>
              <td>
                {r.raw}
                {r.cue && enabled && <small className="sourceLine">可人工补选</small>}
              </td>
              <td>
                {r.cue && enabled && <div className="cueLine">原文提到「{r.cue.line}」</div>}
                <Tag tone={r.mode === 'blocked' && r.picked ? 'warn' : enabled ? 'blue' : ''}>
                  {mode[r.mode]}
                </Tag>{' '}
                {r.detail}
                {r.hash && <small className="sourceLine">已有结果 · {short(r.hash)}</small>}
              </td>
            </tr>
          )
        })}
      </Table>
      {v.warnings.map((w) => (
        <p className="muted" key={w}>
          {w}
        </p>
      ))}
      {manual.length > 0 && (
        <label className="reviewConsent">
          <input type="checkbox" checked={agreed} onChange={(e) => A(e.target.checked)} />
          我已对照原文，人工补选{manual.map((r) => r.label).join('、')}。保留模型原判断。
        </label>
      )}
      <Field
        label="确认依据"
        value={reason}
        maxLength={220}
        placeholder="写下保留或调整这项工作的依据"
        onChange={(e) => R(e.target.value)}
      />
      <p className="muted">
        只记录所选工作。未勾选的已有结果保留。写板、批准和改批量要在各自的工程页面操作。
      </p>
      <Button
        icon={Check}
        tone="primary full"
        disabled={!!busy || !selected.length || !reason.trim() || (!!manual.length && !agreed)}
        onClick={send}
      >
        确认分工 · 新算 {fresh} 项，沿用 {selected.length - fresh} 项
      </Button>
    </>
  )
}
function Frame({inline,children,...props}){
  return inline?<section className="dReplan">{children}</section>:<Modal {...props}>{children}</Modal>
}
export function Replan({inline=false}) {
  const { replan: v, replanHistory, p, planners, busy, run, go } = useApp()
  const installed = planners.filter((m) => m.installed)
  const [model, M] = useState(installed[0]?.id || ''),
    [text, T] = useState(v?.draft?.text || ''),
    [lot, L] = useState(''),
    [consent, C] = useState(false)
  const [editing, E] = useState(false)
  if (!v)
    return (
      <Modal title="接管后重新分工">
        <Notice>固定位置或待审文字已变。请先回板图核对。</Notice>
      </Modal>
    )
  const b = v.base,
    receipt = replanHistory.find((r) => r.id === v.receipt?.id)
  const start = async () => {
    const info = model ? { op: 'read', model, consent } : { op: 'manual', lot }
    const ok = await run('replan', { ...info, text, base: b.inputs }, null, p.id, true)
    if (ok) {
      E(false)
      C(false)
    }
  }
  const reset = (manual = false) => {
    E(true)
    C(false)
    if (manual) M('')
  }
  const form = editing || !v.draft || v.stale
  return (
    <Frame inline={inline} title="接管后重新分工" wide>
      <div className="scopePanel">
        <div className="scopeBasis">
          <div>
            <small>人工固定 · {b.source}</small>
            <b>
              {b.port}　{b.x} mm
            </b>
          </div>
          <div>
            <small>丝印待审</small>
            <b>
              {b.text}　{b.to} mm
            </b>
          </div>
          <div>
            <small>项目采购批量</small>
            <b>
              {b.ref}　{b.lot} 套
            </b>
          </div>
        </div>
        {v.stale && <Notice tone="warn">资料或坐标变了。旧分工失效，请按本版重新选择。</Notice>}
        {form ? (
          <>
            <Field label="接下来的工作">
              <textarea
                maxLength={500}
                value={text}
                placeholder="例如，保留固定位置，丝印跟随，按新的套数核价并核对引脚。"
                onChange={(e) => {
                  T(e.target.value)
                  C(false)
                }}
              />
            </Field>
            <Field label="如何拆分">
              <select
                value={model}
                onChange={(e) => {
                  M(e.target.value)
                  C(false)
                }}
              >
                {installed.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="">手动分工</option>
              </select>
            </Field>
            {model ? (
              <label className="reviewConsent">
                <input type="checkbox" checked={consent} onChange={(e) => C(e.target.checked)} />
                只让所选本机模型读一次上面的说明。模型看不到工程原件，结果会与当前工程逐项核对。
              </label>
            ) : (
              <>
                <Field
                  label={'另算 ' + b.ref + ' 数量（套，可留空）'}
                  type="number"
                  min="1"
                  max="1000000"
                  value={lot}
                  onChange={(e) => L(e.target.value)}
                />
                <p className="muted">
                  {!installed.length ? '未安装本地模型。' : ''}手动选择工作不需要推理，说明会存入记录。
                </p>
              </>
            )}
            <Button
              tone="primary full"
              disabled={!!busy || !text.trim() || (!!model && !consent)}
              icon={ArrowRight}
              onClick={start}
            >
              {model ? '拆分并核对' : '选择只读工作'}
            </Button>
          </>
        ) : receipt ? (
          <>
            <h3>分工已记录</h3>
            <p>{receipt.reason}</p>
            <Outcomes r={receipt} />
            <Notice>原采购批量和接口位置保持不变。丝印仍需单独审批。</Notice>
            <div className="actions wrap">
              <Button tone="primary" onClick={() => go('board', { selected: b.port })}>
                回到丝印确认
              </Button>
              <Button onClick={() => reset()}>新增任务</Button>
            </div>
          </>
        ) : v.state === 'ready' ? (
          <>
            <ScopeRows key={v.token} v={v} />
            <div className="actions wrap">
              <Button icon={RefreshCw} onClick={() => reset()}>
                改说明
              </Button>
              {v.draft.job && (
                <Button icon={Hand} onClick={() => reset(true)}>
                  改用手动分工
                </Button>
              )}
            </div>
          </>
        ) : v.state === 'running' ? (
          <>
            <p role="status">正在拆分新说明。原位置、批量与待审项已保留，可以关闭后回来查看。</p>
            <Button onClick={() => run('task', { op: 'cancel', id: v.draft.job }, null, p.id, true)}>
              取消本次规划
            </Button>
          </>
        ) : (
          <>
            <Notice tone="warn">{v.reason || '未取得有效规划。请核对输入。'}</Notice>
            <div className="actions">
              <Button onClick={() => reset()}>改说明</Button>
              <Button onClick={() => reset(true)}>改用手动分工</Button>
            </div>
          </>
        )}
      </div>
    </Frame>
  )
}
