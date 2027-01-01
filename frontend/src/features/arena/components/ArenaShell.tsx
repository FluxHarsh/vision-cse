import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Lenis from 'lenis'
import { ClipboardList, Clock, LogOut, Menu, Moon, Shield, Sun, Trophy, User, X } from 'lucide-react'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { useArenaTheme } from '../context/ArenaThemeContext'
import { arenaApi } from '../lib/api'
import { InteractiveGrid } from './InteractiveGrid'
import { ParticleText } from './ParticleText'

export function ArenaShell({ children, hideBackground = false }: { children: ReactNode; hideBackground?: boolean }) {
  const { user, logout } = useArenaAuth()
  const { theme, toggleTheme } = useArenaTheme()
  const { pathname } = useLocation()
  const [clock, setClock] = useState<string>('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const progressRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  // Silky-smooth inertial scroll (Lenis) with zero-rerender scroll progress & parallax var
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const updateScrollVars = (scrollY: number) => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      const ratio = Math.min(1, Math.max(0, scrollY / maxScroll))
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${ratio})`
      }
      if (rootRef.current) {
        rootRef.current.style.setProperty('--a-scroll-y', `${Math.min(scrollY, 900)}px`)
      }
    }

    if (reducedMotion) {
      const onScroll = () => updateScrollVars(window.scrollY)
      window.addEventListener('scroll', onScroll, { passive: true })
      onScroll()
      return () => window.removeEventListener('scroll', onScroll)
    }

    const lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.5,
    })

    lenis.on('scroll', ({ scroll }: { scroll: number }) => {
      updateScrollVars(scroll)
    })

    let rafId = 0
    const raf = (time: number) => {
      lenis.raf(time)
      rafId = window.requestAnimationFrame(raf)
    }
    rafId = window.requestAnimationFrame(raf)
    updateScrollVars(window.scrollY)

    return () => {
      window.cancelAnimationFrame(rafId)
      lenis.destroy()
    }
  }, [pathname])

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
    <div ref={rootRef} className="arena-root a-canvas" style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
      {!hideBackground && <InteractiveGrid />}
      <header className="a-topbar">
        <div ref={progressRef} className="a-scroll-progress" aria-hidden="true" />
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
                    className="arena-mono a-user-chip-name"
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
              <Link to="/arena/login" className="a-btn a-btn-primary a-btn-sm a-topbar-signin">
                Sign in
              </Link>
            )}

            <button
              type="button"
              className="a-btn a-btn-sm a-mobile-menu-btn"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={16} strokeWidth={1.8} /> : <Menu size={16} strokeWidth={1.8} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="a-mobile-drawer" aria-label="Mobile Arena navigation">
            <Link to="/arena" className={`a-mobile-nav-link ${isContests ? 'is-active' : ''}`} onClick={() => setMobileMenuOpen(false)}>
              <Trophy size={15} strokeWidth={1.8} />
              Contests
            </Link>
            <Link to="/arena/assessments" className={`a-mobile-nav-link ${isAssessments ? 'is-active' : ''}`} onClick={() => setMobileMenuOpen(false)}>
              <ClipboardList size={15} strokeWidth={1.8} />
              Assessments
            </Link>
            {user && (
              <Link to="/arena/profile" className={`a-mobile-nav-link ${pathname.startsWith('/arena/profile') ? 'is-active' : ''}`} onClick={() => setMobileMenuOpen(false)}>
                <User size={15} strokeWidth={1.8} />
                Profile
              </Link>
            )}
            {user?.role === 'ADMIN' && (
              <Link to="/arena/admin" className={`a-mobile-nav-link ${isAdmin ? 'is-active' : ''}`} onClick={() => setMobileMenuOpen(false)}>
                <Shield size={15} strokeWidth={1.8} />
                Admin
              </Link>
            )}
            {!user && (
              <Link to="/arena/login" className="a-btn a-btn-primary" style={{ marginTop: 6, justifyContent: 'center' }} onClick={() => setMobileMenuOpen(false)}>
                Sign in with Google
              </Link>
            )}
          </nav>
        )}
      </header>

      <main style={{ flex: 1, position: 'relative', zIndex: 1 }}>{children}</main>

      <footer className="a-footer" style={{ position: 'relative', zIndex: 1 }}>
        <div className="a-footer-top">
          <div className="a-footer-brand">
            <a href="https://visioncse.in" className="a-topbar-brand">
              <span className="a-brand-mark">
                <img src="/graphics/vision-mark.svg" alt="" width={16} height={16} />
              </span>
              <span>
                VISION <span className="a-slash">/</span>{' '}
                <span className="a-arena-tag">ARENA</span>
              </span>
            </a>
            <p className="a-footer-desc">
              Competitive coding contests, sandboxed multi-language judging, and distraction-free MCQ assessments for MANIT Bhopal.
            </p>
          </div>

          <div className="a-footer-cols">
            <div className="a-footer-col">
              <div className="a-footer-heading">Platform</div>
              <Link to="/arena" className="a-footer-link">Contests</Link>
              <Link to="/arena/assessments" className="a-footer-link">Assessments</Link>
              {user ? (
                <Link to="/arena/profile" className="a-footer-link">Profile</Link>
              ) : (
                <Link to="/arena/login" className="a-footer-link">Sign in</Link>
              )}
              {user?.role === 'ADMIN' && (
                <Link to="/arena/admin" className="a-footer-link">Admin</Link>
              )}
            </div>

            <div className="a-footer-col">
              <div className="a-footer-heading">Vision CSE</div>
              <a href="https://visioncse.in" className="a-footer-link" target="_blank" rel="noreferrer">
                Main Website
              </a>
              <a href="https://visioncse.in/events" className="a-footer-link" target="_blank" rel="noreferrer">
                Events
              </a>
              <a href="https://visioncse.in/recruitment" className="a-footer-link" target="_blank" rel="noreferrer">
                Recruitment
              </a>
            </div>

            <div className="a-footer-col">
              <div className="a-footer-heading">Engine</div>
              <span className="a-footer-meta">C++17 · GCC 13</span>
              <span className="a-footer-meta">Java · OpenJDK</span>
              <span className="a-footer-meta">Python 3.11</span>
              <span className="a-footer-meta">Node.js 22</span>
            </div>
          </div>
        </div>

        <div className="a-footer-wordmark">
          <ParticleText
            text="VISION CSE"
            particleSize={2.2}
            density={4}
            color={theme === 'light' ? '#18201b' : '#f0f2f1'}
            highlightColor={theme === 'light' ? '#15803d' : '#34d373'}
            highlightMode="motion"
            shape="circle"
            intro="gather"
            scatter={180}
            gatherDuration={1600}
            stagger={420}
            clickBurst
            burstStrength={1}
            pointerRepel={40}
            repelRadius={120}
            idleDrift={0.7}
            trigger="hover"
            fontSize="clamp(3.2rem, 15vw, 14rem)"
            fontWeight={800}
            fontFamily="Inter, system-ui, sans-serif"
            glow
          />
        </div>

        <div className="a-footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="arena-display" style={{ fontWeight: 600, color: 'var(--a-muted)' }}>
              VISION ARENA
            </span>
            <span>·</span>
            <span>Designed &amp; developed by Harsh Jagtap</span>
          </div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
            MANIT BHOPAL · @STU.MANIT.AC.IN
          </div>
        </div>
      </footer>
    </div>
  )
}
