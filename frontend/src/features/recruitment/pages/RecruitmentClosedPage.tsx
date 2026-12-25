import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { SITE_EMAIL, SITE_INSTAGRAM_URL, SITE_LINKEDIN_URL } from '../../../config/siteConfig'
import { VERTICALS } from '../../home/data/siteData'
import SiteHeader from '../../home/components/SiteHeader'
import '../../home/styles/home.css'

/**
 * Shown at `/recruitment` while `RECRUITMENT_OPEN` is false.
 * Flip `VITE_RECRUITMENT_OPEN=true` (or change `src/config/siteConfig.ts`)
 * to switch `/recruitment` straight to the live Supabase `RecruitmentPage`.
 */
export default function RecruitmentClosedPage() {
  const [email, setEmail] = useState('')
  const [receipt, setReceipt] = useState<string | null>(null)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim()) return
    setReceipt(`Recruitment alerts aren't active yet for ${email.trim()}. Follow Vision CSE on LinkedIn or Instagram, or email ${SITE_EMAIL} for updates.`)
    setEmail('')
  }

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <section className="vc-status-card">
            <span className="vc-pill-warn">● STATUS · RECRUITMENT NOT STARTED YET</span>
            <h1 className="vc-title" style={{ fontSize: 'clamp(2.1rem, 5vw, 3.6rem)' }}>
              Recruitment Opens <span className="accent">Soon.</span>
            </h1>
            <p className="vc-sub" style={{ margin: 0, textAlign: 'center' }}>
              Vision CSE recruitment for <strong>CSE &amp; MDS</strong> students at MANIT Bhopal has{' '}
              <strong>not started yet</strong>. Check back here when drives open, or follow us on{' '}
              <a href={SITE_LINKEDIN_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--vc-accent)' }}>LinkedIn</a>
              {' '}and{' '}
              <a href={SITE_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--vc-accent)' }}>Instagram</a>
              {' '}for announcements.
            </p>
            <form className="vc-notify-form" onSubmit={onSubmit}>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@manit.ac.in"
                aria-label="Email for recruitment alert"
              />
              <button className="vc-btn vc-btn-primary" type="submit">Notify Me →</button>
            </form>
            {receipt && <div className="vc-receipt" role="status">{receipt}</div>}
          </section>

          <h2 className="vc-title" style={{ fontSize: '1.55rem', marginBottom: 20 }}>
            // Verticals You Can Choose
          </h2>
          <div className="vc-verticals-grid" style={{ marginBottom: 48 }}>
            {VERTICALS.map((v, idx) => (
              <article className="vc-card vc-step-card" key={v.id}>
                <span className="num">TRACK 0{idx + 1}</span>
                <h3>{v.title}</h3>
                <p>{v.desc}</p>
              </article>
            ))}
          </div>

          <h2 className="vc-title" style={{ fontSize: '1.55rem', marginBottom: 20 }}>
            // How Selection Works
          </h2>
          <div className="vc-pipeline-grid">
            <article className="vc-card vc-step-card">
              <span className="num">01 // APPLY</span>
              <h3>Online Form</h3>
              <p>Submit branch, section, preferred vertical, resume link, and coding handles.</p>
            </article>
            <article className="vc-card vc-step-card">
              <span className="num">02 // TEST</span>
              <h3>Task / Assessment</h3>
              <p>A focused coding, MCQ (via Arena), design, or outreach challenge.</p>
            </article>
            <article className="vc-card vc-step-card">
              <span className="num">03 // INTERVIEW</span>
              <h3>Technical PI</h3>
              <p>One-on-one chat on fundamentals, projects, and curiosity.</p>
            </article>
            <article className="vc-card vc-step-card">
              <span className="num">04 // ONBOARD</span>
              <h3>Join Squad</h3>
              <p>Collaborate on CodeCrux, WebWizards, Arena, and campus initiatives.</p>
            </article>
          </div>
        </div>
      </main>

      <footer className="vc-footer">
        <div className="vc-container vc-footer-bottom" style={{ paddingTop: 0 }}>
          <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <Link to="/">Home</Link>
            <Link to="/team">Team</Link>
            <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
