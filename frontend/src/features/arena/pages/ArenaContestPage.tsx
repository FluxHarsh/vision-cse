import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BarChart3, CheckCircle2, Lock, PlayCircle } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { ArenaShell } from '../components/ArenaShell'
import { arenaApi, ArenaApiError } from '../lib/api'
import { DIFFICULTY_META, formatCountdown, formatDateTime } from '../lib/format'
import type { ContestProblemListItem, StudentContest, VirtualSession } from '../lib/types'

export default function ArenaContestPage() {
  const { contestId } = useParams<{ contestId: string }>()
  const [contest, setContest] = useState<StudentContest | null>(null)
  const [problems, setProblems] = useState<ContestProblemListItem[]>([])
  const [virtualSessions, setVirtualSessions] = useState<VirtualSession[]>([])
  const [problemsError, setProblemsError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyReg, setBusyReg] = useState(false)
  const [busyVirtual, setBusyVirtual] = useState(false)
  const [tick, setTick] = useState(0)

  const load = useCallback(async () => {
    if (!contestId) return
    setLoading(true)
    setError(null)
    try {
      const { contest: c } = await arenaApi.getContest(contestId)
      setContest(c)
      setTick(0)

      if (c.phase === 'ended' && c.virtualEnabled) {
        arenaApi
          .listVirtualSessions(contestId)
          .then((vs) => setVirtualSessions(vs.items))
          .catch(() => setVirtualSessions([]))
      }

      try {
        const res = await arenaApi.listContestProblems(contestId)
        setProblems(res.problems)
        setProblemsError(null)
      } catch (err) {
        setProblems([])
        setProblemsError(err instanceof ArenaApiError ? err.message : 'Problems are not available yet.')
      }
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Contest not found.')
    } finally {
      setLoading(false)
    }
  }, [contestId])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  const handleRegister = async () => {
    if (!contest) return
    setBusyReg(true)
    try {
      if (contest.registration.isRegistered && contest.phase === 'upcoming') {
        await arenaApi.unregisterContest(contest.id)
      } else {
        await arenaApi.registerContest(contest.id)
      }
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Action failed.')
    } finally {
      setBusyReg(false)
    }
  }

  const handleStartVirtual = async () => {
    if (!contest) return
    setBusyVirtual(true)
    setError(null)
    try {
      await arenaApi.startVirtualSession(contest.id)
      const vs = await arenaApi.listVirtualSessions(contest.id)
      setVirtualSessions(vs.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not start virtual session.')
    } finally {
      setBusyVirtual(false)
    }
  }

  const remaining = contest
    ? contest.phase === 'running'
      ? Math.max(0, (contest.endsInSeconds ?? 0) - tick)
      : Math.max(0, (contest.startsInSeconds ?? 0) - tick)
    : 0

  return (
    <ArenaShell>
      <div className="a-container">
        <Link
          to="/arena"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            color: 'var(--a-muted)',
            marginBottom: 20,
          }}
        >
          <ArrowLeft size={14} />
          All Contests
        </Link>

        {loading && <div style={{ color: 'var(--a-muted)', fontSize: 13 }}>Loading contest…</div>}
        {error && <div style={{ color: 'var(--a-red)', fontSize: 13 }}>{error}</div>}

        {contest && (
          <>
            <div
              className="a-panel"
              style={{
                padding: '28px 30px',
                marginBottom: 24,
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 24,
              }}
            >
              <div style={{ flex: '1 1 380px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                  {contest.phase === 'running' && (
                    <span className="a-pill a-pill-green">
                      <span className="a-live-dot" />
                      Live
                    </span>
                  )}
                  {contest.phase === 'upcoming' && <span className="a-pill a-pill-amber">Upcoming</span>}
                  {contest.phase === 'ended' && <span className="a-pill a-pill-zinc">Ended</span>}
                  {contest.registration.isRegistered && (
                    <span className="a-pill a-pill-green">
                      <CheckCircle2 size={11} />
                      Registered
                    </span>
                  )}
                </div>

                <h1 className="arena-display" style={{ fontSize: 28, fontWeight: 700, margin: '0 0 10px' }}>
                  {contest.title}
                </h1>

                <div className="arena-mono" style={{ fontSize: 12, color: 'var(--a-muted)', marginBottom: 18 }}>
                  {formatDateTime(contest.startsAt)} — {formatDateTime(contest.endsAt)} ({contest.durationMinutes}m)
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {contest.registration.state === 'open' && !contest.registration.isRegistered && (
                    <button type="button" className="a-btn a-btn-primary" onClick={() => void handleRegister()} disabled={busyReg}>
                      Register Now
                    </button>
                  )}
                  {contest.registration.isRegistered && contest.phase === 'upcoming' && (
                    <button type="button" className="a-btn a-btn-danger" onClick={() => void handleRegister()} disabled={busyReg}>
                      Withdraw
                    </button>
                  )}
                  <Link to={`/arena/contests/${contest.id}/leaderboard`} className="a-btn">
                    <BarChart3 size={14} />
                    Leaderboard
                  </Link>
                  {contest.phase === 'ended' && contest.virtualEnabled && (
                    <button
                      type="button"
                      className="a-btn a-btn-primary"
                      onClick={() => void handleStartVirtual()}
                      disabled={busyVirtual}
                    >
                      <PlayCircle size={14} />
                      {busyVirtual ? 'Starting…' : 'Start Virtual Replay'}
                    </button>
                  )}
                </div>
                {virtualSessions.length > 0 && (
                  <div style={{ marginTop: 14, fontSize: 12, color: 'var(--a-muted)' }} className="arena-mono">
                    Active virtual session:{' '}
                    {virtualSessions[0]?.active ? (
                      <Link
                        to={`/arena/contests/${contest.id}/problems/${problems[0]?.label ?? 'A'}?virtual=${virtualSessions[0].id}`}
                        style={{ color: 'var(--a-green)', textDecoration: 'underline' }}
                      >
                        Resume ({formatCountdown(Math.max(0, virtualSessions[0].remainingSeconds - tick))})
                      </Link>
                    ) : (
                      <span>Ended</span>
                    )}
                  </div>
                )}
              </div>

              {contest.phase !== 'ended' && (
                <div style={{ textAlign: 'right' }}>
                  <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>
                    {contest.phase === 'running' ? 'Time Remaining' : 'Starts In'}
                  </div>
                  <div
                    className="arena-mono"
                    style={{
                      fontSize: 36,
                      fontWeight: 600,
                      color: contest.phase === 'running' ? 'var(--a-green)' : 'var(--a-text)',
                    }}
                  >
                    {formatCountdown(remaining)}
                  </div>
                </div>
              )}
            </div>

            {contest.description && (
              <div className="a-panel" style={{ padding: '20px 24px', marginBottom: 24 }}>
                <div className="a-prose">
                  <ReactMarkdown>{contest.description}</ReactMarkdown>
                </div>
              </div>
            )}

            <h2 className="arena-display" style={{ fontSize: 16, fontWeight: 600, margin: '0 0 12px' }}>
              Problems
            </h2>

            {problemsError ? (
              <div
                className="a-panel"
                style={{
                  padding: '28px 24px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  color: 'var(--a-muted)',
                  fontSize: 13,
                }}
              >
                <Lock size={15} />
                <span>{problemsError}</span>
              </div>
            ) : (
              <div className="a-table-wrap">
                <table className="a-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>#</th>
                      <th>Title</th>
                      <th>Difficulty</th>
                      <th style={{ textAlign: 'right' }}>Points</th>
                      <th style={{ textAlign: 'right', width: 110 }}>Solve</th>
                    </tr>
                  </thead>
                  <tbody>
                    {problems.map((p) => {
                      const diff = DIFFICULTY_META[p.difficulty]
                      return (
                        <tr key={p.label}>
                          <td className="arena-mono" style={{ fontWeight: 600, color: 'var(--a-text)' }}>
                            {p.label}
                          </td>
                          <td>
                            <Link
                              to={`/arena/contests/${contest.id}/problems/${p.label}`}
                              style={{ fontWeight: 500, color: 'var(--a-text)' }}
                            >
                              {p.title}
                            </Link>
                          </td>
                          <td>
                            <span className={`a-pill ${diff.tone}`}>{diff.label}</span>
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right' }}>
                            {p.points}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <Link to={`/arena/contests/${contest.id}/problems/${p.label}`} className="a-btn a-btn-sm">
                              Solve
                              <ArrowRight size={12} />
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </ArenaShell>
  )
}
