import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ClipboardList, Clock, LogOut, Moon, Shield, Sun, Trophy, User } from 'lucide-react'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { useArenaTheme } from '../context/ArenaThemeContext'
import { arenaApi } from '../lib/api'
import { InteractiveGrid } from './InteractiveGrid'

export function ArenaShell({ children }: { children: ReactNode }) {
  const { user, logout } = useArenaAuth()
  const { theme, toggleTheme } = useArenaTheme()
  const { pathname } = useLocation()
  const [clock, setClock] = useState<string>('')

  useEffect(() => {
    let offsetMs = 0
    let active = true

    arenaApi
      .getTime()
      .then((res) => {
        if (!active) return
        offsetMs = res.epochMs - Date.now()
      })
      .catch(() => {
        offsetMs = 0
      })

    const tick = () => {
      const d = new Date(Date.now() + offsetMs)
      setClock(
        d.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      )
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => {
      active = false
      window.clearInterval(id)
    }
  }, [])

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const targets = document.querySelectorAll<HTMLElement>('.a-spotlight')
      for (const el of targets) {
        const rect = el.getBoundingClientRect()
        if (
          e.clientX >= rect.left - 80 &&
          e.clientX <= rect.right + 80 &&
          e.clientY >= rect.top - 80 &&
          e.clientY <= rect.bottom + 80
        ) {
          el.style.setProperty('--mx', `${e.clientX - rect.left}px`)
          el.style.setProperty('--my', `${e.clientY - rect.top}px`)
        }
      }
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => window.removeEventListener('pointermove', onPointerMove)
  }, [])

  const isContests =
    (pathname === '/arena' || pathname.startsWith('/arena/contests')) &&
    !pathname.startsWith('/arena/admin')
  const isAssessments = pathname.startsWith('/arena/assessments')
  const isAdmin = pathname.startsWith('/arena/admin')

  const initials = user
    ? (user.name ?? user.scholarNumber ?? user.email)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('')
    : ''

  return (
    <div className="arena-root a-canvas" style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <InteractiveGrid />
      <header className="a-topbar">
        <div className="a-topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <a href="https://visioncse.in" className="a-topbar-brand">
              <span className="a-brand-mark">
                <img src="/graphics/vision-mark.svg" alt="" width={16} height={16} />
              </span>
              <span>
                VISION <span className="a-slash">/</span>{' '}
                <span className="a-arena-tag">ARENA</span>
              </span>
            </a>

            <nav className="a-nav-links" aria-label="Arena navigation">
              <Link to="/arena" className={`a-nav-link ${isContests ? 'is-active' : ''}`}>
                <Trophy size={13} strokeWidth={1.8} />
                Contests
              </Link>
              <Link to="/arena/assessments" className={`a-nav-link ${isAssessments ? 'is-active' : ''}`}>
                <ClipboardList size={13} strokeWidth={1.8} />
                Assessments
              </Link>
              {user && (
                <Link to="/arena/profile" className={`a-nav-link ${pathname.startsWith('/arena/profile') ? 'is-active' : ''}`}>
                  <User size={13} strokeWidth={1.8} />
                  Profile
                </Link>
              )}
              {user?.role === 'ADMIN' && (
                <Link to="/arena/admin" className={`a-nav-link ${isAdmin ? 'is-active' : ''}`}>
                  <Shield size={13} strokeWidth={1.8} />
                  Admin
                </Link>
              )}
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {clock && (
              <span className="a-clock-chip" title="Synchronized with Arena server clock">
                <Clock size={12} strokeWidth={1.8} color="var(--a-green)" />
                {clock} IST
              </span>
            )}

            <button
              type="button"
              className="a-btn a-btn-sm"
              style={{ width: 32, height: 32, padding: 0 }}
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={14} strokeWidth={1.8} /> : <Moon size={14} strokeWidth={1.8} />}
            </button>

            {user ? (
              <div className="a-user-chip">
                <Link
                  to="/arena/profile"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, paddingRight: 2 }}
                  title="Open profile"
                >
                  <span className="a-avatar">{initials || 'U'}</span>
                  <span
                    className="arena-mono"
                    style={{
                      fontSize: 11.5,
                      color: 'var(--a-text-secondary)',
                      maxWidth: 140,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {user.scholarNumber ?? user.name ?? user.email}
                  </span>
                </Link>
                <button
                  type="button"
                  className="a-btn a-btn-ghost a-btn-sm"
                  style={{ width: 26, height: 26, padding: 0 }}
                  onClick={() => void logout()}
                  title="Sign out"
                >
                  <LogOut size={13} strokeWidth={1.8} />
                </button>
              </div>
            ) : (
              <Link to="/arena/login" className="a-btn a-btn-primary a-btn-sm">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main style={{ flex: 1, position: 'relative', zIndex: 1 }}>{children}</main>

      <footer className="a-footer" style={{ position: 'relative', zIndex: 1 }}>
        <div className="a-footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="arena-display" style={{ fontWeight: 600, color: 'var(--a-muted)' }}>
              VISION CSE
            </span>
            <span>·</span>
            <span>MANIT Bhopal</span>
          </div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
            C++17 · JAVA · PYTHON 3 · NODE.JS
          </div>
        </div>
      </footer>
    </div>
  )
}
