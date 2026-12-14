export default function AdminLoginPage() {
  return <main className="admin-page">
    <header className="admin-header"><span>VISION CSE</span><span>ADMIN</span></header>
    <section className="admin-panel">
      <h1>Admin sign in</h1>
      <form className="admin-form" onSubmit={event => event.preventDefault()}>
        <label className="field"><span>Email</span><input type="email" autoComplete="username" disabled /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" disabled /></label>
        <button className="submit-button" disabled>Sign in</button>
      </form>
    </section>
  </main>
}
