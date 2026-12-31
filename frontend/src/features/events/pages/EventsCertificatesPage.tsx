import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { IconDownload, IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import type {
  AdminCertificateOverview,
  CertAlign,
  CertFontStyle,
  CertificateRecord,
  EventRecord,
  NameLayout,
} from '../lib/eventsTypes'

const DEFAULT_LAYOUT: NameLayout = {
  x_pct: 50,
  y_pct: 52,
  font_size_pct: 4.5,
  font_color: '#0f172a',
  font_style: 'serif',
  align: 'center',
  max_width_pct: 78,
}

export default function EventsCertificatesPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()

  const [events, setEvents] = useState<EventRecord[]>([])
  const [eventId, setEventId] = useState('')
  const [overview, setOverview] = useState<AdminCertificateOverview | null>(null)
  const [layout, setLayout] = useState<NameLayout>(DEFAULT_LAYOUT)
  const [previewName, setPreviewName] = useState('Sample Participant Name')
  const [uploading, setUploading] = useState(false)
  const [savingLayout, setSavingLayout] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [regenerate, setRegenerate] = useState(false)
  const [notifyEmail, setNotifyEmail] = useState(false)
  const [requireAllDays, setRequireAllDays] = useState(false)

  const loadOverview = useCallback(async (eid: string, allDays = false) => {
    if (!eid) return
    try {
      const qs = `event_id=${encodeURIComponent(eid)}&require_all_days=${allDays ? 'true' : 'false'}`
      const res = await eventsRequest<AdminCertificateOverview>(`/api/v1/admin/certificates?${qs}`, {}, 'admin')
      setOverview(res)
      setLayout(res.template?.layout ?? DEFAULT_LAYOUT)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load certificates', 'err')
    }
  }, [notify])

  useEffect(() => {
    if (realm !== 'admin') return
    eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin')
      .then((list) => {
        setEvents(list)
        if (list.length > 0) {
          const picked = (list.find((e) => e.is_active) ?? list[0]).id
          setEventId(picked)
          loadOverview(picked, false)
        }
      })
      .catch(() => {})
  }, [realm, loadOverview])

  if (realm !== 'admin') {
    return <div className="vc-ea-banner is-err">Admin access required to generate certificates.</div>
  }

  const handleUploadTemplate = async (file: File | undefined) => {
    if (!file || !eventId) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append('event_id', eventId)
      form.append('file', file)
      await eventsUploadForm('/api/v1/admin/certificates/template', form, 'admin')
      notify(`Template "${file.name}" uploaded. Click on the preview to position the name.`, 'ok')
      await loadOverview(eventId, requireAllDays)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed', 'err')
    } finally {
      setUploading(false)
    }
  }

  const handleCanvasClick = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10
    const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10
    setLayout((prev) => ({
      ...prev,
      x_pct: Math.max(0, Math.min(100, xPct)),
      y_pct: Math.max(0, Math.min(100, yPct)),
    }))
  }

  const handleSaveLayout = async () => {
    if (!eventId) return
    setSavingLayout(true)
    try {
      await eventsRequest(`/api/v1/admin/certificates/template/${eventId}/layout`, { method: 'PUT', body: JSON.stringify(layout) }, 'admin')
      notify('Name layout saved.', 'ok')
      await loadOverview(eventId, requireAllDays)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'err')
    } finally {
      setSavingLayout(false)
    }
  }

  const handleGenerate = async () => {
    if (!eventId) return
    setGenerating(true)
    try {
      if (overview?.template) {
        await eventsRequest(`/api/v1/admin/certificates/template/${eventId}/layout`, { method: 'PUT', body: JSON.stringify(layout) }, 'admin')
      }
      const res = await eventsRequest<{ message: string; generated_count: number }>(
        '/api/v1/admin/certificates/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            event_id: eventId,
            regenerate_existing: regenerate,
            notify_by_email: notifyEmail,
            require_all_days: requireAllDays,
          }),
        },
        'admin',
      )
      notify(res.message, res.generated_count > 0 ? 'ok' : 'warn')
      await loadOverview(eventId, requireAllDays)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Generation failed', 'err')
    } finally {
      setGenerating(false)
    }
  }

  const handleDelete = async (c: CertificateRecord) => {
    if (!confirm(`Delete certificate for ${c.participant_name}?`)) return
    try {
      await eventsRequest(`/api/v1/admin/certificates/${c.id}`, { method: 'DELETE' }, 'admin')
      notify('Certificate deleted.', 'warn')
      await loadOverview(eventId, requireAllDays)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  const fontFamily = layout.font_style === 'serif' ? 'Georgia, "Times New Roman", serif' : 'Arial, Helvetica, sans-serif'

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Certificate Generator</h1>
          <p className="vc-ea-sub">Upload a PNG/JPG/PDF template, position the participant name, and batch-generate PDFs.</p>
        </div>
        {events.length > 0 && (
          <select className="vc-ea-select" style={{ maxWidth: 280 }} value={eventId} onChange={(e) => { setEventId(e.target.value); setRequireAllDays(false); loadOverview(e.target.value, false) }}>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}{ev.is_active ? ' (Active)' : ''}</option>)}
          </select>
        )}
      </div>

      {events.length === 0 ? (
        <div className="vc-ea-empty">Create an event first before uploading a certificate template.</div>
      ) : (
        <>
          <div className="vc-ea-grid-3">
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">{requireAllDays ? 'Eligible (All Days)' : 'Eligible (Attended)'}</div>
              <div className="vc-ea-kpi-val" style={{ color: 'var(--ea-info)' }}>{overview?.eligible_count ?? 0}</div>
              {(overview?.total_event_days ?? 0) > 1 && (
                <div className="vc-ea-small vc-ea-muted" style={{ marginTop: 4 }}>
                  Any day: {overview?.eligible_any_day_count ?? overview?.eligible_count ?? 0} · All {overview?.total_event_days} days: {overview?.eligible_all_days_count ?? 0}
                </div>
              )}
            </div>
            <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Generated PDFs</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>{overview?.certificates.length ?? 0}</div></div>
            <div className="vc-ea-kpi">
              <div className="vc-ea-kpi-label">Template</div>
              <div className="vc-ea-small" style={{ color: 'var(--ea-pure)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {overview?.template ? overview.template.original_filename : 'Not uploaded'}
              </div>
              <label className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" style={{ marginTop: 6, width: 'fit-content' }}>
                {uploading ? 'Uploading...' : 'Upload PNG / JPG / PDF'}
                <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" hidden disabled={uploading} onChange={(e) => handleUploadTemplate(e.target.files?.[0])} />
              </label>
            </div>
          </div>

          {overview?.template && (
            <div className="vc-ea-card">
              <div className="vc-ea-card-head">
                <div>
                  <h2 className="vc-ea-card-title">Click Preview to Position Name</h2>
                  <p className="vc-ea-card-sub">Coordinates update live as you click or adjust sliders.</p>
                </div>
                <button type="button" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" disabled={savingLayout} onClick={handleSaveLayout}>
                  {savingLayout ? 'Saving...' : 'Save Layout'}
                </button>
              </div>

              <div
                onClick={handleCanvasClick}
                style={{ position: 'relative', width: '100%', cursor: 'crosshair', border: '1px solid var(--ea-line-strong)', borderRadius: 10, overflow: 'hidden', containerType: 'inline-size' }}
              >
                <img src={eventsApiUrl(overview.template.preview_url)} alt="Certificate template" style={{ width: '100%', display: 'block', userSelect: 'none' }} draggable={false} />
                <div
                  style={{
                    position: 'absolute',
                    left: `${layout.x_pct}%`,
                    top: `${layout.y_pct}%`,
                    transform: layout.align === 'center' ? 'translate(-50%, -50%)' : 'translate(0, -50%)',
                    fontSize: `${layout.font_size_pct}cqw`,
                    color: layout.font_color,
                    fontFamily,
                    fontWeight: layout.font_style === 'bold' || layout.font_style === 'serif' ? 700 : 400,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                    border: '1px dashed rgba(20,220,106,0.8)',
                    padding: '0 6px',
                  }}
                >
                  {previewName || 'Participant Name'}
                </div>
              </div>

              <div className="vc-ea-form-grid">
                <div className="vc-ea-field"><label>Preview Name</label><input value={previewName} onChange={(e) => setPreviewName(e.target.value)} /></div>
                <div className="vc-ea-field">
                  <label>Font Style</label>
                  <select value={layout.font_style} onChange={(e) => setLayout({ ...layout, font_style: e.target.value as CertFontStyle })}>
                    <option value="serif">Serif (Classic Bold)</option>
                    <option value="bold">Sans Bold</option>
                    <option value="sans">Sans Regular</option>
                  </select>
                </div>
                <div className="vc-ea-field"><label>X Position ({layout.x_pct}%)</label><input type="range" min={0} max={100} step={0.5} value={layout.x_pct} onChange={(e) => setLayout({ ...layout, x_pct: Number(e.target.value) })} /></div>
                <div className="vc-ea-field"><label>Y Position ({layout.y_pct}%)</label><input type="range" min={0} max={100} step={0.5} value={layout.y_pct} onChange={(e) => setLayout({ ...layout, y_pct: Number(e.target.value) })} /></div>
                <div className="vc-ea-field"><label>Font Size ({layout.font_size_pct}%)</label><input type="range" min={1.5} max={10} step={0.1} value={layout.font_size_pct} onChange={(e) => setLayout({ ...layout, font_size_pct: Number(e.target.value) })} /></div>
                <div className="vc-ea-field">
                  <label>Align &amp; Color</label>
                  <div className="vc-ea-row">
                    <select style={{ flex: 1 }} value={layout.align} onChange={(e) => setLayout({ ...layout, align: e.target.value as CertAlign })}>
                      <option value="center">Center</option>
                      <option value="left">Left</option>
                    </select>
                    <input type="color" value={layout.font_color} onChange={(e) => setLayout({ ...layout, font_color: e.target.value })} style={{ width: 48, height: 36, padding: 2 }} />
                  </div>
                </div>
              </div>

              <div className="vc-ea-divider" />
              <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                <div className="vc-ea-row" style={{ gap: 16, flexWrap: 'wrap' }}>
                  {(overview?.total_event_days ?? 0) > 1 && (
                    <label className="vc-ea-check">
                      <input
                        type="checkbox"
                        checked={requireAllDays}
                        onChange={(e) => {
                          const next = e.target.checked
                          setRequireAllDays(next)
                          void loadOverview(eventId, next)
                        }}
                      />
                      Require ALL {overview?.total_event_days} event days ({overview?.eligible_all_days_count ?? 0})
                    </label>
                  )}
                  <label className="vc-ea-check"><input type="checkbox" checked={regenerate} onChange={(e) => setRegenerate(e.target.checked)} /> Regenerate existing PDFs</label>
                  <label className="vc-ea-check"><input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} /> Email participants</label>
                </div>
                <button type="button" className="vc-ea-btn vc-ea-btn-primary" disabled={generating} onClick={handleGenerate}>
                  {generating ? 'Generating...' : `Generate for Attended (${overview.eligible_count})`}
                </button>
              </div>
            </div>
          )}

          <div className="vc-ea-card">
            <div className="vc-ea-card-head">
              <h2 className="vc-ea-card-title">Issued Certificates ({overview?.certificates.length ?? 0})</h2>
              {(overview?.certificates.length ?? 0) > 0 && (
                <a className="vc-ea-btn vc-ea-btn-sm" href={eventsApiUrl(`/api/v1/admin/certificates/export-zip?event_id=${encodeURIComponent(eventId)}`)}>
                  <IconDownload size={13} /> Download ZIP
                </a>
              )}
            </div>
            {(overview?.certificates.length ?? 0) === 0 ? (
              <div className="vc-ea-empty">No certificates issued for this event yet.</div>
            ) : (
              <div className="vc-ea-table-wrap">
                <table>
                  <thead><tr><th>Participant</th><th>Email</th><th>Issued At</th><th>Actions</th></tr></thead>
                  <tbody>
                    {overview?.certificates.map((c) => (
                      <tr key={c.id}>
                        <td><strong>{c.participant_name}</strong></td>
                        <td className="vc-ea-small vc-ea-muted">{c.participant_email}</td>
                        <td className="vc-ea-small vc-ea-muted">{new Date(c.issued_at).toLocaleString()}</td>
                        <td className="vc-ea-nowrap">
                          <div className="vc-ea-row">
                            <a className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" href={eventsApiUrl(c.download_url)}><IconDownload size={13} /> PDF</a>
                            <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => handleDelete(c)}><IconTrash size={13} /></button>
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
      )}
    </>
  )
}
