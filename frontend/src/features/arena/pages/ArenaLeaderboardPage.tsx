import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, RefreshCw, Snowflake } from 'lucide-react'
import { ArenaShell } from '../components/ArenaShell'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { arenaApi } from '../lib/api'
import type { ContestProblemListItem, LeaderboardResponse } from '../lib/types'

export default function ArenaLeaderboardPage() {
  const { contestId } = useParams<{ contestId: string }>()
  const { user } = useArenaAuth()
  const [data, setData] = useState<LeaderboardResponse | null>(null)
  const [problems, setProblems] = useState<ContestProblemListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async (isRefresh = false) => {
    if (!contestId) return
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    try {
      const [lb, probs] = await Promise.all([
        arenaApi.getLeaderboard(contestId, 100, 0),
        arenaApi.listContestProblems(contestId).catch(() => ({ problems: [] })),
      ])
      setData(lb)
      setProblems(probs.problems)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [contestId])

  useEffect(() => {
    const init = window.setTimeout(() => void load(), 0)
    const id = window.setInterval(() => void load(true), 15_000)
    return () => {
      window.clearTimeout(init)
      window.clearInterval(id)
    }
  }, [load])

  return (
    <ArenaShell>
      <div className="a-container">
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 16,
            marginBottom: 24,
          }}
        >
          <div>
            <Link
              to={`/arena/contests/${contestId}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: 'var(--a-muted)',
                marginBottom: 12,
              }}
            >
              <ArrowLeft size={14} />
              Back to Contest
            </Link>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <h1 className="arena-display" style={{ fontSize: 30, fontWeight: 700, margin: 0 }}>
                Standings
              </h1>
              {data?.frozen && (
                <span className="a-pill a-pill-zinc">
                  <Snowflake size={11} />
                  Frozen
                </span>
              )}
            </div>
          </div>

          <button type="button" className="a-btn a-btn-sm" onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCw size={13} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <div className="a-table-wrap">
          <table className="a-table">
            <thead>
              <tr>
                <th style={{ width: 72 }}>Rank</th>
                <th>Participant</th>
                <th style={{ textAlign: 'right', width: 96 }}>Score</th>
                <th style={{ textAlign: 'right', width: 96 }}>Penalty</th>
                {problems.map((p) => (
                  <th key={p.label} style={{ textAlign: 'center', width: 78 }}>
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={4 + problems.length} style={{ textAlign: 'center', padding: 36, color: 'var(--a-muted)' }}>
                    Loading standings…
                  </td>
                </tr>
              )}
              {!loading && (!data || data.items.length === 0) && (
                <tr>
                  <td colSpan={4 + problems.length} style={{ textAlign: 'center', padding: 40, color: 'var(--a-muted)' }}>
                    No judged submissions yet.
                  </td>
                </tr>
              )}
              {!loading &&
                data?.items.map((row) => {
                  const isMe = user?.id === row.userId
                  return (
                    <tr key={row.userId} className={isMe ? 'is-me' : ''}>
                      <td className="arena-mono" style={{ fontWeight: 600, color: row.rank <= 3 ? 'var(--a-green)' : 'var(--a-text)' }}>
                        #{row.rank}
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, color: 'var(--a-text)' }}>
                          {row.name ?? row.scholarNumber ?? 'Student'}
                          {isMe && (
                            <span className="a-pill a-pill-green" style={{ marginLeft: 8, height: 18, fontSize: 10 }}>
                              You
                            </span>
                          )}
                        </div>
                        {row.scholarNumber && (
                          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                            {row.scholarNumber}
                          </div>
                        )}
                      </td>
                      <td className="arena-mono" style={{ textAlign: 'right', fontWeight: 600, color: 'var(--a-text)' }}>
                        {row.totalPoints}
                      </td>
                      <td className="arena-mono" style={{ textAlign: 'right', color: 'var(--a-muted)' }}>
                        {row.totalPenaltyMinutes}
                      </td>
                      {problems.map((p) => {
                        const cell = row.problems[p.label]
                        if (!cell) {
                          return (
                            <td key={p.label} className="arena-mono" style={{ textAlign: 'center', color: 'var(--a-dim)' }}>
                              —
                            </td>
                          )
                        }
                        if (cell.solved) {
                          return (
                            <td key={p.label} className="arena-mono" style={{ textAlign: 'center' }}>
                              <div style={{ color: 'var(--a-green)', fontWeight: 600, fontSize: 12 }}>
                                +{cell.score}
                              </div>
                              <div style={{ color: 'var(--a-dim)', fontSize: 10 }}>
                                {cell.solveTimeMinutes ?? 0}m{cell.wrongAttempts > 0 ? ` (-${cell.wrongAttempts})` : ''}
                              </div>
                            </td>
                          )
                        }
                        return (
                          <td key={p.label} className="arena-mono" style={{ textAlign: 'center', color: 'var(--a-red)', fontSize: 12 }}>
                            -{cell.wrongAttempts}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      </div>
    </ArenaShell>
  )
}
