import type { Envelope } from './types'
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'
const base = import.meta.env.VITE_API_URL || '/api'
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>, public details?: unknown) { super(message) }
}
export async function api<T>(path: string, o: { method?: string; body?: unknown; query?: Record<string, unknown> } = {}): Promise<Envelope<T>> {
  const q = new URLSearchParams()
  Object.entries(o.query ?? {}).forEach(([k, v]) => { if (v !== undefined && v !== '' && v !== null) q.set(k, String(v)) })
  const qs = q.toString()
  const res = await fetch(`${base}/api${path}${qs ? '?' + qs : ''}`, {
    method: o.method ?? 'GET', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: o.body ? JSON.stringify(o.body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event('auth:expired'))
    const e = json?.error
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? (res.status === 403 ? 'You do not have permission.' : 'Request failed'), e?.fields, e?.details)
  }
  return json as Envelope<T>
}
