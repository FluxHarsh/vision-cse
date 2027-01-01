import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Keyboard,
  Lock,
  Save,
  ShieldCheck,
  Shuffle,
} from 'lucide-react'
import { ArenaLandingAtmosphere } from '../components/ArenaLandingAtmosphere'
import { ArenaShell } from '../components/ArenaShell'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { arenaApi, ArenaApiError } from '../lib/api'
import { formatDateTime } from '../lib/format'
import type { StudentAssessmentItem } from '../lib/types'

const HIGHLIGHTS = [
  {
    icon: Save,
    title: 'Your progress, automatically saved.',
    desc: 'Every answer is saved to the server as you select it. Refresh the page or experience a temporary connection interruption without losing your saved responses, as long as the assessment remains active.',
  },
  {
    icon: Shuffle,
    title: 'Consistent questions. Fair attempts.',
    desc: 'Questions and answer options can be shuffled individually for each student. Your assigned order remains consistent throughout the assessment, including after a refresh.',
  },
  {
    icon: ShieldCheck,
    title: 'A timer that means business.',
    desc: 'Every assessment follows a server-controlled countdown. When time expires, your attempt is automatically submitted, ensuring consistent timing for every participant.',
  },
  {
    icon: Keyboard,
    title: 'Navigate at your pace.',
    desc: 'Move through assessments efficiently using keyboard shortcuts. Use number keys 1–4 to select options and N / P or arrow keys to navigate between questions.',
  },
] as const

