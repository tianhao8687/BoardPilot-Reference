import React, { useState } from 'react'
import { useApp, Tag, Table, Button, Sect, Field, Notice, Download, short, mm } from './shared'
import { GitBranch, FileDiff } from 'lucide-react'
export function Binding() {
  const { p, run, busy } = useApp(),
    r = p.rebind
  const [choices, choose] = useState({}),
    [rev, setRev] = useState(''),
    [all, show] = useState(false)
  if (!r) return null
  const rows = r.rows.map((row, i) => ({ ...row, i, to: choices[i] ?? row.suggested }))
  const pending = rows.filter((o) => !o.to).length
  const duplicates = rows.some(
    (a) => a.to && a.to !== '@retired' && rows.some((b) => b.i !== a.i && b.to === a.to),
  )
  const changed = rows.filter(
    (o) =>
      !o.suggested ||
      o.old.ref !== o.options[0]?.ref ||
      o.old.x !== o.options[0]?.x ||
      o.old.y !== o.options[0]?.y,
  )
  return (
    <Sect title="核对新版器件" action={<Tag tone="warn">{pending} 个待确认</Tag>}>
      <p>
        {r.name}　{r.rows.length} → {r.toCount} 个器件　·　{short(r.base)} → {short(r.hash)}
      </p>
      <Notice>
        按对象标识、封装和端点匹配。确认后生成独立只读版本。原物料、实测、固件和批准保留在旧版，不自动套用。
      </Notice>
      <div className="heading">
        <h3>对应关系</h3>
        <Button icon={FileDiff} onClick={() => show(!all)}>
          {all ? '仅看变化' : '全部 ' + rows.length + ' 项'}
        </Button>
      </div>
      {all || changed.length > 0 ? (
        <Table heads={['原器件', '匹配依据', '新器件 · X / Y（mm） · 源文件行号']}>
          {(all ? rows : changed).map((o) => (
            <tr key={o.i}>
              <td>
                <b>{o.old.ref}</b>
                <br />
                <small>
                  {mm(o.old.x)} / {mm(o.old.y)}
                </small>
              </td>
              <td>
                {o.reason}
                {!o.suggested && <small> · 需确认</small>}
              </td>
              <td>
                <select
                  className="bindingChoice"
                  aria-label={o.old.ref + ' 对应器件'}
                  value={o.to || ''}
                  onChange={(e) => choose({ ...choices, [o.i]: e.target.value })}
                >
                  <option value="">请选择对应关系</option>
                  {o.options.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.ref} · {mm(n.x)} / {mm(n.y)} · {n.side === 'top' ? '顶' : '底'}面 {n.rotation}° · L
                      {n.line}
                    </option>
                  ))}
                  <option value="@retired">不再关联</option>
                </select>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <p>器件位号与位置均一致。可展开全部核对。</p>
      )}
      {duplicates && <Notice tone="warn">同一新器件被选中两次。请重新选择。</Notice>}
      <div className="bindingRow">
        <Field
          label="新版本标识"
          value={rev}
          onChange={(e) => setRev(e.target.value)}
          placeholder="如 C"
          maxLength={32}
        />
        <Button onClick={() => run('discardBinding', { ref: r.ref }, '已放弃，原版不变')}>放弃重绑</Button>
        <Button
          tone="primary"
          icon={GitBranch}
          disabled={!!pending || duplicates || !rev.trim() || rev.trim() === p.rev || !!busy}
          onClick={() => run('bind', { ref: r.ref, rev, choices }, '已打开新版本，映射表可在资料页下载')}
        >
          确认并创建新版
        </Button>
      </div>
    </Sect>
  )
}
export function Mapping() {
  const { p } = useApp(),
    r = p.mapping
  if (!r) return null
  return (
    <Sect
      title="器件重绑记录"
      action={
        <Download type="mapping" name="mapping.json">
          导出对应表
        </Download>
      }
    >
      <p>
        {short(r.base)} → {short(r.hash)} · {r.map.length} 个旧对象 · {r.added.length} 个新对象
      </p>
      {r.map
        .filter((t) => t.manual || t.previous.ref !== t.current?.ref)
        .map((t) => (
          <p key={t.previous.id}>
            {t.previous.ref} → {t.current?.ref || '不关联'} · {t.by} · {t.manual ? '人工确认' : '唯一匹配'}
          </p>
        ))}
      <Notice>{r.note}</Notice>
    </Sect>
  )
}
