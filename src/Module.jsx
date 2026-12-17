import React, { useState } from 'react'
import { useApp, Button, Tag, Notice, Modal, Sect, Download, KeyVal, Field } from './shared'
import { Boxes, ArrowRight } from 'lucide-react'
export function ModuleDialog() {
  const { p, run, dialog } = useApp()
  const [confirm, C] = useState(false),
    [name, N] = useState('传感器接口验证')
  const { mode } = dialog
  const first = mode === 'base',
    swap = mode === 'swap'
  const title = first ? '新建双信号练习工程' : swap ? '在新版中替换 U4' : '创建 SCL 断线对照版'
  return (
    <Modal title={title}>
      {first ? (
        <Field label="独立工程名" value={name} onChange={(e) => N(e.target.value)} />
      ) : (
        <KeyVal k="原版保留">
          {p.name} · {p.rev}
        </KeyVal>
      )}
      <Notice>
        使用本工作台自绘的信号模块。两条网络连接主控、测试点和抽象传感器。每次生成独立版本。原件不变。
      </Notice>
      {first ? (
        <p>原理图和 PCB 模板可在嘉立创专业版编辑。没有电源、上拉和真实采购料号。</p>
      ) : swap ? (
        <p>U4 的器件库标识将更换。保留原符号、封装、SDA 与 SCL 的端点。两种器件的电气等价性未验证。</p>
      ) : (
        <Notice tone="warn">此版本会移除原理图的 SCL 连线，保留 PCB 网络，用于检验漏连提示。</Notice>
      )}
      <label className="check">
        <input type="checkbox" checked={confirm} onChange={(e) => C(e.target.checked)} />
        确认使用该练习模块，不用于生产
      </label>
      <Button
        disabled={!confirm || !name.trim()}
        tone="primary full"
        onClick={() => run('module', { mode, name, confirm }, '已打开独立版本')}
      >
        创建并核对
      </Button>
    </Modal>
  )
}
export function ModulePanel() {
  const { p, open } = useApp(),
    m = p.block
  const show = (mode) => open('module', { mode })
  if (!m)
    return (
      <div className="actions blockBar">
        <Button icon={Boxes} onClick={() => show('base')}>
          从双信号模块新建
        </Button>
        <span className="muted">自绘示例 · 同脚位换件与断线对照</span>
      </div>
    )
  const active = Object.entries(m.sources).every(([k, v]) => p.files[k]?.hash === v)
  const { strict, violations } = m.rules
  return (
    <Sect
      title={'U4 · ' + m.sensor.DeviceName}
      action={
        <Tag tone={!active || !strict ? 'warn' : 'blue'}>
          {!active ? '原报告过期' : strict ? '原图规则通过' : '原图规则未过'}
        </Tag>
      }
    >
      {active ? (
        <>
          <p>
            原理图 {violations.length} 项警告或错误
            {m.delta !== null ? '，比前版变化 ' + (m.delta > 0 ? '+' : '') + m.delta + ' 项' : ''}。PCB
            未布线，仍有 {m.ratlines} 条飞线。{m.simulation}。
          </p>
          {violations.map((r, i) => (
            <Notice key={i} tone="warn">
              {r.rule} · {r.primitives?.map((c) => c.designator + '.' + c.name).join(' / ')}
            </Notice>
          ))}
          <p className="muted">
            自绘模块 · 嘉立创客户端记录于 {new Date(m.when).toLocaleString('zh-CN')}
            。当前显示随模板保存的记录，仅适用于这组原件。
          </p>
          <div className="actions wrap">
            <Download hash={p.files.source.hash} name="BP-Interface.zip" tone="primary">
              下载可编辑工程
            </Download>
            <Download hash={p.files.sch.hash} name="SensorBus.enet">
              下载原理图网表
            </Download>
            {m.mode === 'base' && (
              <Button icon={ArrowRight} onClick={() => show('swap')}>
                同脚位替换 U4
              </Button>
            )}
            {m.mode === 'swap' && <Button onClick={() => show('disconnected')}>查看断线对照</Button>}
          </div>
        </>
      ) : (
        <Notice tone="warn">已替换源文件。历史规则和端点不能用作本版结论，请在编辑器中重新检查。</Notice>
      )}
    </Sect>
  )
}
