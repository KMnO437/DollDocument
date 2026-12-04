import {emptyPicks, type Part, type Picks} from './api'

export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback }
  catch { return fallback }
}
export function writeLocal(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true }
  catch { return false }
}
export function pickFields(value: unknown): Picks {
  const result = emptyPicks()
  if (!value || typeof value !== 'object') return result
  for (const key of Object.keys(result) as (keyof Picks)[]) {
    const field = (value as Record<string, unknown>)[key]
    if (typeof field === 'string') result[key] = field
  }
  return result
}

export function importLegacy(input: string, parts: Part[]) {
  if (input.length > 50_000) throw new Error('旧版草稿过大。')
  const old: unknown = JSON.parse(input)
  if (!old || typeof old !== 'object' || Array.isArray(old)) throw new Error('旧版草稿须为 JSON 对象。')
  const data = old as Record<string, unknown>
  const picks = emptyPicks()
  const issues: string[] = []
  function resolve(label: string, key: unknown, options: Part[]) {
    if (key == null || key === '') return null
    const matching = typeof key === 'string' ? options.filter(p => p.legacy_keys.includes(key)) : []
    if (matching.length === 1) return matching[0].id
    issues.push(label + '：' + (matching.length ? '映射不唯一' : '没有对应的旧版映射') + '（' + String(key).slice(0, 120) + '）')
    return null
  }
  picks.body = resolve('素体', data.body === true ? 'series-body' : data.body, parts.filter(p => ['body','skin','special'].includes(p.kind)))
  const faces = parts.filter(p => p.kind === 'face')
  picks.face = resolve('脸壳', data.face, faces)
  const face = faces.find(p => p.id === picks.face)
  if (data.eye) {
    const eyes = faces.filter(p => face?.details.type === '开眼' && p.series === face.series && p.details.type === '开眼' &&
      p.details.eye && p.details.eye !== '未记录' && p.legacy_keys.some(key => data.eye === key + ' · ' + p.details.eye))
    if (eyes.length === 1) picks.eye = eyes[0].id
    else issues.push('眼片：没有唯一的同企划映射。')
  }
  for (const [key, value] of Object.entries(data)) {
    if (!['body','face','eye'].includes(key) && value && (!Array.isArray(value) || value.length)) issues.push(key + '：旧版没有可迁移的部件映射。')
  }
  return {picks, issues}
}
