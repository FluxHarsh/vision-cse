import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { EventsApiError, eventsRequest } from '../lib/eventsApi'
import type { AuthMessageResponse, EventIdentity, StaffRealm } from '../lib/eventsTypes'

const REALM_KEY = 'vcse_events_staff_realm'

function readStoredRealm(): StaffRealm | null {
  try {
    const v = window.localStorage.getItem(REALM_KEY)
    return v === 'admin' || v === 'moderator' ? v : null
  } catch {
    return null
  }
}

function writeStoredRealm(realm: StaffRealm | null) {
  try {
    if (realm) window.localStorage.setItem(REALM_KEY, realm)
    else window.localStorage.removeItem(REALM_KEY)
  } catch {
    // ignore storage errors
  }
}

interface EventsStaffAuthValue {
  identity: EventIdentity | null
  realm: StaffRealm | null
  loading: boolean
  checked: boolean
  loginStaff: (email: string, password: string) => Promise<{ user: EventIdentity; realm: StaffRealm }>
  logout: () => Promise<void>
  checkSession: () => Promise<EventIdentity | null>
}

const EventsStaffAuthContext = createContext<EventsStaffAuthValue | null>(null)

export function EventsStaffAuthProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<EventIdentity | null>(null)
  const [realm, setRealm] = useState<StaffRealm | null>(() => readStoredRealm())
  const [loading, setLoading] = useState(false)
  const [checked, setChecked] = useState(false)

  const checkSession = useCallback(async () => {
    setLoading(true)
    const saved = readStoredRealm()
    const order: StaffRealm[] = saved === 'moderator' ? ['moderator', 'admin'] : ['admin', 'moderator']
    try {
      for (const r of order) {
        try {
          const me = await eventsRequest<EventIdentity>(`/api/v1/${r}/auth/me`, {}, r)
          setIdentity(me)
          setRealm(r)
          writeStoredRealm(r)
          return me
        } catch (err) {
          if (err instanceof EventsApiError && err.status === 401) continue
          if (err instanceof EventsApiError && err.status === 403) continue
          throw err
        }
      }
      setIdentity(null)
      setRealm(null)
      writeStoredRealm(null)
      return null
    } catch {
      setIdentity(null)
      setRealm(null)
      return null
    } finally {
      setLoading(false)
      setChecked(true)
    }
  }, [])

  const loginStaff = useCallback(async (email: string, password: string) => {
    const payload = JSON.stringify({ email: email.trim(), password })
    let lastError: unknown = null
    for (const candidate of ['admin', 'moderator'] as StaffRealm[]) {
      try {
        const res = await eventsRequest<AuthMessageResponse>(`/api/v1/${candidate}/auth/login`, {
          method: 'POST',
          body: payload,
        })
        if (!res.user) throw new Error('Login succeeded but user details are missing.')
        setIdentity(res.user)
        setRealm(candidate)
        setChecked(true)
        writeStoredRealm(candidate)
        return { user: res.user, realm: candidate }
      } catch (err) {
        lastError = err
        if (err instanceof EventsApiError && (err.status === 401 || err.status === 403)) {
          continue
        }
        throw err
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Invalid email or password.')
  }, [])

  const logout = useCallback(async () => {
    const active = realm ?? readStoredRealm() ?? 'admin'
    try {
      await eventsRequest(`/api/v1/${active}/auth/logout`, { method: 'POST' })
    } catch {
      // ignore logout network errors
    } finally {
      setIdentity(null)
      setRealm(null)
      setChecked(true)
      writeStoredRealm(null)
    }
  }, [realm])

  return (
    <EventsStaffAuthContext.Provider value={{ identity, realm, loading, checked, loginStaff, logout, checkSession }}>
      {children}
    </EventsStaffAuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEventsStaffAuth() {
  const ctx = useContext(EventsStaffAuthContext)
  if (!ctx) throw new Error('useEventsStaffAuth must be used inside EventsStaffAuthProvider')
  return ctx
}
