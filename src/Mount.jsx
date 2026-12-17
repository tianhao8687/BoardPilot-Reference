import React, { useState } from 'react'
import { Archive, ListChecks, FileCheck2, Undo2 } from 'lucide-react'
import { Modal, Button, Tag, Notice, KeyVal, Field, Download, short, stamp, useApp } from './shared'
const labels = { pending: '待复核', accepted: '文件已审', returned: '已退回' }
function Lot({ lot: t }) {
  const { run, p, busy } = useApp()
  const [note, N] = useState(''),
    [consent, C] = useState(false)
  const sign = async (status) => {
    if (
      await run(
        'signMount',
        { id: t.id, hash: t.hash, status, reason: note, confirm: consent },
        '批次记录已更新',
        p.id,
        true,
      )
    ) {
      N('')
      C(false)
    }
  }
  return (
    <section className="teamBlock">
      <div className="heading wrap">
        <h3>
          {t.batch}　·　{t.variant}
        </h3>
        <Tag tone={t.obsolete || t.status === 'returned' ? 'warn' : t.status === 'accepted' ? 'ok' : ''}>
          {t.obsolete ? '输入已变 · ' + labels[t.status] : labels[t.status]}
        </Tag>
      </div>
      <div>
        {t.qty} 块　·　每板 {t.items} 件　·　不装 {t.omitted.join('、') || '无'}
      </div>
      <div className="actions wrap">
        <Download name="BoardPilot-review.zip" hash={t.hash}>
          下载装配复核包
        </Download>
        <Download name="trial-history.json" type="trialHistory" hash={t.id}>
          下载批次记录
        </Download>
        <code title={t.hash}>SHA-256　{short(t.hash)}</code>
      </div>
      <Notice tone="warn">{t.issues.join('。')}。</Notice>
      <div className="reviewPath">
        {t.history.map((h, i) => (
          <div key={i}>
            <time>{stamp(h.at)}</time>
            <b>{labels[h.status]}</b>　{h.reason}
          </div>
        ))}
      </div>
      {t.status !== 'returned' && (
        <>
          <Field
            label="审阅理由"
            value={note}
            maxLength={250}
            onChange={(e) => N(e.target.value)}
            placeholder="写清核对过的文件，或还需要补的资料"
          />
          {t.status === 'pending' && !t.obsolete && (
            <label className="reviewConsent">
              <input type="checkbox" checked={consent} onChange={(e) => C(e.target.checked)} />
              已核对文件和限制，仅记录本地复核意见。
            </label>
          )}
          <div className="actions wrap">
            {t.status === 'pending' && !t.obsolete && (
              <Button
                icon={FileCheck2}
                disabled={!consent || !note.trim() || !!busy}
                onClick={() => sign('accepted')}
              >
                标记文件已审
              </Button>
            )}
            <Button icon={Undo2} disabled={!note.trim() || !!busy} onClick={() => sign('returned')}>
              退回批次
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
function Prepare({ onCreate }) {
  const {
    p,
    analysis: { mount: m },
    busy,
    run,
  } = useApp()
  const [omit, O] = useState([]),
    [term, T] = useState(''),
    [consent, C] = useState(false)
  const [variant, V] = useState(''),
    [qty, Q] = useState('1'),
    [batch, B] = useState(''),
    [reason, R] = useState('')
  const filtered = m.refs.filter((t) => t.toLowerCase().includes(term.trim().toLowerCase()))
  const count = m.refs.length - omit.length
  const toggle = (ref) => {
    O(omit.includes(ref) ? omit.filter((t) => t !== ref) : [...omit, ref])
    C(false)
  }
  const make = async () => {
    if (
      await run(
        'mount',
        { base: m.base, omit, variant, batch, qty: Number(qty), reason, confirm: consent },
        '已生成装配文件，等待复核',
        p.id,
        true,
      )
    )
      onCreate()
  }
  if (!m.ready)
    return (
      <>
        <Notice tone="warn">暂时不能生成装配表。请在「项目与版本」核实原文件，修正矛盾后重新导入。</Notice>
        <div className="teamBlock">
          {m.blocked.map((r, i) => (
            <div key={i}>·　{r}</div>
          ))}
        </div>
      </>
    )
  return (
    <>
      <div className="fields" onChange={() => C(false)}>
        <Field
          label="装配方案"
          value={variant}
          maxLength={60}
          onChange={(e) => V(e.target.value)}
          placeholder="如 户外版"
        />
        <Field
          label="批次编号"
          value={batch}
          maxLength={64}
          onChange={(e) => B(e.target.value)}
          placeholder="如 EVT-B"
        />
        <Field
          label="板数"
          value={qty}
          type="number"
          min="1"
          max="100000"
          onChange={(e) => Q(e.target.value)}
        />
        <Field
          label="装配依据"
          value={reason}
          maxLength={200}
          onChange={(e) => R(e.target.value)}
          placeholder="如 评审记录 07，C8 留空"
        />
      </div>
      <div className="teamBlock">
        <div className="heading wrap">
          <h3>选择不装件</h3>
          <span>
            全装 {m.refs.length}　·　不装 {omit.length}　·　每板实装 {count}
          </span>
        </div>
        {m.refs.length > 32 && <Field label="筛选位号" value={term} onChange={(e) => T(e.target.value)} />}
        <div className="mountRefs">
          {filtered.slice(0, 120).map((ref) => (
            <label key={ref}>
              <input type="checkbox" checked={omit.includes(ref)} onChange={() => toggle(ref)} />
              {ref}
            </label>
          ))}
        </div>
        {filtered.length > 120 && <small>显示前 120 个结果，请输入位号缩小范围。</small>}
        <div>
          不装清单　<b>{omit.join('、') || '无，全量装配'}</b>
        </div>
      </div>
      <Notice>
        同步筛选 BOM 和贴装坐标。保留制板图、原始表格和两套坐标。钢网开口及贴片机零角需另行确认。
        {m.unknown.filter((t) => !omit.includes(t)).length} 个实装位号缺制造商料号。
      </Notice>
      <label className="reviewConsent">
        <input type="checkbox" checked={consent} onChange={(e) => C(e.target.checked)} />
        已核对当前基线和不装清单，仅生成复核文件。
      </label>
      <div className="actions">
        <Button
          tone="primary"
          icon={Archive}
          onClick={make}
          disabled={
            !!busy ||
            !variant.trim() ||
            !batch.trim() ||
            !reason.trim() ||
            !consent ||
            !count ||
            !Number.isInteger(+qty) ||
            +qty < 1 ||
            +qty > 100000
          }
        >
          生成装配复核包
        </Button>
      </div>
    </>
  )
}
export function MountDialog() {
  const {
    p,
    analysis: { mount: m },
    busy,
    run,
    dialog,
  } = useApp()
  const [tab, L] = useState(dialog.tab || (m.lots.length ? 'lots' : 'new')),
    [demo, D] = useState(false)
  const load = (mode) =>
    run('mountDemo', { mode, confirm: demo }, '已切换到独立练习板，原板保持不变', p.id, true)
  return (
    <Modal title="装配批次" wide>
      <div className="heading wrap">
        <h3>
          {p.name}　·　Rev.{p.rev}
        </h3>
        <Tag tone="bad">仅复核 · 禁止投产</Tag>
      </div>
      <div className="actions wrap">
        <Button tone={tab === 'new' ? 'primary' : ''} onClick={() => L('new')}>
          新建批次
        </Button>
        <Button icon={ListChecks} tone={tab === 'lots' ? 'primary' : ''} onClick={() => L('lots')}>
          批次记录 ({m.lots.length})
        </Button>
        <Button tone={tab === 'demo' ? 'primary' : ''} onClick={() => L('demo')}>
          原生导出对照
        </Button>
      </div>
      {tab === 'new' && (
        <>
          <KeyVal k="当前基线">
            <code title={m.base}>{short(m.base)}</code>　{m.ready ? '全装表与板图相符' : '资料有冲突或缺项'}
          </KeyVal>
          <Prepare key={m.base} onCreate={() => L('lots')} />
        </>
      )}
      {tab === 'lots' &&
        (m.lots.length ? (
          m.lots
            .slice()
            .sort((a, b) => Number(b.id === dialog.lot) - Number(a.id === dialog.lot))
            .map((t) => <Lot key={t.id} lot={t} />)
        ) : (
          <Notice>当前版没有装配批次。原版的历史文件保留在原版。</Notice>
        ))}
      {tab === 'demo' && (
        <>
          <Notice>
            对照同一张板的两次真实导出。排除 C8 后，BOM 为 15 件，坐标仍有 16 件。用全装基线勾选
            C8，比较两份表格。
          </Notice>
          <label className="reviewConsent">
            <input type="checkbox" checked={demo} onChange={(e) => D(e.target.checked)} />
            确认新建独立练习板，保持原项目不变。
          </label>
          <div className="actions wrap">
            <Button disabled={!demo || !!busy} onClick={() => load('negative')}>
              载入 C8 异常对照
            </Button>
            <Button disabled={!demo || !!busy} onClick={() => load('full')}>
              载入全装基线
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
