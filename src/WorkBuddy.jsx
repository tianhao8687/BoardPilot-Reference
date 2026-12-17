import React, { useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useDesk } from './Studio'
import { short, stamp } from './shared'

const title = (v) => (v === 'local' ? 'PC 助理消息' : 'WorkBuddy 云任务')
export function BuddyConnection({ v }) {
  const { assignments: a } = useDesk()
  const [link, L] = useState(null),
    [pin, P] = useState(''),
    [note, N] = useState('')
  async function apply(step) {
    const r = await a.act('wbAuth', {
      channel: v.channel,
      step,
      confirm: true,
      ...(step === 'redeem' ? { flow: link.flow, pin } : {}),
      ...(step === 'revoke' ? { alias: v.alias } : {}),
    })
    P('')
    if (!r) return
    if (step === 'begin') {
      L(r)
      N('')
      return
    }
    if (step === 'revoke')
      N(
        '本机已断开。' +
          (r.brokerConfirmed ? '授权服务已清理接入凭证。' : '授权服务未确认清理。') +
          '平台授权请在 WorkBuddy 单独撤销。',
      )
    L(null)
  }
  return (
    <details className="waInfo">
      <summary>
        {title(v.channel)} · {v.configured ? (v.alias ? '连接管理' : '独立授权') : '未配置授权服务'}
      </summary>
      <div className="waGrant">
        <small>{v.note}</small>
        <small>申请范围　{v.scope.join('、')}</small>
        {v.channel === 'local' && (
          <small className="waAlert">PC 助理可能拥有本机工具权限。只交接公开料号，回复要本人确认。</small>
        )}
        {!v.configured ? (
          <small>由获准应用的管理员配置独立接入服务。请勿把平台密钥填入桌面端。</small>
        ) : v.alias ? (
          <>
            <span>
              {v.alias}　有效至 {stamp(new Date(v.until).toISOString())}
            </span>
            <button className="dOutline" disabled={!!a.busy} onClick={() => apply('probe')}>
              重新检测此通道
            </button>
            <button className="dLink" disabled={!!a.busy} onClick={() => apply('revoke')}>
              断开此通道并停止本地接纳
            </button>
          </>
        ) : (
          <>
            {link && (
              <>
                <a target="_blank" rel="noreferrer noopener" href={link.url}>
                  打开一次性授权链接 <ExternalLink size={14} />
                </a>
                <label>
                  授权成功后的 9 位确认码
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={9}
                    autoComplete="off"
                    value={pin}
                    onChange={(e) => P(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <button
                  className="dPrimary"
                  disabled={!!a.busy || pin.length !== 9}
                  onClick={() => apply('redeem')}
                >
                  确认并检测此通道
                </button>
              </>
            )}
            <button className="dOutline" disabled={!!a.busy} onClick={() => apply('begin')}>
              {link ? '重新生成一次性链接' : '生成授权链接'}
            </button>
          </>
        )}
        {note && <small role="status">{note}</small>}
      </div>
    </details>
  )
}
export function BuddyForm({ p, channel, setChannel, parts, setParts }) {
  const candidates = [
    ...new Set([p.candidate, ...p.parts.filter((r) => r.ref === p.ref).map((r) => r.part)].filter(Boolean)),
  ]
  return (
    <fieldset className="wbPick">
      <legend>WorkBuddy · 仅查公开手册</legend>
      <label>
        交接通道
        <select aria-label="手册交接通道" value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="cloud">云任务</option>
          <option value="local">PC 助理消息 · 本人核对</option>
        </select>
      </label>
      <label>
        完整公开料号
        <input
          aria-label="完整公开料号"
          maxLength={280}
          placeholder="最多 4 个，用逗号分隔"
          value={parts}
          onChange={(e) => setParts(e.target.value)}
        />
      </label>
      {!!candidates.length && (
        <div>
          {candidates.map((c) => (
            <button
              type="button"
              className="dLink"
              key={c}
              onClick={() => setParts([parts, c].filter(Boolean).join('，'))}
            >
              ＋ {c}
            </button>
          ))}
        </div>
      )}
      <small>只发送这里确认的料号。正文、图纸与报价保留在本机。留空时只记录要求。</small>
    </fieldset>
  )
}
export function BuddyGrant({ t, j, run }) {
  const { assignments: a } = useDesk()
  const ctx = t.context,
    v = a.providers.find((s) => s.provider === 'workbuddy-' + ctx.channel)
  const local = ctx.channel === 'local'
  const [ok, O] = useState(false),
    [pc, P] = useState(false)
  const approved = v?.status === 'ready' && ok && (!local || pc)
  const send = (resume = false) =>
    run('start', { alias: v.alias, digest: t.digest, consent: ok, lowRisk: pc, resume })
  return (
    <div className="waGrant">
      <div className="dRow">
        <ShieldCheck size={16} />
        <b>{title(ctx.channel)}</b>
        <span>{v?.alias}</span>
      </div>
      <pre>{ctx.parts.join('\n')}</pre>
      <small>
        发送上列料号、固定查证要求和随机任务号。单轮上限 230 秒，平台费用未知。停止接纳后，宿主可能仍在运行。
      </small>
      <label className="dRow">
        <input type="checkbox" checked={ok} onChange={(e) => O(e.target.checked)} />
        我确认这些是可外发的公开料号
      </label>
      {local && (
        <label className="dRow">
          <input type="checkbox" checked={pc} onChange={(e) => P(e.target.checked)} />
          我知悉 PC 助理可能有本机权限，只委托低风险的资料查询
        </label>
      )}
      {v && v.status !== 'ready' && <BuddyConnection v={v} />}
      <div className="dActions">
        {!local && j?.provider === 'workbuddy' && j?.message?.stopReason === 'end_turn' && (
          <button className="dOutline" disabled={!!a.busy || !approved} onClick={() => send(true)}>
            授权追加到原云任务
          </button>
        )}
        <button className="dPrimary" disabled={!!a.busy || !approved} onClick={() => send()}>
          {local ? '确认交接消息' : '授权新建云任务'}
        </button>
      </div>
    </div>
  )
}
export function BuddyStatus({ j, run, result }) {
  const { assignments: a } = useDesk()
  const { permission, candidate, multiple, state } = j?.assist || {}
  const decide = (action, handle) => run('wbDecision', { action, handle, confirm: true })
  return (
    <>
      {state === 'message' && (
        <small>消息已送达，尚未核实回复。{multiple ? '归属不唯一，已禁止自动关联。' : ''}</small>
      )}
      {permission && (
        <div className="waGrant">
          <strong>宿主请求确认 · {stamp(new Date(permission.expires).toISOString())} 前有效</strong>
          <small>此轮没有执行命令或写入文件的授权。</small>
          <button
            className="dOutline"
            disabled={!!a.busy}
            onClick={() => decide(permission.action, permission.handle)}
          >
            {permission.action === 'reject' ? '拒绝工具权限' : '仅请求公开手册页码'}
          </button>
        </div>
      )}
      {candidate && !multiple && (
        <div className="waGrant">
          <b>PC 消息候选 · {candidate.id}</b>
          <pre>{candidate.text}</pre>
          <button
            className="dOutline"
            disabled={!!a.busy}
            onClick={() => decide('acknowledge', candidate.id)}
          >
            我已核实归属，保存为人工交接
          </button>
        </div>
      )}
      {result?.rows && (
        <div className="waGrant">
          <b>{result.manual ? '人工关联的 PC 消息' : '云端手册核对'} · 待独立核对</b>
          {result.rows.map((v) => (
            <div key={v.part}>
              {v.part}　{v.page}　{v.missing}
            </div>
          ))}
          <details className="waInfo">
            <summary>查看原文和产物摘要</summary>
            <pre>{result.answer}</pre>
            {j?.message?.artifacts?.map((v) => (
              <div key={v.key}>
                {v.type} · {short(v.hash)} · 未下载
              </div>
            ))}
          </details>
        </div>
      )}
    </>
  )
}
