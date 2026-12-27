import { useCallback, useEffect, useState } from 'react'
import AdminModal from '../components/AdminModal'
import { IconDownload } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { RegistrationRecord } from '../lib/eventsTypes'

export default function EventsRegistrationsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'
  const isAdmin = realm === 'admin'

  const [rows, setRows] = useState<RegistrationRecord[]>([])
  const [fetching, setFetching] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [selected, setSelected] = useState<RegistrationRecord | null>(null)

  const loadRows = useCallback(async (q: string, st: string, pt: string) => {
    try {
      const params = new URLSearchParams()
      if (st !== 'all') params.set('status', st)
      if (pt !== 'all') params.set('participant_type', pt)
      if (q.trim()) params.set('search', q.trim())
      const list = await eventsRequest<RegistrationRecord[]>(
        `/api/v1/staff/registrations${params.toString() ? `?${params.toString()}` : ''}`,
        {},
        activeRealm,
      )
      setRows(list)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load registrations', 'err')
    } finally {
      setFetching(false)
    }
  }, [activeRealm, notify])

  useEffect(() => {
    void loadRows('', 'all', 'all')
  }, [loadRows])

  const handleCancel = async (reg: RegistrationRecord) => {
    if (!confirm(`Cancel registration ${reg.registration_code}?`)) return
    try {
      await eventsRequest(`/api/v1/staff/registrations/${reg.id}/cancel`, { method: 'POST' }, 'admin')
      notify('Registration cancelled.', 'warn')
      setSelected(null)
      await loadRows(search, statusFilter, typeFilter)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'err')
    }
  }

  const exportParams = new URLSearchParams()
  if (statusFilter !== 'all') exportParams.set('status', statusFilter)
  if (typeFilter !== 'all') exportParams.set('participant_type', typeFilter)
  if (search.trim()) exportParams.set('search', search.trim())
  const exportQs = exportParams.toString()

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Registrations ({rows.length})</h1>
          <p className="vc-ea-sub">Search, filter, inspect custom answers, and export participant CSV.</p>
        </div>
        <a
          href={eventsApiUrl(`/api/v1/staff/registrations/export${exportQs ? `?${exportQs}` : ''}`)}
          className="vc-ea-btn vc-ea-btn-sm"
        >
          <IconDownload size={13} /> Export CSV
        </a>
      </div>

      <div className="vc-ea-card">
        <div className="vc-ea-row">
          <input
            className="vc-ea-input"
            style={{ maxWidth: 280 }}
            placeholder="Search name, email, scholar no, or code..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              loadRows(e.target.value, statusFilter, typeFilter)
            }}
          />
          <select
            className="vc-ea-select"
            style={{ maxWidth: 190 }}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              loadRows(search, e.target.value, typeFilter)
            }}
          >
            <option value="all">All Statuses</option>
            <option value="under_review">Under Review</option>
            <option value="confirmed">Confirmed</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select
            className="vc-ea-select"
            style={{ maxWidth: 180 }}
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value)
              loadRows(search, statusFilter, e.target.value)
            }}
          >
            <option value="all">All Students</option>
            <option value="manit">MANIT (Free)</option>
            <option value="outside">Outside College</option>
          </select>
        </div>

        {fetching ? (
          <div className="vc-ea-muted">Loading registrations...</div>
        ) : rows.length === 0 ? (
          <div className="vc-ea-empty">No registrations found.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Reg ID</th><th>Participant</th><th>Type</th><th>Event</th><th>Coupon</th><th>Payable</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><code>{r.registration_code}</code></td>
                    <td>
                      <strong>{r.full_name}</strong>
                      <div className="vc-ea-small vc-ea-muted">{r.email} · {r.phone || '—'}</div>
                      {r.scholar_number && (
                        <div className="vc-ea-small" style={{ color: 'var(--ea-accent)' }}>
                          Scholar: {r.scholar_number}{r.is_manit_verified ? ' ✓' : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <StatusPill status={r.participant_type === 'manit' ? 'manit' : 'outside'} />
                    </td>
                    <td className="vc-ea-small">{r.event_title}</td>
                    <td>{r.coupon_code ? <span className="vc-ea-pill is-blue">{r.coupon_code}</span> : '—'}</td>
                    <td className="vc-ea-nowrap">
                      <strong>{r.participant_type === 'manit' && r.final_amount_inr === 0 ? 'FREE' : `₹${r.final_amount_inr}`}</strong>
                    </td>
                    <td><StatusPill status={r.status} /></td>
                    <td><button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => setSelected(r)}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <AdminModal
          title={`Registration ${selected.registration_code}`}
          onClose={() => setSelected(null)}
          footer={
            <>
              {isAdmin && selected.status !== 'cancelled' && (
                <button type="button" className="vc-ea-btn vc-ea-btn-danger" onClick={() => handleCancel(selected)}>
                  Cancel Registration
                </button>
              )}
              <button type="button" className="vc-ea-btn vc-ea-btn-primary" onClick={() => setSelected(null)}>Close</button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 6, fontSize: '0.84rem' }}>
            <div><strong>Name:</strong> {selected.full_name}</div>
            <div><strong>Email:</strong> {selected.email}</div>
            <div><strong>Phone:</strong> {selected.phone || '—'}</div>
            <div><strong>Event:</strong> {selected.event_title}</div>
            <div>
              <strong>Participant Type:</strong>{' '}
              <StatusPill status={selected.participant_type === 'manit' ? 'manit' : 'outside'} />
              {selected.is_manit_verified && <span className="vc-ea-small" style={{ marginLeft: 8, color: 'var(--ea-accent)' }}>@stu.manit.ac.in verified</span>}
            </div>
            {selected.scholar_number && (
              <div><strong>Scholar Number:</strong> <code>{selected.scholar_number}</code></div>
            )}
            <div><strong>Mode:</strong> {selected.registration_mode}{selected.team_name ? ` (${selected.team_name})` : ''}</div>
            {selected.team_members && selected.team_members.length > 0 && (
              <div style={{ display: 'grid', gap: 4, marginTop: 4 }}>
                <strong>Team Members ({selected.team_members.length + 1} total):</strong>
                <div className="vc-ea-small vc-ea-muted">1. {selected.full_name} (Leader) · {selected.email}{selected.phone ? ` · ${selected.phone}` : ''}</div>
                {selected.team_members.map((m, idx) => (
                  <div key={idx} className="vc-ea-small">
                    {idx + 2}. <strong>{m.name || '—'}</strong> · {m.email || '—'}{m.phone ? ` · ${m.phone}` : ''}
                  </div>
                ))}
              </div>
            )}
            <div><strong>Pricing:</strong> Base ₹{selected.base_amount_inr} · Discount −₹{selected.discount_amount_inr} · <strong>Final ₹{selected.final_amount_inr}</strong></div>
            <div><strong>QR Token:</strong> <code>{selected.qr_token}</code></div>
            {selected.latest_rejection_reason && (
              <div className="vc-ea-banner is-err" style={{ marginTop: 8 }}>Rejection Reason: {selected.latest_rejection_reason}</div>
            )}
            <div className="vc-ea-divider" />
            <strong>Custom Answers</strong>
            {Object.keys(selected.custom_answers).length === 0 ? (
              <div className="vc-ea-muted">None</div>
            ) : (
              Object.entries(selected.custom_answers).map(([k, v]) => (
                <div key={k}><code>{k}</code>: <strong>{String(v)}</strong></div>
              ))
            )}
          </div>
        </AdminModal>
      )}
    </>
  )
}
