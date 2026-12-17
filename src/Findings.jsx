import React, { useState } from 'react'
import { useApp, Button, Sect, Field, Notice, KeyVal, Import, Download, short, stamp, Tag } from './shared'
export function Findings() {
  const { p, comparison, labels, run } = useApp()
  const [kind, K] = useState(''),
    [problem, P] = useState(''),
    [cause, C] = useState(''),
    [condition, T] = useState(''),
    [reproLine, A] = useState(1),
    [confirmLine, B] = useState(1),
    [reason, R] = useState('')
  const row = comparison.find((a) => a.kind === kind)
  return (
    <Sect title="与分支基线比较">
      {!p.parent ? (
        <p>分出新版本后，这里会保留分支当时的附件差异。实测不会自动继承。</p>
      ) : (
        <>
          <p>
            {p.parentInputs ? '分出时的基线' : '旧记录，当前父版本'} · #{p.sourceSeq}　{short(p.parent)}
          </p>
          {comparison.map((a) => (
            <div key={a.kind} className="logline">
              <KeyVal k={labels[a.kind] || a.kind}>
                <code>
                  {short(a.before)} → {short(a.after)}
                </code>
              </KeyVal>
              {a.assessment ? (
                <>
                  <Tag>工程师确认 · 当前版本</Tag>
                  <p>
                    {a.assessment.problem} · {a.cause}
                  </p>
                  <p>只适用于 {a.assessment.condition}</p>
                  {[a.assessment.reproduction, a.assessment.confirmation].map((f) => (
                    <p key={f.hash}>
                      {f.name} L{f.line} · {f.quote}
                    </p>
                  ))}
                  <Field label="撤回理由" value={reason} onChange={(e) => R(e.target.value)} />
                  <Button
                    disabled={!reason.trim()}
                    onClick={() =>
                      run('withdrawFinding', { id: a.assessment.id, reason }, '结论已撤回，历史记录保留')
                    }
                  >
                    撤回结论
                  </Button>
                </>
              ) : (
                <>
                  <small>原因未知　</small>
                  {p.parentInputs && (
                    <button className="textButton" onClick={() => K(a.kind === kind ? '' : a.kind)}>
                      {a.kind === kind ? '收起' : '关联证据'}
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {!comparison.length && <p>没有待解释的附件差异。</p>}
          {row && !row.assessment && (
            <div className="subBlock">
              <h3>{labels[row.kind]} · 人工核对</h3>
              <Notice>需要复现记录和独立的确认记录。结论随任一相关文件改变而失效。</Notice>
              <div className="actions wrap">
                <Import kind="reproduction">复现记录</Import>
                <Import kind="confirmation">确认证据</Import>
              </div>
              <Field
                type="number"
                min={1}
                label={(p.files.reproduction?.name || '复现记录') + ' · 行号'}
                value={reproLine}
                onChange={(e) => A(e.target.value)}
              />
              <Field
                type="number"
                min={1}
                label={(p.files.confirmation?.name || '确认记录') + ' · 行号'}
                value={confirmLine}
                onChange={(e) => B(e.target.value)}
              />
              <Field label="复现现象" value={problem} onChange={(e) => P(e.target.value)} />
              <Field label="工程师结论" value={cause} onChange={(e) => C(e.target.value)} />
              <Field label="适用范围" value={condition} onChange={(e) => T(e.target.value)} />
              <Button
                tone="primary"
                disabled={
                  !(
                    p.files.reproduction &&
                    p.files.confirmation &&
                    problem.trim() &&
                    cause.trim() &&
                    condition.trim()
                  )
                }
                onClick={async () => {
                  if (
                    await run(
                      'resolveFinding',
                      { kind, problem, cause, condition, reproLine, confirmLine },
                      '已记录人工结论',
                    )
                  ) {
                    K('')
                    P('')
                    C('')
                    T('')
                  }
                }}
              >
                确认并关联两份记录
              </Button>
            </div>
          )}
          {p.findings?.length > 0 && (
            <details>
              <summary>历史结论 · {p.findings.length}</summary>
              {p.findings.map((f) => (
                <p key={f.id}>
                  {stamp(f.at)} · {f.cause} ·{' '}
                  {f.withdrawn
                    ? '已撤回，' + f.reason
                    : comparison.some((r) => r.assessment?.id === f.id)
                      ? '当前有效'
                      : '证据或文件已变化'}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </Sect>
  )
}
