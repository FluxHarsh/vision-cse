import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import { useEventsUserAuth } from '../context/EventsUserAuthContext'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import '../styles/userPortal.css'

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams()
  const token = (searchParams.get('token') ?? '').trim()
  const { resetPassword } = useEventsUserAuth()

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [doneMsg, setDoneMsg] = useState('')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!token) {
      setError('Missing reset token. Open the link directly from your email.')
      return
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setBusy(true)
    try {
      const msg = await resetPassword(token, newPassword)
      setDoneMsg(msg)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password. The link may have expired.')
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
              <div className="vc-kicker">account security</div>
              <h1>Choose New Password</h1>
              <p className="vc-auth-sub">
                Set a new password (minimum 8 characters) for your Vision CSE event portal account.
              </p>
            </div>

            {error && (
              <div className="vc-admin-alert is-error" role="alert">
                {error}
              </div>
            )}

            {doneMsg ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <div className="vc-receipt" role="status">
                  <strong>✓ password updated</strong>
                  <div>{doneMsg}</div>
                </div>
                <Link to="/login" className="vc-btn vc-btn-primary">
                  Go to Event Login →
                </Link>
              </div>
            ) : !token ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <div className="vc-admin-alert is-error" role="alert">
                  Invalid or missing reset link. Request a fresh link from the login page.
                </div>
                <Link to="/login" className="vc-btn vc-btn-ghost">
                  ← Back to Login
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 15 }}>
                <div className="vc-field">
                  <label htmlFor="vc-rp-new">new_password <b>*</b></label>
                  <input
                    id="vc-rp-new"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    placeholder="At least 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <div className="vc-field">
                  <label htmlFor="vc-rp-confirm">confirm_password <b>*</b></label>
                  <input
                    id="vc-rp-confirm"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                  {busy ? 'Updating Password...' : 'Save New Password →'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
