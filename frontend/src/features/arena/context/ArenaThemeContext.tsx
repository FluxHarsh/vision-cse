import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

export type ArenaTheme = 'dark' | 'light'

interface ArenaThemeState {
  theme: ArenaTheme
  toggleTheme: () => void
  setTheme: (next: ArenaTheme) => void
}

const STORAGE_KEY = 'arena:theme'

const ArenaThemeContext = createContext<ArenaThemeState | null>(null)

function readInitialTheme(): ArenaTheme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* ignore storage errors */
  }
  return 'dark'
}

export function ArenaThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ArenaTheme>(readInitialTheme)

  const setTheme = useCallback((next: ArenaTheme) => {
    setThemeState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [theme, setTheme])

  return (
    <ArenaThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      <div data-arena-theme={theme} style={{ display: 'contents' }}>
        {children}
      </div>
    </ArenaThemeContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useArenaTheme() {
  const ctx = useContext(ArenaThemeContext)
  if (!ctx) {
    return {
      theme: 'dark' as ArenaTheme,
      toggleTheme: () => undefined,
      setTheme: () => undefined,
    }
  }
  return ctx
}
