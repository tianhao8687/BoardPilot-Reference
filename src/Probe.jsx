import React, { useState } from 'react'
import { Box, Activity, Link2, FileDown } from 'lucide-react'
import { Modal, Button, KeyVal, Table, Notice, Tag, useApp, Download, short } from './shared'
export function ProbeDialog() {
  const {
    p,
    analysis: { probe: b },
    run,
    open,
    go,
  } = useApp()
  const [consent, C] = useState(false)
  return (
    <Modal title="核对固件构建" wide>
      <div className="heading wrap">
        <h3>Raspberry Pi Pico　·　RP2040　·　I²C0</h3>
        <Tag>
          {b.state === 'bound' ? '已关联到当前板' : b.state === 'stale' ? '原关联已过期' : '独立参考目标'}
        </Tag>
      </div>
      <Notice>
        参考目标专用于 K3 两个宏的修改对照。它不证明本板采用
        RP2040。源文件不变，不执行导入的脚本，也不连接设备。
      </Notice>
      <Table heads={['构建', 'SDA', 'SCL', '交叉编译', '引脚复用', '板上通信']}>
        {[
          ['原始', b.before],
          ['补丁副本', b.after],
        ].map(([title, t]) => (
          <tr key={title}>
            <td>{title}</td>
            <td>GP{t.sda}</td>
            <td>GP{t.scl}</td>
            <td>
              <Tag tone="ok">{b.compiled ? '通过' : '未核对'}</Tag>
            </td>
            <td>
              <Tag tone={t.valid ? 'ok' : 'bad'}>{t.valid ? '匹配' : '引脚反接'}</Tag>
            </td>
            <td>未实测</td>
          </tr>
        ))}
      </Table>
      <KeyVal k="允许变化">board_config.h · 仅 SDA_PIN 和 SCL_PIN</KeyVal>
      <KeyVal k="构建号">
        <code>{b.id}</code>
      </KeyVal>
      <KeyVal k="ELF 摘要">
        <code>{b.elf}</code>
      </KeyVal>
      <p>Pico SDK 2.2.0 · {b.tools[2]}。按 RP2040 数据手册第 14 页引脚功能表复核。固件仅供审阅，未烧录。</p>
      {b.reason && <Notice tone="warn">{b.reason}。可独立下载样例核对。</Notice>}
      {b.allowed && (
        <>
          <label className="reviewConsent">
            <input type="checkbox" checked={consent} onChange={(e) => C(e.target.checked)} />
            仅关联这份已编译的补丁副本，保持原始文件和本板交付状态。
          </label>
          <Button
            icon={Link2}
            tone="primary"
            disabled={!consent}
            onClick={() =>
              run(
                'probe',
                { input: b.input, elf: b.elf, confirm: consent },
                '已核对工程文件与 ARM 构建摘要',
                p.id,
                true,
              )
            }
          >
            确认关联构建
          </Button>
        </>
      )}
      <div className="actions wrap">
        <Download
          type={b.state === 'bound' ? 'probeBuild' : 'firmwareReference'}
          hash={b.state === 'bound' ? p.probe.hash : null}
          name="K3-RP2040.zip"
        >
          下载工程与固件
        </Download>
        {b.state === 'bound' && (
          <Button icon={Activity} onClick={() => open('scope', { uart: true })}>
            关联串口记录
          </Button>
        )}
        <Button onClick={() => go('bench')}>登记样机构建号</Button>
      </div>
    </Modal>
  )
}
