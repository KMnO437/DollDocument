import {emptyPicks, pickSlots, type LegacySource, type Part, type PickSlot} from './api'

export type StoredReference = string | number
export type DraftPicks = Record<PickSlot, StoredReference | null>
export const bodyKind = (part: Part) => ['body','special','skin'].includes(part.kind)
export const fits = (slot: PickSlot, part: Part) => slot === 'body' ? bodyKind(part) : slot === 'head'
  ? ['rooted', 'sculpted'].includes(part.kind) : part.kind === 'face'

export function compatibleEye(face: Part, eye: Part) {
  const a = face.source_project?.id, b = eye.source_project?.id
  const sameGroup = a || b ? a === b : face.series === eye.series
  return sameGroup && face.details.type === '开眼' && eye.kind === 'face' && eye.details.type === '开眼' &&
    !!eye.details.eye && eye.details.eye !== '未记录'
}

export function resolveReference(key: unknown, options: Part[], source: LegacySource): number | null {
  const matching = typeof key === 'number' ? options.filter(p => p.id === key) : typeof key === 'string' ?
    options.filter(p => p.legacy_identifiers.some(id => id.source === source &&
      id.key === (source === 'phase1_uuid' ? key.toLowerCase() : key))) : []
  return matching.length === 1 ? matching[0].id : null
}

export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback }
  catch { return fallback }
}
export function writeLocal(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true }
  catch { return false }
}
export function pickFields(value: unknown): DraftPicks {
  const result: DraftPicks = emptyPicks()
  if (!value || typeof value !== 'object') return result
  for (const key of pickSlots) {
    const field = (value as Record<string, unknown>)[key]
    if ((typeof field === 'string' && field) || (typeof field === 'number' && Number.isSafeInteger(field))) result[key] = field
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
    const matched = typeof key === 'string' ? resolveReference(key, options, 'old_site') : null
    if (matched !== null) return matched
    issues.push(label + '：没有唯一的旧版映射（' + String(key).slice(0, 120) + '）')
    return null
  }
  picks.body = resolve('素体', data.body === true ? 'series-body' : data.body, parts.filter(p => ['body','skin','special'].includes(p.kind)))
  const faces = parts.filter(p => p.kind === 'face')
  picks.face = resolve('脸壳', data.face, faces)
  const face = faces.find(p => p.id === picks.face)
  if (data.eye) {
    // Old-site composite aliases used the raw series label, even when it was a placeholder.
    const eyes = faces.filter(p => face?.details.type === '开眼' && p.series === face.series && p.details.type === '开眼' &&
      p.details.eye && p.details.eye !== '未记录' &&
      p.legacy_identifiers.some(id => id.source === 'old_site' && data.eye === id.key + ' · ' + p.details.eye))
    if (eyes.length === 1) picks.eye = eyes[0].id
    else issues.push('眼片：没有唯一的同企划映射。')
  }
  for (const [key, value] of Object.entries(data)) {
    if (!['body','face','eye'].includes(key) && value && (!Array.isArray(value) || value.length)) issues.push(key + '：旧版没有可迁移的部件映射。')
  }
  return {picks, issues}
}
