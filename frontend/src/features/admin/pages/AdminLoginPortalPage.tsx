import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEventsStaffAuth } from '../../events/context/EventsAuthContext'
import { supabase } from '../../recruitment/lib/supabase'
import '../../home/styles/home.css'

type AdminType = 'contest' | 'event' | 'recruitment'

const ADMIN_OPTIONS: { value: AdminType; label: string; hint: string }[] = [
  { value: 'contest', label: 'Contest', hint: 'Vision Arena contests & assessments' },
  { value: 'event', label: 'Event', hint: 'Workshops, registrations & galleries' },
  { value: 'recruitment', label: 'Recruitment', hint: 'Applications & applicant dashboard' },
]

export default function AdminLoginPortalPage() {
  const [adminType, setAdminType] = useState<AdminType>('event')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const navigate = useNavigate()
  const { loginStaff } = useEventsStaffAuth()

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setNotice('')

    if (adminType === 'recruitment') {
      if (!supabase) {
        setError('Supabase is not configured for recruitment admin login.')
        return
      }
      setSubmitting(true)
      try {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (authError) {
          setError('Sign in failed. Check your email and password.')
        } else {
          navigate('/recruitment/admin')
        }
      } catch {
        setError('Could not connect to the authentication service. Please try again.')
      } finally {
        setSubmitting(false)
      }
      return
    }

    if (adminType === 'event') {
      setSubmitting(true)
      try {
        await loginStaff(email, password)
        navigate('/events/admin')
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not sign in to Event Admin. Make sure the Events API is running.',
        )
      } finally {
        setSubmitting(false)
      }
      return
    }

    setNotice('Contest (Arena) admin dashboard will be wired once the Arena backend is connected.')
  }

  return (
    <div className="vc-site vc-admin-shell">
      <div className="vc-admin-card">
        <div className="vc-admin-head">
          <div className="vc-brand">
            <img className="vc-brand-logo" src="/graphics/vision-mark.svg" alt="Vision CSE logo" />
            <span className="vc-brand-word">VISION</span>
          </div>
          <span className="vc-admin-tag">ADMIN</span>
        </div>

        <div className="vc-admin-intro">
          <h1>Admin Sign In</h1>
          <p>Authorized access only. Select your portal type to continue.</p>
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
              placeholder="admin@visionmanit.com"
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

          <div className="vc-field">
            <label htmlFor="admin-type">type <b>*</b></label>
            <select
              id="admin-type"
              name="type"
              required
              value={adminType}
              onChange={(e) => {
                setAdminType(e.target.value as AdminType)
                setError('')
                setNotice('')
              }}
            >
              {ADMIN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="vc-admin-hint">
              {ADMIN_OPTIONS.find((o) => o.value === adminType)?.hint}
            </span>
          </div>

          {error && (
            <div className="vc-admin-alert is-error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="vc-admin-alert is-info" role="status">
              {notice}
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
