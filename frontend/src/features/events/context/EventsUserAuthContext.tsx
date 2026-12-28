import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { EventsApiError, eventsRequest } from '../lib/eventsApi'
import type { AuthMessageResponse, EventIdentity } from '../lib/eventsTypes'

interface EventsUserAuthValue {
  user: EventIdentity | null
  loading: boolean
  checked: boolean
  checkSession: () => Promise<EventIdentity | null>
  login: (email: string, password: string) => Promise<EventIdentity>
  logout: () => Promise<void>
  changePassword: (currentPassword: string, newPassword: string) => Promise<string>
  forgotPassword: (email: string) => Promise<string>
  resetPassword: (token: string, newPassword: string) => Promise<string>
}

const EventsUserAuthContext = createContext<EventsUserAuthValue | null>(null)

export function EventsUserAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<EventIdentity | null>(null)
  const [loading, setLoading] = useState(false)
  const [checked, setChecked] = useState(false)

  const checkSession = useCallback(async () => {
    setLoading(true)
    try {
      const me = await eventsRequest<EventIdentity>('/api/v1/user/auth/me', {}, 'user')
      setUser(me)
      return me
    } catch (err) {
      if (err instanceof EventsApiError && (err.status === 401 || err.status === 403)) {
        setUser(null)
        return null
      }
      setUser(null)
      return null
    } finally {
      setLoading(false)
      setChecked(true)
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const res = await eventsRequest<AuthMessageResponse>('/api/v1/user/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    })
    if (!res.user) throw new Error('Login succeeded but user details are missing.')
    setUser(res.user)
    setChecked(true)
    return res.user
  }, [])

  const logout = useCallback(async () => {
    try {
      await eventsRequest('/api/v1/user/auth/logout', { method: 'POST' })
    } catch {
      // ignore network errors during sign-out
    } finally {
      setUser(null)
      setChecked(true)
    }
  }, [])

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await eventsRequest<AuthMessageResponse>(
      '/api/v1/user/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      },
      'user',
    )
    setUser((prev) => (prev ? { ...prev, must_change_password: false } : prev))
    return res.message
  }, [])

  const forgotPassword = useCallback(async (email: string) => {
    const res = await eventsRequest<AuthMessageResponse>('/api/v1/user/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    })
    return res.message
  }, [])

  const resetPassword = useCallback(async (token: string, newPassword: string) => {
    const res = await eventsRequest<AuthMessageResponse>('/api/v1/user/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: token.trim(), new_password: newPassword }),
    })
    return res.message
  }, [])

  return (
    <EventsUserAuthContext.Provider
      value={{
        user,
        loading,
        checked,
        checkSession,
        login,
        logout,
        changePassword,
        forgotPassword,
        resetPassword,
      }}
    >
      {children}
    </EventsUserAuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEventsUserAuth() {
  const ctx = useContext(EventsUserAuthContext)
  if (!ctx) throw new Error('useEventsUserAuth must be used inside EventsUserAuthProvider')
  return ctx
}
