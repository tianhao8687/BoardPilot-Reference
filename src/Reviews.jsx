import React, { useState } from 'react'
import {
  UserRoundPlus,
  FileKey2,
  FileInput,
  Check,
  Plus,
  ArrowRight,
  Send,
  ShieldCheck,
} from 'lucide-react'
import {
  Modal,
  Button,
  Empty,
  Field,
  KeyVal,
  Download,
  Tag,
  Notice,
  useApp,
  stamp,
  short,
  money,
} from './shared'
import { WirePatch, endpoints } from './Harness'
const role = { mechanical: '结构尺寸', procurement: '采购选料', pin: '接口针脚', option: '装配选项' }
const status = {
  offered: '待负责人确认',
  declined: '已退回',
  accepted: '已采纳建议',
  deferred: '已延期',
  pending: '待回复',
  superseded: '已取代',
  withdrawn: '已撤回',
}
const active = (r) => ['pending', 'deferred', 'offered'].includes(r.status)
const key = (r) => ({ ticket: r.ticket, version: r.version })
function People({ act }) {
  const {
    team: { own, contacts },
    toast,
  } = useApp()
  const [name, N] = useState(''),
    [raw, F] = useState(''),
    [peer, P] = useState(),
    [check, C] = useState(false)
  const read = async (e) => {
    const f = e.target.files[0]
    P(null)
    C(false)
    if (!f) return
    try {
      if (f.size > 2200) throw Error()
      const raw = await f.text(),
        d = JSON.parse(raw)
      if (d.format !== 'boardpilot.card.1' || typeof d.name !== 'string' || !/^[0-9a-f]{64}$/.test(d.id))
        throw Error()
      F(raw)
      P(d)
    } catch {
      toast('名片格式不符，请选择对方导出的公开名片', true)
    }
  }
  return (
    <>
      <Notice>
        一位成员使用一个独立工作区。请在各自的电脑或受保护的系统账户上操作。仅交换公开名片和指定收件人的会审文件。不要分享数据目录和私钥。
      </Notice>
      {!own ? (
        <>
          <Field
            label="我的显示名"
            value={name}
            onChange={(e) => N(e.target.value)}
            maxLength={42}
            placeholder="填写本人姓名或内部代号"
          />
          <Button
            tone="primary"
            icon={UserRoundPlus}
            disabled={!name.trim()}
            onClick={() => act({ op: 'identity', name }, '已在本数据目录创建身份')}
          >
            创建本机身份
          </Button>
        </>
      ) : (
        <>
          <div className="teamBlock">
            <div className="heading wrap">
              <h3>{own.name} · 本机身份</h3>
              <Download type="reviewFile" hash={{ op: 'card' }} name="public-card.json">
                导出公开名片
              </Download>
            </div>
            <code>{own.id}</code>
          </div>
          <Field label="添加成员的公开名片">
            <input type="file" accept=".json" onChange={read} />
          </Field>
          {peer && (
            <div className="teamBlock">
              <strong>{peer.name}</strong>
              <code>{peer.id}</code>
              <label className="check">
                <input type="checkbox" checked={check} onChange={(e) => C(e.target.checked)} />
                已通过另一种方式与本人核对完整指纹
              </label>
              <Button
                tone="primary"
                icon={ShieldCheck}
                disabled={!check}
                onClick={async () => {
                  if (await act({ op: 'trust', raw, confirm: peer.id }, '已记录核对结果')) {
                    P(null)
                    C(false)
                  }
                }}
              >
                确认成员
              </Button>
            </div>
          )}
          {contacts.length > 0 && <h3>已核对成员</h3>}
          {contacts.map((t) => (
            <div key={t.id} className="teamBlock">
              <div className="heading">
                <b>{t.name}</b>
                <Button onClick={() => act({ op: 'forget', peer: t.id }, '已移除成员')}>移除成员</Button>
              </div>
              <code>{t.id}</code>
            </div>
          ))}
        </>
      )}
    </>
  )
}
function Assign({ act }) {
  const {
    team,
    p,
    harness: { current: c },
    open,
  } = useApp()
  const people = team.contacts
  const kinds = Object.keys(role).filter((k) =>
    k === 'mechanical'
      ? p.pending?.action.kind === 'layout' && ['pending', 'deferred'].includes(p.pending.state)
      : k === 'procurement'
        ? p.parts.length
        : !!c,
  )
  const [kind, K] = useState(kinds[0]),
    [peer, P] = useState(people[0]?.id),
    [selection, T] = useState(''),
    [reason, R] = useState('')
  if (!people.length || !kinds.length)
    return <Notice>请先核对成员名片。需要一项待审布局、采购表或线束方案才能分工。</Notice>
  const chosen = kinds.includes(kind) ? kind : kinds[0]
  const options =
    chosen === 'pin'
      ? endpoints(c)
      : chosen === 'option'
        ? c.groups.map((t) => ({ key: t.name, title: t.name }))
        : []
  const target = options.find((t) => t.key === selection)?.key || options[0]?.key
  return (
    <div className="teamBlock">
      <div className="fields">
        <Field label="交给谁">
          <select value={peer} onChange={(e) => P(e.target.value)}>
            {people.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {short(t.id)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="只分享这项内容">
          <select
            value={chosen}
            onChange={(e) => {
              K(e.target.value)
              T('')
            }}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {role[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!!options.length && (
        <Field label="限定对象">
          <select value={target} onChange={(e) => T(e.target.value)}>
            {options.map((t) => (
              <option key={t.key} value={t.key}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      <p>
        包含板位、版本、装配变体和
        {
          {
            mechanical: '接口位置与基准',
            procurement: '本位号候选、数量和报价',
            pin: '所选针脚定义与受影响组合名称',
            option: '所选装配组合及必装要求',
          }[chosen]
        }
        。会审说明对收件人可见。不会附带工程原件。
      </p>
      <Field
        label="会审说明"
        value={reason}
        onChange={(e) => R(e.target.value)}
        maxLength={235}
        placeholder="说明要确认的取舍和依据"
      />
      <Button
        icon={Plus}
        tone="primary"
        disabled={!reason.trim()}
        onClick={async () => {
          if (
            await act(
              { op: 'assign', peer, kind: chosen, target, reason },
              '会审单已创建，请下载并交给指定成员',
            )
          )
            R('')
        }}
      >
        创建会审单
      </Button>
    </div>
  )
}
function Card({ r, mine, act }) {
  const s = r.subject,
    { team, open } = useApp()
  const contact = team.contacts.find((t) => t.id === (mine ? r.peer : r.sender))
  const [decision, D] = useState(r.status === 'offered' ? 'withdrawn' : 'offered'),
    [reason, R] = useState(''),
    [patch, P] = useState({})
  const initial = {
    mechanical: { x: s.to },
    procurement: { lot: s.lot, part: s.selected || s.choices?.[0]?.part },
    pin: s.endpoint,
    option: { fitted: s.fitted },
  }[r.kind]
  const summary = {
    mechanical: s.ref + ' · ' + s.from + ' → ' + s.to + ' mm',
    procurement: s.ref + ' · ' + s.lot + ' 套',
    pin:
      s.slot +
      ' · ' +
      s.endpoint?.ref +
      '.' +
      s.endpoint?.pin +
      '　' +
      s.endpoint?.signal +
      ' / ' +
      s.endpoint?.mv +
      ' mV',
    option: s.name + ' · ' + (s.required ? '必装' : '选装') + ' · ' + (s.fitted ? '装配' : '不装'),
  }[r.kind]
  const proposed = (d) =>
    d
      ? {
          mechanical: d.x + ' mm',
          procurement: d.part + ' · ' + d.lot + ' 套',
          pin: d.signal + ' · ' + d.mv + ' mV',
          option: d.fitted ? '装配' : '不装',
        }[r.kind]
      : ''
  return (
    <article className="teamBlock">
      <div className="heading wrap">
        <b>
          {role[r.kind]} · {contact?.name || '已移除成员'}
        </b>
        <Tag tone={r.status === 'offered' ? 'warn' : active(r) ? 'blue' : ''}>{status[r.status]}</Tag>
      </div>
      <div className="heading wrap">
        <span>
          {s.slot} / Rev.{s.rev} · {s.variant}　{summary}
        </span>
        <code>
          {short(r.ticket)} · #{r.version}
        </code>
      </div>
      {s.choices?.map((v, i) => (
        <p key={i}>
          {v.part} · {v.nominal} · {v.pack}　采购 {v.order}　缺 {v.gap ?? '未知'}　{money(v.cost)}{' '}
          {v.expired ? '已过期' : ''}
        </p>
      ))}
      {r.kind === 'pin' && <p>涉及 {s.affected?.join('、')}</p>}
      <div className="reviewPath">
        {r.history.map((h) => (
          <div key={h.version}>
            <b>
              {h.actor} · {status[h.status]} {proposed(h.proposal)}
            </b>
            <time>{stamp(h.at)}</time>
            <p>{h.reason}</p>
          </div>
        ))}
      </div>
      {mine ? (
        <>
          <div className="actions wrap">
            {contact && (
              <Download
                type="reviewFile"
                hash={{ op: 'request', ...key(r) }}
                name={'request-' + short(r.ticket) + '-v' + r.version + '.bpmsg'}
              >
                {r.version === 1 ? '下载会审单' : '下载状态通知'}
              </Download>
            )}
            {r.status === 'accepted' && ['pin', 'option'].includes(r.kind) && (
              <Button onClick={() => open('harness')}>核对线束方案</Button>
            )}
          </div>
          {active(r) && (
            <>
              <Field label="处理理由" value={reason} onChange={(e) => R(e.target.value)} maxLength={230} />
              <div className="actions wrap">
                {r.status === 'offered' && (
                  <Button
                    tone="primary"
                    icon={Check}
                    disabled={!reason.trim()}
                    onClick={() =>
                      act({ op: 'accept', ...key(r), reason }, '已采纳到当前工作区，仍需工程师复核')
                    }
                  >
                    采纳建议
                  </Button>
                )}
                <Button
                  disabled={!reason.trim()}
                  onClick={() => act({ op: 'withdraw', ...key(r), reason }, '会审单已撤回，请导出状态通知')}
                >
                  撤回此单
                </Button>
              </div>
            </>
          )}
        </>
      ) : r.reply ? (
        <>
          <Notice>
            已形成回复 · {status[r.reply.status]}　{proposed(r.reply.proposal)}　{r.reply.reason}
          </Notice>
          <Download
            type="reviewFile"
            hash={{ op: 'reply', ...key(r) }}
            name={'reply-' + short(r.ticket) + '.bpmsg'}
          >
            下载回复
          </Download>
        </>
      ) : (
        active(r) && (
          <>
            <Field label="回复方式">
              <select value={decision} onChange={(e) => D(e.target.value)}>
                {(r.status === 'offered'
                  ? ['withdrawn']
                  : ['offered', 'deferred', 'declined', 'withdrawn']
                ).map((k) => (
                  <option key={k} value={k}>
                    {{ offered: '提出建议', deferred: '延期', declined: '退回', withdrawn: '撤回意见' }[k]}
                  </option>
                ))}
              </select>
            </Field>
            {decision === 'offered' &&
              (r.kind === 'mechanical' ? (
                <Field
                  label="建议中心 X / mm"
                  type="number"
                  value={patch.x ?? initial.x}
                  onChange={(e) => P({ x: e.target.value })}
                />
              ) : r.kind === 'procurement' ? (
                <div className="fields">
                  <Field label="建议选料">
                    <select
                      value={patch.part ?? initial.part}
                      onChange={(e) => P({ ...patch, part: e.target.value })}
                    >
                      {s.choices.map((t, i) => (
                        <option key={i}>{t.part}</option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="批量"
                    type="number"
                    value={patch.lot ?? initial.lot}
                    onChange={(e) => P({ ...patch, lot: e.target.value })}
                  />
                </div>
              ) : (
                <WirePatch kind={r.kind} initial={initial} value={patch} onChange={P} />
              ))}
            <Field label="回复理由" value={reason} onChange={(e) => R(e.target.value)} maxLength={230} />
            <Button
              icon={FileKey2}
              tone="primary"
              disabled={!reason.trim()}
              onClick={() =>
                act(
                  { op: 'reply', ...key(r), status: decision, reason, proposal: { ...initial, ...patch } },
                  '已形成回复，请下载并交回',
                )
              }
            >
              形成回复
            </Button>
          </>
        )
      )}
    </article>
  )
}
export function TeamDialog() {
  const { p, run, dialog, team, toast } = useApp()
  const [tab, choose] = useState(
    team.own ? dialog.tab || (team.pending || !team.issued.length ? 'inbox' : 'send') : 'people',
  )
  const [file, F] = useState()
  const act = (d, msg) => run('reviewAction', d, msg, p.id, true)
  const receive = async () => {
    try {
      if (file.size > 240000) return toast('会审文件过大', true)
      const next = await act(
        { op: 'receive', raw: await file.text() },
        '文件已核对。外部建议需要负责人亲自采纳',
      )
      if (next) {
        F(null)
        choose(
          next.team.inbox.some(
            (r) => !team.inbox.some((v) => r.ticket === v.ticket && r.version === v.version),
          )
            ? 'inbox'
            : 'send',
        )
      }
    } catch (e) {
      toast(e.message, true)
    }
  }
  const mine = tab === 'send',
    rows = mine ? team.issued : team.inbox
  return (
    <Modal title="分工会审" wide>
      <div className="heading wrap">
        <div className="tabs wrap">
          {[
            ['inbox', '收到的'],
            ['send', '本板发出的'],
            ['people', '本机与成员'],
          ].map(([k, n]) => (
            <button
              key={k}
              aria-pressed={tab === k}
              disabled={!team.own && k !== 'people'}
              onClick={() => choose(k)}
            >
              {n}
            </button>
          ))}
        </div>
        <Tag>{team.own?.name || '未启用'} · 离线</Tag>
      </div>
      {tab === 'people' ? (
        <People act={act} />
      ) : (
        <>
          <div className="fileLine">
            <Field label="导入会审单、回复或状态通知">
              <input
                key={file ? 'selected' : 'empty'}
                type="file"
                accept=".bpmsg"
                onChange={(e) => F(e.target.files[0])}
              />
            </Field>
            <Button icon={FileInput} onClick={receive} disabled={!file}>
              核对并接收
            </Button>
          </div>
          <p>
            通过文件往返。撤回和换版后请把最新状态通知交给对方。旧文件不能远程删除，过期回复无法采纳。会审没有改板和下单权限。
          </p>
          {mine && <Assign act={act} />}
          {!rows.length && !mine ? (
            <Empty title="尚未收到会审单" detail="先在本机与成员中互换公开名片，再导入发给本人的会审单。" />
          ) : (
            rows
              .slice()
              .sort((a, b) => Number(b.ticket === dialog.ticket) - Number(a.ticket === dialog.ticket))
              .map((r) => <Card key={r.ticket + '-' + r.version} r={r} mine={mine} act={act} />)
          )}
        </>
      )}
    </Modal>
  )
}
