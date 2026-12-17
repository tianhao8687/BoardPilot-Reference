import React from 'react'
import { useApp, Sect, KeyVal, Tag, Notice, Button, short, stamp } from './shared'
import { RefreshCw, FileDown } from 'lucide-react'
export function Supply({ minimal = false }) {
  const { catalog: c, p, run, busy } = useApp()
  if (!c || (minimal && c.state === 'disabled')) return null
  const ready = c.state === 'ready'
  return (
    <Sect
      title="供应报价接入"
      action={
        <Tag tone={ready ? 'blue' : 'warn'}>
          {c.http
            ? 'HTTP ' + c.http
            : { disabled: '手工导入', setting: '配置待改', timeout: '超时', unavailable: '未连接' }[
                c.state
              ] || '待核对'}
        </Tag>
      }
    >
      <KeyVal k="最近读取">
        {c.source} · {stamp(c.at)}
      </KeyVal>
      <Notice tone={ready || !c.configured ? 'info' : 'warn'}>
        {c.message}
        {p.files.parts ? ' 本版仍按 ' + p.files.parts.name + ' 核算。' : ''}
      </Notice>
      {!c.diagnostic && (
        <div className="actions wrap">
          <Button
            disabled={!!busy}
            onClick={() =>
              run(
                'pairQuotes',
                { confirm: true, disconnect: !!c.paired },
                c.paired ? '已断开报价台' : '已读取配对状态，原报价未变',
              )
            }
          >
            {c.paired ? '断开本机报价台' : '连接本机报价台'}
          </Button>
          {!c.paired && <small>先双击「启动报价台」，分享指定 CSV。</small>}
        </div>
      )}
      {c.diagnostic && <p>只查一次测试环境的访问状态，未提交任何工程资料、账号或料号。真实库存仍未知。</p>}
      {c.configured && !c.diagnostic && (
        <div className="actions wrap">
          <Button icon={RefreshCw} disabled={!!busy} onClick={() => run('refreshCatalog')}>
            刷新供应状态
          </Button>
          {ready && (
            <Button
              icon={FileDown}
              disabled={!!busy || p.files.parts?.hash === c.hash}
              onClick={() =>
                run('acceptCatalog', { hash: c.hash }, '已保存本版报价快照。原报价保留在资料历史。')
              }
            >
              导入 {c.count} 条报价 · {short(c.hash)}
            </Button>
          )}
        </div>
      )}
      {ready && <p>导入会替换本版报价表并清除旧候选。系统仅向本机固定路径读取 CSV，不发送项目和料号。</p>}
    </Sect>
  )
}
