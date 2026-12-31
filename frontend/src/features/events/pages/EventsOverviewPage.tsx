import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconCalendar, IconCard, IconPlus, IconQr, IconUsers } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type {
  AttendanceSummaryResponse,
  EventRecord,
  FeedbackAnalytics,
  PaymentSummaryResponse,
  RegistrationRecord,
  TeamRecord,
} from '../lib/eventsTypes'

export default function EventsOverviewPage() {
  const { identity, realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const isAdmin = realm === 'admin'
  const activeRealm = realm ?? 'admin'

  const [events, setEvents] = useState<EventRecord[]>([])
  const [teams, setTeams] = useState<TeamRecord[]>([])
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([])
  const [payments, setPayments] = useState<PaymentSummaryResponse>({
    pending_count: 0,
    approved_count: 0,
    rejected_count: 0,
    verified_collections_inr: 0,
    payments: [],
  })
  const [attendance, setAttendance] = useState<AttendanceSummaryResponse>({
    total_confirmed: 0,
    present_count: 0,
    absent_count: 0,
    attendance_rate_pct: 0,
    records: [],
  })
  const [feedback, setFeedback] = useState<FeedbackAnalytics>({
    total_responses: 0,
    avg_overall: 0,
    avg_speaker: 0,
    avg_content: 0,
    avg_organization: 0,
    overall_distribution: {},
    responses: [],
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!identity) return
    let active = true
    Promise.all([
      isAdmin
        ? eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, activeRealm).catch(() => [])
        : eventsRequest<{ upcoming: EventRecord[]; past: EventRecord[] }>('/api/v1/public/events')
            .then((r) => [...r.upcoming, ...r.past])
            .catch(() => []),
      isAdmin
        ? eventsRequest<TeamRecord[]>('/api/v1/admin/teams', {}, activeRealm).catch(() => [])
        : eventsRequest<TeamRecord[]>('/api/v1/moderator/teams', {}, activeRealm).catch(() => []),
      eventsRequest<RegistrationRecord[]>('/api/v1/staff/registrations', {}, activeRealm).catch(() => []),
      eventsRequest<PaymentSummaryResponse>('/api/v1/staff/payments?status=submitted', {}, activeRealm).catch(() => ({
        pending_count: 0, approved_count: 0, rejected_count: 0, verified_collections_inr: 0, payments: [],
      })),
      eventsRequest<AttendanceSummaryResponse>('/api/v1/staff/attendance', {}, activeRealm).catch(() => ({
        total_confirmed: 0, present_count: 0, absent_count: 0, attendance_rate_pct: 0, records: [],
      })),
      eventsRequest<FeedbackAnalytics>('/api/v1/staff/feedback', {}, activeRealm).catch(() => ({
        total_responses: 0, avg_overall: 0, avg_speaker: 0, avg_content: 0, avg_organization: 0, overall_distribution: {}, responses: [],
      })),
    ])
      .then(([ev, tm, reg, pay, att, fb]) => {
        if (!active) return
        setEvents(ev)
        setTeams(tm)
        setRegistrations(reg)
        setPayments(pay)
        setAttendance(att)
        setFeedback(fb)
      })
      .catch(() => notify('Failed to refresh dashboard metrics', 'err'))
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [identity, isAdmin, activeRealm, notify])

  const activeEvent = events.find((e) => e.is_active) ?? events[0] ?? null
  const confirmedCount = registrations.filter((r) => r.status === 'confirmed').length
  const manitCount = registrations.filter((r) => r.participant_type === 'manit' && r.status !== 'cancelled').length
  const outsideCount = registrations.filter((r) => r.participant_type !== 'manit' && r.status !== 'cancelled').length
  const totalTasks = teams.reduce((sum, t) => sum + t.tasks.length, 0)

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Event Dashboard</h1>
          <p className="vc-ea-sub">Live overview of Vision CSE events, registrations, payments, attendance, and teams.</p>
        </div>
        <div className="vc-ea-row">
          {isAdmin && (
            <>
              <Link to="/event/admin/events" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm">
                <IconPlus size={14} /> Manage Events
              </Link>
              <Link to="/event/admin/teams" className="vc-ea-btn vc-ea-btn-sm">
                <IconUsers size={14} /> Teams &amp; Tasks
              </Link>
            </>
          )}
        </div>
      </div>

      {loading ? (
        <div className="vc-ea-card"><div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading event dashboard...</div></div>
      ) : (
        <>
          {activeEvent ? (
            <div className="vc-ea-hero">
              <div>
                <div className="vc-ea-row">
                  <span className="vc-ea-pill is-green">{activeEvent.is_active ? 'Active Event' : 'Latest Event'}</span>
                  <StatusPill status={activeEvent.status} />
                  <span className="vc-ea-pill">{activeEvent.is_paid ? `₹${activeEvent.fee_inr}` : 'Free'}</span>
                  {activeEvent.free_for_manit && <span className="vc-ea-pill is-green">MANIT Free</span>}
                </div>
                <h2>{activeEvent.title}</h2>
                <div className="vc-ea-hero-meta">
                  {activeEvent.event_date && <span><IconCalendar size={13} /> {activeEvent.event_date}</span>}
                  {activeEvent.event_time && <span>{activeEvent.event_time}</span>}
                  {activeEvent.venue && <span>@ {activeEvent.venue}</span>}
                </div>
              </div>
              <div className="vc-ea-row">
                {activeEvent.free_for_manit && (
                  <button
                    type="button"
                    className="vc-ea-btn vc-ea-btn-sm"
                    onClick={async () => {
                      const path = activeEvent.manit_register_path || `/events/${activeEvent.id}/register/manit`
                      const fullUrl = `${window.location.origin}${path}`
                      try {
                        await navigator.clipboard.writeText(fullUrl)
                        notify('MANIT free registration link copied!', 'ok')
                      } catch {
                        notify(fullUrl, 'ok')
                      }
                    }}
                  >
                    Copy MANIT Link
                  </button>
                )}
                <Link to="/event/admin/payments" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm">
                  <IconCard size={14} /> Verify Payments ({payments.pending_count})
                </Link>
                <Link to="/event/admin/attendance" className="vc-ea-btn vc-ea-btn-sm">
                  <IconQr size={14} /> Scan QR
                </Link>
              </div>
            </div>
          ) : (
            <div className="vc-ea-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
              <div>
                <h2 className="vc-ea-card-title">No events created yet</h2>
                <p className="vc-ea-card-sub">Create your first event to start accepting registrations, payments, and attendance.</p>
              </div>
              {isAdmin && (
                <Link to="/event/admin/events" className="vc-ea-btn vc-ea-btn-primary">
                  <IconPlus size={14} /> Create First Event
                </Link>
              )}
            </div>
          )}

          <div className="vc-ea-grid-4">
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">Registrations</div>
              <div className="vc-ea-kpi-val">{registrations.length}</div>
              <div className="vc-ea-kpi-sub">
                {confirmedCount} confirmed · MANIT {manitCount}
                {activeEvent?.manit_capacity ? `/${activeEvent.manit_capacity}` : ''} · Outside {outsideCount}
                {activeEvent?.outside_capacity ? `/${activeEvent.outside_capacity}` : ''}
              </div>
            </div>
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">Pending Payments</div>
              <div className="vc-ea-kpi-val" style={{ color: payments.pending_count > 0 ? 'var(--ea-warn)' : 'var(--ea-accent-bright)' }}>
                {payments.pending_count}
              </div>
              <div className="vc-ea-kpi-sub">₹{payments.verified_collections_inr} verified total</div>
            </div>
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">Attendance</div>
              <div className="vc-ea-kpi-val">{attendance.present_count} / {attendance.total_confirmed}</div>
              <div className="vc-ea-kpi-sub">{attendance.attendance_rate_pct}% checked in</div>
            </div>
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">Teams &amp; Tasks</div>
              <div className="vc-ea-kpi-val">{teams.length} / {totalTasks}</div>
              <div className="vc-ea-kpi-sub">
                {feedback.total_responses > 0 ? `Avg rating ${feedback.avg_overall} ★` : 'No feedback yet'}
              </div>
            </div>
          </div>

          <div className="vc-ea-grid-2">
            <div className="vc-ea-card">
              <div className="vc-ea-card-head">
                <div>
                  <h2 className="vc-ea-card-title">Pending Payments ({payments.pending_count})</h2>
                  <p className="vc-ea-card-sub">Review payment screenshots to confirm seats.</p>
                </div>
                <Link to="/event/admin/payments" className="vc-ea-btn vc-ea-btn-sm">View All</Link>
              </div>
              {payments.payments.length === 0 ? (
                <div className="vc-ea-empty">No pending payment screenshots right now.</div>
              ) : (
                payments.payments.slice(0, 5).map((p) => (
                  <div key={p.id} className="vc-ea-list-item" style={{ alignItems: 'center' }}>
                    <div>
                      <strong style={{ fontSize: 'var(--fs-body)' }}>{p.participant_name}</strong>
                      <div className="vc-ea-small vc-ea-muted" style={{ marginTop: 3 }}>
                        <code>{p.registration_code}</code> · ₹{p.amount_inr} · Attempt #{p.attempt_number}
                      </div>
                    </div>
                    <Link to="/event/admin/payments" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm">Review</Link>
                  </div>
                ))
              )}
            </div>

            <div className="vc-ea-card">
              <div className="vc-ea-card-head">
                <div>
                  <h2 className="vc-ea-card-title">Teams &amp; Tasks ({teams.length})</h2>
                  <p className="vc-ea-card-sub">Assigned work teams and leaders.</p>
                </div>
                <Link to="/event/admin/teams" className="vc-ea-btn vc-ea-btn-sm">{isAdmin ? 'Manage' : 'View Tasks'}</Link>
              </div>
              {teams.length === 0 ? (
                <div className="vc-ea-empty">No teams created yet.</div>
              ) : (
                teams.slice(0, 4).map((tm) => (
                  <div key={tm.id} className="vc-ea-list-item" style={{ flexDirection: 'column', gap: 6 }}>
                    <div className="vc-ea-row" style={{ width: '100%', justifyContent: 'space-between' }}>
                      <strong>{tm.name}</strong>
                      <span className="vc-ea-pill is-blue">Leader: {tm.leader.full_name}</span>
                    </div>
                    <div className="vc-ea-small vc-ea-muted">{tm.members.length} member(s) · {tm.tasks.length} task(s)</div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="vc-ea-card">
            <div className="vc-ea-card-head">
              <h2 className="vc-ea-card-title">Recent Registrations ({registrations.length})</h2>
              <Link to="/event/admin/registrations" className="vc-ea-btn vc-ea-btn-sm">View All</Link>
            </div>
            {registrations.length === 0 ? (
              <div className="vc-ea-empty">No registrations yet.</div>
            ) : (
              <div className="vc-ea-table-wrap">
                <table>
                  <thead>
                    <tr><th>Reg ID</th><th>Participant</th><th>Event</th><th>Amount</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {registrations.slice(0, 6).map((r) => (
                      <tr key={r.id}>
                        <td><code>{r.registration_code}</code></td>
                        <td>
                          <strong>{r.full_name}</strong>
                          <div className="vc-ea-small vc-ea-muted">{r.email}</div>
                        </td>
                        <td className="vc-ea-small">{r.event_title}</td>
                        <td className="vc-ea-nowrap"><strong>₹{r.final_amount_inr}</strong></td>
                        <td><StatusPill status={r.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
