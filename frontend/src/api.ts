export type Kind = 'body' | 'special' | 'skin' | 'rooted' | 'sculpted' | 'face'
export interface Details {
  metrics?: Record<string, string | number>
  size?: string; mechanism?: string; gender?: string; special?: string; skin?: string
  note?: string; parts?: string; material?: string; head?: string | number | null
  color?: string[]; front?: string[]; back?: string[]; colorDetail?: string
  blankHead?: boolean | null; headReference?: boolean; source?: string
  type?: '印妆' | '开眼'; eye?: string; hair?: string
}
export interface Part {
  id: string; kind: Kind; series: string; name: string; details: Details
  image_url: string | null; legacy_keys: string[]
}
export interface User { username: string; is_staff: boolean }
export interface Session { user: User | null; csrf_token: string }
export interface Picks { body: string | null; head: string | null; face: string | null; eye: string | null }
export interface Plan extends Picks { id: string; name: string; updated_at: string }
export const emptyPicks = (): Picks => ({body:null, head:null, face:null, eye:null})

let csrf = ''
async function request<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const headers: Record<string, string> = {'Accept':'application/json'}
  if (method !== 'GET') headers['X-CSRFToken'] = csrf
  if (data) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/v1/' + path, {
    method, headers, credentials: 'same-origin', body: data ? JSON.stringify(data) : undefined,
  })
  if (response.status === 204) return undefined as T
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = payload?.detail ?? (payload && Object.values(payload).flat().join('；'))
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
  save: (id: string | null, name: string, picks: Picks) => id ?
    request<Plan>('plans/' + id + '/', 'PATCH', {...picks,name}) : request<Plan>('plans/', 'POST', {...picks,name}),
  remove: (id: string) => request<void>('plans/' + id + '/', 'DELETE'),
}
