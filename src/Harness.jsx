import React, { useState } from 'react'
import { Cable, Archive, FileUp, Users, ArrowRight } from 'lucide-react'
import {
  useApp,
  Modal,
  Button,
  Field,
  Table,
  Download,
  Notice,
  Empty,
  Tag,
  bytes64,
  short,
  stamp,
} from './shared'
const states = { unknown: '端点待核', blocked: '有冲突', omitted: '不装', matched: '网表匹配' }
const status = (s) => (
  <Tag tone={s === 'blocked' ? 'bad' : s === 'unknown' ? 'warn' : s === 'matched' ? 'ok' : ''}>
    {states[s]}
  </Tag>
)
export const endpoints = (c) => {
  const keys = new Map()
  for (const row of c?.rows || [])
    for (const side of ['left', 'right']) {
      const pin = row[side],
        slot = (side === 'left' ? c.left : c.rightBoard).slot
      const key = side + '/' + pin.ref + '.' + pin.pin
      keys.set(key, { key, pin, title: slot + ' · ' + pin.ref + '.' + pin.pin })
    }
  return Array.from(keys.values())
}
const wireLabel = ({ ref, pin, signal, mv }) => ref + '.' + pin + '　' + signal + '　' + mv + ' mV'
function Wiring({ c }) {
  const [name, select] = useState(c.groups[0].name)
  const combo = c.groups.find((t) => t.name === name) || c.groups[0]
  const lines = c.rows.filter((t) => t.assembly === combo.name)
  return (
    <>
      <div className="heading wrap">
        <div className="tabs wrap">
          {c.groups.map((t) => (
            <button key={t.name} aria-pressed={t === combo} onClick={() => select(t.name)}>
              {t.name} · {states[t.state]}
            </button>
          ))}
        </div>
        <span>
          {combo.required ? '必装' : '可选'} / {combo.fitted ? '装配' : '不装'}
        </span>
      </div>
      <div className="wireDiagram">
        <div className="wireLine">
          <b>
            {c.left.slot}　Rev.{c.left.rev}
          </b>
          <span>{c.cable}</span>
          <b>
            {c.rightBoard.slot}　Rev.{c.rightBoard.rev}
          </b>
        </div>
        {lines.map((r) => (
          <div
            key={r.line}
            className={
              'wireLine ' +
              (!combo.fitted
                ? 'off'
                : r.left.signal !== r.right.signal || r.left.mv !== r.right.mv
                  ? 'broken'
                  : '')
            }
          >
            <code>{wireLabel(r.left)}</code>
            <i />
            <code>{wireLabel(r.right)}</code>
          </div>
        ))}
      </div>
      {combo.issues.length > 0 && <Notice tone="warn">{combo.issues.join('。')}</Notice>}
      {combo.unknown.length > 0 && (
        <Notice>
          {combo.unknown.length} 个端点缺板网表证据。请核对 {combo.unknown.join('、')}
          。接口表只表示设计要求。
        </Notice>
      )}
    </>
  )
}
function ImportHarness({ send }) {
  const { projects, p, harness, toast } = useApp()
  const c = harness.current
  const peers = projects.filter(
    (z) => z.family === (p.family || p.id) && (z.slot || z.board) !== (p.slot || p.board),
  )
  const [peer, P] = useState(harness.right || peers[0]?.id || ''),
    [file, F] = useState(null),
    [reason, R] = useState('')
  const load = async () => {
    try {
      if (file.size > 180000) return toast('单个线束表限制 180 KB', true)
      await send(
        {
          op: 'import',
          right: peer,
          rightSeq: peers.find((q) => q.id === peer)?.seq,
          base64: await bytes64(file),
          name: file.name,
          reason,
        },
        '已绑定两块板的线束表',
      )
    } catch (e) {
      toast(e.message, true)
    }
  }
  return (
    <>
      <Notice>
        左板为 {p.slot || p.board} · Rev.{p.rev}
        。从项目中选择不同板位，导入同一条线束的针脚定义与装配组合。资料独立存档，不会更改板图。
      </Notice>
      {!peers.length ? (
        <Empty
          title="还没有其他板位"
          detail="关闭此窗口，在项目与版本里添加子板并绑定 PCB。练习时可为两块板都选 K1。"
        />
      ) : (
        <>
          <Field label="右板">
            <select value={peer} disabled={!!c} onChange={(e) => P(e.target.value)}>
              {peers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.slot || o.board} · Rev.{o.rev} · {o.variant} · {short(o.id)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="UTF-8 线束表">
            <input type="file" accept=".csv" onChange={(e) => F(e.target.files[0])} />
          </Field>
          {c && (
            <>
              <Notice tone="warn">新表会替换全部针脚和装配选项。已有记录与批次可从历史复核。</Notice>
              <Field label="更新理由" value={reason} onChange={(e) => R(e.target.value)} />
            </>
          )}
          <Button
            icon={FileUp}
            tone="primary"
            onClick={load}
            disabled={!file || !peer || (!!c && !reason.trim())}
          >
            导入线束表
          </Button>
        </>
      )}
      <div className="actions wrap">
        <Download type="harness" hash="example" name="harness.csv">
          下载练习表
        </Download>
        {c && (
          <Download type="harness" hash={{ kind: 'source' }} name="cable.csv">
            取回原表
          </Download>
        )}
      </div>
    </>
  )
}
export function WirePatch({ kind, initial, value, onChange }) {
  if (kind === 'pin')
    return (
      <div className="fields">
        <Field
          label="信号名"
          value={value.signal ?? initial.signal}
          onChange={(e) => onChange({ ...value, signal: e.target.value })}
        />
        <Field
          label="逻辑电平 / mV"
          type="number"
          value={value.mv ?? initial.mv}
          onChange={(e) => onChange({ ...value, mv: e.target.value })}
        />
      </div>
    )
  return (
    <Field label="装配选择">
      <select
        value={String(value.fitted ?? initial.fitted)}
        onChange={(e) => onChange({ fitted: e.target.value === 'true' })}
      >
        <option value="true">装配</option>
        <option value="false">不装</option>
      </select>
    </Field>
  )
}
function Manual({ c, send }) {
  const [kind, K] = useState('pin'),
    pins = endpoints(c)
  const items =
    kind === 'pin' ? pins : c.groups.map((g) => ({ key: g.name, title: g.name, pin: { fitted: g.fitted } }))
  const [key, set] = useState(''),
    [reason, R] = useState(''),
    [patch, V] = useState({})
  const item = items.find((t) => t.key === key) || items[0]
  return (
    <>
      <div className="fields">
        <Field label="调整内容">
          <select
            value={kind}
            onChange={(e) => {
              set('')
              V({})
              K(e.target.value)
            }}
          >
            <option value="pin">接口针脚</option>
            <option value="option">装配选项</option>
          </select>
        </Field>
        <Field label="调整对象">
          <select
            value={item.key}
            onChange={(e) => {
              set(e.target.value)
              V({})
            }}
          >
            {items.map((t) => (
              <option key={t.key} value={t.key}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <WirePatch kind={kind} initial={item.pin} value={patch} onChange={V} />
      <Field label="调整理由" value={reason} onChange={(e) => R(e.target.value)} />
      <Notice>
        只改线束方案。每次保留新旧两版，曾引用旧值的会审请求会失效。装配为不装时，必装要求仍然保留。
      </Notice>
      <Button
        tone="primary"
        disabled={!reason.trim()}
        onClick={() =>
          send(
            { op: 'patch', kind, target: item.key, patch: { ...item.pin, ...patch }, reason },
            '已追加装配版本',
          )
        }
      >
        保存并查看影响
      </Button>
    </>
  )
}
function History({ h, send }) {
  const [name, N] = useState(''),
    [qty, Q] = useState(1),
    [group, G] = useState(h.current.groups[0].name)
  return (
    <>
      <h3>装配版本</h3>
      <Table heads={['版本', '记录人', '理由', '受影响组合', '只读记录']}>
        {h.revisions.map((t) => (
          <tr key={t.hash}>
            <td>
              V{t.number}
              <br />
              <code>{short(t.hash)}</code>
            </td>
            <td>{t.actor}</td>
            <td>{t.reason}</td>
            <td>{t.affected.join('、') || '无'}</td>
            <td>
              <div className="actions wrap">
                <Download type="harness" hash={t.hash} name={'wiring-V' + t.number + '.json'}>
                  下载 V{t.number}
                </Download>
                {t !== h.revisions[0] && (
                  <Download
                    type="harness"
                    hash={{ kind: 'compare', base: t.hash }}
                    name={'compare-V' + t.number + '.json'}
                  >
                    与 V{t.number} 对比
                  </Download>
                )}
              </div>
            </td>
          </tr>
        ))}
      </Table>
      <h3>评审批次</h3>
      <p>可将含问题的组合留作复核。保存当时的版本、接线和缺项，不能作为已生产的证明。</p>
      <div className="fields">
        <Field label="批次编号" value={name} onChange={(e) => N(e.target.value)} />
        <Field label="数量 / 套" type="number" value={qty} onChange={(e) => Q(e.target.value)} />
        <Field label="装配组合">
          <select value={group} onChange={(e) => G(e.target.value)}>
            {h.current.groups.map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </select>
        </Field>
        <Button
          tone="primary"
          icon={Archive}
          disabled={!name.trim() || h.stale.length > 0}
          onClick={async () => {
            if (await send({ op: 'batch', name, qty, group }, '评审批次已保存', 'history')) N('')
          }}
        >
          登记评审批次
        </Button>
      </div>
      {h.batches.map((t) => (
        <div key={t.hash} className="heading wrap">
          <span>
            {t.name} · {t.group} · {t.qty} 套
          </span>
          {status(t.state)}
          <code>{short(t.revision)}</code>
          <Download type="harness" hash={t.hash} name="lot-review.json">
            取回 {t.name}
          </Download>
        </div>
      ))}
    </>
  )
}
export function HarnessDialog() {
  const { p, projects, harness: h, open, run, swap } = useApp()
  const c = h.current
  const [tab, choose] = useState(c ? 'map' : 'import')
  const send = async (d, message, next = 'map') => {
    const ok = await run('harness', { ...d, base: h.revisions?.[0]?.hash || null }, message, p.id, true)
    if (ok) choose(next)
    return ok
  }
  return (
    <Modal title="线束与装配" wide>
      {!!h.backlinks.length && (
        <div className="actions wrap">
          作为右板参与
          {h.backlinks.map((k) => (
            <Button icon={ArrowRight} key={k} onClick={() => swap(k, 'projects')}>
              前往 {projects.find((t) => t.id === k)?.slot || projects.find((t) => t.id === k)?.board} 查看
            </Button>
          ))}
        </div>
      )}
      {c && (
        <div className="heading wrap">
          <div className="tabs wrap">
            {[
              ['map', '当前方案'],
              ['edit', '人工调整'],
              ['history', '批次与历史'],
              ['import', '换表'],
            ].map(([k, n]) => (
              <button key={k} aria-pressed={tab === k} onClick={() => choose(k)}>
                {n}
              </button>
            ))}
          </div>
          <Tag>
            V{c.number} · {c.source.name}
          </Tag>
        </div>
      )}
      {c && !!h.stale.length && (
        <Notice tone="warn">
          板卡已变，需重新导入。受影响组合为 {h.stale.join('、')}。下方保留原记录。
        </Notice>
      )}
      {tab === 'import' ? (
        <ImportHarness send={send} />
      ) : tab === 'history' ? (
        <History h={h} send={send} />
      ) : tab === 'edit' ? (
        <Manual c={c} send={send} />
      ) : (
        <>
          <Wiring key={c.number} c={c} />
          <p>
            V{c.number} · {c.reason}　影响 {c.affected.join('、') || '无'}　{stamp(c.at)}
          </p>
          <div className="actions wrap">
            <Download type="harness" hash={h.revisions[0].hash} name="assembly.json">
              导出只读方案
            </Download>
            <Button icon={Users} onClick={() => open('team', { tab: 'send' })}>
              分工会审
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
