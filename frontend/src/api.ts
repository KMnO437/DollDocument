export type Kind = 'body' | 'special' | 'skin' | 'rooted' | 'sculpted' | 'face'
export interface Details {
  metrics?: Record<string, string | number>
  size?: string; mechanism?: string; gender?: string; special?: string; skin?: string
  note?: string; parts?: string; material?: string; head?: string | number | null
  color?: string[]; front?: string[]; back?: string[]; colorDetail?: string
  blankHead?: boolean | null; headReference?: boolean; source?: string
  type?: '印妆' | '开眼'; eye?: string; hair?: string
}
export interface Brand { id: number; name: string }
export interface Project { id: number; name: string; brand: Brand | null }
export type LegacySource = 'phase1_uuid' | 'old_site'
export interface Part {
  id: number; kind: Kind; series: string; name: string; details: Details
  image_url: string | null; legacy_identifiers: {source: LegacySource; key: string}[]
  source_project: Project | null
}
export interface User { username: string; is_staff: boolean }
export interface Session { user: User | null; csrf_token: string }
export const pickSlots = ['body', 'head', 'face', 'eye'] as const
export type PickSlot = typeof pickSlots[number]
export type Picks = Record<PickSlot, number | null>
export interface PlanItem { slot: PickSlot | 'accessory'; part: number; position: number }
export interface Plan { id: number; name: string; items: PlanItem[]; updated_at: string }
export const emptyPicks = (): Picks => ({body:null, head:null, face:null, eye:null})

let csrf = ''
async function request<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const headers: Record<string, string> = {'Accept':'application/json'}
  if (method !== 'GET') headers['X-CSRFToken'] = csrf
  if (data) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/v2/' + path, {
    method, headers, credentials: 'same-origin', body: data ? JSON.stringify(data) : undefined,
  })
  if (response.status === 204) return undefined as T
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const messages = (node: unknown): string[] => typeof node === 'string' ? [node] : node && typeof node === 'object'
      ? Object.values(node).flatMap(messages) : []
    const detail = payload?.detail ?? messages(payload).join('；')
    throw new Error(response.status === 403 ? '登录状态已失效或没有权限，请刷新后重试。' : detail || '请求失败（' + response.status + '）。')
  }
  if (payload === null) throw new Error('服务未返回有效数据。')
  return payload as T
}
async function session(path: string, method = 'GET', data?: object) {
  const result = await request<Session>(path, method, data)
  csrf = result.csrf_token
  return result.user
}
export const api = {
  catalog: () => request<Part[]>('catalog/'),
  me: () => session('me/'),
  login: (username: string, password: string) => session('login/', 'POST', {username,password}),
  logout: () => session('logout/', 'POST'),
  plans: () => request<Plan[]>('plans/'),
  save: (id: number | null, name: string, items: PlanItem[]) => id === null ?
    request<Plan>('plans/', 'POST', {items,name}) : request<Plan>('plans/' + id + '/', 'PATCH', {items,name}),
  remove: (id: number) => request<void>('plans/' + id + '/', 'DELETE'),
}