export default function ArenaAssessmentsPage() {
  const { user, loading: authLoading } = useArenaAuth()
  const [items, setItems] = useState<StudentAssessmentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      const res = await arenaApi.listAssessments()
      setItems(res.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load assessments.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  const counts = useMemo(
    () => ({
      live: items.filter((i) => i.phase === 'running').length,
      upcoming: items.filter((i) => i.phase === 'upcoming').length,
      completed: items.filter((i) => i.attempt && i.attempt.status !== 'IN_PROGRESS').length,
    }),
    [items],
  )

  const isLanding = !authLoading && !user

  return (
    <ArenaShell hideBackground={isLanding}>
      {isLanding && <ArenaLandingAtmosphere />}
      <div className="a-container" style={{ position: 'relative', zIndex: 4 }}>
        {/* Editorial Hero Header */}
        <div
          className="a-hero-frame a-spotlight a-enter"
          style={{
            padding: '32px 34px',
            marginBottom: 24,
            borderLeft: '3px solid var(--a-green)',
          }}
        >
          <div style={{ position: 'relative', zIndex: 1, maxWidth: 680 }}>
            <div
              className="arena-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
                letterSpacing: '0.13em',
                textTransform: 'uppercase',
                color: 'var(--a-green)',
                marginBottom: 12,
              }}
            >
              <span className="a-live-dot" />
              Vision CSE · MCQ Assessments
            </div>
            <h1 className="arena-display" style={{ fontSize: 'clamp(38px, 5.2vw, 58px)', fontWeight: 400, margin: '0 0 12px', lineHeight: 1.02 }}>
              Knowledge, under the clock.
            </h1>
            <p style={{ fontSize: 14.5, color: 'var(--a-text-secondary)', margin: 0, lineHeight: 1.65 }}>
              Structured technical assessments designed to test your fundamentals, sharpen your understanding, and
              challenge your problem-solving skills. From DSA and core CS subjects to club screening rounds, put your
              knowledge to the test.
            </p>
          </div>
        </div>

        {/* Stat Strip (when signed in) */}
        {user && (
          <div className="a-stat-strip a-enter a-enter-delay-1" style={{ marginBottom: 24 }}>
            <div className="a-stat-cell">
              <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                Live Now
              </div>
              <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: counts.live > 0 ? 'var(--a-green)' : 'var(--a-text)' }}>
                {counts.live}
              </div>
            </div>
            <div className="a-stat-cell">
              <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                Upcoming
              </div>
              <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>
                {counts.upcoming}
              </div>
            </div>
            <div className="a-stat-cell">
              <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                Completed
              </div>
              <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>
                {counts.completed}
              </div>
            </div>
            <div className="a-stat-cell">
              <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                Total Quizzes
              </div>
              <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: 'var(--a-muted)' }}>
                {items.length}
              </div>
            </div>
          </div>
        )}

        {/* Signed-out CTA */}
        {!authLoading && !user && (
          <div className="a-panel a-spotlight a-enter a-enter-delay-1" style={{ padding: '40px 34px', marginBottom: 24, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 14 }}>
            <div className="a-pill a-pill-zinc">
              <Lock size={11} />
              MANIT Students Only
            </div>
            <h2 className="arena-display" style={{ fontSize: 'clamp(24px, 3vw, 32px)', fontWeight: 400, margin: 0 }}>
              Sign in to access your assessments.
            </h2>
            <p style={{ fontSize: 14, color: 'var(--a-text-secondary)', margin: 0, maxWidth: 520, lineHeight: 1.6 }}>
              Sign in with your MANIT student account to view available assessments, track your attempts, and review your results.
            </p>
            <Link to="/arena/login" className="a-btn a-btn-primary a-btn-lg" style={{ marginTop: 4 }}>
              Continue with Google
              <ArrowRight size={15} className="a-arrow-nudge" />
            </Link>
            <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', marginTop: 2 }}>
              VERIFIED ACCESS · @STU.MANIT.AC.IN
            </div>
          </div>
        )}

        {/* Assessment Cards Grid */}
        {user && (
          <div className="a-enter a-enter-delay-2" style={{ marginBottom: 32 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <h2 className="arena-display" style={{ fontSize: 19, fontWeight: 600, margin: 0 }}>
                Available Assessments
              </h2>
            </div>

            {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 14 }}>{error}</div>}

            {loading && (
              <div className="a-panel" style={{ padding: 36, textAlign: 'center', color: 'var(--a-muted)' }}>
                Loading assessments…
              </div>
            )}

            {!loading && items.length === 0 && (
              <div className="a-panel" style={{ padding: 48, textAlign: 'center', color: 'var(--a-muted)', fontSize: 13.5 }}>
                No published assessments right now. Check back before the next club quiz!
              </div>
            )}

            {!loading && items.length > 0 && (
              <div className="a-contest-grid">
                {items.map((item) => {
                  const submitted = Boolean(item.attempt && item.attempt.status !== 'IN_PROGRESS')
                  const inProgress = Boolean(item.attempt && item.attempt.status === 'IN_PROGRESS')
                  const cardState = submitted ? 'is-ended' : item.phase === 'running' || inProgress ? 'is-live' : item.phase === 'upcoming' ? 'is-upcoming' : 'is-ended'

                  return (
                    <div key={item.id} className={`a-contest-card a-spotlight ${cardState}`}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {submitted ? (
                            <span className="a-pill a-pill-green">
                              <CheckCircle2 size={11} />
                              Submitted
                            </span>
                          ) : inProgress ? (
                            <span className="a-pill a-pill-amber">In Progress</span>
                          ) : item.phase === 'running' ? (
                            <span className="a-pill a-pill-green">
                              <span className="a-live-dot" />
                              Live Now
                            </span>
                          ) : item.phase === 'upcoming' ? (
                            <span className="a-pill a-pill-amber">Upcoming</span>
                          ) : (
                            <span className="a-pill a-pill-zinc">Ended</span>
                          )}
                        </div>

                        <span className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-dim)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Clock size={12} />
                          {item.durationMinutes} min
                        </span>
                      </div>

                      <div>
                        <h3 className="arena-display" style={{ fontSize: 19, fontWeight: 600, margin: '0 0 6px', color: 'var(--a-text)' }}>
                          {item.title}
                        </h3>
                        <p style={{ fontSize: 13, color: 'var(--a-muted)', lineHeight: 1.55, margin: 0 }}>
                          {item.description || 'Timed MCQ quiz hosted by Vision CSE.'}
                        </p>
                      </div>

                      <div
                        className="arena-mono"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 11.5,
                          color: 'var(--a-muted)',
                          paddingTop: 12,
                          borderTop: '1px solid var(--a-border)',
                          marginTop: 'auto',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Calendar size={12} />
                          {formatDateTime(item.startsAt)}
                        </span>
                        <span>{item.questionCount} questions</span>
                      </div>

                      <div>
                        {submitted ? (
                          <Link to={`/arena/assessments/${item.id}`} className="a-btn a-btn-sm" style={{ width: '100%' }}>
                            View Score & Summary
                            <ArrowRight size={13} className="a-arrow-nudge" />
                          </Link>
                        ) : item.phase === 'running' || inProgress ? (
                          <Link to={`/arena/assessments/${item.id}`} className="a-btn a-btn-primary a-btn-sm" style={{ width: '100%' }}>
                            {inProgress ? 'Resume Assessment' : 'Start Assessment'}
                            <ArrowRight size={13} className="a-arrow-nudge" />
                          </Link>
                        ) : (
                          <button type="button" className="a-btn a-btn-sm" style={{ width: '100%' }} disabled>
                            {item.phase === 'upcoming' ? 'Opens at Scheduled Time' : 'Window Closed'}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* How Assessments Work — 2x2 clean grid */}
        <section className="a-enter a-enter-delay-3">
          <div style={{ marginBottom: 18 }}>
            <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 8 }}>
              The Assessment Experience
            </div>
            <h2 className="arena-display" style={{ fontSize: 'clamp(28px, 3.8vw, 40px)', fontWeight: 400, margin: 0, lineHeight: 1.08 }}>
              Designed for focused evaluation.
            </h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
            {HIGHLIGHTS.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="a-panel a-spotlight" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 6,
                    display: 'grid',
                    placeItems: 'center',
                    background: 'var(--a-bg)',
                    border: '1px solid var(--a-border-strong)',
                    color: 'var(--a-green)',
                  }}
                >
                  <Icon size={15} strokeWidth={1.7} />
                </span>
                <div className="arena-display" style={{ fontSize: 19, fontWeight: 400, marginTop: 2 }}>
                  {title}
                </div>
                <p style={{ fontSize: 13.5, color: 'var(--a-text-secondary)', lineHeight: 1.6, margin: 0 }}>
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {!user && (
          <section className="a-panel a-spotlight a-lift" style={{ marginTop: 44, padding: '46px 28px', textAlign: 'center' }}>
            <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 10 }}>
              VISION CSE · MANIT BHOPAL
            </div>
            <h2 className="arena-display" style={{ fontSize: 'clamp(30px, 4.2vw, 44px)', fontWeight: 400, margin: '0 0 12px' }}>
              Put your fundamentals to the test.
            </h2>
            <p style={{ fontSize: 14.5, color: 'var(--a-text-secondary)', maxWidth: 480, margin: '0 auto 24px', lineHeight: 1.6 }}>
              Your next assessment is an opportunity to measure what you know and discover what to improve.
            </p>
            <div style={{ display: 'inline-flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link to="/arena/assessments" className="a-btn a-btn-lg">
                Explore Assessments
              </Link>
              <Link to="/arena/login" className="a-btn a-btn-primary a-btn-lg">
                Sign in
                <ArrowRight size={15} className="a-arrow-nudge" />
              </Link>
            </div>
          </section>
        )}
      </div>
    </ArenaShell>
  )
}
