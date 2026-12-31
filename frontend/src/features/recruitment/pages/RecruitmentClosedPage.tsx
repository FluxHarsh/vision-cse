import { Link } from 'react-router-dom'
import { SITE_EMAIL, SITE_INSTAGRAM_URL, SITE_LINKEDIN_URL } from '../../../config/siteConfig'
import { usePageSeo } from '../../../utils/usePageSeo'
import { VERTICALS } from '../../home/data/siteData'
import SiteHeader from '../../home/components/SiteHeader'
import '../../home/styles/home.css'

/**
 * Shown at `/recruitment` while `RECRUITMENT_OPEN` is false.
 * Flip `VITE_RECRUITMENT_OPEN=true` (or change `src/config/siteConfig.ts`)
 * to switch `/recruitment` straight to the live Supabase `RecruitmentPage`.
 */
export default function RecruitmentClosedPage() {
  usePageSeo({
    title: 'Recruitment — Vision CSE | MANIT Bhopal',
    description:
      'Join Vision CSE at MANIT Bhopal. View our technical verticals, selection process, and recruitment updates for CSE and MDS students.',
    path: '/recruitment',
  })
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
            <div className="vc-pipeline-step">
              <div className="vc-pipeline-track" aria-hidden="true">
                <span className="vc-pipeline-node">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6M8 13h8M8 17h5" />
                  </svg>
                </span>
                <span className="vc-pipeline-line" />
              </div>
              <article className="vc-card vc-step-card">
                <span className="num">01 // APPLY</span>
                <h3>Online Form</h3>
                <p>Submit branch, section, preferred vertical, resume link, and coding handles.</p>
              </article>
            </div>

            <div className="vc-pipeline-step">
              <div className="vc-pipeline-track" aria-hidden="true">
                <span className="vc-pipeline-node">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="16 18 22 12 16 6" />
                    <polyline points="8 6 2 12 8 18" />
                    <line x1="14" y1="4" x2="10" y2="20" />
                  </svg>
                </span>
                <span className="vc-pipeline-line" />
              </div>
              <article className="vc-card vc-step-card">
                <span className="num">02 // TEST</span>
                <h3>Online Assessment</h3>
                <p>Online assessment focused on coding and MCQs of logical reasoning, programming, basic WebD, and AI/ML.</p>
              </article>
            </div>

            <div className="vc-pipeline-step">
              <div className="vc-pipeline-track" aria-hidden="true">
                <span className="vc-pipeline-node">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <polyline points="7 10 10 12 7 14" />
                    <line x1="12" y1="15" x2="16" y2="15" />
                  </svg>
                </span>
                <span className="vc-pipeline-line" />
              </div>
              <article className="vc-card vc-step-card">
                <span className="num">03 // INTERVIEW</span>
                <h3>Technical PI</h3>
                <p>One-on-one chat on fundamentals, projects, and curiosity.</p>
              </article>
            </div>

            <div className="vc-pipeline-step">
              <div className="vc-pipeline-track" aria-hidden="true">
                <span className="vc-pipeline-node">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    <line x1="8" y1="9" x2="16" y2="9" />
                    <line x1="8" y1="13" x2="13" y2="13" />
                  </svg>
                </span>
                <span className="vc-pipeline-line" />
              </div>
              <article className="vc-card vc-step-card">
                <span className="num">04 // INTERVIEW</span>
                <h3>HR Interviews</h3>
                <p>One-on-one conversation focused on communication, teamwork, commitment, and culture fit.</p>
              </article>
            </div>

            <div className="vc-pipeline-step is-final">
              <div className="vc-pipeline-track" aria-hidden="true">
                <span className="vc-pipeline-node">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 21V4" />
                    <path d="M4 4h11l-1.5 4L15 12H4" />
                  </svg>
                </span>
              </div>
              <article className="vc-card vc-step-card">
                <span className="num">05 // ONBOARD</span>
                <h3>Join Squad</h3>
                <p>Collaborate on CodeCrux, WebVision, Arena, and campus initiatives.</p>
              </article>
            </div>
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
