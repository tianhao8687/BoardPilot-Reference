import {Endurance}from'./Endurance'
import {endurance}from'../core/endurance.mjs'
import React, { useEffect, useState } from 'react'
import { useApp, Sect, Field, Import, Evidence, Button, Tag, Notice, Table, money, KeyVal } from './shared'
import {
  blankBudget,
  normalizeBudget,
  evaluate,
  assessModule,
  moduleTypes,
  interfaces,
  newLoad,
  specFields,
  loadFields,
} from '../core/budget.mjs'
import { Plus, Save, Trash2, FileDown, ChevronRight } from 'lucide-react'
const pretty = (n, unit = '') => (n == null ? '待补' : Number(n.toFixed(3)) + unit)
const code = (i) => (i === 0 ? 'A' : 'B')
function numericInputs(keys, v, change, prefix) {
  return Object.entries(keys).map(([key, label]) => (
    <Field
      key={key}
      label={label}
      aria-label={prefix + ' ' + label}
      type="number"
      step={key === 'qty' ? 1 : 'any'}
      min={key === 'qty' ? 1 : 0}
      value={v[key] ?? ''}
      placeholder="待补"
      onChange={(e) => change({ [key]: e.target.value })}
    />
  ))
}
function Module({ row, index, side, edit, remove, canShare }) {
  const { download } = useApp()
  const [expanded, expand] = useState(!row.name)
  const prefix = code(side) + ' 模块 ' + (index + 1)
  const change = (patch) => edit({ ...patch, authorized: false })
  return (
    <details className="loadEditor" open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        <span>
          {index + 1}　{row.name || '新模块'}
        </span>
        <small>
          {row.bus} · × {row.qty || '?'}
        </small>
      </summary>
      <div className="specFields">
        <Field
          label="模块名"
          aria-label={prefix + ' 名称'}
          placeholder="本机名称"
          value={row.name}
          onChange={(e) => change({ name: e.target.value })}
        />
        {Object.entries({ kind: ['类型', moduleTypes], bus: ['接口', interfaces] }).map(
          ([key, [title, range]]) => (
            <Field key={key} label={title}>
              <select
                aria-label={prefix + ' ' + title}
                value={row[key]}
                onChange={(e) => change({ [key]: e.target.value })}
              >
                {range.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
          ),
        )}
        {numericInputs(loadFields, row, change, prefix)}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={!!row.authorized}
          onChange={(e) => edit({ authorized: e.target.checked })}
        />
        已确认有权分享这组电气参数与测试模板
      </label>
      <div className="actions wrap">
        <Button
          icon={FileDown}
          disabled={!canShare || !row.authorized}
          onClick={() => download('module', side + '/' + index, 'module.json')}
        >
          导出授权模板
        </Button>
        <Button icon={Trash2} onClick={remove}>
          移除模块
        </Button>
      </div>
    </details>
  )
}
function Option({ n, value, update, canShare }) {
  const edit = (i, patch) =>
    update({ loads: value.loads.map((m, j) => (i === j ? { ...m, ...patch } : m)) })
  const title = '方案 ' + code(n)
  return (
    <Sect
      title={title}
      action={
        <Button
          icon={Plus}
          disabled={value.loads.length >= 40}
          onClick={() => update({ loads: [...value.loads, newLoad()] })}
        >
          添加模块
        </Button>
      }
    >
      <Field
        label="名称"
        aria-label={title + ' 名称'}
        value={value.name}
        onChange={(e) => update({ name: e.target.value })}
      />
      <div className="specFields">{numericInputs(specFields, value, update, title)}</div>
      {value.loads.map((m, i) => (
        <Module
          key={i}
          row={m}
          index={i}
          side={n}
          canShare={canShare}
          edit={(patch) => edit(i, patch)}
          remove={() => update({ loads: value.loads.filter((_, k) => k !== i) })}
        />
      ))}
      {!value.loads.length && <p>先添加模块或导入两套方案的 CSV。</p>}
    </Sect>
  )
}
export function Budget() {
  const { p, analysis, run } = useApp()
  const [b, set] = useState(p.plan.budget || blankBudget()),
    [permission, confirm] = useState(false)
  const sel = b.selected
  const update = (i, patch) =>
    set({ ...b, options: b.options.map((v, j) => (i === j ? { ...v, ...patch } : v)) })
  let comparison,report,
    error,
    saved = false,
    transfer
  try {
    const normalized = normalizeBudget(b)
    report = evaluate(normalized)
    comparison=endurance(p,normalized,analysis.budgetNeedsReview)
    saved = JSON.stringify(normalized) === JSON.stringify(p.plan.budget) && !analysis.budgetNeedsReview
    if (p.template) transfer = assessModule(p.template, normalized.options[sel])
  } catch (e) {
    error = e.message
  }
  useEffect(() => confirm(false), [p.files.template?.hash, b])
  const save = async () => {
    const r = await run('budget', b, '已保存预算与检查计划')
    if (r) set(r.p.plan.budget)
  }
  const reuse = async () => {
    const r = await run(
      'reuseModule',
      { option: sel, authorized: permission, hash: p.files.template.hash },
      '已加入待复验模块，单价待补',
    )
    if (r) set(r.p.plan.budget)
  }
  const active = report?.options[sel]
  return (
    <>
      <Endurance value={comparison} preview={!saved}/>
      <Sect
        title="电源与单板成本"
        action={
          <div className="actions wrap">
            <Import kind="budget">导入预算 CSV</Import>
            <Button icon={Save} disabled={!report || saved} tone="primary" onClick={save}>
              保存预算
            </Button>
          </div>
        }
      >
        <div className="actions wrap">
          <div className="tabs">
            {b.options.map((o, i) => (
              <button key={i} aria-pressed={sel === i} onClick={() => set({ ...b, selected: i })}>
                {code(i)} 作为草案
              </button>
            ))}
          </div>
          <Tag tone={saved ? 'blue' : 'warn'}>
            {saved
              ? '已存 · 未实测'
              : analysis.budgetNeedsReview
                ? '需求已变，重新核对'
                : '预览 · 尚未保存'}
          </Tag>
          <Evidence kind="budget" />
        </div>
        {error && <Notice tone="warn">{error}</Notice>}
        {report && (
          <>
            <Table heads={['架构', '平均电流', '同时峰值', '估算续航', '单板成本', '初筛']}>
              {report.options.map((v, i) => (
                <tr key={i} className={sel === i ? 'highlight' : ''}>
                  <td>
                    {code(i)} · {v.name}
                  </td>
                  <td>{pretty(v.current, ' mA')}</td>
                  <td>{pretty(v.peak, ' mA')}</td>
                  <td>{pretty(v.runtime, ' h')}</td>
                  <td>{money(v.fen)}</td>
                  <td>
                    {v.violations.length || v.missing.length ? (
                      <Tag tone="warn">
                        {v.violations.length} 违例 · {v.missing.length} 待补
                      </Tag>
                    ) : (
                      <Tag tone="blue">待实测</Tag>
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td>B 减 A</td>
                <td>{pretty(report.delta.current, ' mA')}</td>
                <td>{pretty(report.delta.peak, ' mA')}</td>
                <td>{pretty(report.delta.runtime, ' h')}</td>
                <td>{money(report.delta.fen)}</td>
                <td>同范围比较</td>
              </tr>
            </Table>
            {report.options.map((v, i) =>
              v.violations.length || v.missing.length ? (
                <Notice key={i} tone="warn">
                  {code(i)}　{[...v.violations, ...v.missing].join('。')}
                </Notice>
              ) : null,
            )}
            <details>
              <summary>
                {code(sel)} 的复测计划 · {active.checks.length} 项
              </summary>
              <Table heads={['核验对象', '方法', '结果']}>
                {active.checks.map((v, i) => (
                  <tr key={i}>
                    <td>{v.item}</td>
                    <td>{v.method}</td>
                    <td>{v.status}</td>
                  </tr>
                ))}
              </Table>
            </details>
          </>
        )}
        <p className="muted">
          每套方案使用一条等效电源轨。容量和负载需折算到同一电压。没有计入未列器件、转换损耗与制造费用。请先保存要求，再确认预算。
        </p>
      </Sect>
      <div className="budgetGrid">
        {b.options.map((o, i) => (
          <Option key={i} n={i} value={o} update={(v) => update(i, v)} canShare={saved} />
        ))}
      </div>
      <Sect title="迁入模块与复测模板" action={<Import kind="template">导入模块模板</Import>}>
        <p>
          可从已保存、确认授权的模块导出参数。模板只包含类型、接口、电气条件和标准测试项，省略自定义名称、单价与项目内容。分享前请人工检查。
        </p>
        {transfer && (
          <>
            <Evidence kind="template" />
            <KeyVal k={'目标方案 ' + code(sel)}>
              {transfer.module.kind} · {transfer.module.bus} · {transfer.module.vmin}–{transfer.module.vmax}{' '}
              V
            </KeyVal>
            {!transfer.allowed && (
              <Notice tone="warn">{[...transfer.problems, ...transfer.missing].join('。')}</Notice>
            )}
            <p>{transfer.checks.join('。')}</p>
            <label className="check">
              <input type="checkbox" checked={permission} onChange={(e) => confirm(e.target.checked)} />
              已核对模板来源、授权和目标条件
            </label>
            <Button
              icon={ChevronRight}
              disabled={!saved || !permission || !transfer.allowed}
              onClick={reuse}
            >
              加入方案 {code(sel)} 并安排复测
            </Button>
            {(!saved || !transfer.allowed) && <p>先补条件或调整设计，保存预算后再加入。</p>}
          </>
        )}
      </Sect>
    </>
  )
}
