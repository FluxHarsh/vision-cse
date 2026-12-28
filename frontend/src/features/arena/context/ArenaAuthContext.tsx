import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { arenaApi } from '../lib/api'
import type { ArenaUser } from '../lib/types'

interface ArenaAuthState {
  user: ArenaUser | null
  loading: boolean
  refresh: () => Promise<void>
  loginWithGoogle: (idToken: string) => Promise<ArenaUser>
  logout: () => Promise<void>
}

const ArenaAuthContext = createContext<ArenaAuthState | null>(null)

export function ArenaAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ArenaUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const res = await arenaApi.me()
      setUser(res.user)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    arenaApi
      .me()
      .then((res) => {
        if (active) setUser(res.user)
      })
      .catch(() => {
        if (active) setUser(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const loginWithGoogle = useCallback(async (idToken: string) => {
    const res = await arenaApi.loginWithGoogle(idToken)
    setUser(res.user)
    return res.user
  }, [])

  const logout = useCallback(async () => {
    await arenaApi.logout()
    setUser(null)
  }, [])

  return (
    <ArenaAuthContext.Provider value={{ user, loading, refresh, loginWithGoogle, logout }}>
      {children}
    </ArenaAuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useArenaAuth() {
  const ctx = useContext(ArenaAuthContext)
  if (!ctx) throw new Error('useArenaAuth must be used inside ArenaAuthProvider')
  return ctx
}
