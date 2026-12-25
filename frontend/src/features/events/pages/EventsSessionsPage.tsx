import { useCallback, useEffect, useState } from 'react'
import { IconRefresh } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type { SessionRecord } from '../lib/eventsTypes'

export default function EventsSessionsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [loading, setLoading] = useState(true)

  const loadSessions = useCallback(async () => {
    try {
      const list = await eventsRequest<SessionRecord[]>('/api/v1/admin/sessions', {}, 'admin')
      setSessions(list)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load sessions', 'err')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    if (realm === 'admin') loadSessions()
  }, [realm, loadSessions])

  if (realm !== 'admin') {
    return <div className="vc-ea-banner is-err">Admin access required to view sessions.</div>
  }

  const revoke = async (id: string) => {
    try {
      await eventsRequest(`/api/v1/admin/sessions/${id}/revoke`, { method: 'POST' }, 'admin')
      notify('Session revoked.', 'ok')
      loadSessions()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Revoke failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Active Sessions</h1>
          <p className="vc-ea-sub">Inspect and revoke active Admin, Moderator, and User refresh sessions.</p>
        </div>
        <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={loadSessions}><IconRefresh size={13} /> Refresh</button>
      </div>

      <div className="vc-ea-card">
        {loading ? (
          <div className="vc-ea-muted">Loading sessions...</div>
        ) : sessions.length === 0 ? (
          <div className="vc-ea-empty">No sessions recorded.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Realm</th><th>IP</th><th>Created</th><th>Expires</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td><StatusPill status={s.realm} /></td>
                    <td className="vc-ea-small vc-ea-muted">{s.ip_address ?? '—'}</td>
                    <td className="vc-ea-small vc-ea-muted">{new Date(s.created_at).toLocaleString()}</td>
                    <td className="vc-ea-small vc-ea-muted">{new Date(s.expires_at).toLocaleString()}</td>
                    <td>{s.revoked_at ? <span className="vc-ea-pill is-red">Revoked</span> : <span className="vc-ea-pill is-green">Active</span>}</td>
                    <td>{!s.revoked_at && <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => revoke(s.id)}>Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
