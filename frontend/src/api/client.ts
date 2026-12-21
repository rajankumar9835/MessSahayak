
import type { Envelope } from './types'

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

// Supports both:
// https://mess-sahayak.vercel.app
// https://mess-sahayak.vercel.app/api
const configuredBase = import.meta.env.VITE_API_URL || ''

const base = configuredBase
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '')

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    public details?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function api<T>(
  path: string,
  o: {
    method?: string
    body?: unknown
    query?: Record<string, unknown>
  } = {}
): Promise<Envelope<T>> {
  const q = new URLSearchParams()

  Object.entries(o.query ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== '' && value !== null) {
      q.set(key, String(value))
    }
  })

  const qs = q.toString()

  // Ensure exactly one /api prefix.
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const url = `${base}/api${cleanPath}${qs ? `?${qs}` : ''}`

  const res = await fetch(url, {
    method: o.method ?? 'GET',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json'
    },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined
  })

  const json = await res.json().catch(() => null)

  if (!res.ok) {
    if (res.status === 401) {
      window.dispatchEvent(new Event('auth:expired'))
    }

    const error = json?.error

    throw new ApiError(
      res.status,
      error?.code ?? 'ERROR',
      error?.message ??
        (res.status === 403
          ? 'You do not have permission.'
          : `Request failed (${res.status})`),
      error?.fields,
      error?.details
    )
  }

  return json as Envelope<T>
}
