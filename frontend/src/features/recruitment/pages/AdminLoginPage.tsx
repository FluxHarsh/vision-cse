import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function AdminLoginPage() {
  const [error, setError] = useState('')
  const [checkingSession, setCheckingSession] = useState(Boolean(supabase))
  const navigate = useNavigate()
  useEffect(() => {
    if (!supabase) return
    const client = supabase
    let active = true
    async function redirectIfAdmin() {
      try {
        const { data: { session }, error: sessionError } = await client.auth.getSession()
        if (sessionError) throw sessionError
        if (!session) return
        const { data: admin, error: adminError } = await client
          .from('recruitment_admins')
          .select('user_id')
          .eq('user_id', session.user.id)
          .maybeSingle()
        if (adminError) throw adminError
        if (active && admin) navigate('/recruitment/admin', { replace: true })
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Could not check admin session.')
      } finally {
        if (active) setCheckingSession(false)
      }
    }
    void redirectIfAdmin()
    return () => { active = false }
  }, [navigate])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    const values = new FormData(event.currentTarget)
    const { error } = await supabase.auth.signInWithPassword({ email: String(values.get('email')), password: String(values.get('password')) })
    if (error) setError('Sign in failed. Check your credentials.')
    else navigate('/recruitment/admin')
  }
  if (checkingSession) return <main className="recruit-admin-login"><p role="status">Checking admin session…</p></main>

  return <main className="recruit-admin-login">
    <section className="recruit-login-card">
      <p className="recruit-admin-kicker">VISION CSE · MANIT BHOPAL</p>
      <h1>Recruitment admin</h1>
      <p className="recruit-login-intro">Log in to view registered students.</p>
      <form className="recruit-login-form" onSubmit={signIn}>
        <label>Email<input name="email" type="email" autoComplete="username" placeholder="Enter your email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
        {error && <p className="recruit-admin-error" role="alert">{error}</p>}
        <button type="submit">Log in</button>
      </form>
    </section>
  </main>
}
