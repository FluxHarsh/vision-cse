import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import type { CouponRecord, DiscountType, EventRecord, RegistrationTier } from '../lib/eventsTypes'

function calcDiscount(type: DiscountType, value: number, maxDiscount: number, base: number) {
  if (base <= 0) return { discount: 0, final: 0 }
  if (type === 'percentage') {
    const raw = Math.round((base * value) / 100)
    const cap = maxDiscount > 0 ? maxDiscount : raw
    const discount = Math.min(raw, cap, base)
    return { discount, final: Math.max(0, base - discount) }
  }
  const discount = Math.min(value, base)
  return { discount, final: Math.max(0, base - discount) }
}

function getEventTiers(ev: EventRecord | undefined): RegistrationTier[] {
  if (!ev) return []
  if (ev.registration_tiers && ev.registration_tiers.length > 0) return ev.registration_tiers
  return [
    { key: 'size_1', label: 'Individual', team_size: 1, fee_inr: ev.is_paid ? ev.fee_inr : 0, qr_url: ev.upi_qr_url },
    ...(ev.team_registration_enabled
      ? [{
          key: `size_${Math.max(2, ev.max_team_size || 3)}`,
          label: `Team of ${Math.max(2, ev.max_team_size || 3)}`,
          team_size: Math.max(2, ev.max_team_size || 3),
          fee_inr: ev.is_paid ? (ev.team_fee_inr || ev.fee_inr) : 0,
          qr_url: ev.upi_qr_url,
        }]
      : []),
  ]
}

