import { useCallback, useEffect, useMemo, useState } from 'react'
import AdminModal from '../components/AdminModal'
import { IconDownload, IconRefresh } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { PaymentRecord, PaymentSummaryResponse } from '../lib/eventsTypes'

export default function EventsPaymentsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'

  const [summary, setSummary] = useState<PaymentSummaryResponse>({
    pending_count: 0,
    approved_count: 0,
    rejected_count: 0,
    verified_collections_inr: 0,
    payments: [],
  })
  const [filter, setFilter] = useState<'submitted' | 'approved' | 'rejected' | 'all'>('submitted')
  const [fetching, setFetching] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [reviewing, setReviewing] = useState<PaymentRecord | null>(null)
  const [bankConfirmed, setBankConfirmed] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [acting, setActing] = useState(false)

  const loadPayments = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true)
    try {
      const res = await eventsRequest<PaymentSummaryResponse>('/api/v1/staff/payments?status=all', {}, activeRealm)
      setSummary(res)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load payments', 'err')
    } finally {
      setFetching(false)
      setRefreshing(false)
    }
  }, [activeRealm, notify])

  useEffect(() => {
    void loadPayments(false)
  }, [loadPayments])

  const filteredPayments = useMemo(
    () => (filter === 'all' ? summary.payments : summary.payments.filter((p) => p.status === filter)),
    [filter, summary.payments],
  )

  const openReview = (p: PaymentRecord) => {
    setReviewing(p)
    setBankConfirmed(false)
    setRejectReason('')
  }

  const handleApprove = async () => {
    if (!reviewing) return
    if (!bankConfirmed) {
      notify('Confirm you verified funds in the bank/UPI account first.', 'err')
      return
    }
    setActing(true)
    try {
      const res = await eventsRequest<{ message: string; email_delivery_mode: string }>(
        `/api/v1/staff/payments/${reviewing.id}/approve`,
        { method: 'POST' },
        activeRealm,
      )
      notify(`${res.message} (${res.email_delivery_mode})`, 'ok')
      setReviewing(null)
      await loadPayments(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Approve failed', 'err')
    } finally {
      setActing(false)
    }
  }

  const handleReject = async () => {
    if (!reviewing) return
    if (rejectReason.trim().length < 3) {
      notify('Enter a rejection reason (min 3 chars).', 'err')
      return
    }
    setActing(true)
    try {
      const res = await eventsRequest<{ message: string }>(
        `/api/v1/staff/payments/${reviewing.id}/reject`,
        { method: 'POST', body: JSON.stringify({ reason: rejectReason.trim() }) },
        activeRealm,
      )
      notify(res.message, 'warn')
      setReviewing(null)
      await loadPayments(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reject failed', 'err')
    } finally {
      setActing(false)
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Payment Verification</h1>
          <p className="vc-ea-sub">Inspect private screenshots and confirm bank/UPI credit before approving.</p>
        </div>
        <div className="vc-ea-row">
          <button type="button" className="vc-ea-btn vc-ea-btn-sm" disabled={refreshing} onClick={() => void loadPayments(true)}>
            <IconRefresh size={13} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <a href={eventsApiUrl('/api/v1/staff/payments/export')} className="vc-ea-btn vc-ea-btn-sm">
            <IconDownload size={13} /> Export CSV
          </a>
        </div>
      </div>

      <div className="vc-ea-grid-4">
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Pending Review</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-warn)' }}>{summary.pending_count}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Approved</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>{summary.approved_count}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Rejected</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-err)' }}>{summary.rejected_count}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Verified Total</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>₹{summary.verified_collections_inr}</div></div>
      </div>

      <div className="vc-ea-card">
        <div className="vc-ea-tabs">
          {([
            ['submitted', `Pending (${summary.pending_count})`],
            ['approved', 'Approved'],
            ['rejected', 'Rejected'],
            ['all', 'All History'],
          ] as const).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={`vc-ea-tab ${filter === k ? 'is-active' : ''}`}
              onClick={() => setFilter(k)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading payments...</div>
        ) : filteredPayments.length === 0 ? (
          <div className="vc-ea-empty">No payment submissions in this view.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Reg ID</th><th>Participant</th><th>Event</th><th>Amount</th><th>Attempt</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filteredPayments.map((p) => (
                  <tr key={p.id}>
                    <td><code>{p.registration_code}</code></td>
                    <td>
                      <strong>{p.participant_name}</strong>
                      <div className="vc-ea-small vc-ea-muted">{p.participant_email}</div>
                      {p.rejection_reason && <div className="vc-ea-small" style={{ color: 'var(--ea-err)' }}>Reason: {p.rejection_reason}</div>}
                    </td>
                    <td className="vc-ea-small">{p.event_title}</td>
                    <td><strong>₹{p.amount_inr}</strong></td>
                    <td>#{p.attempt_number}</td>
                    <td><StatusPill status={p.status} /></td>
                    <td>
                      <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${p.status === 'submitted' ? 'vc-ea-btn-primary' : ''}`} onClick={() => openReview(p)}>
                        {p.status === 'submitted' ? 'Verify' : 'View'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {reviewing && (
        <AdminModal
          title={`Review Screenshot — ${reviewing.registration_code}`}
          onClose={() => setReviewing(null)}
          footer={
            reviewing.status === 'submitted' ? (
              <>
                <button type="button" className="vc-ea-btn" disabled={acting} onClick={() => setReviewing(null)}>Cancel</button>
                <button type="button" className="vc-ea-btn vc-ea-btn-danger" disabled={acting} onClick={handleReject}>Reject</button>
                <button type="button" className="vc-ea-btn vc-ea-btn-primary" disabled={acting} onClick={handleApprove}>Approve &amp; Email Password</button>
              </>
            ) : (
              <button type="button" className="vc-ea-btn vc-ea-btn-primary" onClick={() => setReviewing(null)}>Close</button>
            )
          }
        >
          <div className="vc-ea-grid-2">
            <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--ea-line)', background: '#050805', textAlign: 'center' }}>
              <div className="vc-ea-small vc-ea-muted" style={{ marginBottom: 8 }}>{reviewing.original_filename}</div>
              <img
                src={eventsApiUrl(reviewing.screenshot_url)}
                alt="Payment screenshot"
                style={{ maxWidth: '100%', maxHeight: 280, borderRadius: 8 }}
              />
            </div>
            <div style={{ display: 'grid', gap: 8, alignContent: 'start', fontSize: 'var(--fs-body)' }}>
              <div><strong>Participant:</strong> {reviewing.participant_name}</div>
              <div><strong>Email:</strong> {reviewing.participant_email}</div>
              <div><strong>Expected:</strong> <strong>₹{reviewing.amount_inr}</strong></div>
              <div><strong>Attempt:</strong> #{reviewing.attempt_number}</div>
              <div className="vc-ea-divider" />
              {reviewing.status === 'submitted' ? (
                <>
                  <label className="vc-ea-banner is-warn" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input type="checkbox" checked={bankConfirmed} onChange={(e) => setBankConfirmed(e.target.checked)} />
                    <span>I confirmed ₹{reviewing.amount_inr} arrived in the club bank/UPI account.</span>
                  </label>
                  <div className="vc-ea-field">
                    <label>Rejection Reason (required if rejecting)</label>
                    <textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Blurry screenshot or amount mismatch..." />
                  </div>
                </>
              ) : (
                <div className={`vc-ea-banner ${reviewing.status === 'approved' ? 'is-ok' : 'is-err'}`}>
                  <strong>{reviewing.status.toUpperCase()}</strong> by {reviewing.verified_by_name ?? 'staff'}
                  {reviewing.rejection_reason && <div>{reviewing.rejection_reason}</div>}
                </div>
              )}
            </div>
          </div>
        </AdminModal>
      )}
    </>
  )
}
