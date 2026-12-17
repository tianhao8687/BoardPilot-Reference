// BoardPilot self-authored, reusable interface symbol example. Not a manufacturer part.
export function interfaceBlock(mode) {
  if (!['base', 'swap', 'disconnected'].includes(mode)) throw Error('不支持的接口示例')
  return {
    name: 'BP-Interface',
    board: 'Signals',
    doc: 'SignalBoard',
    schematic: 'Interface',
    page: 'SensorBus',
    width: 40,
    height: 22,
    origin: [0, 0],
    holes: [],
    silk: ['TEST', 17, 3],
    signalOnly: true,
    models: { U1: 'BP-MASTER', U4: mode === 'base' ? 'BP-SEN-A' : 'BP-SEN-B' },
    parts: [
      ['U1', 6, 11, 0, 4, 5, 'control', ['GPIO8', 'GPIO9']],
      ['U4', 34, 11, 0, 4, 5, 'sensor', ['SDA', 'SCL']],
      ['TP2', 16, 16, 0, 1.5, 1.5, 'test', ['1']],
      ['TP3', 24, 16, 0, 1.5, 1.5, 'test', ['1']],
    ],
    nets: { SDA: ['U1.GPIO8', 'TP2.1', 'U4.SDA'], SCL: ['U1.GPIO9', 'TP3.1', 'U4.SCL'] },
    omitWire: mode === 'disconnected' ? 'SCL' : undefined,
  }
}
