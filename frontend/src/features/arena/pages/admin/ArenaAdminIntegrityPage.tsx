import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { arenaApi, ArenaApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import type { AdminAssessment, AdminContest, AdminIntegrityEvent } from '../../lib/types'

const FLAG_THRESHOLD = 3

export default function ArenaAdminIntegrityPage() {
  const [sourceType, setSourceType] = useState<'contest' | 'assessment'>('contest')
  const [contests, setContests] = useState<AdminContest[]>([])
  const [assessments, setAssessments] = useState<AdminAssessment[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [events, setEvents] = useState<AdminIntegrityEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([arenaApi.adminListContests(), arenaApi.adminListAssessments()])
      .then(([cRes, aRes]) => {
        setContests(cRes.items)
        setAssessments(aRes.items)
        if (cRes.items[0]) setSelectedId(cRes.items[0].id)
        else if (aRes.items[0]) {
          setSourceType('assessment')
          setSelectedId(aRes.items[0].id)
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load items.'))
  }, [])

  const loadEvents = useCallback(async () => {
    if (!selectedId) {
      setEvents([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res =
        sourceType === 'contest'
          ? await arenaApi.adminListContestIntegrity(selectedId)
          : await arenaApi.adminListAssessmentIntegrity(selectedId)
      setEvents(res.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load integrity events.')
    } finally {
      setLoading(false)
    }
  }, [sourceType, selectedId])

  useEffect(() => {
    const id = window.setTimeout(() => void loadEvents(), 0)
    return () => window.clearTimeout(id)
  }, [loadEvents])

  // Aggregate per-student integrity report summary
  const summary = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string
        name: string
        email: string
        scholarNumber: string | null
        tabSwitches: number
        fullscreenExits: number
        windowBlurs: number
        copyPaste: number
        total: number
        lastSeen: string
      }
    >()
    for (const ev of events) {
      const cur = map.get(ev.userId) ?? {
        userId: ev.userId,
        name: ev.user.name ?? ev.user.scholarNumber ?? ev.user.email,
        email: ev.user.email,
        scholarNumber: ev.user.scholarNumber,
        tabSwitches: 0,
        fullscreenExits: 0,
        windowBlurs: 0,
        copyPaste: 0,
        total: 0,
        lastSeen: ev.recordedAt,
      }
      if (ev.type === 'TAB_SWITCH') cur.tabSwitches += 1
      else if (ev.type === 'FULLSCREEN_EXIT') cur.fullscreenExits += 1
      else if (ev.type === 'WINDOW_BLUR') cur.windowBlurs += 1
      else if (ev.type === 'COPY_ATTEMPT' || ev.type === 'PASTE_ATTEMPT') cur.copyPaste += 1
      cur.total += 1
      if (ev.recordedAt > cur.lastSeen) cur.lastSeen = ev.recordedAt
      map.set(ev.userId, cur)
    }
    return [...map.values()].sort((a, b) => b.total - a.total)
  }, [events])

  const exportCsv = () => {
    const headers = ['Timestamp', 'Name', 'Scholar Number', 'Email', 'Event Type']
    const rows = events.map((e) => [
      e.recordedAt,
      `"${(e.user.name ?? '').replace(/"/g, '""')}"`,
      e.user.scholarNumber ?? '',
      e.user.email,
      e.type,
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `integrity-report-${sourceType}-${selectedId.slice(0, 8)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const options = sourceType === 'contest' ? contests : assessments
  const flaggedCount = summary.filter((s) => s.total >= FLAG_THRESHOLD).length

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
            Human Review Only
          </div>
          <h1 className="arena-display" style={{ fontSize: 28, fontWeight: 700, margin: '0 0 6px' }}>
            Integrity Report
          </h1>
          <p style={{ fontSize: 13, color: 'var(--a-muted)', margin: 0, maxWidth: 620, lineHeight: 1.55 }}>
            Flagged accounts ({FLAG_THRESHOLD}+ events) are surfaced for coordinator review — no student is ever
            automatically disqualified from a single browser event.
          </p>
        </div>

        <button type="button" className="a-btn" disabled={events.length === 0} onClick={exportCsv}>
          <Download size={14} />
          Export CSV Report
        </button>
      </div>

      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          className="a-select"
          style={{ width: 150 }}
          value={sourceType}
          onChange={(e) => {
            const next = e.target.value as 'contest' | 'assessment'
            setSourceType(next)
            const list = next === 'contest' ? contests : assessments
            setSelectedId(list[0]?.id ?? '')
          }}
        >
          <option value="contest">Contest</option>
          <option value="assessment">Assessment</option>
        </select>

        <select
          className="a-select"
          style={{ minWidth: 260, maxWidth: 420 }}
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
        >
          {options.length === 0 && <option value="">No items available</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.title}
            </option>
          ))}
        </select>
      </div>

      {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 14 }}>{error}</div>}

      {/* Summary Strip */}
      <div className="a-stat-strip" style={{ marginBottom: 22 }}>
        <div className="a-stat-cell">
          <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Total Events</div>
          <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>{events.length}</div>
        </div>
        <div className="a-stat-cell">
          <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Students Logged</div>
          <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>{summary.length}</div>
        </div>
        <div className="a-stat-cell">
          <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Flagged ({FLAG_THRESHOLD}+)</div>
          <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: flaggedCount > 0 ? 'var(--a-amber)' : 'var(--a-green)' }}>
            {flaggedCount}
          </div>
        </div>
        <div className="a-stat-cell">
          <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Status</div>
          <div className="arena-mono" style={{ fontSize: 13, fontWeight: 600, marginTop: 12, color: 'var(--a-muted)' }}>
            Review Only
          </div>
        </div>
      </div>

      {/* Per-Student Summary Report */}
      {summary.length > 0 && (
        <div style={{ marginBottom: 26 }}>
          <h2 className="arena-display" style={{ fontSize: 16, fontWeight: 600, margin: '0 0 10px' }}>
            Per-Student Summary
          </h2>
          <div className="a-table-wrap">
            <table className="a-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th style={{ textAlign: 'right' }}>Tab Switch</th>
                  <th style={{ textAlign: 'right' }}>FS Exit</th>
                  <th style={{ textAlign: 'right' }}>Blur</th>
                  <th style={{ textAlign: 'right' }}>Copy/Paste</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((row) => (
                  <tr key={row.userId}>
                    <td>
                      <div style={{ fontWeight: 500, color: 'var(--a-text)' }}>{row.name}</div>
                      <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                        {row.scholarNumber ?? row.email}
                      </div>
                    </td>
                    <td className="arena-mono" style={{ textAlign: 'right' }}>{row.tabSwitches}</td>
                    <td className="arena-mono" style={{ textAlign: 'right' }}>{row.fullscreenExits}</td>
                    <td className="arena-mono" style={{ textAlign: 'right' }}>{row.windowBlurs}</td>
                    <td className="arena-mono" style={{ textAlign: 'right' }}>{row.copyPaste}</td>
                    <td className="arena-mono" style={{ textAlign: 'right', fontWeight: 600 }}>{row.total}</td>
                    <td>
                      <span className={`a-pill ${row.total >= FLAG_THRESHOLD ? 'a-pill-amber' : 'a-pill-zinc'}`}>
                        {row.total >= FLAG_THRESHOLD ? 'Flagged' : 'Low'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Raw Chronological Event Timeline */}
      <h2 className="arena-display" style={{ fontSize: 16, fontWeight: 600, margin: '0 0 10px' }}>
        Activity Timeline
      </h2>
      <div className="a-table-wrap">
        <table className="a-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Student</th>
              <th>Event</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', padding: 32, color: 'var(--a-muted)' }}>
                  Loading events…
                </td>
              </tr>
            )}
            {!loading && events.length === 0 && (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', padding: 36, color: 'var(--a-muted)' }}>
                  No integrity events recorded for this selection.
                </td>
              </tr>
            )}
            {!loading &&
              events.map((ev) => (
                <tr key={ev.id}>
                  <td className="arena-mono" style={{ fontSize: 12, color: 'var(--a-muted)', whiteSpace: 'nowrap' }}>
                    {formatDateTime(ev.recordedAt)}
                  </td>
                  <td>
                    <div style={{ fontWeight: 500, color: 'var(--a-text)' }}>
                      {ev.user.name ?? ev.user.email}
                    </div>
                    <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                      {ev.user.scholarNumber ?? ev.user.email}
                    </div>
                  </td>
                  <td>
                    <span className={`a-pill ${ev.type === 'TAB_SWITCH' || ev.type === 'FULLSCREEN_EXIT' ? 'a-pill-amber' : 'a-pill-zinc'}`}>
                      {ev.type}
                    </span>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
