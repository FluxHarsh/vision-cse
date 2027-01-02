import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { signInRecruitment } from '../lib/auth'

export default function AdminLoginPage() {
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const navigate = useNavigate()
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const values = new FormData(event.currentTarget)
    setSubmitting(true)
    try {
      await signInRecruitment(String(values.get('email')).trim(), String(values.get('password')))
      navigate('/recruitment/admin')
    } catch (error) {
      setError(error instanceof Error && (
        error.message.includes('authorized') || error.message.startsWith('Could not verify recruitment role')
      )
        ? error.message
        : 'Sign in failed. Check your credentials.')
    } finally {
      setSubmitting(false)
    }
  }
  return <main className="recruit-admin-login">
    <section className="recruit-login-card">
      <p className="recruit-admin-kicker">VISION CSE · MANIT BHOPAL</p>
      <h1>Recruitment admin</h1>
      <p className="recruit-login-intro">Log in to view registered students.</p>
      <form className="recruit-login-form" onSubmit={signIn}>
        <label>Email<input name="email" type="email" autoComplete="username" placeholder="Enter your email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
        {error && <p className="recruit-admin-error" role="alert">{error}</p>}
        <button type="submit" disabled={submitting}>{submitting ? 'Verifying…' : 'Log in'}</button>
      </form>
    </section>
  </main>
}
