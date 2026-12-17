import { Disputes } from './Disputes'
import React, { useState, useRef } from 'react'
import {
  AlertOctagon,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  History,
  Inbox,
  ListChecks,
  PanelRightOpen,
  RefreshCw,
  Search,
  UserRound,
  Users,
  X,
  BadgeCheck,
  Undo2,
} from 'lucide-react'
import { useApp, Button, Toolbar, Tag, Modal, Field, Notice, Empty, stamp } from './shared'

const levels = { stop: '先处理', todo: '待决定', later: '已延后' }
const colors = { stop: 'bad', todo: 'blue', later: '' }
const boardName = (t) => t.name + ' · ' + t.board + ' / ' + t.rev
const token = (t) => ({ id: t.id, version: t.version })
const handleDate = (t) =>
  t.due === 'late' ? '逾期 · ' + t.follow.due : t.due === 'today' ? '今天到期' : t.follow?.due || ''
function Priority({ row }) {
  return (
    <Tag tone={colors[row.level]}>
      {row.label === '已延后' && row.level === 'todo'
        ? row.tickets.length
          ? '已有回复'
          : '到期再议'
        : row.label}
    </Tag>
  )
}
function Owner({ row: t }) {
  if (!t.follow) return null
  return (
    <span className="followStamp">
      <UserRound size={13} />
      <span>{t.follow.owner}</span>
      {t.due && (
        <span className={t.due}>
          <CalendarDays size={13} />
          {handleDate(t)}
        </span>
      )}
    </span>
  )
}
export function FollowDialog() {
  const {
    dialog: { item: t },
    run,
    busy,
  } = useApp()
  const [owner, O] = useState(t.follow?.owner || ''),
    [due, D] = useState(t.follow?.due || ''),
    [note, N] = useState(t.follow?.note || '')
  return (
    <Modal title="安排跟进">
      <div className="heading wrap">
        <h3>{t.title}</h3>
        <Priority row={t} />
      </div>
      <p>
        {boardName(t)} · {t.variant}
      </p>
      <Notice>
        只在这台电脑上标记跟进人和日期，不发送消息、不授予修改权限。到期状态按北京时间显示。换版或换对象后不沿用。
      </Notice>
      <form
        className="followForm"
        onSubmit={(e) => {
          e.preventDefault()
          run('agendaNote', { ...token(t), owner, due, note }, '已保存本机跟进，工程审批保持不变')
        }}
      >
        <div className="fields">
          <Field
            label="跟进人"
            value={owner}
            placeholder="姓名或职责"
            onChange={(e) => O(e.target.value)}
            required
            maxLength={40}
          />
          <Field label="跟进日期（可选）">
            <input
              type="date"
              min="2000-01-01"
              max="2099-12-31"
              value={due}
              onChange={(e) => D(e.target.value)}
            />
          </Field>
        </div>
        <Field
          label="跟进说明（可选）"
          value={note}
          maxLength={160}
          onChange={(e) => N(e.target.value)}
          placeholder="需要核对的图纸、批次或下一步"
        />
        <div className="actions wrap">
          <Button type="submit" tone="primary" disabled={!!busy || !owner.trim()}>
            保存跟进
          </Button>
          {t.follow && (
            <Button
              disabled={!!busy}
              onClick={() =>
                run('agendaNote', { ...token(t), clear: true }, '已清除本条跟进标记，原待办仍保留')
              }
            >
              清除跟进标记
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
function Preview({ item: t, visit, detailRef }) {
  const { open, busy } = useApp()
  return (
    <section className="agendaPreview" ref={detailRef} aria-label="影响与依据" tabIndex={-1}>
      <header>
        <div className="heading wrap">
          <span className="agendaCap">影响与依据</span>
          <Priority row={t} />
        </div>
        <h2>{t.title}</h2>
        <p>
          {boardName(t)} · {t.variant}
        </p>
      </header>
      <div className="agendaBody">
        <dl>
          {t.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="sourceNote">来源　{t.source}</div>
        <h3>需要核对</h3>
        <ul>
          {t.impact.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
        <p>{t.next}</p>
        <div className="agendaContinue">
          <BadgeCheck size={15} />
          <span>{t.keep}</span>
        </div>
        {t.follow && (
          <div className="assigned">
            <Owner row={t} />
            {t.follow.note && <p>{t.follow.note}</p>}
          </div>
        )}
        <div className="actions wrap">
          <Button icon={ArrowUpRight} tone="primary" disabled={!!busy} onClick={() => visit(t)}>
            {t.action}
          </Button>
          {t.tickets.length > 0 && t.kind !== 'reply' && (
            <Button icon={Users} disabled={!!busy} onClick={() => visit(t, true)}>
              核对 {t.tickets.length} 份会审建议
            </Button>
          )}
          <Button icon={CalendarDays} disabled={!!busy} onClick={() => open('follow', { item: t })}>
            {t.follow ? '调整跟进' : '安排跟进'}
          </Button>
        </div>
      </div>
    </section>
  )
}
export function Agenda() {
  const {
    p,
    nav,
    agenda: { rows, counts, day },
    entry,
    team,
    run,
    go,
    open,
    busy,
  } = useApp()
  const [mode, M] = useState('all'),
    [search, S] = useState(''),
    [scope, C] = useState(!!nav.localQueue),
    [chosen, H] = useState(''),
    [sort, I] = useState(false)
  const detail = useRef(null)
  const items = rows.filter(
    (t) =>
      (mode === 'all' || t.level === mode) &&
      (!scope || t.project === p.id) &&
      [
        t.title,
        t.detail,
        t.label,
        boardName(t),
        t.variant,
        t.source,
        t.follow?.owner,
        t.follow?.note,
        ...t.facts.flat(),
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const selected = items.find((t) => t.id === chosen) || items[0]
  const preview = (t) => {
    H(t.id)
    if (window.matchMedia('(max-width: 1050px)').matches)
      requestAnimationFrame(() => {
        detail.current?.focus({ preventScroll: true })
        detail.current?.scrollIntoView({ block: 'start' })
      })
  }
  async function visit(t, reply = false) {
    const next = await run('agendaOpen', { ...token(t), reply })
    if (!next || next.p.id !== t.project) return
    const d = reply ? { dialog: 'team', tab: 'send', ticket: t.tickets[0] } : t.target
    if(d.conflict){
      H(t.id)
      requestAnimationFrame(()=>document.getElementById('pin-review-'+d.conflict)?.scrollIntoView({block:'center'}))
    }
    if (d.dialog) open(d.dialog, { tab: d.tab, lot: d.lot, ticket: d.ticket })
    if (d.parked)
      requestAnimationFrame(() =>
        document.getElementById('held-' + d.parked)?.scrollIntoView({ block: 'center' }),
      )
  }
  const reset = () => {
    M('all')
    S('')
    C(false)
    H('')
  }
  return (
    <>
      <Toolbar
        title="决策中心"
        detail="先处理会挡住写入、交付或定位的事。点待办回到工程，点「影响」可先看依据。"
      >
        <Button icon={RefreshCw} disabled={!!busy} onClick={() => go('decisions', {}, false)}>
          刷新待办
        </Button>
        <Button icon={Users} onClick={() => open('team')}>
          分工会审
        </Button>
        <Button icon={History} onClick={() => open('history')}>
          操作记录
        </Button>
      </Toolbar>
      <Disputes key={p.id}/>
      {team.pending > 0 && (
        <div className="agendaInbox">
          <Inbox size={18} />
          <span>另有 {team.pending} 份发给本机的会审单</span>
          <Button onClick={() => open('team', { tab: 'inbox' })}>查看来单</Button>
        </div>
      )}
      <section className="agendaHead">
        <div className="heading wrap">
          <h2>跨项目待办 · {rows.length}</h2>
          <div className="agendaPref">
            <span>启动时</span>
            <select
              aria-label="启动时打开"
              value={entry}
              onChange={(e) => run('entry', { value: e.target.value }, '已更新下次启动的入口')}
            >
              <option value="resume">继续上次工作</option>
              <option value="review">先看决策中心</option>
            </select>
          </div>
        </div>
        <div className="agendaControls">
          <div className="agendaFilters" role="group" aria-label="按处理顺序筛选">
            {[
              [null, 'all', '全部', rows.length],
              [AlertOctagon, 'stop', levels.stop, counts.stop],
              [ListChecks, 'todo', levels.todo, counts.todo],
              [Clock3, 'later', levels.later, counts.later],
            ].map(([Icon, k, name, n]) => (
              <button type="button" key={k} aria-pressed={mode === k} onClick={() => M(k)}>
                {Icon && <Icon size={14} />} {name} <b>{n}</b>
              </button>
            ))}
          </div>
          <label className="centerSearch">
            <Search size={15} />
            <input
              aria-label="搜索待办"
              placeholder="工程、位号或跟进人"
              value={search}
              onChange={(e) => S(e.target.value)}
            />
            {search && <Button icon={X} tone="ghost" label="清空搜索" onClick={() => S('')} />}
          </label>
          <label className="sameScope">
            <input type="checkbox" checked={scope} onChange={(e) => C(e.target.checked)} />
            仅本版
          </label>
        </div>
      </section>
      <div className="agendaGrid">
        <div className="agendaList">
          <div className="agendaCount">
            <span role="status">
              当前 {items.length} 项 · 北京时间 {day}
            </span>
            <button className="link" aria-expanded={sort} onClick={() => I(!sort)}>
              排序依据
            </button>
          </div>
          {sort && (
            <p className="agendaWhy">
              先查保存状态不明的副本和外部任务，再看装配、基准、位置与引脚冲突。其他待办按跟进日期、任务种类、回复数量和受影响任务数排列。延后项到期会回到待决定。日期只在刷新或读取时更新。
            </p>
          )}
          {items.map((t, i) => (
            <React.Fragment key={t.id}>
              {(i === 0 || items[i - 1].level !== t.level) && (
                <h3 className="levelTitle">{levels[t.level]}</h3>
              )}
              <div
                className={'agendaRow ' + (t.id === selected?.id ? 'isCurrent ' : '') + t.level}
                data-kind={t.kind}
                data-level={t.level}
              >
                <button
                  type="button"
                  className="decisionItem"
                  onClick={() => visit(t)}
                  disabled={!!busy}
                  title={'打开 · ' + t.action}
                >
                  <span className="agendaLine">
                    <Priority row={t} />
                    <span>{boardName(t)}</span>
                  </span>
                  <b>{t.title}</b>
                  <span className="agendaDetail">
                    {t.detail}
                    {t.tickets.length > 0 && t.kind !== 'reply' ? ' · ' + t.tickets.length + ' 份回复' : ''}
                  </span>
                  <Owner row={t} />
                </button>
                <button
                  className="viewImpact"
                  aria-label={'查看影响 · ' + t.title + ' · ' + boardName(t)}
                  aria-pressed={t.id === selected?.id}
                  onClick={() => preview(t)}
                >
                  <PanelRightOpen size={15} />
                  影响
                </button>
              </div>
            </React.Fragment>
          ))}
          {!items.length &&
            (rows.length ? (
              <Empty title="没有符合条件的待办" detail="可清空条件后再查。">
                <Button onClick={reset}>显示全部待办</Button>
              </Empty>
            ) : (
              <Empty title="暂时没有工程待办" detail="仍需按项目要求核对资料。没有待办不表示可以投产。">
                <Button icon={ArrowRight} onClick={() => go(p.g ? 'board' : 'plan')}>
                  回到工程
                </Button>
              </Empty>
            ))}
        </div>
        {selected ? (
          <Preview item={selected} visit={visit} detailRef={detail} />
        ) : (
          <div className="agendaPlaceholder">在这里查看问题来源、影响范围和下一步。</div>
        )}
      </div>
    </>
  )
}

// The source line stays visible after review. No "test passed" transition exists here.
export function LogOpinion({ row: r, active }) {
  const { run, busy } = useApp()
  const [editing, E] = useState(false),
    [note, N] = useState(''),
    [confirm, C] = useState(false)
  const seen = r.checks?.at(-1)?.state === 'seen'
  const save = async () => {
    const ok = await run(
      'reviewLog',
      {
        id: r.id,
        sample: r.sample,
        hash: r.hash,
        line: r.line,
        state: seen ? 'reopen' : 'seen',
        note,
        confirm,
      },
      seen ? '已重新列入待判读' : '已留下意见，原始结果未变',
    )
    if (ok) {
      E(false)
      C(false)
      N('')
    }
  }
  return (
    <div className="logOpinion">
      <div className="heading wrap">
        <Tag tone={seen || !active ? '' : 'warn'}>
          {!active ? '原轮结果' : seen ? '已阅 · 保留原结果' : '结果待判读'}
        </Tag>
        {active && (
          <Button icon={seen ? Undo2 : ListChecks} onClick={() => E(!editing)}>
            {editing ? '取消' : seen ? '重新打开判读' : '填写判读意见'}
          </Button>
        )}
      </div>
      {r.checks?.map((c, i) => (
        <p key={i}>
          {stamp(c.at)} · {c.state === 'seen' ? '已阅' : '重新打开'}　{c.note}
        </p>
      ))}
      {editing && active && (
        <>
          <Field
            label="判读意见"
            value={note}
            maxLength={200}
            onChange={(e) => N(e.target.value)}
            placeholder="结合时序说明结果，保留未确定的原因"
          />
          <label className="reviewConsent">
            <input type="checkbox" checked={confirm} onChange={(e) => C(e.target.checked)} />
            只核对 {r.sample} 的第 {r.line} 行，不把已阅当作验证通过。
          </label>
          <Button tone="primary" disabled={!confirm || !note.trim() || !!busy} onClick={save}>
            {seen ? '确认重新打开' : '标记已阅'}
          </Button>
        </>
      )}
    </div>
  )
}
