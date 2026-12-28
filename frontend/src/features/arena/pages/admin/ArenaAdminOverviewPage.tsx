import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ClipboardList, Code2, ShieldAlert, Trophy } from 'lucide-react'
import { arenaApi } from '../../lib/api'
import type { AdminDashboardStats } from '../../lib/types'

const QUICK_ACTIONS = [
  {
    to: '/arena/admin/contests',
    icon: Trophy,
    title: 'Manage Contests',
    desc: 'Create drafts, reschedule start/end times, publish rounds, or rebuild live leaderboards.',
  },
  {
    to: '/arena/admin/problems',
    icon: Code2,
    title: 'Problems & Test Cases',
    desc: 'Author Markdown statements, upload sample and hidden test files to storage, and publish.',
  },
  {
    to: '/arena/admin/assessments',
    icon: ClipboardList,
    title: 'MCQ Assessments',
    desc: 'Build single- or multiple-choice quizzes with negative marking and scheduled windows.',
  },
  {
    to: '/arena/admin/integrity',
    icon: ShieldAlert,
    title: 'Integrity Logs',
    desc: 'Review tab switches and focus-loss events recorded during live contests and quizzes.',
  },
] as const

export default function ArenaAdminOverviewPage() {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    arenaApi
      .adminStats()
      .then(setStats)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load stats.'))
  }, [])

  return (
    <div>
      <div style={{ marginBottom: 28 }}>
        <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
          Control Room
        </div>
        <h1 className="arena-display" style={{ fontSize: 30, fontWeight: 700, margin: '0 0 8px' }}>
          Overview
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--a-muted)', margin: 0, maxWidth: 620, lineHeight: 1.55 }}>
          Central dashboard for Vision CSE Arena coordinators. Monitor live judging health, manage upcoming drafts,
          reschedule rounds, and review integrity events before publishing to students.
        </p>
      </div>

      {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 16 }}>{error}</div>}

      {stats && (
        <>
          <div className="a-stat-strip" style={{ marginBottom: 24 }}>
            {[
              ['Registered Users', stats.counts.users, 'var(--a-text)'],
              ['Total Contests', stats.counts.contests, 'var(--a-text)'],
              ['Problem Bank', stats.counts.problems, 'var(--a-text)'],
              ['MCQ Assessments', stats.counts.assessments, 'var(--a-green)'],
            ].map(([label, val, color]) => (
              <div key={String(label)} className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {label}
                </div>
                <div className="arena-mono" style={{ fontSize: 28, fontWeight: 600, marginTop: 6, color: String(color) }}>
                  {val}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: 14,
              marginBottom: 28,
            }}
          >
            <div className="a-panel" style={{ padding: '20px 22px' }}>
              <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>
                Judging Pipeline
              </div>
              <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--a-muted)' }}>Queued submissions</span>
                  <span className="arena-mono" style={{ fontWeight: 600 }}>{stats.submissions.queued}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--a-muted)' }}>Running submissions</span>
                  <span className="arena-mono" style={{ fontWeight: 600 }}>{stats.submissions.running}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--a-muted)' }}>Infra failures</span>
                  <span className="arena-mono" style={{ fontWeight: 600, color: stats.submissions.infraFailure > 0 ? 'var(--a-red)' : 'var(--a-text)' }}>
                    {stats.submissions.infraFailure}
                  </span>
                </div>
              </div>
            </div>

            <div className="a-panel" style={{ padding: '20px 22px' }}>
              <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>
                Infrastructure Health
              </div>
              <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--a-muted)' }}>BullMQ Worker Queue</span>
                  <span className={`a-pill ${stats.queue.enabled ? 'a-pill-green' : 'a-pill-zinc'}`}>
                    {stats.queue.enabled ? 'Active' : 'Disabled'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--a-muted)' }}>Judge0 Sandbox</span>
                  <span className={`a-pill ${stats.judge0.ok ? 'a-pill-green' : 'a-pill-amber'}`}>
                    {stats.judge0.ok ? `OK (${stats.judge0.version ?? 'v?'})` : 'Offline'}
                  </span>
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--a-dim)', marginTop: 12, lineHeight: 1.5 }}>
                Judge0 shows Offline until your Oracle VM 2 sandbox is running and configured in <span className="arena-mono">.env</span>.
              </div>
            </div>
          </div>
        </>
      )}

      {/* Quick Navigation Cards */}
      <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12 }}>
        Quick Actions
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        {QUICK_ACTIONS.map(({ to, icon: Icon, title, desc }) => (
          <Link
            key={to}
            to={to}
            className="a-panel a-spotlight"
            style={{
              padding: '20px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              transition: 'border-color 140ms ease, background 140ms ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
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
              <ArrowRight size={14} color="var(--a-dim)" />
            </div>
            <div className="arena-display" style={{ fontSize: 15.5, fontWeight: 600, marginTop: 2 }}>
              {title}
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--a-muted)', lineHeight: 1.55, margin: 0 }}>
              {desc}
            </p>
          </Link>
        ))}
      </div>
    </div>
  )
}
