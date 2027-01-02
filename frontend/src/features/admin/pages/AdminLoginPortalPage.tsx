import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEventsStaffAuth } from '../../events/context/EventsAuthContext'
import '../../home/styles/home.css'

export default function AdminLoginPortalPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const { identity, checked, checkSession, loginStaff } = useEventsStaffAuth()

  useEffect(() => {
    let active = true
    const verifyExistingSession = async () => {
      const eventsMe = checked ? identity : await checkSession()
      if (!active) return
      if (eventsMe) {
        navigate('/event/admin', { replace: true })
      }
    }
    void verifyExistingSession()
    return () => {
      active = false
    }
  }, [checked, identity, checkSession, navigate])

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')

    setSubmitting(true)
    try {
      await loginStaff(email, password)
      navigate('/event/admin')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not sign in to Event Admin. Make sure the Events API is running.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="vc-site vc-admin-shell">
      <div className="vc-admin-card">
        <div className="vc-admin-head">
          <div className="vc-brand">
            <img className="vc-brand-logo" src="/graphics/vision-mark.svg" alt="Vision CSE logo" />
            <span className="vc-brand-word">VISION</span>
          </div>
          <span className="vc-admin-tag">EVENT ADMIN</span>
        </div>

        <div className="vc-admin-intro">
          <h1>Event Admin Sign In</h1>
          <p>Authorized access only. Sign in to manage events, registrations, and passes.</p>
        </div>

        <form className="vc-admin-form" onSubmit={handleSubmit}>
          <div className="vc-field">
            <label htmlFor="admin-email">email <b>*</b></label>
            <input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              placeholder="admin@visioncse.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="vc-field">
            <label htmlFor="admin-password">password <b>*</b></label>
            <input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div className="vc-admin-alert is-error" role="alert">
              {error}
            </div>
          )}

          <button className="vc-btn vc-btn-primary vc-admin-submit" type="submit" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In →'}
          </button>
        </form>
      </div>
    </div>
  )
}
