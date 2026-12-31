import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import { useEventsUserAuth } from '../context/EventsUserAuthContext'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import '../styles/userPortal.css'

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/portal'
  return raw
}

export default function UserLoginPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { user, checkSession, login, forgotPassword } = useEventsUserAuth()
  const nextPath = safeNext(searchParams.get('next'))

  const [mode, setMode] = useState<'login' | 'forgot'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    checkSession().then((me) => {
      if (active && me) navigate(nextPath, { replace: true })
    })
    return () => {
      active = false
    }
  }, [checkSession, navigate, nextPath])

  useEffect(() => {
    if (user) navigate(nextPath, { replace: true })
  }, [user, navigate, nextPath])

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await login(email, password)
      navigate(nextPath, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Check your email and password.')
    } finally {
      setBusy(false)
    }
  }

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const msg = await forgotPassword(email)
      setNotice(msg)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email right now.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-subpage-main" style={{ position: 'relative', zIndex: 2 }}>
        <div className="vc-auth-wrap">
          <div className="vc-card vc-auth-card">
            <div>
              <div className="vc-kicker">participant portal</div>
              <h1>{mode === 'login' ? 'Event Login' : 'Reset Password'}</h1>
              <p className="vc-auth-sub">
                {mode === 'login'
                  ? 'Sign in with the email and password sent after your event registration to access your QR pass, resources, certificates, and feedback.'
                  : 'Enter your registered email address and we will send you a password reset link.'}
              </p>
            </div>

            <div className="vc-auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`vc-auth-tab ${mode === 'login' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('login')
                  setError('')
                  setNotice('')
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'forgot'}
                className={`vc-auth-tab ${mode === 'forgot' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('forgot')
                  setError('')
                  setNotice('')
                }}
              >
                Forgot Password
              </button>
            </div>

            {error && (
              <div className="vc-admin-alert is-error" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <div className="vc-receipt" role="status">
                {notice}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} style={{ display: 'grid', gap: 15 }}>
                <div className="vc-field">
                  <label htmlFor="vc-user-email">registered_email <b>*</b></label>
                  <input
                    id="vc-user-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="vc-field">
                  <label htmlFor="vc-user-password">password <b>*</b></label>
                  <input
                    id="vc-user-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                  {busy ? 'Signing In...' : 'Sign In to Portal →'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleForgot} style={{ display: 'grid', gap: 15 }}>
                <div className="vc-field">
                  <label htmlFor="vc-forgot-email">registered_email <b>*</b></label>
                  <input
                    id="vc-forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                  {busy ? 'Sending Reset Link...' : 'Send Reset Link →'}
                </button>
              </form>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 'var(--fs-small)', color: 'var(--vc-muted)' }}>
              <Link to="/status" style={{ color: 'var(--vc-accent)' }}>Check Payment Status →</Link>
              <Link to="/events/register" style={{ color: 'var(--vc-accent)' }}>Register for Event →</Link>
              <Link to="/">← Home</Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
