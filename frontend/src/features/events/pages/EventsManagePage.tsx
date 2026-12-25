import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { IconPlus, IconTrash } from '../components/Icons'
import StatusPill from '../components/StatusPill'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadFile } from '../lib/eventsApi'
import type { CustomField, EventRecord, EventStatus, FieldType, RegMode } from '../lib/eventsTypes'

interface FormState {
  title: string
  summary: string
  description: string
  venue: string
  event_date: string
  event_time: string
  reg_open_at: string
  reg_close_at: string
  max_capacity: number
  is_paid: boolean
  fee_inr: number
  registration_mode: RegMode
  max_team_size: number
  upi_id: string
  coordinatorsText: string
  custom_fields: CustomField[]
  status: EventStatus
  is_active: boolean
  is_published: boolean
  registrations_enabled: boolean
  allow_cancellation: boolean
  allow_payment_resubmit: boolean
}

const EMPTY_FORM: FormState = {
  title: '',
  summary: '',
  description: '',
  venue: 'Auditorium, MANIT Bhopal',
  event_date: '',
  event_time: '',
  reg_open_at: '',
  reg_close_at: '',
  max_capacity: 100,
  is_paid: false,
  fee_inr: 0,
  registration_mode: 'individual',
  max_team_size: 1,
  upi_id: '',
  coordinatorsText: '',
  custom_fields: [],
  status: 'upcoming',
  is_active: true,
  is_published: true,
  registrations_enabled: true,
  allow_cancellation: true,
  allow_payment_resubmit: true,
}

