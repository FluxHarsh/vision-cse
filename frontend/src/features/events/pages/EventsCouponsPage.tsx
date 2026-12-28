import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type { CouponRecord, DiscountType, EventRecord } from '../lib/eventsTypes'

export default function EventsCouponsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()

  const [events, setEvents] = useState<EventRecord[]>([])
  const [coupons, setCoupons] = useState<CouponRecord[]>([])
  const [fetching, setFetching] = useState(true)

  const [eventId, setEventId] = useState('')
  const [code, setCode] = useState('')
  const [type, setType] = useState<DiscountType>('percentage')
  const [value, setValue] = useState(20)
  const [maxDiscount, setMaxDiscount] = useState(150)
  const [limit, setLimit] = useState(50)
  const [validFrom, setValidFrom] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [ruleNote, setRuleNote] = useState('')

  const loadAll = useCallback(async () => {
    try {
      const [evList, cpList] = await Promise.all([
        eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin'),
        eventsRequest<CouponRecord[]>('/api/v1/admin/coupons', {}, 'admin'),
      ])
      setEvents(evList)
      setCoupons(cpList)
      if (!eventId && evList.length > 0) setEventId((evList.find((e) => e.is_active) ?? evList[0]).id)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load coupons', 'err')
    } finally {
      setFetching(false)
    }
  }, [eventId, notify])

  useEffect(() => {
    if (realm === 'admin') loadAll()
  }, [realm, loadAll])

  if (realm !== 'admin') {
    return <div className="vc-ea-banner is-err">Admin access required to manage coupons.</div>
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!eventId || !code.trim()) return
    try {
      await eventsRequest(
        '/api/v1/admin/coupons',
        {
          method: 'POST',
          body: JSON.stringify({
            event_id: eventId,
            code: code.trim().toUpperCase(),
            discount_type: type,
            discount_value: Number(value),
            max_discount_inr: type === 'percentage' ? Number(maxDiscount) : Number(value),
            usage_limit: Number(limit),
            valid_from: validFrom,
            valid_until: validUntil,
            rule_note: ruleNote.trim(),
            is_active: true,
          }),
        },
        'admin',
      )
      setCode('')
      setRuleNote('')
      notify('Coupon created.', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create failed', 'err')
    }
  }

  const toggle = async (c: CouponRecord) => {
    try {
      await eventsRequest(`/api/v1/admin/coupons/${c.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: !c.is_active }) }, 'admin')
      notify(`${c.code} ${c.is_active ? 'disabled' : 'enabled'}.`, 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'err')
    }
  }

  const remove = async (c: CouponRecord) => {
    if (!confirm(`Delete coupon "${c.code}"?`)) return
    try {
      await eventsRequest(`/api/v1/admin/coupons/${c.id}`, { method: 'DELETE' }, 'admin')
      notify('Coupon deleted.', 'warn')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Discount Codes &amp; Coupons</h1>
          <p className="vc-ea-sub">Server-verified coupon codes for paid registrations.</p>
        </div>
      </div>

      <form className="vc-ea-card" onSubmit={handleCreate}>
        <h2 className="vc-ea-card-title">Create Coupon</h2>
        {events.length === 0 ? (
          <div className="vc-ea-muted vc-ea-small">Create an event first in <Link to="/events/admin/events" style={{ color: 'var(--ea-accent)' }}>Events</Link>.</div>
        ) : (
          <>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field"><label>Event *</label><select required value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></div>
              <div className="vc-ea-field"><label>Coupon Code *</label><input required placeholder="EARLYBIRD" value={code} onChange={(e) => setCode(e.target.value)} /></div>
              <div className="vc-ea-field">
                <label>Discount Type</label>
                <select value={type} onChange={(e) => setType(e.target.value as DiscountType)}>
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (₹)</option>
                </select>
              </div>
              <div className="vc-ea-field"><label>Value {type === 'percentage' ? '(1–100%)' : '(₹)'} *</label><input type="number" min={1} max={type === 'percentage' ? 100 : 1000000} required value={value} onChange={(e) => setValue(Number(e.target.value))} /></div>
              {type === 'percentage' && <div className="vc-ea-field"><label>Max Discount Cap (₹)</label><input type="number" min={0} value={maxDiscount} onChange={(e) => setMaxDiscount(Number(e.target.value))} /></div>}
              <div className="vc-ea-field"><label>Usage Limit *</label><input type="number" min={1} required value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></div>
              <div className="vc-ea-field"><label>Valid From</label><input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></div>
              <div className="vc-ea-field"><label>Valid Until</label><input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></div>
              <div className="vc-ea-field vc-ea-span-2"><label>Rule Note</label><input placeholder="e.g. Early bird batch" value={ruleNote} onChange={(e) => setRuleNote(e.target.value)} /></div>
            </div>
            <div><button type="submit" className="vc-ea-btn vc-ea-btn-primary">+ Create Coupon</button></div>
          </>
        )}
      </form>

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">All Coupons ({coupons.length})</h2>
        {fetching ? (
          <div className="vc-ea-muted">Loading coupons...</div>
        ) : coupons.length === 0 ? (
          <div className="vc-ea-empty">No coupons created yet.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Code</th><th>Event</th><th>Discount</th><th>Validity</th><th>Usage</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {coupons.map((c) => {
                  const pct = Math.min(100, Math.round((c.used_count / Math.max(1, c.usage_limit)) * 100))
                  return (
                    <tr key={c.id}>
                      <td><code>{c.code}</code>{c.rule_note && <div className="vc-ea-small vc-ea-muted">{c.rule_note}</div>}</td>
                      <td className="vc-ea-small">{c.event_title}</td>
                      <td className="vc-ea-nowrap"><strong>{c.discount_type === 'percentage' ? `${c.discount_value}%${c.max_discount_inr > 0 ? ` (max ₹${c.max_discount_inr})` : ''}` : `₹${c.discount_value} off`}</strong></td>
                      <td className="vc-ea-small vc-ea-muted">{c.valid_from || '—'} → {c.valid_until || '—'}</td>
                      <td style={{ minWidth: 110 }}>
                        <div className="vc-ea-small">{c.used_count} / {c.usage_limit}</div>
                        <div className="vc-ea-bar-bg"><div className="vc-ea-bar-fill" style={{ width: `${pct}%` }} /></div>
                      </td>
                      <td><span className={`vc-ea-pill ${c.is_active ? 'is-green' : ''}`}>{c.is_active ? 'Active' : 'Disabled'}</span></td>
                      <td className="vc-ea-nowrap">
                        <div className="vc-ea-row">
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => toggle(c)}>{c.is_active ? 'Disable' : 'Enable'}</button>
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => remove(c)}><IconTrash size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
