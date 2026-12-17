import React, { useState } from 'react'
import { zipSync } from 'fflate'
import { FolderInput, FileArchive, FolderOpen, ArrowRight, FileSearch, MapPin, Check } from 'lucide-react'
import {
  useApp,
  Button,
  Modal,
  Download,
  Import,
  Field,
  Table,
  Notice,
  Sect,
  Tag,
  short,
  bytes64,
} from './shared'

const MB = 1024 * 1024
const filename = (f) => f.webkitRelativePath || f.name
const accepted = (n) =>
  /\.(eprj3|esch2|ecfg|epcb2|enet)$/i.test(n) && !n.split('/').some((v) => v.startsWith('.'))
const size = (n) => (n >= MB ? (n / MB).toFixed(2) + ' MB' : Math.ceil(n / 1024) + ' KB')
export function IntakeButton() {
  const { open } = useApp()
  return (
    <Button icon={FolderInput} onClick={() => open('intake')}>
      读取嘉立创工程
    </Button>
  )
}
export function IntakeDialog() {
  const { inspect, run, busy } = useApp()
  const [set, files] = useState(null),
    [preview, view] = useState(null),
    [error, fail] = useState(''),
    [loading, L] = useState(false)
  const [pick, choose] = useState(''),
    [mode, chooseMode] = useState(''),
    [net, pair] = useState(''),
    [why, reason] = useState('')
  const [name, N] = useState(''),
    [rev, R] = useState('A'),
    [variant, V] = useState('标准装配'),
    [confirm, C] = useState(false)
  const selected = preview?.boards.find((v) => v.doc === pick)
  function selectBoard(row) {
    choose(row?.doc || '')
    chooseMode(row?.complete ? 'sheets' : '')
    pair('')
    reason('')
    C(false)
  }
  function load(e, folder) {
    const list = Array.from(e.target.files)
    e.target.value = ''
    files(null)
    view(null)
    fail('')
    selectBoard(null)
    N('')
    R('A')
    V('标准装配')
    if (!list.length) return
    const chosen = folder ? list.filter((f) => accepted(filename(f))) : list
    const total = chosen.reduce((n, f) => n + f.size, 0)
    if (!chosen.length || (!folder && !/\.zip$/i.test(chosen[0].name)))
      return fail('请选择含 .eprj3 的目录或普通 ZIP。')
    if (chosen.length > 140 || total > 24 * MB || chosen.some((t) => !t.size || t.size > 8 * MB))
      return fail('每份文件需为 1 字节至 8 MB，目录最多 140 份、合计 24 MB。可先在嘉立创另存精简副本。')
    files({ folder, chosen, total, skipped: list.length - chosen.length })
  }
  async function check() {
    L(true)
    fail('')
    view(null)
    selectBoard(null)
    try {
      let source = set.chosen[0]
      if (set.folder) {
        const data = Object.create(null)
        for (const file of set.chosen) {
          const path = filename(file)
          if (Object.hasOwn(data, path) || path.includes('\\') || path.includes('..' + '/'))
            throw Error('路径重复或不明确，请重新选择工程目录')
          data[path] = new Uint8Array(await file.arrayBuffer())
        }
        source = new Blob([zipSync(data, { level: 3, mtime: new Date(2000, 0, 1) })], {
          type: 'application/zip',
        })
      }
      if (source.size > 8 * MB) throw Error('压缩后超过 8 MB，请仅保留要核对的工程原件')
      const base64 = await bytes64(source)
      const got = await inspect('inspectArchive', { base64 })
      view({ ...got, base64 })
      N(got.name)
      if (got.boards.length === 1 && !got.boards[0].blocked) selectBoard(got.boards[0])
    } catch (e) {
      fail(e.message)
    } finally {
      L(false)
    }
  }
  const valid =
    selected &&
    !selected.blocked &&
    confirm &&
    name.trim() &&
    rev.trim() &&
    variant.trim() &&
    ((mode === 'sheets' && selected.complete) || (mode === 'board' && why.trim()))
  const submit = () =>
    run(
      'commitArchive',
      {
        ticket: preview.ticket,
        base64: preview.base64,
        doc: pick,
        mode,
        net,
        name,
        rev,
        variant,
        reason: why,
        confirm,
      },
      '已建立只读工程。原项目和原始文件保持不变。',
    )
  const blocked = !!busy || loading
  return (
    <Modal title="读取嘉立创工程" wide>
      <p>选择嘉立创专业版的 .eprj3 工程目录，或将整个目录打包为 ZIP。只在本机核对，预览不会建立项目。</p>
      <div className="inputPair">
        <label className="pickNative">
          <FolderOpen size={20} />
          <span>
            <b>选择工程目录</b>
            <small>索引、PCB、图页、配置和可选 .enet</small>
          </span>
          <input
            type="file"
            multiple
            ref={(e) => e?.setAttribute('webkitdirectory', '')}
            aria-label="选择工程目录"
            disabled={blocked}
            onChange={(e) => load(e, true)}
          />
        </label>
        <label className="pickNative">
          <FileArchive size={20} />
          <span>
            <b>选择 ZIP</b>
            <small>普通单卷，压缩后不超过 8 MB</small>
          </span>
          <input
            type="file"
            accept=".zip"
            aria-label="选择工程 ZIP"
            disabled={blocked}
            onChange={(e) => load(e, false)}
          />
        </label>
      </div>
      {set && (
        <div className="intakeChoice">
          <span>
            <b>{set.folder ? filename(set.chosen[0]).split('/')[0] : set.chosen[0].name}</b>
            <small>
              {size(set.total)} ·{' '}
              {set.folder
                ? set.chosen.length + ' 份，已排除 ' + set.skipped + ' 份无关文件'
                : '整份 ZIP 只送往本机服务'}
            </small>
          </span>
          {!preview ? (
            <Button icon={FileSearch} tone="primary" disabled={blocked} onClick={check}>
              {loading ? '正在核对…' : '核对所选资料'}
            </Button>
          ) : (
            <Tag tone="blue">已读取 · {short(preview.hash)}</Tag>
          )}
        </div>
      )}
      {error && <Notice tone="warn">{error}</Notice>}
      {preview && (
        <>
          <div className="fields">
            <Field label="确认 PCB 与板卡" wide>
              <select
                value={pick}
                onChange={(e) => selectBoard(preview.boards.find((b) => b.doc === e.target.value))}
              >
                <option value="">选择一份 PCB 文档</option>
                {preview.boards.map((b) => (
                  <option key={b.doc} value={b.doc}>
                    {b.boardName || '板号缺失'} / {b.pcbName || b.title} · {short(b.doc)}
                    {b.blocked ? ' · 待补资料' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {selected?.blocked && (
            <Notice tone="warn">{selected.blocked}。请回到嘉立创核对索引与板卡，或选择另一份文档。</Notice>
          )}
          {selected && !selected.blocked && (
            <>
              <div className="indexedFacts">
                <div className="heading wrap">
                  <b>
                    {selected.components} 个器件 · PCB {selected.connected} 个非空端点
                  </b>
                  <Tag tone={selected.complete && selected.mapped === selected.components ? 'ok' : 'warn'}>
                    图页定位 {selected.mapped} / {selected.components}
                  </Tag>
                </div>
                <p>
                  {selected.pages.length} 张原理图页　
                  {selected.pages
                    .slice(0, 8)
                    .map((t) => t.title)
                    .join('、')}
                  {selected.pages.length > 8 ? '…' : ''}
                </p>
                <p>
                  板号 <code>{selected.board}</code> · 文档 <code>{selected.doc}</code>
                </p>
                {selected.warnings.map((t) => (
                  <p key={t}>{t}</p>
                ))}
                {!selected.boardFrame && <p>未识别矩形板框，只建相对位置索引。</p>}
                {selected.unmatched.length > 0 && <p>待重绑　{selected.unmatched.join('、')}</p>}
                {selected.extraCount > 0 && <p>另有 {selected.extraCount} 个图页器件尚未与 PCB 对齐。</p>}
              </div>
              <div className="fields">
                <Field label="读取范围">
                  <select
                    value={mode}
                    onChange={(e) => {
                      chooseMode(e.target.value)
                      pair('')
                      C(false)
                    }}
                  >
                    <option value="">请确认范围</option>
                    <option value="sheets" disabled={!selected.complete}>
                      PCB 与同板原理图页
                    </option>
                    <option value="board">仅 PCB，另行补图</option>
                  </select>
                </Field>
                {mode === 'sheets' && (
                  <Field label="另附原理图网表">
                    <select
                      value={net}
                      onChange={(e) => {
                        pair(e.target.value)
                        C(false)
                      }}
                    >
                      <option value="">先定位器件，网表稍后导入</option>
                      {selected.candidates
                        .filter((t) => t.eligible)
                        .map((t) => (
                          <option key={t.path} value={t.path}>
                            {t.path} · {t.connected} 个非空端点 ·{' '}
                            {t.delta == null ? '缺对照' : t.delta + ' 项差异'}
                          </option>
                        ))}
                    </select>
                  </Field>
                )}
                {mode === 'board' && (
                  <Field
                    label="只取 PCB 的原因"
                    value={why}
                    onChange={(e) => {
                      reason(e.target.value)
                      C(false)
                    }}
                    maxLength={180}
                  />
                )}
              </div>
              {mode === 'sheets' && (
                <>
                  <Notice tone={net ? 'info' : 'warn'}>
                    {net
                      ? '已按器件唯一 ID、位号、符号和封装核对网表来源。仍需你确认图页版本、导出时间及局部网络。'
                      : '没有选原理图网表。图页只定位器件，不据此推断电气连接。'}
                  </Notice>
                  {selected.candidates
                    .filter((t) => !t.eligible)
                    .map((t) => (
                      <p key={t.path} className="sourceNote">
                        未使用 {t.path} · {t.why}
                      </p>
                    ))}
                </>
              )}
              <div className="intakeNames">
                <Field
                  label="项目名称"
                  value={name}
                  maxLength={80}
                  onChange={(e) => {
                    N(e.target.value)
                    C(false)
                  }}
                />
                <Field
                  label="版本"
                  value={rev}
                  maxLength={32}
                  onChange={(e) => {
                    R(e.target.value)
                    C(false)
                  }}
                />
                <Field
                  label="装配变体"
                  value={variant}
                  maxLength={80}
                  onChange={(e) => {
                    V(e.target.value)
                    C(false)
                  }}
                />
              </div>
            </>
          )}
          <details>
            <summary>索引和排除项 · {preview.file.path}</summary>
            <p>
              未载入拼板、仿真、装配变量或其他资料。过滤了 {preview.skipped} 项，索引声明的拼板有{' '}
              {preview.panels} 个。
            </p>
            {preview.notices.map((n, i) => (
              <p key={i} className="sourceNote">
                {n}
              </p>
            ))}
          </details>
          {selected && !selected.blocked && (
            <>
              <label className="reviewConsent">
                <input type="checkbox" checked={confirm} onChange={(e) => C(e.target.checked)} />
                同意保留工程索引全文、选定的原件和所选网表。索引可能包含其他板名及作者信息。选定资料只供复核，不替代完整工程备份。
              </label>
              <Button icon={Check} tone="primary full" disabled={!valid || blocked} onClick={submit}>
                新建只读工程
              </Button>
            </>
          )}
        </>
      )}
      {!preview && (
        <p className="muted">
          旧版 .eprj / .eprj2 请先在嘉立创另存为文件夹工程。也可以直接在空项目中单独导入 .epcb2。
        </p>
      )}
    </Modal>
  )
}
export function SourcePanel() {
  const { p, go, analysis } = useApp()
  const [query, Q] = useState('')
  const s = p.index
  if (!s) return null
  const rows = s.mapping.filter((t) =>
    [t.ref, t.page, t.file, t.uid,...(t.units||[]).map(u=>u.unit+' '+u.page+' '+u.file)].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Sect title={'工程来源 · ' + s.boardName + ' / ' + s.pcbName} action={<Tag tone="blue">只读索引</Tag>}>
      <div className="intakeChoice">
        <div>
          <b>
            {p.g.parts.length} 个器件 · {s.pages.length} 张原理图页
          </b>
          <small>
            {s.mode === 'board'
              ? '只导入 PCB · ' + s.reason
              : s.enet
                ? '已附原理图网表 · ' +
                  (analysis.diff === null ? '缺可比对的端点' : analysis.diff.length + ' 项双侧差异')
                : '网表待补 · 图页只定位器件'}
          </small>
        </div>
        <div className="actions wrap">
          <Button tone="primary" icon={MapPin} onClick={() => go('board', { selected: p.g.ref })}>
            打开板图
          </Button>
          {s.mode === 'sheets' && !s.enet && <Import kind="sch">补原理图网表</Import>}
          {s.enet && (
            <Button
              icon={ArrowRight}
              onClick={() => go('signals', { signal: analysis.trace[0]?.name || '' })}
            >
              对照端点
            </Button>
          )}
        </div>
      </div>
      <p className="muted">
        工程 {short(s.archive)}　·　PCB 文档 {s.doc}
        　·　仅保留选定资料。导出时间、局部网络和实物连接仍需核对。
      </p>
      {s.mapping.length > 0 && (
        <details className="sourceDetails">
          <summary>
            定位器件与图页 · 已匹配 {s.mapping.filter((t) => !t.issue).length} / {s.mapping.length}
          </summary>
          <Field
            label="查找位号或图页"
            value={query}
            onChange={(e) => Q(e.target.value)}
            placeholder="输入位号、图页或唯一 ID"
          />
          <Table heads={['器件', '板图来源', '图页来源', '对象 ID']}>
            {rows.slice(0, 80).map((t) => (
              <tr key={t.pcbId}>
                <td>
                  <button className="link" onClick={() => go('board', { selected: t.ref })}>
                    {t.ref}
                  </button>
                </td>
                <td>
                  {s.pcbName} L{t.pcbLine}
                </td>
                <td>{t.issue||t.units?.map(u=><div key={u.object}>{u.unit} · {u.page} L{u.line} · {u.pins.length} 脚</div>)||t.file+' L'+t.line}</td>
                <td>
                  <code>{t.uid || '待核对'}</code>
                </td>
              </tr>
            ))}
          </Table>
          <p className="muted">当前 {rows.length} 项，最多列 80 项。完整对应关系可以下载。</p>
        </details>
      )}
      <div className="actions wrap">
        <Download type="sourceMap" name="source-index.json">
          下载来源索引
        </Download>
        <Download hash={s.source} name="selected-source.zip">
          取回选定原件
        </Download>
      </div>
    </Sect>
  )
}
