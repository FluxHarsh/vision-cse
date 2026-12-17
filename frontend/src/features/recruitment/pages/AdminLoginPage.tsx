import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function AdminLoginPage() {
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    const values = new FormData(event.currentTarget)
    const { error } = await supabase.auth.signInWithPassword({ email: String(values.get('email')), password: String(values.get('password')) })
    if (error) setError('Sign in failed. Check your credentials.')
    else navigate('/recruitment/admin')
  }
  return <main className="admin-page">
    <header className="admin-header"><span>VISION CSE</span><span>ADMIN</span></header>
    <section className="admin-panel">
      <h1>Admin sign in</h1>
      <form className="admin-form" onSubmit={signIn}>
        <label className="field"><span>Email</span><input name="email" type="email" autoComplete="username" required /></label>
        <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert">{error}</p>}
        <button className="submit-button">Sign in</button>
      </form>
    </section>
  </main>
}
