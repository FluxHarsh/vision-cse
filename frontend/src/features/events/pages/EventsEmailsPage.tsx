import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { IconMail, IconRefresh, IconTrash } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type {
  AnnouncementAudience,
  AnnouncementRecord,
  BroadcastResult,
  EmailLogRecord,
  EventRecord,
  MailerStatus,
} from '../lib/eventsTypes'

export default function EventsEmailsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'
  const isAdmin = realm === 'admin'

  const [status, setStatus] = useState<MailerStatus | null>(null)
  const [events, setEvents] = useState<EventRecord[]>([])
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([])
  const [logs, setLogs] = useState<EmailLogRecord[]>([])
  const [loading, setLoading] = useState(true)

  const [logModeFilter, setLogModeFilter] = useState('')
  const [logTypeFilter, setLogTypeFilter] = useState('')

  const [testTo, setTestTo] = useState('')
  const [testSubject, setTestSubject] = useState('Vision CSE Events — Test Email')
  const [testMsg, setTestMsg] = useState('Confirming email delivery from Vision CSE Event Admin.')
  const [sendingTest, setSendingTest] = useState(false)

  const [annEventId, setAnnEventId] = useState('')
  const [annTitle, setAnnTitle] = useState('')
  const [annBody, setAnnBody] = useState('')
  const [annAudience, setAnnAudience] = useState<AnnouncementAudience>('confirmed')
  const [annPublished, setAnnPublished] = useState(true)
  const [annEmailNow, setAnnEmailNow] = useState(false)
  const [savingAnn, setSavingAnn] = useState(false)

  const [bcEventId, setBcEventId] = useState('')
  const [bcAudience, setBcAudience] = useState<AnnouncementAudience>('confirmed')
  const [bcType, setBcType] = useState('event_reminder')
  const [bcSubject, setBcSubject] = useState('')
  const [bcMessage, setBcMessage] = useState('')
  const [sendingBc, setSendingBc] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [st, evs, anns, lg] = await Promise.all([
        eventsRequest<MailerStatus>('/api/v1/staff/emails/status', {}, activeRealm),
        isAdmin
          ? eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, activeRealm).catch(() => [])
          : eventsRequest<{ upcoming: EventRecord[]; past: EventRecord[] }>('/api/v1/public/events').then((r) => [...r.upcoming, ...r.past]).catch(() => []),
        eventsRequest<AnnouncementRecord[]>('/api/v1/staff/announcements', {}, activeRealm),
        eventsRequest<EmailLogRecord[]>('/api/v1/staff/emails/logs', {}, activeRealm),
      ])
      setStatus(st)
      setEvents(evs)
      setAnnouncements(anns)
      setLogs(lg)
      if (st.test_override_to) setTestTo((prev) => prev || st.test_override_to || '')
      if (evs.length > 0) {
        setAnnEventId((prev) => prev || evs[0].id)
        setBcEventId((prev) => prev || evs[0].id)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load email center', 'err')
    } finally {
      setLoading(false)
    }
  }, [activeRealm, isAdmin, notify])

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    void loadAll()
  }, [isAdmin, loadAll])

  const filteredLogs = useMemo(() => {
    const typeQ = logTypeFilter.trim().toLowerCase()
    return logs.filter((l) => {
      if (logModeFilter && l.delivery_mode !== logModeFilter) return false
      if (typeQ && !l.email_type.toLowerCase().includes(typeQ)) return false
      return true
    })
  }, [logModeFilter, logTypeFilter, logs])

  const handleTestEmail = async (e: FormEvent) => {
    e.preventDefault()
    setSendingTest(true)
    try {
      const res = await eventsRequest<{ message: string; delivery_mode: string; actual_recipient: string }>(
        '/api/v1/admin/emails/test',
        { method: 'POST', body: JSON.stringify({ recipient_email: testTo.trim() || null, subject: testSubject, message: testMsg }) },
        'admin',
      )
      notify(`${res.message} → ${res.actual_recipient}`, res.delivery_mode === 'failed' ? 'err' : 'ok')
      loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Test email failed', 'err')
    } finally {
      setSendingTest(false)
    }
  }

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault()
    if (!annEventId) return
    setSavingAnn(true)
    try {
      await eventsRequest(
        '/api/v1/staff/announcements',
        { method: 'POST', body: JSON.stringify({ event_id: annEventId, title: annTitle, body: annBody, audience: annAudience, is_published: annPublished, send_email_now: isAdmin && annEmailNow }) },
        activeRealm,
      )
      setAnnTitle('')
      setAnnBody('')
      setAnnEmailNow(false)
      notify('Announcement posted.', 'ok')
      loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Post failed', 'err')
    } finally {
      setSavingAnn(false)
    }
  }

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await eventsRequest(`/api/v1/admin/announcements/${id}`, { method: 'DELETE' }, 'admin')
      notify('Announcement deleted.', 'ok')
      loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault()
    if (!bcEventId) return
    setSendingBc(true)
    try {
      const res = await eventsRequest<BroadcastResult>(
        '/api/v1/admin/emails/broadcast',
        { method: 'POST', body: JSON.stringify({ event_id: bcEventId, audience: bcAudience, email_type: bcType, subject: bcSubject, message: bcMessage }) },
        'admin',
      )
      setBcSubject('')
      setBcMessage('')
      notify(res.message, res.failed_count > 0 ? 'err' : 'ok')
      loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Broadcast failed', 'err')
    } finally {
      setSendingBc(false)
    }
  }

  const quotaPct = status && status.daily_soft_limit > 0 ? Math.min(100, Math.round((status.sent_today_utc / status.daily_soft_limit) * 100)) : 0

  if (!isAdmin) {
    return <div className="vc-ea-banner is-err">Admin access required to access the Email Center and send emails.</div>
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Emails &amp; Announcements</h1>
          <p className="vc-ea-sub">Delivery provider status, broadcasts, announcements, and logs.</p>
        </div>
        <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={loadAll}><IconRefresh size={13} /> Refresh</button>
      </div>

      {status && (
        <div className="vc-ea-card">
          <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'grid', gap: 4 }}>
              <div className="vc-ea-row">
                <IconMail size={15} />
                <strong>Provider: {status.provider.toUpperCase()}</strong>
                <span className={`vc-ea-pill ${status.resend_configured ? 'is-green' : 'is-amber'}`}>
                  {status.resend_configured ? 'Resend Configured' : 'Console Fallback'}
                </span>
              </div>
              <div className="vc-ea-small vc-ea-muted">From: <code>{status.mail_from}</code></div>
              <div className="vc-ea-small vc-ea-muted">No-Reply (OTP &amp; Certificates): <code>{status.mail_noreply_from}</code></div>
              {status.mail_reply_to && (
                <div className="vc-ea-small vc-ea-muted">Reply-To Inbox: <code>{status.mail_reply_to}</code></div>
              )}
            </div>
            <div style={{ minWidth: 210, display: 'grid', gap: 4 }}>
              <div className="vc-ea-row vc-ea-small" style={{ justifyContent: 'space-between' }}>
                <span className="vc-ea-muted">Daily Quota (UTC)</span>
                <strong>{status.sent_today_utc} / {status.daily_soft_limit}</strong>
              </div>
              <div className="vc-ea-bar-bg"><div className="vc-ea-bar-fill" style={{ width: `${quotaPct}%`, background: quotaPct >= 85 ? 'var(--ea-err)' : 'var(--ea-accent)' }} /></div>
            </div>
          </div>
          {status.test_override_active && (
            <div className="vc-ea-banner is-warn">
              Test redirect active: outbound emails go to <code>{status.test_override_to}</code>.
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="vc-ea-grid-2">
          <form className="vc-ea-card" onSubmit={handleTestEmail}>
            <h2 className="vc-ea-card-title">Send Test Email</h2>
            <div className="vc-ea-field"><label>Recipient</label><input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@domain.com" /></div>
            <div className="vc-ea-field"><label>Subject</label><input required value={testSubject} onChange={(e) => setTestSubject(e.target.value)} /></div>
            <div className="vc-ea-field"><label>Message</label><textarea rows={2} required value={testMsg} onChange={(e) => setTestMsg(e.target.value)} /></div>
            <button type="submit" disabled={sendingTest} className="vc-ea-btn vc-ea-btn-primary">{sendingTest ? 'Sending...' : 'Send Test'}</button>
          </form>

          <form className="vc-ea-card" onSubmit={handleBroadcast}>
            <h2 className="vc-ea-card-title">Event Broadcast</h2>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field">
                <label>Event *</label>
                <select required value={bcEventId} onChange={(e) => setBcEventId(e.target.value)}>
                  {events.length === 0 && <option value="">No events</option>}
                  {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
                </select>
              </div>
              <div className="vc-ea-field">
                <label>Audience</label>
                <select value={bcAudience} onChange={(e) => setBcAudience(e.target.value as AnnouncementAudience)}>
                  <option value="confirmed">Confirmed</option>
                  <option value="attended">Attended</option>
                  <option value="pending">Pending / Rejected</option>
                  <option value="all">All Registered</option>
                </select>
              </div>
              <div className="vc-ea-field">
                <label>Type</label>
                <select value={bcType} onChange={(e) => setBcType(e.target.value)}>
                  <option value="event_reminder">Reminder</option>
                  <option value="event_update">Update</option>
                  <option value="event_cancellation">Cancellation</option>
                  <option value="event_broadcast">Broadcast</option>
                </select>
              </div>
              <div className="vc-ea-field"><label>Subject *</label><input required value={bcSubject} onChange={(e) => setBcSubject(e.target.value)} /></div>
            </div>
            <div className="vc-ea-field"><label>Message *</label><textarea rows={2} required value={bcMessage} onChange={(e) => setBcMessage(e.target.value)} /></div>
            <button type="submit" disabled={sendingBc || events.length === 0} className="vc-ea-btn vc-ea-btn-primary">{sendingBc ? 'Sending...' : 'Send Broadcast'}</button>
          </form>
        </div>
      )}

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">Announcements ({announcements.length})</h2>
        <form onSubmit={handleCreateAnnouncement} style={{ display: 'grid', gap: 12 }}>
          <div className="vc-ea-form-grid">
            <div className="vc-ea-field">
              <label>Event *</label>
              <select required value={annEventId} onChange={(e) => setAnnEventId(e.target.value)}>
                {events.length === 0 && <option value="">No events</option>}
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
              </select>
            </div>
            <div className="vc-ea-field">
              <label>Audience</label>
              <select value={annAudience} onChange={(e) => setAnnAudience(e.target.value as AnnouncementAudience)}>
                <option value="confirmed">Confirmed</option>
                <option value="attended">Attended</option>
                <option value="pending">Pending</option>
                <option value="all">All Registered</option>
              </select>
            </div>
            <div className="vc-ea-field vc-ea-span-2"><label>Title *</label><input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} /></div>
            <div className="vc-ea-field vc-ea-span-2"><label>Body *</label><textarea rows={2} required value={annBody} onChange={(e) => setAnnBody(e.target.value)} /></div>
          </div>
          <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
            <div className="vc-ea-row" style={{ gap: 14 }}>
              <label className="vc-ea-check"><input type="checkbox" checked={annPublished} onChange={(e) => setAnnPublished(e.target.checked)} /> Published</label>
              {isAdmin && <label className="vc-ea-check"><input type="checkbox" checked={annEmailNow} onChange={(e) => setAnnEmailNow(e.target.checked)} /> Also email audience</label>}
            </div>
            <button type="submit" disabled={savingAnn || events.length === 0} className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm">{savingAnn ? 'Posting...' : 'Post Announcement'}</button>
          </div>
        </form>

        <div className="vc-ea-divider" />
        {announcements.length === 0 ? (
          <div className="vc-ea-empty">{loading ? 'Loading...' : 'No announcements yet.'}</div>
        ) : (
          announcements.map((a) => (
            <div key={a.id} className="vc-ea-list-item">
              <div style={{ display: 'grid', gap: 4 }}>
                <div className="vc-ea-row">
                  <strong>{a.title}</strong>
                  <span className="vc-ea-pill">{a.event_title}</span>
                  <span className="vc-ea-pill is-blue">{a.audience}</span>
                  {a.emailed_count > 0 && <span className="vc-ea-pill is-green">Emailed {a.emailed_count}</span>}
                </div>
                <div className="vc-ea-small vc-ea-muted">{a.body}</div>
              </div>
              {isAdmin && <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => handleDeleteAnnouncement(a.id)}><IconTrash size={13} /></button>}
            </div>
          ))
        )}
      </div>

      <div className="vc-ea-card">
        <div className="vc-ea-card-head">
          <h2 className="vc-ea-card-title">Delivery Logs ({filteredLogs.length})</h2>
          <div className="vc-ea-row">
            <select className="vc-ea-select" style={{ width: 150 }} value={logModeFilter} onChange={(e) => setLogModeFilter(e.target.value)}>
              <option value="">All modes</option>
              <option value="resend">Resend</option>
              <option value="smtp">SMTP</option>
              <option value="console_dev">Console Dev</option>
              <option value="failed">Failed</option>
            </select>
            <input className="vc-ea-input" style={{ width: 150 }} placeholder="Filter type..." value={logTypeFilter} onChange={(e) => setLogTypeFilter(e.target.value)} />
          </div>
        </div>
        <div className="vc-ea-table-wrap">
          <table>
            <thead><tr><th>Time</th><th>Recipient</th><th>Type</th><th>Subject</th><th>Mode</th><th>Error</th></tr></thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <tr><td colSpan={6} className="vc-ea-muted" style={{ textAlign: 'center', padding: 18 }}>{logs.length === 0 ? 'No email logs yet.' : 'No logs match the selected filter.'}</td></tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="vc-ea-small vc-ea-muted">{new Date(l.created_at).toLocaleString()}</td>
                    <td className="vc-ea-small">{l.recipient_email}</td>
                    <td><span className="vc-ea-pill">{l.email_type}</span></td>
                    <td className="vc-ea-small">{l.subject}</td>
                    <td><StatusPill status={l.delivery_mode} /></td>
                    <td className="vc-ea-small" style={{ color: 'var(--ea-err)', maxWidth: 220 }}>{l.error_message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