export default function EventsCouponsPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()

  const [events, setEvents] = useState<EventRecord[]>([])
  const [coupons, setCoupons] = useState<CouponRecord[]>([])
  const [fetching, setFetching] = useState(true)

  const [eventId, setEventId] = useState('')
  const [tierKey, setTierKey] = useState('') // '' = all tiers
  const [code, setCode] = useState('')
  const [type, setType] = useState<DiscountType>('percentage')
  const [value, setValue] = useState(20)
  const [maxDiscount, setMaxDiscount] = useState(150)
  const [limit, setLimit] = useState(50)
  const [validFrom, setValidFrom] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [ruleNote, setRuleNote] = useState('')
  const [tierQrFiles, setTierQrFiles] = useState<Record<string, File>>({})
  const [creating, setCreating] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [evList, cpList] = await Promise.all([
        eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin'),
        eventsRequest<CouponRecord[]>('/api/v1/admin/coupons', {}, 'admin'),
      ])
      setEvents(evList)
      setCoupons(cpList)
      setEventId((prev) => prev || (evList.length > 0 ? (evList.find((e) => e.is_active) ?? evList[0]).id : ''))
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load coupons', 'err')
    } finally {
      setFetching(false)
    }
  }, [notify])

  useEffect(() => {
    if (realm === 'admin') void loadAll()
  }, [realm, loadAll])

  const selectedEvent = useMemo(() => events.find((e) => e.id === eventId), [events, eventId])
  const eventTiers = useMemo(() => getEventTiers(selectedEvent), [selectedEvent])
  const targetTiers = useMemo(
    () => (tierKey ? eventTiers.filter((t) => t.key === tierKey) : eventTiers),
    [eventTiers, tierKey],
  )
  const pricedPreviews = useMemo(
    () =>
      targetTiers
        .filter((t) => selectedEvent?.is_paid && t.fee_inr > 0)
        .map((t) => {
          const { discount, final } = calcDiscount(type, Number(value) || 0, Number(maxDiscount) || 0, t.fee_inr)
          return { tier: t, discount, final }
        }),
    [maxDiscount, selectedEvent?.is_paid, targetTiers, type, value],
  )

  if (realm !== 'admin') {
    return <div className="vc-ea-banner is-err">Admin access required to manage coupons.</div>
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!eventId || !code.trim()) return
    const needsQr = pricedPreviews.filter((p) => p.final > 0)
    for (const p of needsQr) {
      if (!tierQrFiles[p.tier.key]) {
        notify(`Please upload a UPI QR code for ${p.tier.label} discounted price (₹${p.final}).`, 'warn')
        return
      }
    }

    const form = new FormData()
    form.append('event_id', eventId)
    form.append('code', code.trim().toUpperCase())
    form.append('discount_type', type)
    form.append('discount_value', String(Number(value)))
    form.append('max_discount_inr', String(type === 'percentage' ? Number(maxDiscount) : Number(value)))
    form.append('usage_limit', String(Number(limit)))
    form.append('valid_from', validFrom)
    form.append('valid_until', validUntil)
    form.append('rule_note', ruleNote.trim())
    form.append('tier_key', tierKey)
    form.append('is_active', 'true')

    const keys: string[] = []
    for (const p of needsQr) {
      const file = tierQrFiles[p.tier.key]
      if (file) {
        keys.push(p.tier.key)
        form.append('tier_qr_files', file)
      }
    }
    form.append('tier_qr_keys_json', JSON.stringify(keys))

    setCreating(true)
    try {
      await eventsUploadForm<CouponRecord>('/api/v1/admin/coupons/with-qr', form, 'admin')
      setCode('')
      setRuleNote('')
      setTierQrFiles({})
      notify('Coupon created with discounted QR code(s).', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create failed', 'err')
    } finally {
      setCreating(false)
    }
  }

  const handleReplaceQr = async (couponId: string, tKey: string, file: File | undefined) => {
    if (!file) return
    const form = new FormData()
    form.append('tier_key', tKey)
    form.append('file', file)
    try {
      await eventsUploadForm<CouponRecord>(`/api/v1/admin/coupons/${couponId}/qr`, form, 'admin')
      notify('Coupon QR updated.', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'QR upload failed', 'err')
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
          <p className="vc-ea-sub">Create coupons with mandatory exact-amount UPI QR codes that swap automatically on checkout.</p>
        </div>
      </div>

      <form className="vc-ea-card" onSubmit={handleCreate}>
        <h2 className="vc-ea-card-title">Create Coupon</h2>
        {events.length === 0 ? (
          <div className="vc-ea-muted vc-ea-small">Create an event first in <Link to="/event/admin/events" style={{ color: 'var(--ea-accent)' }}>Events</Link>.</div>
        ) : (
          <>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field">
                <label>Event *</label>
                <select
                  required
                  value={eventId}
                  onChange={(e) => {
                    setEventId(e.target.value)
                    setTierKey('')
                    setTierQrFiles({})
                  }}
                >
                  {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
                </select>
              </div>
              <div className="vc-ea-field">
                <label>Applicable Tier</label>
                <select
                  value={tierKey}
                  onChange={(e) => {
                    setTierKey(e.target.value)
                    setTierQrFiles({})
                  }}
                >
                  <option value="">All Tiers</option>
                  {eventTiers.map((t) => (
                    <option key={t.key} value={t.key}>{t.label} (₹{t.fee_inr})</option>
                  ))}
                </select>
              </div>
              <div className="vc-ea-field"><label>Coupon Code *</label><input required placeholder="EARLYBIRD" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></div>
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

            {pricedPreviews.length > 0 && (
              <div style={{ display: 'grid', gap: 10, padding: 14, borderRadius: 10, border: '1px solid var(--ea-line)', background: 'rgba(255,255,255,0.02)' }}>
                <div>
                  <strong style={{ fontSize: 'var(--fs-body)' }}>Required Discounted-Price QR Codes</strong>
                  <div className="vc-ea-small vc-ea-muted">Upload a UPI QR for each exact final amount below. Students automatically see this QR when they apply the coupon.</div>
                </div>
                {pricedPreviews.map(({ tier, discount, final }) => (
                  <div key={tier.key} className="vc-ea-row" style={{ justifyContent: 'space-between', padding: 10, borderRadius: 8, border: '1px solid var(--ea-line)' }}>
                    <div style={{ display: 'grid', gap: 2 }}>
                      <strong style={{ fontSize: 'var(--fs-body)' }}>{tier.label}</strong>
                      <span className="vc-ea-small vc-ea-muted">
                        ₹{tier.fee_inr} − ₹{discount} = <strong style={{ color: 'var(--ea-accent-bright)' }}>₹{final}</strong>
                      </span>
                    </div>
                    {final === 0 ? (
                      <span className="vc-ea-pill is-green">FREE — No QR Needed</span>
                    ) : (
                      <div className="vc-ea-field" style={{ minWidth: 240 }}>
                        <label>
                          QR for ₹{final} *{' '}
                          <span className={`vc-ea-pill ${tierQrFiles[tier.key] ? 'is-green' : 'is-red'}`}>
                            {tierQrFiles[tier.key] ? 'Selected' : 'Required'}
                          </span>
                        </label>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          required
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            if (!f) return
                            setTierQrFiles((prev) => ({ ...prev, [tier.key]: f }))
                          }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div>
              <button type="submit" disabled={creating} className="vc-ea-btn vc-ea-btn-primary">
                {creating ? 'Uploading & Creating...' : '+ Create Coupon'}
              </button>
            </div>
          </>
        )}
      </form>

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">All Coupons ({coupons.length})</h2>
        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading coupons...</div>
        ) : coupons.length === 0 ? (
          <div className="vc-ea-empty">No coupons created yet.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Code</th><th>Event / Tier</th><th>Discount</th><th>QR Code(s)</th><th>Validity</th><th>Usage</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {coupons.map((c) => {
                  const pct = Math.min(100, Math.round((c.used_count / Math.max(1, c.usage_limit)) * 100))
                  const tierEntries = Object.entries(c.tier_qr_urls || {})
                  return (
                    <tr key={c.id}>
                      <td><code>{c.code}</code>{c.rule_note && <div className="vc-ea-small vc-ea-muted">{c.rule_note}</div>}</td>
                      <td className="vc-ea-small">
                        {c.event_title}
                        <div><span className="vc-ea-pill is-blue">{c.tier_label || 'All Tiers'}</span></div>
                      </td>
                      <td className="vc-ea-nowrap"><strong>{c.discount_type === 'percentage' ? `${c.discount_value}%${c.max_discount_inr > 0 ? ` (max ₹${c.max_discount_inr})` : ''}` : `₹${c.discount_value} off`}</strong></td>
                      <td className="vc-ea-small">
                        {tierEntries.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {tierEntries.map(([tk, url]) => (
                              <a key={tk} href={eventsApiUrl(url)} target="_blank" rel="noreferrer" className="vc-ea-pill is-green" title={`View QR for ${tk}`}>
                                {tk.replace('size_', '')}p QR
                              </a>
                            ))}
                          </div>
                        ) : c.qr_url ? (
                          <a href={eventsApiUrl(c.qr_url)} target="_blank" rel="noreferrer" className="vc-ea-pill is-green">View QR</a>
                        ) : (
                          <label className="vc-ea-pill is-red" style={{ cursor: 'pointer' }}>
                            Upload QR
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              style={{ display: 'none' }}
                              onChange={(e) => void handleReplaceQr(c.id, c.tier_key || '', e.target.files?.[0])}
                            />
                          </label>
                        )}
                      </td>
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
