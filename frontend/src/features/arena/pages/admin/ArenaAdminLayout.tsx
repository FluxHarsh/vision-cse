import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Activity, ArrowLeft, ClipboardList, Code2, ShieldAlert, Trophy, LogOut } from 'lucide-react'
import { useArenaAuth } from '../../context/ArenaAuthContext'

export default function ArenaAdminLayout() {
  const { user, loading, logout } = useArenaAuth()
  const { pathname } = useLocation()

  if (loading) {
    return (
      <div className="arena-root" style={{ display: 'grid', placeItems: 'center', color: 'var(--a-muted)', fontSize: 13 }}>
        Checking session…
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/arena/login" replace />
  }

  if (user.role !== 'ADMIN') {
    return (
      <div className="arena-root" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="a-panel" style={{ padding: 32, maxWidth: 420, textAlign: 'center' }}>
          <h1 className="arena-display" style={{ fontSize: 20, margin: '0 0 8px' }}>
            Admin access required
          </h1>
          <p style={{ fontSize: 13, color: 'var(--a-muted)', margin: '0 0 20px' }}>
            Signed in as <span className="arena-mono">{user.email}</span> ({user.role}).
          </p>
          <Link to="/arena" className="a-btn">
            Back to Arena
          </Link>
        </div>
      </div>
    )
  }

  const navItems = [
    { to: '/arena/admin', label: 'Overview', icon: Activity, exact: true },
    { to: '/arena/admin/contests', label: 'Contests', icon: Trophy, exact: false },
    { to: '/arena/admin/problems', label: 'Problems', icon: Code2, exact: false },
    { to: '/arena/admin/assessments', label: 'Assessments', icon: ClipboardList, exact: false },
    { to: '/arena/admin/integrity', label: 'Integrity', icon: ShieldAlert, exact: false },
  ]

  return (
    <div className="arena-root a-admin-shell">
      <aside className="a-admin-sidebar">
        <div style={{ padding: '4px 10px 22px', borderBottom: '1px solid var(--a-border)', marginBottom: 14 }}>
          <div className="arena-display" style={{ fontSize: 14, fontWeight: 700, letterSpacing: '0.04em' }}>
            VISION <span style={{ color: 'var(--a-dim)', fontWeight: 400 }}>/</span>{' '}
            <span style={{ color: 'var(--a-green)' }}>ADMIN</span>
          </div>
          <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', marginTop: 4 }}>
            /arena/admin
          </div>
        </div>

        <nav style={{ display: 'grid', gap: 4 }}>
          {navItems.map(({ to, label, icon: Icon, exact }) => {
            const active = exact ? pathname === to : pathname.startsWith(to)
            return (
              <Link
                key={to}
                to={to}
                className={`a-nav-link ${active ? 'is-active' : ''}`}
                style={{ justifyContent: 'flex-start', paddingInline: 10 }}
              >
                <Icon size={14} strokeWidth={1.7} />
                {label}
              </Link>
            )
          })}
        </nav>

        <div style={{ marginTop: 'auto', display: 'grid', gap: 6, paddingTop: 14, borderTop: '1px solid var(--a-border)' }}>
          <Link to="/arena" className="a-nav-link" style={{ justifyContent: 'flex-start', paddingInline: 10 }}>
            <ArrowLeft size={14} />
            Back to Arena
          </Link>
          <button
            type="button"
            className="a-btn a-btn-ghost a-btn-sm"
            style={{ justifyContent: 'flex-start', paddingInline: 10 }}
            onClick={() => void logout()}
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="a-admin-main">
        <Outlet />
      </main>
    </div>
  )
}
