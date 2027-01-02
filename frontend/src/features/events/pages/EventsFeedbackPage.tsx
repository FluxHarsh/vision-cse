import { useCallback, useEffect, useState } from 'react'
import { IconDownload } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { EventRecord, FeedbackAnalytics } from '../lib/eventsTypes'

export default function EventsFeedbackPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'
  const isAdmin = realm === 'admin'

  const [events, setEvents] = useState<EventRecord[]>([])
  const [eventId, setEventId] = useState('')
  const [analytics, setAnalytics] = useState<FeedbackAnalytics>({
    total_responses: 0,
    avg_overall: 0,
    avg_speaker: 0,
    avg_content: 0,
    avg_organization: 0,
    overall_distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 },
    responses: [],
  })
  const [fetching, setFetching] = useState(true)

  const loadAll = useCallback(async (eid: string) => {
    try {
      const qs = eid ? `?event_id=${encodeURIComponent(eid)}` : ''
      const [stats, pubEvs] = await Promise.all([
        eventsRequest<FeedbackAnalytics>(`/api/v1/staff/feedback${qs}`, {}, activeRealm),
        eventsRequest<{ upcoming: EventRecord[]; past: EventRecord[] }>('/api/v1/public/events'),
      ])
      setAnalytics(stats)
      setEvents([...pubEvs.upcoming, ...pubEvs.past])
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load feedback', 'err')
    } finally {
      setFetching(false)
    }
  }, [activeRealm, notify])

  useEffect(() => {
    void loadAll('')
  }, [loadAll])

  const total = analytics.total_responses
  const selectedEv = eventId ? events.find((ev) => ev.id === eventId) ?? null : null

  const toggleFeedback = async () => {
    if (!selectedEv) return
    try {
      const next = !selectedEv.feedback_enabled
      await eventsRequest(
        `/api/v1/admin/events/${selectedEv.id}`,
        { method: 'PATCH', body: JSON.stringify({ feedback_enabled: next }) },
        'admin',
      )
      notify(next ? 'Feedback opened for participants.' : 'Feedback locked until event ends.', 'ok')
      await loadAll(selectedEv.id)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update feedback toggle', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Feedback Analytics</h1>
          <p className="vc-ea-sub">Ratings breakdown and anonymous participant responses.</p>
        </div>
        <div className="vc-ea-row">
          {events.length > 0 && (
            <select className="vc-ea-select" style={{ maxWidth: 240 }} value={eventId} onChange={(e) => { setEventId(e.target.value); loadAll(e.target.value) }}>
              <option value="">All Events</option>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          )}
          {isAdmin && selectedEv && (
            selectedEv.is_completed ? (
              <span className="vc-ea-pill is-green">Feedback Open (Completed)</span>
            ) : (
              <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${selectedEv.feedback_enabled ? '' : 'vc-ea-btn-primary'}`} onClick={toggleFeedback}>
                {selectedEv.feedback_enabled ? 'Close Feedback' : 'Open Feedback Now'}
              </button>
            )
          )}
          {isAdmin && (
            <a href={eventsApiUrl(`/api/v1/staff/feedback/export${eventId ? `?event_id=${encodeURIComponent(eventId)}` : ''}`)} className="vc-ea-btn vc-ea-btn-sm">
              <IconDownload size={13} /> Export CSV
            </a>
          )}
        </div>
      </div>

      <div className="vc-ea-grid-4">
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Overall</div><div className="vc-ea-kpi-val">{total ? `${analytics.avg_overall} ★` : '—'}</div><div className="vc-ea-kpi-sub">{total} response(s)</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Speaker</div><div className="vc-ea-kpi-val">{total ? `${analytics.avg_speaker} ★` : '—'}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Content</div><div className="vc-ea-kpi-val">{total ? `${analytics.avg_content} ★` : '—'}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Organization</div><div className="vc-ea-kpi-val">{total ? `${analytics.avg_organization} ★` : '—'}</div></div>
      </div>

      <div className="vc-ea-grid-2">
        <div className="vc-ea-card">
          <h2 className="vc-ea-card-title">Rating Distribution</h2>
          {['5', '4', '3', '2', '1'].map((star) => {
            const count = analytics.overall_distribution[star] ?? 0
            const pct = total > 0 ? Math.round((count / total) * 100) : 0
            return (
              <div key={star} style={{ display: 'grid', gridTemplateColumns: '42px 1fr 38px', gap: 10, alignItems: 'center', fontSize: 'var(--fs-small)' }}>
                <strong>{star} ★</strong>
                <div className="vc-ea-bar-bg"><div className="vc-ea-bar-fill" style={{ width: `${pct}%` }} /></div>
                <span className="vc-ea-muted" style={{ textAlign: 'right' }}>{count}</span>
              </div>
            )
          })}
        </div>

        <div className="vc-ea-card">
          <h2 className="vc-ea-card-title">Responses ({total})</h2>
          {fetching ? (
            <div className="vc-ea-muted">Loading feedback...</div>
          ) : total === 0 ? (
            <div className="vc-ea-empty">No feedback submitted yet.</div>
          ) : (
            analytics.responses.map((f) => (
              <div key={f.id} className="vc-ea-list-item" style={{ flexDirection: 'column', gap: 5 }}>
                <div className="vc-ea-row" style={{ width: '100%', justifyContent: 'space-between' }}>
                  <div className="vc-ea-row">
                    <strong>{f.is_anonymous ? 'Anonymous' : f.participant_name}</strong>
                    {f.is_anonymous && <span className="vc-ea-pill">Anon</span>}
                  </div>
                  <span className="vc-ea-pill is-green">{f.overall_rating} ★</span>
                </div>
                <div className="vc-ea-small vc-ea-muted">Speaker {f.speaker_rating}★ · Content {f.content_rating}★ · Org {f.organization_rating}★ · {f.event_title}</div>
                {f.comments && <div className="vc-ea-small">{f.comments}</div>}
              </div>
            ))
          )}
        </div>
      </div>
    </>
  )
}
