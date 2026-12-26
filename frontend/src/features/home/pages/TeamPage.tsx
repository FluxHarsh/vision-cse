import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SITE_EMAIL } from '../../../config/siteConfig'
import { TEAM, type TeamMember } from '../data/siteData'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'
import '../styles/team.css'

function MemberCard({ member: m }: { member: TeamMember }) {
  return (
    <article className="vc-card vc-team-card">
      <div className="vc-avatar-ring" aria-hidden={m.photo ? undefined : true}>
        {m.photo ? <img src={m.photo} alt={m.name} loading="lazy" /> : m.initials}
      </div>
      <h3>{m.name}</h3>
      {m.role && <span className="vc-team-role">{m.role}</span>}
      <span className="vc-team-batch">{m.batch}</span>

      {(m.placement || m.intern) && (
        <div className="vc-team-highlights">
          {m.placement && (
            <div className="vc-team-pill is-placement">
              <small>Placed</small>
              <strong>{m.placement}</strong>
            </div>
          )}
          {m.intern && (
            <div className="vc-team-pill">
              <small>Intern</small>
              <strong>{m.intern}</strong>
            </div>
          )}
        </div>
      )}

      {m.achievements && <p className="vc-team-ach">{m.achievements}</p>}
    </article>
  )
}

export default function TeamPage() {
  const [filter, setFilter] = useState<'all' | '4th Year' | '3rd Year'>('all')
  const fourthYear = TEAM.filter((m) => m.year === '4th Year')
  const thirdYear = TEAM.filter((m) => m.year === '3rd Year')

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <div className="vc-section-head">
            <div>
              <div className="vc-kicker">team · manit bhopal</div>
              <h1 className="vc-title" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.8rem)' }}>
                Minds Behind <span className="accent">Vision CSE.</span>
              </h1>
              <p className="vc-sub">
                Meet the 4th-year and 3rd-year members driving Vision CSE, their internships, placements, and competitive achievements.
              </p>
            </div>
            <Link to="/" className="vc-btn vc-btn-ghost">← Back to Home</Link>
          </div>

          <div className="vc-filter-bar" role="tablist">
            {([
              ['all', `All (${TEAM.length})`],
              ['4th Year', `4th Year · '27 (${fourthYear.length})`],
              ['3rd Year', `3rd Year · '28 (${thirdYear.length})`],
            ] as const).map(([val, lbl]) => (
              <button
                key={val}
                className={`vc-filter-btn ${filter === val ? 'is-active' : ''}`}
                type="button"
                onClick={() => setFilter(val)}
              >
                {lbl}
              </button>
            ))}
          </div>

          {(filter === 'all' || filter === '4th Year') && (
            <section className="vc-team-section" aria-label="4th Year Members">
              <div className="vc-team-section-head">
                <h2>4th Year · Batch of 2027</h2>
                <span>{fourthYear.length} Members</span>
              </div>
              <div className="vc-team-grid">
                {fourthYear.map((m) => (
                  <MemberCard key={`${m.year}-${m.name}`} member={m} />
                ))}
              </div>
            </section>
          )}

          {(filter === 'all' || filter === '3rd Year') && (
            <section className="vc-team-section" aria-label="3rd Year Members">
              <div className="vc-team-section-head">
                <h2>3rd Year · Batch of 2028</h2>
                <span>{thirdYear.length} Members</span>
              </div>
              <div className="vc-team-grid">
                {thirdYear.map((m) => (
                  <MemberCard key={`${m.year}-${m.name}`} member={m} />
                ))}
              </div>
            </section>
          )}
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
