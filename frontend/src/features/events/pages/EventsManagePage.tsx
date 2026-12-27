import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { IconPlus, IconTrash } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadFile } from '../lib/eventsApi'
import type { CustomField, EventRecord, EventStatus, FieldType, RegMode, RegistrationTier } from '../lib/eventsTypes'
import { isDuplicateBuiltInField, normalizeFieldKey } from '../lib/customFields'

interface TierDraft {
  key: string
  label: string
  team_size: number
  fee_inr: number
  qr_url: string | null
}

function tierKey(size: number): string {
  return `size_${Math.max(1, size)}`
}

function defaultTierLabel(size: number): string {
  return size <= 1 ? 'Individual' : `Team of ${size}`
}

interface FormState {
  title: string
  summary: string
  description: string
  venue: string
  event_date: string
  event_start_date: string
  event_end_date: string
  event_time: string
  reg_open_at: string
  reg_close_at: string
  max_capacity: number
  is_paid: boolean
  fee_inr: number
  team_registration_enabled: boolean
  team_fee_inr: number
  free_for_manit: boolean
  registration_mode: RegMode
  max_team_size: number
  registration_tiers: TierDraft[]
  upi_id: string
  coordinatorsText: string
  custom_fields: CustomField[]
  status: EventStatus
  is_active: boolean
  is_published: boolean
  registrations_enabled: boolean
  allow_cancellation: boolean
  allow_payment_resubmit: boolean
  feedback_enabled: boolean
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_LOOKUP: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
}