function toForm(e: EventRecord): FormState {
  return {
    title: e.title,
    summary: e.summary,
    description: e.description,
    venue: e.venue,
    event_date: e.event_date,
    event_time: e.event_time,
    reg_open_at: e.reg_open_at,
    reg_close_at: e.reg_close_at,
    max_capacity: e.max_capacity,
    is_paid: e.is_paid,
    fee_inr: e.fee_inr,
    registration_mode: e.registration_mode,
    max_team_size: e.max_team_size,
    upi_id: e.upi_id,
    coordinatorsText: e.coordinators.join(', '),
    custom_fields: e.custom_fields,
    status: e.status,
    is_active: e.is_active,
    is_published: e.is_published,
    registrations_enabled: e.registrations_enabled,
    allow_cancellation: e.allow_cancellation,
    allow_payment_resubmit: e.allow_payment_resubmit,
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
  const [qrFile, setQrFile] = useState<File | null>(null)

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
    setQrFile(null)
    setShowForm(true)
  }

  const startEdit = (ev: EventRecord) => {
    setEditingId(ev.id)
    setForm(toForm(ev))
    setBannerFile(null)
    setQrFile(null)
    setShowForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const addCustomField = () => {
    const label = cfLabel.trim()
    if (!label) return
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `field_${Date.now()}`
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
    setSaving(true)
    try {
      const payload = {
        title: form.title,
        summary: form.summary,
        description: form.description,
        venue: form.venue,
        event_date: form.event_date,
        event_time: form.event_time,
        reg_open_at: form.reg_open_at,
        reg_close_at: form.reg_close_at,
        max_capacity: Number(form.max_capacity) || 0,
        is_paid: form.is_paid,
        fee_inr: form.is_paid ? Number(form.fee_inr) || 0 : 0,
        registration_mode: form.registration_mode,
        max_team_size: form.registration_mode === 'team' ? Math.max(2, Number(form.max_team_size) || 2) : 1,
        upi_id: form.upi_id,
        coordinators: form.coordinatorsText.split(',').map((s) => s.trim()).filter(Boolean),
        custom_fields: form.custom_fields,
        status: form.status,
        is_active: form.is_active,
        is_published: form.is_published,
        registrations_enabled: form.registrations_enabled,
        allow_cancellation: form.allow_cancellation,
        allow_payment_resubmit: form.allow_payment_resubmit,
      }

      let saved: EventRecord
      if (editingId) {
        saved = await eventsRequest<EventRecord>(`/api/v1/admin/events/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) }, 'admin')
      } else {
        saved = await eventsRequest<EventRecord>('/api/v1/admin/events', { method: 'POST', body: JSON.stringify(payload) }, 'admin')
      }

      if (bannerFile) saved = await eventsUploadFile<EventRecord>(`/api/v1/admin/events/${saved.id}/banner`, bannerFile, 'admin')
      if (qrFile) saved = await eventsUploadFile<EventRecord>(`/api/v1/admin/events/${saved.id}/upi-qr`, qrFile, 'admin')

      notify(editingId ? 'Event updated.' : 'Event created.', 'ok')
      setShowForm(false)
      setEditingId(null)
      setBannerFile(null)
      setQrFile(null)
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
          <p className="vc-ea-sub">Published events appear dynamically on the public #events section alongside CodeCrux 1.0 &amp; 2.0.</p>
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
                <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. WebWizards 2027" />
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
                <label>Event Date</label>
                <input type="date" value={form.event_date} onChange={(e) => setForm({ ...form, event_date: e.target.value })} />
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
                <input type="date" value={form.reg_open_at} onChange={(e) => setForm({ ...form, reg_open_at: e.target.value })} />
              </div>
              <div className="vc-ea-field">
                <label>Registration Close Date</label>
                <input type="date" value={form.reg_close_at} onChange={(e) => setForm({ ...form, reg_close_at: e.target.value })} />
              </div>
              <div className="vc-ea-field">
                <label>Max Capacity</label>
                <input type="number" min={0} value={form.max_capacity} onChange={(e) => setForm({ ...form, max_capacity: Number(e.target.value) })} />
              </div>
              <div className="vc-ea-field">
                <label>Registration Mode</label>
                <select value={form.registration_mode} onChange={(e) => setForm({ ...form, registration_mode: e.target.value as RegMode })}>
                  <option value="individual">Individual</option>
                  <option value="team">Team</option>
                </select>
              </div>
              {form.registration_mode === 'team' && (
                <div className="vc-ea-field">
                  <label>Max Team Size</label>
                  <input type="number" min={2} max={20} value={form.max_team_size} onChange={(e) => setForm({ ...form, max_team_size: Number(e.target.value) })} />
                </div>
              )}
              <div className="vc-ea-field">
                <label>Fee Type</label>
                <select value={form.is_paid ? 'paid' : 'free'} onChange={(e) => setForm({ ...form, is_paid: e.target.value === 'paid', fee_inr: e.target.value === 'paid' ? form.fee_inr : 0 })}>
                  <option value="free">Free</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              {form.is_paid && (
                <>
                  <div className="vc-ea-field">
                    <label>Fee Amount (₹)</label>
                    <input type="number" min={0} value={form.fee_inr} onChange={(e) => setForm({ ...form, fee_inr: Number(e.target.value) })} />
                  </div>
                  <div className="vc-ea-field">
                    <label>Club UPI ID</label>
                    <input placeholder="club@upi" value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} />
                  </div>
                </>
              )}
              <div className="vc-ea-field vc-ea-span-2">
                <label>Coordinators (comma-separated)</label>
                <input value={form.coordinatorsText} onChange={(e) => setForm({ ...form, coordinatorsText: e.target.value })} placeholder="Aarav Sharma, Ishita Patel" />
              </div>
              <div className="vc-ea-field">
                <label>Banner Image (PNG/JPG/WEBP ≤ 5 MB)</label>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setBannerFile(e.target.files?.[0] ?? null)} />
                {(bannerFile || currentEditing?.banner_url) && (
                  <span className="vc-ea-small vc-ea-muted">
                    {bannerFile ? `Selected: ${bannerFile.name}` : <a href={eventsApiUrl(currentEditing?.banner_url)} target="_blank" rel="noreferrer" style={{ color: 'var(--ea-accent)' }}>View current banner</a>}
                  </span>
                )}
              </div>
              {form.is_paid && (
                <div className="vc-ea-field">
                  <label>UPI QR Image</label>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setQrFile(e.target.files?.[0] ?? null)} />
                  {(qrFile || currentEditing?.upi_qr_url) && (
                    <span className="vc-ea-small vc-ea-muted">
                      {qrFile ? `Selected: ${qrFile.name}` : <a href={eventsApiUrl(currentEditing?.upi_qr_url)} target="_blank" rel="noreferrer" style={{ color: 'var(--ea-accent)' }}>View current QR</a>}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="vc-ea-row" style={{ gap: 18 }}>
              <label className="vc-ea-check"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active Event</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} /> Published on site</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.registrations_enabled} onChange={(e) => setForm({ ...form, registrations_enabled: e.target.checked })} /> Registrations Enabled</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.allow_cancellation} onChange={(e) => setForm({ ...form, allow_cancellation: e.target.checked })} /> Allow Cancellation</label>
              <label className="vc-ea-check"><input type="checkbox" checked={form.allow_payment_resubmit} onChange={(e) => setForm({ ...form, allow_payment_resubmit: e.target.checked })} /> Allow Screenshot Resubmit</label>
            </div>
          </div>

          <div className="vc-ea-card">
            <h2 className="vc-ea-card-title">Custom Registration Fields ({form.custom_fields.length})</h2>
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
                    </td>
                    <td className="vc-ea-small">
                      {ev.event_date || '—'}
                      <div className="vc-ea-muted">{ev.venue || '—'}</div>
                    </td>
                    <td className="vc-ea-nowrap">{ev.is_paid ? `₹${ev.fee_inr}` : 'Free'}</td>
                    <td>
                      <div className="vc-ea-row">
                        <StatusPill status={ev.status} />
                        {ev.is_active && <span className="vc-ea-pill is-blue">Active</span>}
                        {!ev.is_published && <span className="vc-ea-pill">Hidden</span>}
                      </div>
                    </td>
                    <td className="vc-ea-nowrap">
                      <div className="vc-ea-row">
                        <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => startEdit(ev)}>Edit</button>
                        {!ev.is_active && !ev.is_archived && (
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-primary" onClick={() => doAction(`/api/v1/admin/events/${ev.id}/activate`, 'POST', 'Event activated.')}>Activate</button>
                        )}
                        {!ev.is_archived && (
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => doAction(`/api/v1/admin/events/${ev.id}/archive`, 'POST', 'Event archived.')}>Archive</button>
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
