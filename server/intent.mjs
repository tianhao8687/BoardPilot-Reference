import { check, clean } from '../core/sources.mjs'
import { roles } from './project.mjs'
export const branches = ['layout', 'silk', 'procurement', 'signal', 'bench', 'plan']
const values = ['x_mm', 'lot']
export function validPlan(v) {
  check(
    v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.keys(v).length === 8 &&
      branches.every((k) => typeof v[k] === 'boolean') &&
      values.every((k) => v[k] === null || Number.isFinite(v[k])),
    '规划结果不符合只读结构',
  )
  return v
}
export function checkModel(guess, text, targets = {}) {
  validPlan(guess)
  clean(text, '任务原文', 750)
  let steps = branches.filter((k) => guess[k])
  const missing = [],
    warnings = []
  const clauses = text
    .normalize('NFKC')
    .split(/[，,。；;！!？?\n]/)
    .map((t) => t.trim())
    .filter(Boolean)
  const negation =
    /(?:不要|先别|暂不|不用|不必|无需|不许|禁止|取消|别再|别动|不动|仅保留|别改|保持原样|勿动|维持原位)/
  const mentioned = {
    layout: /接口|开孔|(?:J|P)\d+|板图|改板|调整位置/i,
    silk: /丝印|文字|标签/,
    procurement: /采购|报价|核价|库存|备料|缺料|查料|查价/,
    signal: /引脚|固件|代码|SDA|SCL/i,
    bench: /复测|样机|返修|测试记录/,
    plan: /方案|新建项目/,
  }
  for (const k of [...steps]) {
    if (clauses.some((c) => negation.test(c) && mentioned[k].test(c))) {
      warnings.push('原文有否定或保留要求，已取消预选「' + roles[k] + '」')
      steps = steps.filter((t) => t !== k)
    }
  }
  const holdGeometry = clauses.some((c) => negation.test(c) && mentioned.layout.test(c))
  if (steps.includes('silk') && !clauses.some((c) => mentioned.silk.test(c) && !negation.test(c))) {
    steps = steps.filter((k) => k !== 'silk')
    warnings.push('未找到明确的丝印或标签要求，请手动确认')
  }
  const explicit = (n, kind) => {
    if (n === null || !Number.isFinite(n) || n < 0) return null
    const geometric = kind === 'x'
    const re = geometric
      ? /(?<![.\d+\-−±])(\d+(?:\.\d+)?)\s*(?:mm(?![A-Za-z\d²³])|毫米)/gi
      : /(?<![.\d+\-−±])(\d+)\s*(?:套|块|片)/g
    const entries = clauses.flatMap((c) => [...c.matchAll(re)].map((m) => ({ c, m })))
    if (entries.length !== 1 || Number(entries[0].m[1]) !== n) return null
    const { c, m } = entries[0]
    const left = c.slice(0, m.index).trim(),
      right = c.slice(m.index + m[0].length)
    if (negation.test(c) || (/[+\-−±~至到]\s*$/.test(left) && /\d\s*[+\-−±~至到]\s*$/.test(left)))
      return null
    if (geometric) {
      if (holdGeometry) return null
      const motion =
        /(往|向|朝|偏|移|挪)[左右上下东西南北]|横移|平移|相对|偏移|再移|前进|退回|增加|减小|减少|缩小|退让|距离|公差|间距|直径|宽度|高度|留白|向前|向后|[Δδ]x|\bdx\b|[左右]移|移[动开]\s*$/i
      if (
        motion.test(left) ||
        /^[\s]*(?:\/|每|以内|左右|偏移|间距|宽|长|厚|公差|±|[~+-])/.test(right) ||
        !/(?:中心(?:横坐标)?|绝对(?:坐标)?|横坐标|[Xx]|对(?:齐)?到|设(?:定)?为|移至|对准|坐标[ Xx]*)\s*(?:=|为|是|:|在|定在|设为|改为|留在|要留在|对到|到|调整到|调到|应为|目标为)?\s*$/.test(
          left,
        )
      ) {
        warnings.push('位移、尺寸或参照不明确，不能作为绝对 X 坐标')
        return null
      }
      if (/(?:\bY\b|纵坐标|中心距)/i.test(left)) return null
    } else if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 1000000 ||
      /(?:加订|另加|增加|追加|再买|减少|少买|取消|多买|减去|减掉|多做|缺|剩余|已有|还有|库存为|每)$/.test(
        left,
      )
    )
      return null
    return n
  }
  const geo = steps.includes('layout') || steps.includes('silk'),
    purchase = steps.includes('procurement')
  let x = geo ? explicit(guess.x_mm, 'x') : null,
    lot = purchase ? explicit(guess.lot, 'lot') : null
  if (geo && targets.layout) {
    const refs = [...text.matchAll(/\b(?:J|P)\d+\b/gi)].map((m) => m[0].toUpperCase())
    if (refs.some((f) => f !== targets.layout.toUpperCase())) {
      x = null
      warnings.push('任务中的接口位号与当前板不同，请重新选择工程')
    }
  }
  if (purchase && targets.procurement) {
    const refs = [...text.matchAll(/(?:^|[^A-Za-z0-9])([CRDULQ]\d+)(?![A-Za-z0-9])/gi)].map((m) =>
      m[1].toUpperCase(),
    )
    if (refs.some((f) => f !== targets.procurement.toUpperCase())) {
      lot = null
      warnings.push('任务中的料件与当前报价位号不同，请手动选料')
    }
  }
  if (geo && x == null) missing.push('开孔基准与绝对横坐标')
  if (purchase && lot == null) missing.push('正整数批量')
  if (!steps.length) missing.push('工作范围')
  return {
    steps,
    x,
    lot,
    missing,
    warnings,
    summary: steps.map((k) => roles[k]).join('、') || '需明确任务范围',
  }
}