function toIsoDate(y: number, mIdx: number, d: number): string {
  const dt = new Date(Date.UTC(y, mIdx, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mIdx || dt.getUTCDate() !== d) return ''
  return `${y}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function parseIsoParts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) }
}

function formatEventDateRange(startIso: string, endIso: string): string {
  const s = parseIsoParts(startIso)
  if (!s) return ''
  const e = endIso ? parseIsoParts(endIso) : null
  if (!e || startIso === endIso) {
    return `${s.d} ${MONTHS_SHORT[s.m]} ${s.y}`
  }
  if (s.y === e.y && s.m === e.m) {
    return `${s.d}–${e.d} ${MONTHS_SHORT[s.m]} ${s.y}`
  }
  if (s.y === e.y) {
    return `${s.d} ${MONTHS_SHORT[s.m]} – ${e.d} ${MONTHS_SHORT[e.m]} ${s.y}`
  }
  return `${s.d} ${MONTHS_SHORT[s.m]} ${s.y} – ${e.d} ${MONTHS_SHORT[e.m]} ${e.y}`
}

function getDayCount(startIso: string, endIso: string): number {
  const s = parseIsoParts(startIso)
  if (!s) return 0
  const e = endIso ? parseIsoParts(endIso) : s
  if (!e) return 1
  const diff = Math.round(
    (Date.UTC(e.y, e.m, e.d) - Date.UTC(s.y, s.m, s.d)) / 86400000,
  )
  return diff >= 0 ? diff + 1 : 0
}

function parseEventDateRange(raw: string): { start: string; end: string } {
  const val = raw.trim()
  if (!val) return { start: '', end: '' }
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return { start: val, end: '' }
  const isoRange = /^(\d{4}-\d{2}-\d{2})\s*(?:to|–|-)\s*(\d{4}-\d{2}-\d{2})$/i.exec(val)
  if (isoRange) return { start: isoRange[1], end: isoRange[2] }

  // Same month/year: "30–31 Jan 2027"
  const sameMon = /^(\d{1,2})\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(val)
  if (sameMon) {
    const m = MONTH_LOOKUP[sameMon[3].toLowerCase()]
    if (m !== undefined) {
      return {
        start: toIsoDate(Number(sameMon[4]), m, Number(sameMon[1])),
        end: toIsoDate(Number(sameMon[4]), m, Number(sameMon[2])),
      }
    }
  }
  // Cross month same year: "30 Jan – 1 Feb 2027"
  const crossMon = /^(\d{1,2})\s+([A-Za-z]+)\s*[–-]\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(val)
  if (crossMon) {
    const m1 = MONTH_LOOKUP[crossMon[2].toLowerCase()]
    const m2 = MONTH_LOOKUP[crossMon[4].toLowerCase()]
    if (m1 !== undefined && m2 !== undefined) {
      return {
        start: toIsoDate(Number(crossMon[5]), m1, Number(crossMon[1])),
        end: toIsoDate(Number(crossMon[5]), m2, Number(crossMon[3])),
      }
    }
  }
  // Single human date: "30 Jan 2027" or "30 January, 2027"
  const single = /^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/.exec(val)
  if (single) {
    const m = MONTH_LOOKUP[single[2].toLowerCase()]
    if (m !== undefined) return { start: toIsoDate(Number(single[3]), m, Number(single[1])), end: '' }
  }
  return { start: '', end: '' }
}

const EMPTY_FORM: FormState = {
  title: '',
  summary: '',
  description: '',
  venue: 'Auditorium, MANIT Bhopal',
  event_date: '',
  event_start_date: '',
  event_end_date: '',
  event_time: '',
  reg_open_at: '',
  reg_close_at: '',
  max_capacity: 100,
  is_paid: false,
  fee_inr: 0,
  team_registration_enabled: false,
  team_fee_inr: 0,
  free_for_manit: true,
  registration_mode: 'individual',
  max_team_size: 1,
  registration_tiers: [
    { key: 'size_1', label: 'Individual', team_size: 1, fee_inr: 0, qr_url: null },
  ],
  upi_id: '',
  coordinatorsText: '',
  custom_fields: [],
  status: 'upcoming',
  is_active: true,
  is_published: true,
  registrations_enabled: true,
  allow_cancellation: true,
  allow_payment_resubmit: true,
  feedback_enabled: false,
}

function toForm(e: EventRecord): FormState {
  const parsed = parseEventDateRange(e.event_date)
  const existingTiers: RegistrationTier[] = e.registration_tiers && e.registration_tiers.length > 0
    ? e.registration_tiers
    : [
        { key: 'size_1', label: 'Individual', team_size: 1, fee_inr: e.fee_inr, qr_url: e.upi_qr_url },
        ...(e.team_registration_enabled
          ? [{
              key: tierKey(Math.max(2, e.max_team_size || 3)),
              label: defaultTierLabel(Math.max(2, e.max_team_size || 3)),
              team_size: Math.max(2, e.max_team_size || 3),
              fee_inr: e.team_fee_inr || e.fee_inr,
              qr_url: e.upi_qr_url,
            }]
          : []),
      ]
  return {
    title: e.title,
    summary: e.summary,
    description: e.description,
    venue: e.venue,
    event_date: e.event_date,
    event_start_date: parsed.start,
    event_end_date: parsed.end,
    event_time: e.event_time,
    reg_open_at: e.reg_open_at,
    reg_close_at: e.reg_close_at,
    max_capacity: e.max_capacity,
    is_paid: e.is_paid,
    fee_inr: e.fee_inr,
    team_registration_enabled: e.team_registration_enabled ?? false,
    team_fee_inr: e.team_fee_inr ?? 0,
    free_for_manit: e.free_for_manit ?? true,
    registration_mode: e.registration_mode,
    max_team_size: e.team_registration_enabled ? Math.max(2, e.max_team_size || 3) : e.max_team_size,
    registration_tiers: existingTiers.map((t) => ({
      key: t.key,
      label: t.label,
      team_size: t.team_size,
      fee_inr: t.fee_inr,
      qr_url: t.qr_url,
    })),
    upi_id: e.upi_id,
    coordinatorsText: e.coordinators.join(', '),
    custom_fields: e.custom_fields,
    status: e.status,
    is_active: e.is_active,
    is_published: e.is_published,
    registrations_enabled: e.registrations_enabled,
    allow_cancellation: e.allow_cancellation,
    allow_payment_resubmit: e.allow_payment_resubmit,
    feedback_enabled: Boolean(e.feedback_enabled),
  }
}

export default function EventsManagePage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()

  const [events, setEvents] = useState<EventRecord[]>([])
  const [fetching, setFetching] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [tierQrFiles, setTierQrFiles] = useState<Record<string, File>>({})
  const [customTeamSize, setCustomTeamSize] = useState(4)

  const [cfLabel, setCfLabel] = useState('')
  const [cfType, setCfType] = useState<FieldType>('text')
  const [cfOptions, setCfOptions] = useState('')
  const [cfRequired, setCfRequired] = useState(false)

  const loadEvents = useCallback(async () => {
    try {
      const list = await eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin')
      setEvents(list)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load events', 'err')
    } finally {
      setFetching(false)
    }
  }, [notify])

  useEffect(() => {
    if (realm === 'admin') loadEvents()
  }, [realm, loadEvents])

  if (realm !== 'admin') {
    return <div className="vc-ea-banner is-err">Admin access required to create or modify events.</div>
  }

  const currentEditing = editingId ? events.find((e) => e.id === editingId) ?? null : null

  const startCreate = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setBannerFile(null)
    setTierQrFiles({})
    setShowForm(true)
  }

  const startEdit = (ev: EventRecord) => {
    setEditingId(ev.id)
    setForm(toForm(ev))
    setBannerFile(null)
    setTierQrFiles({})
    setShowForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const addTier = (size: number) => {
    const cleanSize = Math.max(1, Math.min(20, Math.floor(size)))
    const key = tierKey(cleanSize)
    if (form.registration_tiers.some((t) => t.team_size === cleanSize)) {
      notify(`${defaultTierLabel(cleanSize)} already exists.`, 'warn')
      return
    }
    setForm((prev) => ({
      ...prev,
      registration_tiers: [
        ...prev.registration_tiers,
        { key, label: defaultTierLabel(cleanSize), team_size: cleanSize, fee_inr: prev.is_paid ? 0 : 0, qr_url: null },
      ].sort((a, b) => a.team_size - b.team_size),
    }))
  }

  const removeTier = (key: string) => {
    if (form.registration_tiers.length <= 1) {
      notify('At least one registration tier is required.', 'warn')
      return
    }
    setForm((prev) => ({
      ...prev,
      registration_tiers: prev.registration_tiers.filter((t) => t.key !== key),
    }))
    setTierQrFiles((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const updateTier = (key: string, patch: Partial<TierDraft>) => {
    setForm((prev) => ({
      ...prev,
      registration_tiers: prev.registration_tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }))
  }

  const addCustomField = () => {
    const label = cfLabel.trim()
    if (!label) return
    const key = normalizeFieldKey(label) || `field_${Date.now()}`
    if (isDuplicateBuiltInField({ key, label }, { isManit: form.free_for_manit })) {
      notify(`"${label}" is already collected automatically (Name, Email, Phone${form.free_for_manit ? ', MANIT Scholar No.' : ''}). Add only extra fields.`, 'warn')
      return
    }
    if (form.custom_fields.some((f) => f.key === key)) {
      notify(`Field "${key}" already exists.`, 'warn')
      return
    }
    const next: CustomField = {
      key,
      label,
      type: cfType,
      required: cfRequired,
      options: cfType === 'select' ? cfOptions.split(',').map((s) => s.trim()).filter(Boolean) : [],
    }
    setForm((prev) => ({ ...prev, custom_fields: [...prev.custom_fields, next] }))
    setCfLabel('')
    setCfOptions('')
    setCfRequired(false)
  }

  const handleSave = async (e: FormEvent) => {
    e.preventDefault()
    if (form.event_start_date && form.event_end_date && form.event_end_date < form.event_start_date) {
      notify('End date cannot be earlier than start date.', 'warn')
      return
    }
    const formattedDate = form.event_start_date
      ? formatEventDateRange(form.event_start_date, form.event_end_date)
      : form.event_date.trim()
    const normalizedTiers = form.registration_tiers
      .map((t) => ({
        key: tierKey(t.team_size),
        label: t.label.trim() || defaultTierLabel(t.team_size),
        team_size: Math.max(1, Math.min(20, Number(t.team_size) || 1)),
        fee_inr: form.is_paid ? Math.max(0, Number(t.fee_inr) || 0) : 0,
        qr_url: t.qr_url,
      }))
      .sort((a, b) => a.team_size - b.team_size)

    if (normalizedTiers.length === 0) {
      notify('Add at least one registration tier.', 'warn')
      return
    }

    if (form.is_paid && form.is_published) {
      const missingQrTier = normalizedTiers.find(
        (t) => t.fee_inr > 0 && !t.qr_url && !tierQrFiles[t.key],
      )
      if (missingQrTier) {
        notify(`Please upload a UPI QR code for "${missingQrTier.label}" (₹${missingQrTier.fee_inr}).`, 'warn')
        return
      }
    }

    const singleTier = normalizedTiers.find((t) => t.team_size === 1)
    const teamTiers = normalizedTiers.filter((t) => t.team_size >= 2)
    setSaving(true)
    try {
      const payload = {
        title: form.title,
        summary: form.summary,
        description: form.description,
        venue: form.venue,
        event_date: formattedDate,
        event_time: form.event_time,
        reg_open_at: form.reg_open_at,
        reg_close_at: form.reg_close_at,
        max_capacity: Number(form.max_capacity) || 0,
        is_paid: form.is_paid,
        fee_inr: form.is_paid ? (singleTier?.fee_inr ?? normalizedTiers[0].fee_inr) : 0,
        team_registration_enabled: teamTiers.length > 0,
        team_fee_inr: form.is_paid && teamTiers.length > 0 ? teamTiers[0].fee_inr : 0,
        free_for_manit: form.free_for_manit,
        registration_mode: teamTiers.length > 0 ? 'team' : 'individual',
        max_team_size: teamTiers.length > 0 ? Math.max(...teamTiers.map((t) => t.team_size)) : 1,
        registration_tiers: normalizedTiers.map(({ key, label, team_size, fee_inr }) => ({
          key,
          label,
          team_size,
          fee_inr,
        })),
        upi_id: form.upi_id,
        coordinators: form.coordinatorsText.split(',').map((s) => s.trim()).filter(Boolean),
        custom_fields: form.custom_fields,
        status: form.status,
        is_active: form.is_active,
        is_published: form.is_published,
        registrations_enabled: form.registrations_enabled,
        allow_cancellation: form.allow_cancellation,
        allow_payment_resubmit: form.allow_payment_resubmit,
        feedback_enabled: form.feedback_enabled,
      }

      let saved: EventRecord
      if (editingId) {
        saved = await eventsRequest<EventRecord>(`/api/v1/admin/events/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) }, 'admin')
      } else {
        saved = await eventsRequest<EventRecord>('/api/v1/admin/events', { method: 'POST', body: JSON.stringify(payload) }, 'admin')
      }

      if (bannerFile) saved = await eventsUploadFile<EventRecord>(`/api/v1/admin/events/${saved.id}/banner`, bannerFile, 'admin')
      for (const t of normalizedTiers) {
        const f = tierQrFiles[t.key]
        if (f) {
          saved = await eventsUploadFile<EventRecord>(`/api/v1/admin/events/${saved.id}/tiers/${t.key}/upi-qr`, f, 'admin')
        }
      }

      notify(editingId ? 'Event updated.' : 'Event created.', 'ok')
      setShowForm(false)
      setEditingId(null)
      setBannerFile(null)
      setTierQrFiles({})
      await loadEvents()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save event', 'err')
    } finally {
      setSaving(false)
    }
  }

  const doAction = async (url: string, method: 'POST' | 'DELETE', msg: string) => {
    try {
      await eventsRequest(url, { method }, 'admin')
      notify(msg, 'ok')
      await loadEvents()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Events Management</h1>
          <p className="vc-ea-sub">Create, publish, and configure events, fees, and registration links.</p>
        </div>
        <button type="button" className="vc-ea-btn vc-ea-btn-primary" onClick={showForm ? () => setShowForm(false) : startCreate}>
          {showForm ? 'Close Form' : <><IconPlus size={14} /> Create Event</>}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} style={{ display: 'grid', gap: 16 }}>
          <div className="vc-ea-card">
            <h2 className="vc-ea-card-title">{editingId ? 'Edit Event' : 'Create New Event'}</h2>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field vc-ea-span-2">
                <label>Event Title *</label>
                <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. WebVision 2027" />
              </div>
              <div className="vc-ea-field vc-ea-span-2">
                <label>Short Summary (shown on homepage card)</label>
                <input maxLength={400} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
              </div>
              <div className="vc-ea-field vc-ea-span-2">
                <label>Full Description</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="vc-ea-field">
                <label>Venue</label>
                <input value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
              </div>
              <div className="vc-ea-field">
                <label>Event Date (From)</label>
                <input
                  type="date"
                  value={form.event_start_date}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.()
                    } catch {
                      // ignore browsers blocking programmatic picker
                    }
                  }}
                  onChange={(e) => {
                    const nextStart = e.target.value
                    setForm((prev) => ({
                      ...prev,
                      event_start_date: nextStart,
                      event_end_date: prev.event_end_date && prev.event_end_date < nextStart ? nextStart : prev.event_end_date,
                    }))
                  }}
                />
              </div>
              <div className="vc-ea-field">
                <label>Event Date (To — optional for 1-day)</label>
                <input
                  type="date"
                  min={form.event_start_date || undefined}
                  value={form.event_end_date}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.()
                    } catch {
                      // ignore browsers blocking programmatic picker
                    }
                  }}
                  onChange={(e) => setForm({ ...form, event_end_date: e.target.value })}
                />
                {form.event_start_date && (
                  <span className="vc-ea-small vc-ea-muted">
                    Shown as: <strong>{formatEventDateRange(form.event_start_date, form.event_end_date)}</strong>
                    {getDayCount(form.event_start_date, form.event_end_date) > 1
                      ? ` (${getDayCount(form.event_start_date, form.event_end_date)} days)`
                      : ' (1 day)'}
                  </span>
                )}
              </div>
              <div className="vc-ea-field">
                <label>Event Time</label>
                <input placeholder="e.g. 10:00 AM – 04:00 PM" value={form.event_time} onChange={(e) => setForm({ ...form, event_time: e.target.value })} />
              </div>
              <div className="vc-ea-field">
                <label>Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as EventStatus })}>
                  <option value="upcoming">Upcoming</option>
                  <option value="open">Open</option>
                  <option value="closing_soon">Closing Soon</option>
                  <option value="closed">Closed</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="vc-ea-field">
                <label>Registration Open Date</label>
                <input
                  type="date"
                  value={form.reg_open_at}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.()
                    } catch {
                      // ignore browsers blocking programmatic picker
                    }
                  }}
                  onChange={(e) => setForm({ ...form, reg_open_at: e.target.value })}
                />
              </div>
              <div className="vc-ea-field">
                <label>Registration Close Date</label>
                <input
                  type="date"
                  min={form.reg_open_at || undefined}
                  value={form.reg_close_at}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.()
                    } catch {
                      // ignore browsers blocking programmatic picker
                    }
                  }}
                  onChange={(e) => setForm({ ...form, reg_close_at: e.target.value })}
                />
              </div>
              <div className="vc-ea-field">
                <label>Max Capacity</label>
                <input type="number" min={0} value={form.max_capacity} onChange={(e) => setForm({ ...form, max_capacity: Number(e.target.value) })} />
              </div>
              <div className="vc-ea-field">
                <label>Fee Type</label>
                <select value={form.is_paid ? 'paid' : 'free'} onChange={(e) => setForm({ ...form, is_paid: e.target.value === 'paid' })}>
                  <option value="free">Free</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              {form.is_paid && (
                <div className="vc-ea-field">
                  <label>Club UPI ID</label>
                  <input placeholder="club@upi" value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} />
                </div>
              )}
              <div className="vc-ea-field vc-ea-span-2">
                <label>Coordinators (comma-separated)</label>
                <input value={form.coordinatorsText} onChange={(e) => setForm({ ...form, coordinatorsText: e.target.value })} placeholder="Aarav Sharma, Ishita Patel" />
              </div>
              <div className="vc-ea-field vc-ea-span-2">
                <label>Banner Image (PNG/JPG/WEBP ≤ 5 MB)</label>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setBannerFile(e.target.files?.[0] ?? null)} />
                {(bannerFile || currentEditing?.banner_url) && (
                  <span className="vc-ea-small vc-ea-muted">
                    {bannerFile ? `Selected: ${bannerFile.name}` : <a href={eventsApiUrl(currentEditing?.banner_url)} target="_blank" rel="noreferrer" style={{ color: 'var(--ea-accent)' }}>View current banner</a>}
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gap: 10, padding: 14, borderRadius: 10, border: '1px solid var(--ea-line)', background: 'rgba(255,255,255,0.02)' }}>
              <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong style={{ fontSize: '0.9rem' }}>Outside Registration Tiers &amp; Per-Price UPI QRs</strong>
                  <div className="vc-ea-small vc-ea-muted">Configure any team sizes (e.g. Individual, Team of 3, Team of 5). Paid tiers require their own exact-amount UPI QR image.</div>
                </div>
              </div>

              <div className="vc-ea-row" style={{ gap: 6 }}>
                {[1, 2, 3, 4, 5].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className="vc-ea-btn vc-ea-btn-sm"
                    disabled={form.registration_tiers.some((t) => t.team_size === sz)}
                    onClick={() => addTier(sz)}
                  >
                    + {defaultTierLabel(sz)}
                  </button>
                ))}
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={customTeamSize}
                  onChange={(e) => setCustomTeamSize(Number(e.target.value))}
                  style={{ width: 68, height: 32, borderRadius: 8, border: '1px solid var(--ea-line)', background: 'var(--ea-surface-2)', color: 'var(--ea-pure)', padding: '0 8px' }}
                />
                <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => addTier(customTeamSize)}>
                  + Custom Size
                </button>
              </div>

              <div style={{ display: 'grid', gap: 10 }}>
                {form.registration_tiers.map((tier) => {
                  const stagedQr = tierQrFiles[tier.key]
                  const hasQr = Boolean(stagedQr || tier.qr_url)
                  return (
                    <div
                      key={tier.key}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: form.is_paid ? '1.1fr 90px 120px 1.3fr auto' : '1.4fr 110px auto',
                        gap: 10,
                        alignItems: 'end',
                        padding: 12,
                        borderRadius: 8,
                        border: `1px solid ${form.is_paid && tier.fee_inr > 0 && !hasQr ? 'rgba(248, 113, 113, 0.5)' : 'var(--ea-line)'}`,
                      }}
                    >
                      <div className="vc-ea-field">
                        <label>Tier Label</label>
                        <input value={tier.label} onChange={(e) => updateTier(tier.key, { label: e.target.value })} placeholder={defaultTierLabel(tier.team_size)} />
                      </div>
                      <div className="vc-ea-field">
                        <label>Members</label>
                        <input type="number" readOnly value={tier.team_size} />
                      </div>
                      {form.is_paid && (
                        <>
                          <div className="vc-ea-field">
                            <label>Fee (₹)</label>
                            <input
                              type="number"
                              min={0}
                              value={tier.fee_inr}
                              onChange={(e) => updateTier(tier.key, { fee_inr: Number(e.target.value) })}
                            />
                          </div>
                          <div className="vc-ea-field">
                            <label>
                              UPI QR for ₹{tier.fee_inr}{' '}
                              {tier.fee_inr > 0 && (
                                <span className={`vc-ea-pill ${hasQr ? 'is-green' : 'is-red'}`} style={{ marginLeft: 4 }}>
                                  {hasQr ? 'QR Ready' : 'Required'}
                                </span>
                              )}
                            </label>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              onChange={(e) => {
                                const f = e.target.files?.[0]
                                if (!f) return
                                setTierQrFiles((prev) => ({ ...prev, [tier.key]: f }))
                              }}
                            />
                            {(stagedQr || tier.qr_url) && (
                              <span className="vc-ea-small vc-ea-muted">
                                {stagedQr ? `New: ${stagedQr.name}` : <a href={eventsApiUrl(tier.qr_url)} target="_blank" rel="noreferrer" style={{ color: 'var(--ea-accent)' }}>View uploaded QR</a>}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                      <button
                        type="button"
                        className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger"
                        disabled={form.registration_tiers.length <= 1}
                        onClick={() => removeTier(tier.key)}
                      >
                        <IconTrash size={13} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="vc-ea-row" style={{ gap: 18 }}>
              <label className="vc-ea-check"><input type="checkbox" checked={form.free_for_manit} onChange={(e) => setForm({ ...form, free_for_manit: e.target.checked })} /> Free for MANIT students (<code>@stu.manit.ac.in</code> verification)</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active Event</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} /> Published on site</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.registrations_enabled} onChange={(e) => setForm({ ...form, registrations_enabled: e.target.checked })} /> Registrations Enabled</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.allow_cancellation} onChange={(e) => setForm({ ...form, allow_cancellation: e.target.checked })} /> Allow Cancellation</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.allow_payment_resubmit} onChange={(e) => setForm({ ...form, allow_payment_resubmit: e.target.checked })} /> Allow Screenshot Resubmit</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.feedback_enabled} onChange={(e) => setForm({ ...form, feedback_enabled: e.target.checked })} /> Open Feedback Form Now (auto-opens after event ends)</label>
            </div>
          </div>

          <div className="vc-ea-card">
            <h2 className="vc-ea-card-title">Custom Registration Fields ({form.custom_fields.length})</h2>
            <p className="vc-ea-small vc-ea-muted" style={{ margin: 0 }}>
              <strong>Name</strong>, <strong>Email</strong>, <strong>Phone</strong>{form.free_for_manit ? ' (and MANIT Scholar No.)' : ''} are already asked automatically — only add extra questions here (e.g., Branch, Year, T-Shirt Size).
            </p>
            {form.custom_fields.length > 0 && (
              <div className="vc-ea-table-wrap">
                <table>
                  <thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Required</th><th /></tr></thead>
                  <tbody>
                    {form.custom_fields.map((f, i) => (
                      <tr key={f.key}>
                        <td><code>{f.key}</code></td>
                        <td><strong>{f.label}</strong>{f.options.length > 0 && <div className="vc-ea-small vc-ea-muted">{f.options.join(', ')}</div>}</td>
                        <td><span className="vc-ea-pill">{f.type}</span></td>
                        <td>{f.required ? 'Yes' : 'No'}</td>
                        <td>
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => setForm((p) => ({ ...p, custom_fields: p.custom_fields.filter((_, idx) => idx !== i) }))}>
                            <IconTrash size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="vc-ea-row">
              <input className="vc-ea-input" style={{ maxWidth: 220 }} placeholder="Label (e.g. Scholar ID)" value={cfLabel} onChange={(e) => setCfLabel(e.target.value)} />
              <select className="vc-ea-select" style={{ maxWidth: 140 }} value={cfType} onChange={(e) => setCfType(e.target.value as FieldType)}>
                <option value="text">Text</option>
                <option value="email">Email</option>
                <option value="number">Number</option>
                <option value="url">URL</option>
                <option value="select">Select</option>
                <option value="checkbox">Checkbox</option>
                <option value="textarea">Textarea</option>
              </select>
              {cfType === 'select' && (
                <input className="vc-ea-input" style={{ maxWidth: 220 }} placeholder="Options (comma-separated)" value={cfOptions} onChange={(e) => setCfOptions(e.target.value)} />
              )}
              <label className="vc-ea-check"><input type="checkbox" checked={cfRequired} onChange={(e) => setCfRequired(e.target.checked)} /> Required</label>
              <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={addCustomField}>+ Add Field</button>
            </div>
          </div>

          <div className="vc-ea-row">
            <button type="submit" disabled={saving} className="vc-ea-btn vc-ea-btn-primary">
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Event'}
            </button>
            <button type="button" className="vc-ea-btn" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">All Events ({events.length})</h2>
        {fetching ? (
          <div className="vc-ea-muted">Loading events...</div>
        ) : events.length === 0 ? (
          <div className="vc-ea-empty">No events created yet. Click <strong>Create Event</strong> above.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Event</th><th>Date &amp; Venue</th><th>Fee</th><th>Flags</th><th>Actions</th></tr></thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <strong>{ev.title}</strong>
                      <div className="vc-ea-small vc-ea-muted">{ev.summary}</div>
                      <div className="vc-ea-small vc-ea-muted">
                        {ev.team_registration_enabled ? `Outside: Single or Team of ${Math.max(2, ev.max_team_size || 3)}` : 'Individual (1)'}
                      </div>
                    </td>
                    <td className="vc-ea-small">
                      {ev.event_date || '—'}
                      <div className="vc-ea-muted">{ev.venue || '—'}</div>
                    </td>
                    <td className="vc-ea-nowrap">
                      {ev.is_paid ? `Single ₹${ev.fee_inr}` : 'Free'}
                      {ev.is_paid && ev.team_registration_enabled && (
                        <div className="vc-ea-small vc-ea-muted">
                          Team({Math.max(2, ev.max_team_size || 3)}): ₹{ev.team_fee_inr > 0 ? ev.team_fee_inr : ev.fee_inr}
                        </div>
                      )}
                      {ev.free_for_manit && (
                        <div className="vc-ea-small" style={{ color: 'var(--ea-accent)' }}>
                          MANIT Free
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="vc-ea-row">
                        <StatusPill status={ev.status} />
                        {ev.is_active && <span className="vc-ea-pill is-blue">Active</span>}
                        {ev.feedback_enabled && <span className="vc-ea-pill is-green">Feedback Open</span>}
                        {!ev.is_published && <span className="vc-ea-pill">Hidden</span>}
                      </div>
                    </td>
                    <td className="vc-ea-nowrap">
                      <div className="vc-ea-row">
                        <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => startEdit(ev)}>Edit</button>
                        <button
                          type="button"
                          className="vc-ea-btn vc-ea-btn-sm"
                          onClick={async () => {
                            const fullUrl = `${window.location.origin}/events/${ev.id}/register`
                            try {
                              await navigator.clipboard.writeText(fullUrl)
                              notify(`Copied registration link: ${fullUrl}`, 'ok')
                            } catch {
                              notify(fullUrl, 'ok')
                            }
                          }}
                        >
                          Copy Reg Link
                        </button>
                        {ev.free_for_manit && (
                          <button
                            type="button"
                            className="vc-ea-btn vc-ea-btn-sm"
                            onClick={async () => {
                              const path = ev.manit_register_path || `/events/${ev.id}/register/manit`
                              const fullUrl = `${window.location.origin}${path}`
                              try {
                                await navigator.clipboard.writeText(fullUrl)
                                notify(`Copied MANIT link: ${fullUrl}`, 'ok')
                              } catch {
                                notify(fullUrl, 'ok')
                              }
                            }}
                          >
                            Copy MANIT Link
                          </button>
                        )}
                        {!ev.is_active && !ev.is_archived && (
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-primary" onClick={() => doAction(`/api/v1/admin/events/${ev.id}/activate`, 'POST', 'Event activated.')}>Activate</button>
                        )}
                        {!ev.is_archived && (
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => doAction(`/api/v1/admin/events/${ev.id}/archive`, 'POST', 'Event marked completed.')}>Mark Completed</button>
                        )}
                        {!ev.is_completed && (
                          <button
                            type="button"
                            className="vc-ea-btn vc-ea-btn-sm"
                            onClick={async () => {
                              try {
                                await eventsRequest(
                                  `/api/v1/admin/events/${ev.id}`,
                                  { method: 'PATCH', body: JSON.stringify({ feedback_enabled: !ev.feedback_enabled }) },
                                  'admin',
                                )
                                notify(!ev.feedback_enabled ? 'Feedback opened for participants.' : 'Feedback locked to post-event.', 'ok')
                                await loadEvents()
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Failed to toggle feedback', 'err')
                              }
                            }}
                          >
                            {ev.feedback_enabled ? 'Close Feedback' : 'Open Feedback'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger"
                          onClick={() => {
                            if (confirm(`Delete "${ev.title}"?`)) doAction(`/api/v1/admin/events/${ev.id}`, 'DELETE', 'Event deleted.')
                          }}
                        >
                          <IconTrash size={13} />
                        </button>
                      </div>
                    </td>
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
