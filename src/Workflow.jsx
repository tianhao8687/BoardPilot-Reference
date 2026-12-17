import React, { useState } from 'react'
import {
  Download,
  Button,
  Modal,
  Field,
  Notice,
  Tag,
  Table,
  KeyVal,
  Empty,
  useApp,
  stamp,
  short,
  Status,
} from './shared'
import { FileUp, ArrowRight, Play } from 'lucide-react'
const description = (s) => [s.board, 'Rev.' + s.rev, s.variant].join(' · ')
function ExportFlow() {
  const { p, roles } = useApp()
  const options = p.tasks.filter(
    (t) => ['done', 'review'].includes(t.state) && t.result && t.role !== 'model',
  )
  const [name, N] = useState('工程复核'),
    [jobs, J] = useState([]),
    [consent, C] = useState(false)
  const show = (t) => {
    const count = t.params?.lot,
      x = t.params?.x
    if (['layout', 'silk'].includes(t.role)) return p.g?.ref + ' · X ' + x + ' mm'
    if (t.role === 'procurement') return t.params.ref + ' · ' + count + ' 套'
    return '使用接收方资料'
  }
  const toggle = (t) => {
    const ids = jobs.filter((id) => options.find((x) => x.id === id)?.role !== t.role)
    J(jobs.includes(t.id) ? ids : [...ids, t.id])
    C(false)
  }
  if (!options.length)
    return (
      <Empty
        title="暂无可复用的工程计算"
        detail="先派发并完成一个工程任务。模型提案需要人工复核并执行，才能导出已完成的工具步骤。"
      />
    )
  return (
    <>
      <Field
        label="工作流名称"
        value={name}
        maxLength={72}
        onChange={(e) => {
          N(e.target.value)
          C(false)
        }}
      />
      <Notice>
        保留工具、位号、数值、单位、版本标签及输入输出摘要。每类选一项。接收方需另备工程资料，再决定哪些步骤可以重算。
      </Notice>
      <Table heads={['工具', '公开参数', '本机结果，仅此处显示']}>
        {options.map((t) => (
          <tr key={t.id}>
            <td>
              <label className="reviewConsent">
                <input type="checkbox" checked={jobs.includes(t.id)} onChange={() => toggle(t)} />
                {roles[t.role]}
              </label>
            </td>
            <td>{show(t)}</td>
            <td>{t.result.summary}</td>
          </tr>
        ))}
      </Table>
      <label className="reviewConsent">
        <input type="checkbox" checked={consent} onChange={(e) => C(e.target.checked)} />
        确认可分享选中的参数和 {description(p)}。不含工程原件、提示词、任务权限和审批记录。
      </label>
      <div className="heading wrap">
        <b>已选 {jobs.length} 项工程计算</b>
        {consent && jobs.length > 0 && name.trim() ? (
          <Download
            type="workflow"
            tone="primary"
            name="review.bpflow"
            hash={{ title: name, jobs, confirm: true }}
          >
            导出工作流
          </Download>
        ) : (
          <Button disabled>导出工作流</Button>
        )}
      </div>
    </>
  )
}
function Replay({ view: v, raw, after }) {
  const { p, run, busy } = useApp()
  const [selected, S] = useState(v.steps.filter((t) => !t.blocked).map((t) => t.role))
  const [values, V] = useState(
    Object.fromEntries(v.steps.map((t) => [t.role, t.changed ? '' : (t.value ?? '')])),
  )
  const [reason, R] = useState(''),
    [rebind, B] = useState(false),
    [confirm, C] = useState(false)
  const reset = () => {
    B(false)
    C(false)
  }
  const chosen = v.steps.filter((t) => selected.includes(t.role))
  const steps = chosen.map((t) => ({
    role: t.role,
    target: t.target,
    value: t.unit && values[t.role] !== '' ? Number(values[t.role]) : null,
  }))
  const changed = chosen.some((t, i) => t.changed || steps[i].value !== t.value)
  const ready =
    steps.length &&
    chosen.every((t, i) => !t.unit || Number.isFinite(steps[i].value)) &&
    confirm &&
    (!changed || (rebind && reason.trim()))
  const set = (t, value) => {
    const patch = { ...values, [t.role]: value }
    if (t.unit === 'mm') for (const s of v.steps) if (s.unit === 'mm') patch[s.role] = value
    V(patch)
    reset()
  }
  const execute = async () => {
    if (
      await run(
        'replayFlow',
        { raw, bind: v.bind, confirm, steps, rebind, reason },
        '只读计算已派发，旧审批保持不变',
        p.id,
        true,
      )
    )
      after()
  }
  return (
    <>
      <div className="heading wrap">
        <h3>{v.title}</h3>
        <code title={v.checksum}>{short(v.checksum)}</code>
      </div>
      <KeyVal k="来源">{description(v.origin)}</KeyVal>
      <KeyVal k="目标">{description(v.target)}</KeyVal>
      <Table heads={['本次授权', '原参数', '本板位号', '本次参数', '输入核对']}>
        {v.steps.map((t) => (
          <tr key={t.role}>
            <td>
              <label className="reviewConsent">
                <input
                  type="checkbox"
                  disabled={!!t.blocked}
                  checked={selected.includes(t.role)}
                  onChange={(e) => {
                    S(e.target.checked ? [...selected, t.role] : selected.filter((k) => k !== t.role))
                    reset()
                  }}
                />
                {t.label}
              </label>
            </td>
            <td>
              {t.ref || '本板'} {t.unit && t.value + ' ' + (t.unit === 'mm' ? 'mm' : '套')}
            </td>
            <td>{t.target || '本板'}</td>
            <td>
              {t.unit ? (
                <input
                  className="flowNumber"
                  aria-label={t.label + '参数'}
                  type="number"
                  step={t.unit === 'mm' ? 0.001 : 1}
                  min={t.unit === 'mm' ? 0 : 1}
                  placeholder={t.unit === 'mm' ? 'X / mm' : '套数'}
                  disabled={!selected.includes(t.role)}
                  value={values[t.role]}
                  onChange={(e) => set(t, e.target.value)}
                />
              ) : (
                '用本板资料'
              )}
            </td>
            <td>
              {t.blocked ? (
                <Tag tone="bad">{t.blocked}</Tag>
              ) : (
                <Tag tone={t.changed ? 'warn' : 'ok'}>{t.changed ? '需重绑' : '相符'}</Tag>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {chosen.some((t) => t.unit === 'mm') && (
        <Notice>
          填写接口中心距板正面左侧的 X，单位 mm。图纸原点 X 偏移为 {v.originX ?? '未知'}{' '}
          mm。丝印跟随同一中心。会保留原板和当前待审提案。
        </Notice>
      )}
      {changed && (
        <>
          <Field
            label="新基准依据"
            maxLength={180}
            placeholder="核对板号、位号、接口中心与本批用量"
            value={reason}
            onChange={(e) => {
              R(e.target.value)
              reset()
            }}
          />
          <label className="reviewConsent">
            <input
              type="checkbox"
              checked={rebind}
              onChange={(e) => {
                B(e.target.checked)
                C(false)
              }}
            />
            已逐项确认本板的位号、参数和输入变化。
          </label>
        </>
      )}
      <label className="reviewConsent">
        <input type="checkbox" checked={confirm} onChange={(e) => C(e.target.checked)} />
        仅授权选中的本地工具各复算一次。不会执行外部脚本、模型推理或板图写入。
      </label>
      <div className="actions">
        <Button icon={Play} tone="primary" disabled={!ready || !!busy} onClick={execute}>
          重放 {steps.length} 项
        </Button>
      </div>
    </>
  )
}
function ImportFlow({ after }) {
  const { inspect } = useApp()
  const [parsed, P] = useState(),
    [loading, L] = useState(false),
    [problem, E] = useState('')
  const upload = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    P(null)
    L(true)
    E('')
    try {
      if (file.size > 24000) throw Error('请选择小于 24 KB 的 .bpflow 工作流。旧交接记录请用只读恢复工具。')
      const raw = await file.text()
      P({ view: await inspect('inspectFlow', { raw }), raw, file: file.name })
    } catch (e) {
      E(e.message)
    } finally {
      L(false)
    }
  }
  return (
    <>
      {!parsed && (
        <div className="fileLine">
          <Field label="导入工作流">
            <input type="file" accept=".bpflow,.json" disabled={loading} onChange={upload} />
          </Field>
          <Download type="workflowExample" name="K1-review.bpflow">
            取回 K1 样例
          </Download>
        </div>
      )}
      {problem && <Notice tone="warn">{problem}</Notice>}
      {parsed && (
        <div className="heading wrap">
          <b>已核对文件　{parsed.file}</b>
          <Button
            onClick={() => {
              P(null)
              E('')
            }}
          >
            移除文件
          </Button>
        </div>
      )}
      {parsed ? (
        <Replay {...parsed} key={parsed.view.bind} after={after} />
      ) : (
        <Notice>
          导入只做对照。若板卡或输入不同，原参数留在来源列，需要你填写这一版要用的值。摘要仅用于核对内容，无法证明发送者身份。
        </Notice>
      )}
    </>
  )
}
function Reports() {
  const { replays, roles, open } = useApp()
  if (!replays.length) return <Empty title="没有重放记录" detail="工作流只记录在执行它的工程版本里。" />
  return replays.map((row) => (
    <section className="teamBlock" key={row.id}>
      <div className="heading wrap">
        <h3>{row.name}</h3>
        <Tag>{stamp(row.at)} · 只读</Tag>
      </div>
      <p>
        {description(row.origin)}　→　{description(row.target)}
      </p>
      {row.reason && <p>重绑依据　{row.reason}</p>}
      <Table heads={['工具', '结果与基准', '对照', '详情']}>
        {row.steps.map((t) => (
          <tr key={t.id}>
            <td>{roles[t.role]}</td>
            <td>
              {t.summary || <Status state={t.state} />}
              {t.coordinates && t.role === 'layout' && (
                <div>
                  <small>
                    器件原点　板内 {t.coordinates.componentX} mm　·　图纸 {t.coordinates.documentX} mm
                  </small>
                </div>
              )}
            </td>
            <td>
              <Tag tone={t.stale ? 'bad' : t.changed || t.equal === false ? 'warn' : t.equal ? 'ok' : ''}>
                {t.stale
                  ? '输入已变'
                  : t.changed
                    ? '按新条件'
                    : t.equal == null
                      ? '待核对'
                      : t.equal
                        ? '结果一致'
                        : '结果有差异'}
              </Tag>
            </td>
            <td>
              <Button
                label={'查看' + roles[t.role] + '结果'}
                icon={ArrowRight}
                onClick={() => open('task', { id: t.id })}
              />
            </td>
          </tr>
        ))}
      </Table>
      <div className="heading wrap">
        <code>{short(row.checksum)}</code>
        {!row.steps.some((t) => t.state === 'running') && (
          <Download type="flowReceipt" name="workflow-receipt.json" hash={row.id}>
            下载重放记录
          </Download>
        )}
      </div>
    </section>
  ))
}
export function WorkflowDialog() {
  const { replays, p } = useApp()
  const [tab, T] = useState('in')
  return (
    <Modal title="可移植工作流" wide>
      <div className="heading wrap">
        <h3>
          {p.name} · Rev.{p.rev}
        </h3>
        <Tag>本机只读工具</Tag>
      </div>
      <div className="actions wrap">
        {[
          ['in', '导入与对照'],
          ['out', '保存常用工作流'],
          ['log', '重放记录 (' + replays.length + ')'],
        ].map(([k, s]) => (
          <Button key={k} tone={tab === k ? 'primary' : ''} onClick={() => T(k)}>
            {s}
          </Button>
        ))}
      </div>
      {tab === 'out' ? <ExportFlow /> : tab === 'in' ? <ImportFlow after={() => T('log')} /> : <Reports />}
    </Modal>
  )
}
