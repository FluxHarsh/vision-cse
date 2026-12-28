import type { EventsAuthRole } from './eventsTypes'

const RAW_BASE =
  (import.meta.env.VITE_EVENTS_API_URL as string | undefined) ??
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  ''

export const EVENTS_API_BASE = RAW_BASE.trim().replace(/\/+$/, '')

/** Prefix relative /api/... paths with VITE_EVENTS_API_URL when hosted on separate origins. */
export function eventsApiUrl(path: string | null | undefined): string {
  if (!path) return ''
  if (/^https?:\/\//i.test(path)) return path
  return `${EVENTS_API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export class EventsApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json()
    if (typeof data?.detail === 'string') return data.detail
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) return String(data.detail[0].msg)
  } catch {
    // ignore non-JSON body
  }
  return `Request failed (${res.status})`
}

export async function eventsRequest<T>(
  path: string,
  options: RequestInit = {},
  refreshRealm?: EventsAuthRole,
): Promise<T> {
  const fullUrl = eventsApiUrl(path)
  const exec = () =>
    fetch(fullUrl, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    })

  let res = await exec()
  if (res.status === 401 && refreshRealm && !path.endsWith('/login') && !path.endsWith('/refresh')) {
    const refRes = await fetch(eventsApiUrl(`/api/v1/${refreshRealm}/auth/refresh`), {
      method: 'POST',
      credentials: 'include',
    })
    if (refRes.ok) res = await exec()
  }
  if (!res.ok) throw new EventsApiError(res.status, await parseError(res))
  return (await res.json()) as T
}

export async function eventsUploadFile<T>(
  path: string,
  file: File,
  refreshRealm?: EventsAuthRole,
): Promise<T> {
  const form = new FormData()
  form.append('file', file)
  return eventsUploadForm<T>(path, form, refreshRealm)
}

export async function eventsUploadForm<T>(
  path: string,
  form: FormData,
  refreshRealm?: EventsAuthRole,
): Promise<T> {
  const fullUrl = eventsApiUrl(path)
  const exec = () =>
    fetch(fullUrl, {
      method: 'POST',
      credentials: 'include',
      body: form,
    })

  let res = await exec()
  if (res.status === 401 && refreshRealm) {
    const refRes = await fetch(eventsApiUrl(`/api/v1/${refreshRealm}/auth/refresh`), {
      method: 'POST',
      credentials: 'include',
    })
    if (refRes.ok) res = await exec()
  }
  if (!res.ok) throw new EventsApiError(res.status, await parseError(res))
  return (await res.json()) as T
}
