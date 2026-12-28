import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Code2, Mail, Shield, Trophy } from 'lucide-react'
import { ArenaShell } from '../components/ArenaShell'
import { VerdictPill } from '../components/VerdictPill'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { arenaApi } from '../lib/api'
import { formatDateTime, LANGUAGE_META } from '../lib/format'
import type { StudentContest, SubmissionSummary, Verdict } from '../lib/types'

export default function ArenaProfilePage() {
  const { user, loading: authLoading } = useArenaAuth()
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([])
  const [contests, setContests] = useState<StudentContest[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    let active = true
    Promise.all([
      arenaApi.listSubmissions({ limit: 50 }).catch(() => ({ items: [], total: 0 })),
      arenaApi.listContests({ limit: 50 }).catch(() => ({ items: [], total: 0, serverTime: '' })),
    ])
      .then(([subRes, cRes]) => {
        if (!active) return
        setSubmissions(subRes.items)
        setContests(cRes.items)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user])

  const stats = useMemo(() => {
    const total = submissions.length
    const accepted = submissions.filter((s) => s.verdict === 'ACCEPTED').length
    const rate = total > 0 ? Math.round((accepted / total) * 100) : 0
    const registered = contests.filter((c) => c.registration.isRegistered)
    const uniqueSolved = new Set(submissions.filter((s) => s.verdict === 'ACCEPTED').map((s) => s.problemId)).size

    const verdictCounts: Record<Verdict, number> = {
      ACCEPTED: 0,
      WRONG_ANSWER: 0,
      TIME_LIMIT_EXCEEDED: 0,
      MEMORY_LIMIT_EXCEEDED: 0,
      RUNTIME_ERROR: 0,
      COMPILATION_ERROR: 0,
    }
    for (const s of submissions) {
      if (s.verdict) verdictCounts[s.verdict] += 1
    }
    return { total, accepted, rate, registered, uniqueSolved, verdictCounts }
  }, [submissions, contests])

  if (!authLoading && !user) {
    return <Navigate to="/arena/login" replace />
  }

  const initials = user
    ? (user.name ?? user.scholarNumber ?? user.email)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('')
    : ''

  const bars: { key: Verdict; label: string; color: string }[] = [
    { key: 'ACCEPTED', label: 'Accepted (AC)', color: 'var(--a-green)' },
    { key: 'WRONG_ANSWER', label: 'Wrong Answer (WA)', color: 'var(--a-red)' },
    { key: 'TIME_LIMIT_EXCEEDED', label: 'Time Limit (TLE)', color: 'var(--a-amber)' },
    { key: 'RUNTIME_ERROR', label: 'Runtime Error (RE)', color: 'var(--a-orange)' },
    { key: 'COMPILATION_ERROR', label: 'Compile Error (CE)', color: 'var(--a-zinc)' },
  ]

  return (
    <ArenaShell>
      <div className="a-container">
        {user && (
          <>
            {/* Profile Hero Card */}
            <div
              className="a-hero-frame a-enter"
              style={{
                padding: '32px 34px',
                marginBottom: 24,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 24,
                borderLeft: '3px solid var(--a-green)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 20, position: 'relative', zIndex: 1 }}>
                <div
                  className="arena-display"
                  style={{
                    width: 68,
                    height: 68,
                    borderRadius: 12,
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 24,
                    fontWeight: 700,
                    background: 'var(--a-bg)',
                    border: '1px solid var(--a-border-strong)',
                    color: 'var(--a-green)',
                  }}
                >
                  {initials || 'U'}
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
                    <h1 className="arena-display" style={{ fontSize: 26, fontWeight: 700, margin: 0 }}>
                      {user.name ?? user.scholarNumber ?? 'Competitor'}
                    </h1>
                    <span className={`a-pill ${user.role === 'ADMIN' ? 'a-pill-green' : 'a-pill-zinc'}`}>
                      {user.role === 'ADMIN' && <Shield size={11} />}
                      {user.role}
                    </span>
                  </div>
                  <div className="arena-mono" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--a-muted)' }}>
                    {user.scholarNumber && <span>ID · {user.scholarNumber}</span>}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Mail size={12} />
                      {user.email}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, position: 'relative', zIndex: 1 }}>
                <Link to="/arena" className="a-btn">
                  <Trophy size={14} />
                  Browse Contests
                </Link>
              </div>
            </div>

            {/* Stats Strip */}
            <div className="a-stat-strip a-enter a-enter-delay-1" style={{ marginBottom: 24 }}>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Problems Solved
                </div>
                <div className="arena-mono" style={{ fontSize: 26, fontWeight: 600, marginTop: 6, color: 'var(--a-green)' }}>
                  {stats.uniqueSolved}
                </div>
              </div>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Total Submissions
                </div>
                <div className="arena-mono" style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
                  {stats.total}
                </div>
              </div>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Acceptance Rate
                </div>
                <div className="arena-mono" style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
                  {stats.rate}%
                </div>
              </div>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.1em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Contests Joined
                </div>
                <div className="arena-mono" style={{ fontSize: 26, fontWeight: 600, marginTop: 6 }}>
                  {stats.registered.length}
                </div>
              </div>
            </div>

            {/* Two Column Breakdown */}
            <div
              className="a-enter a-enter-delay-2"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: 16,
                marginBottom: 24,
              }}
            >
              {/* Verdict Breakdown */}
              <div className="a-panel" style={{ padding: '22px 24px' }}>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 16 }}>
                  Verdict Distribution
                </div>
                <div style={{ display: 'grid', gap: 12 }}>
                  {bars.map((b) => {
                    const count = stats.verdictCounts[b.key]
                    const pct = stats.total > 0 ? (count / stats.total) * 100 : 0
                    return (
                      <div key={b.key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                          <span style={{ color: 'var(--a-text-secondary)' }}>{b.label}</span>
                          <span className="arena-mono" style={{ color: 'var(--a-muted)' }}>
                            {count}
                          </span>
                        </div>
                        <div className="a-bar-track">
                          <div className="a-bar-fill" style={{ width: `${pct}%`, background: b.color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Registered Contests */}
              <div className="a-panel" style={{ padding: '22px 24px' }}>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 16 }}>
                  Registered Contests
                </div>
                {stats.registered.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--a-dim)', padding: '20px 0' }}>
                    You haven’t registered for any contests yet.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {stats.registered.map((c) => (
                      <Link
                        key={c.id}
                        to={`/arena/contests/${c.id}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '12px 14px',
                          borderRadius: 7,
                          border: '1px solid var(--a-border)',
                          background: 'var(--a-bg)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 500, fontSize: 13.5, color: 'var(--a-text)' }}>{c.title}</div>
                          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', marginTop: 2 }}>
                            {formatDateTime(c.startsAt)} · {c.problemCount} problems
                          </div>
                        </div>
                        <ArrowRight size={14} color="var(--a-muted)" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Recent Submissions */}
            <div className="a-enter a-enter-delay-3">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Code2 size={15} color="var(--a-green)" />
                <h2 className="arena-display" style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>
                  Recent Submissions
                </h2>
              </div>

              <div className="a-table-wrap">
                <table className="a-table">
                  <thead>
                    <tr>
                      <th>Verdict</th>
                      <th>Language</th>
                      <th style={{ textAlign: 'right' }}>Tests</th>
                      <th style={{ textAlign: 'right' }}>Score</th>
                      <th style={{ textAlign: 'right' }}>Time</th>
                      <th style={{ textAlign: 'right' }}>Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--a-muted)', padding: 28 }}>
                          Loading history…
                        </td>
                      </tr>
                    )}
                    {!loading && submissions.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--a-muted)', padding: 36 }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <CheckCircle2 size={14} color="var(--a-dim)" />
                            No submissions yet. Enter a live contest to submit your first solution.
                          </div>
                        </td>
                      </tr>
                    )}
                    {!loading &&
                      submissions.slice(0, 15).map((s) => (
                        <tr key={s.id}>
                          <td>
                            <VerdictPill verdict={s.verdict} status={s.status} compact />
                          </td>
                          <td className="arena-mono" style={{ fontSize: 12, color: 'var(--a-muted)' }}>
                            {LANGUAGE_META[s.language].label}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right' }}>
                            {s.passedTests}/{s.totalTests}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                            {s.score}/{s.maxScore}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right', color: 'var(--a-muted)' }}>
                            {s.executionTimeMs !== null ? `${s.executionTimeMs}ms` : '—'}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right', fontSize: 12, color: 'var(--a-dim)' }}>
                            {formatDateTime(s.submittedAt)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </ArenaShell>
  )
}
