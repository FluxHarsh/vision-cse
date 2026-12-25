import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SITE_EMAIL } from '../../../config/siteConfig'
import { TEAM } from '../data/siteData'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'

export default function TeamPage() {
  const [filter, setFilter] = useState<'all' | 'LEADS' | 'TECHNICAL' | 'DESIGN & OPS'>('all')
  const list = filter === 'all' ? TEAM : TEAM.filter((m) => m.group === filter)

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <div className="vc-section-head">
            <div>
              <div className="vc-kicker">core team · manit bhopal</div>
              <h1 className="vc-title" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.8rem)' }}>
                Minds Behind <span className="accent">Vision CSE.</span>
              </h1>
              <p className="vc-sub">
                The student leads, problem setters, web builders, designers, and outreach coordinators driving CodeCrux, WebWizards, and the Vision Arena ecosystem.
              </p>
            </div>
            <Link to="/" className="vc-btn vc-btn-ghost">← Back to Home</Link>
          </div>

          <div className="vc-filter-bar" role="tablist">
            {([['all', 'All'], ['LEADS', 'Leads'], ['TECHNICAL', 'Technical'], ['DESIGN & OPS', 'Design & Ops']] as const).map(([val, lbl]) => (
              <button key={val} className={`vc-filter-btn ${filter === val ? 'is-active' : ''}`} type="button" onClick={() => setFilter(val)}>{lbl}</button>
            ))}
          </div>

          <div className="vc-team-grid">
            {list.map((m) => (
              <article className="vc-card vc-team-card" key={m.name}>
                <div className="vc-avatar-ring" aria-hidden="true">{m.initials}</div>
                <h3>{m.name}</h3>
                <span className="vc-team-role">{m.role}</span>
                <span className="vc-team-batch">{m.batch}</span>
                <p className="vc-team-bio">{m.bio}</p>
                <div className="vc-team-socials">
                  <a className="vc-icon-btn" href={m.github} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} GitHub`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.77-.01 3.15 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" /></svg>
                  </a>
                  <a className="vc-icon-btn" href={m.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} LinkedIn`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" /></svg>
                  </a>
                </div>
              </article>
            ))}
          </div>

          <div className="vc-note-box">
            &gt; Note: Placeholder roster shown above. Edit <code>TEAM</code> inside <code>src/features/home/data/siteData.ts</code> to plug in the active tenure.
          </div>
        </div>
      </main>

      <footer className="vc-footer">
        <div className="vc-container vc-footer-bottom" style={{ paddingTop: 0 }}>
          <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <Link to="/">Home</Link>
            <Link to="/recruitment">Recruitment</Link>
            <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
