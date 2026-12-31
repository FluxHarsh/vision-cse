import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import {
  IconAward,
  IconCalendar,
  IconCard,
  IconClipboard,
  IconFolder,
  IconGrid,
  IconImage,
  IconLogout,
  IconMail,
  IconMenu,
  IconQr,
  IconStar,
  IconTag,
  IconUsers,
} from './Icons'
import '../styles/eventsAdmin.css'

type ToastKind = 'ok' | 'err' | 'warn'
interface ToastCtxValue {
  notify: (message: string, kind?: ToastKind) => void
}

const ToastCtx = createContext<ToastCtxValue>({ notify: () => {} })

export function useEventsToast() {
  return useContext(ToastCtx)
}

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  end?: boolean
  adminOnly?: boolean
  superadminOnly?: boolean
  group: string
}

const NAV_ITEMS: NavItem[] = [
  { to: '/event/admin', label: 'Overview', icon: <IconGrid />, end: true, group: 'Workspace' },
  { to: '/event/admin/events', label: 'Events', icon: <IconCalendar />, adminOnly: true, group: 'Workspace' },
  { to: '/event/admin/teams', label: 'Teams & Tasks', icon: <IconUsers />, group: 'Workspace' },
  { to: '/event/admin/coupons', label: 'Coupons', icon: <IconTag />, adminOnly: true, group: 'Workspace' },
  { to: '/event/admin/staff', label: 'Admins & Moderators', icon: <IconUsers />, superadminOnly: true, group: 'Workspace' },
  { to: '/event/admin/registrations', label: 'Registrations', icon: <IconClipboard />, group: 'Operations' },
  { to: '/event/admin/payments', label: 'Payments', icon: <IconCard />, group: 'Operations' },
  { to: '/event/admin/attendance', label: 'Attendance (QR)', icon: <IconQr />, group: 'Operations' },
  { to: '/event/admin/resources', label: 'Resources', icon: <IconFolder />, group: 'Content' },
  { to: '/event/admin/certificates', label: 'Certificates', icon: <IconAward />, adminOnly: true, group: 'Content' },
  { to: '/event/admin/gallery', label: 'Gallery', icon: <IconImage />, group: 'Content' },
  { to: '/event/admin/feedback', label: 'Feedback', icon: <IconStar />, group: 'Content' },
  { to: '/event/admin/emails', label: 'Emails & Alerts', icon: <IconMail />, adminOnly: true, group: 'System' },
]

export default function EventAdminLayout() {
  const { identity, realm, checked, loading, checkSession, logout } = useEventsStaffAuth()
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('vc_ea_theme') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light'
      try {
        localStorage.setItem('vc_ea_theme', next)
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [])
  const [toast, setToast] = useState<{ msg: string; kind: ToastKind } | null>(null)

  const notify = useCallback((msg: string, kind: ToastKind = 'ok') => {
    setToast({ msg, kind })
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (!checked && !loading) {
      checkSession()
    }
  }, [checked, loading, checkSession])

  useEffect(() => {
    if (checked && !identity) {
      navigate('/admin', { replace: true })
    }
  }, [checked, identity, navigate])

  if (!checked || loading || !identity || !realm) {
    return (
      <div className="vc-ea" data-theme={theme}>
        <div className="vc-ea-gate">Verifying Event Admin session...</div>
      </div>
    )
  }

  const isAdmin = realm === 'admin'
  const isSuperadmin = identity.role === 'superadmin'
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.superadminOnly) return isSuperadmin
    if (item.adminOnly) return isAdmin
    return true
  })
  const groups = Array.from(new Set(visibleItems.map((i) => i.group)))

  const handleLogout = async () => {
    await logout()
    navigate('/admin', { replace: true })
  }

  return (
    <ToastCtx.Provider value={{ notify }}>
      <div className="vc-ea" data-theme={theme}>
        <div className={`vc-ea-backdrop ${drawerOpen ? 'is-open' : ''}`} onClick={() => setDrawerOpen(false)} />

        <aside className={`vc-ea-side ${drawerOpen ? 'is-open' : ''}`}>
          <div className="vc-ea-brand">
            <img src="/graphics/vision-mark.svg" alt="Vision CSE" />
            <div>
              <strong>VISION CSE</strong>
              <small>{isSuperadmin ? 'Event Superadmin' : isAdmin ? 'Event Admin' : 'Event Moderator'}</small>
            </div>
          </div>

          <nav className="vc-ea-nav" aria-label="Event admin navigation">
            {groups.map((grp) => (
              <div key={grp}>
                <div className="vc-ea-nav-group">{grp}</div>
                {visibleItems
                  .filter((i) => i.group === grp)
                  .map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) => `vc-ea-link ${isActive ? 'is-active' : ''}`}
                      onClick={() => setDrawerOpen(false)}
                    >
                      {item.icon}
                      <span>{!isAdmin && item.to === '/event/admin/teams' ? 'My Teams & Tasks' : item.label}</span>
                    </NavLink>
                  ))}
              </div>
            ))}
          </nav>

          <div className="vc-ea-side-foot">
            <button
              type="button"
              className="vc-ea-btn vc-ea-btn-sm"
              style={{ width: '100%' }}
              onClick={toggleTheme}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
            >
              {theme === 'light' ? '🌙 Dark Mode' : '☀️ Light Mode'}
            </button>
            <div className="vc-ea-user">
              <strong>{identity.full_name}</strong>
              <span>{identity.email}</span>
            </div>
            <div className="vc-ea-side-actions">
              <Link to="/" className="vc-ea-btn vc-ea-btn-sm" style={{ flex: 1 }}>
                ← Site
              </Link>
              <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={handleLogout} title="Sign out">
                <IconLogout size={13} /> Out
              </button>
            </div>
          </div>
        </aside>

        <div className="vc-ea-main">
          <div className="vc-ea-topbar">
            <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => setDrawerOpen(true)} aria-label="Open menu">
              <IconMenu size={16} /> Menu
            </button>
            <strong style={{ fontFamily: 'var(--ea-font-display)', fontSize: 'var(--fs-body)' }}>
              Event {isAdmin ? 'Admin' : 'Moderator'}
            </strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="vc-ea-btn vc-ea-btn-sm"
                onClick={toggleTheme}
                aria-label="Toggle theme"
              >
                {theme === 'light' ? '🌙' : '☀️'}
              </button>
              <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={handleLogout}>
                <IconLogout size={14} />
              </button>
            </div>
          </div>

          <main className="vc-ea-content">
            <Outlet />
          </main>
        </div>

        {toast && (
          <div className={`vc-ea-toast ${toast.kind === 'err' ? 'is-err' : toast.kind === 'warn' ? 'is-warn' : ''}`} role="status">
            {toast.msg}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  )
}
