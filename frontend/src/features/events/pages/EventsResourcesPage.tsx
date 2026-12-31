import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { IconDownload, IconExternal, IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import type { EventRecord, ResourceRecord } from '../lib/eventsTypes'

const CATEGORIES = ['PPT / Slides', 'Documents', 'Workshop Materials', 'Source Code', 'External Link', 'Other']

function fmtSize(bytes: number) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function EventsResourcesPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'

  const [events, setEvents] = useState<EventRecord[]>([])
  const [resources, setResources] = useState<ResourceRecord[]>([])
  const [catFilter, setCatFilter] = useState('all')
  const [fetching, setFetching] = useState(true)

  const [kind, setKind] = useState<'file' | 'link'>('file')
  const [eventId, setEventId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('PPT / Slides')
  const [externalUrl, setExternalUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [confirmedOnly, setConfirmedOnly] = useState(true)
  const [availableFrom, setAvailableFrom] = useState('')
  const [availableUntil, setAvailableUntil] = useState('')
  const [notifyConfirmed, setNotifyConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [resList, pubEvs] = await Promise.all([
        eventsRequest<ResourceRecord[]>('/api/v1/staff/resources', {}, activeRealm),
        eventsRequest<{ upcoming: EventRecord[]; past: EventRecord[] }>('/api/v1/public/events'),
      ])
      setResources(resList)
      const combined = [...pubEvs.upcoming, ...pubEvs.past]
      setEvents(combined)
      setEventId((prev) => prev || (combined.length > 0 ? (combined.find((e) => e.is_active) ?? combined[0]).id : ''))
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load resources', 'err')
    } finally {
      setFetching(false)
    }
  }, [activeRealm, notify])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const filteredResources = useMemo(
    () => (catFilter === 'all' ? resources : resources.filter((r) => r.category === catFilter)),
    [catFilter, resources],
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!eventId || !title.trim()) return
    setSubmitting(true)
    try {
      if (kind === 'link') {
        await eventsRequest(
          '/api/v1/staff/resources/link',
          {
            method: 'POST',
            body: JSON.stringify({ event_id: eventId, title: title.trim(), description: description.trim(), category, external_url: externalUrl.trim(), confirmed_only: confirmedOnly, available_from: availableFrom, available_until: availableUntil, notify_confirmed: notifyConfirmed }),
          },
          activeRealm,
        )
      } else {
        if (!file) {
          notify('Select a file to upload.', 'err')
          setSubmitting(false)
          return
        }
        const form = new FormData()
        form.append('event_id', eventId)
        form.append('title', title.trim())
        form.append('description', description.trim())
        form.append('category', category)
        form.append('confirmed_only', String(confirmedOnly))
        form.append('available_from', availableFrom)
        form.append('available_until', availableUntil)
        form.append('notify_confirmed', String(notifyConfirmed))
        form.append('file', file)
        await eventsUploadForm('/api/v1/staff/resources/upload', form, activeRealm)
      }
      setTitle('')
      setDescription('')
      setExternalUrl('')
      setFile(null)
      setNotifyConfirmed(false)
      notify('Resource saved.', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (r: ResourceRecord) => {
    if (!confirm(`Delete "${r.title}"?`)) return
    try {
      await eventsRequest(`/api/v1/staff/resources/${r.id}`, { method: 'DELETE' }, activeRealm)
      notify('Resource deleted.', 'warn')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Event Resources</h1>
          <p className="vc-ea-sub">Share slides, docs, starter code, or links with optional access control.</p>
        </div>
      </div>

      <form className="vc-ea-card" onSubmit={handleSubmit}>
        <div className="vc-ea-card-head">
          <h2 className="vc-ea-card-title">Add Resource</h2>
          <div className="vc-ea-row">
            <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${kind === 'file' ? 'vc-ea-btn-primary' : ''}`} onClick={() => setKind('file')}>Upload File</button>
            <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${kind === 'link' ? 'vc-ea-btn-primary' : ''}`} onClick={() => setKind('link')}>External Link</button>
          </div>
        </div>

        {events.length === 0 ? (
          <div className="vc-ea-small vc-ea-muted">Create &amp; publish an event first to attach resources.</div>
        ) : (
          <>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field"><label>Event *</label><select required value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></div>
              <div className="vc-ea-field"><label>Category</label><select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
              <div className="vc-ea-field vc-ea-span-2"><label>Title *</label><input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Day 1 Workshop Slides" /></div>
              <div className="vc-ea-field vc-ea-span-2"><label>Description</label><input value={description} onChange={(e) => setDescription(e.target.value)} /></div>
              {kind === 'file' ? (
                <div className="vc-ea-field vc-ea-span-2"><label>File (max 25 MB) *</label><input type="file" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
              ) : (
                <div className="vc-ea-field vc-ea-span-2"><label>External URL *</label><input type="url" required placeholder="https://github.com/..." value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} /></div>
              )}
              <div className="vc-ea-field"><label>Available From</label><input type="date" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} /></div>
              <div className="vc-ea-field"><label>Available Until</label><input type="date" value={availableUntil} onChange={(e) => setAvailableUntil(e.target.value)} /></div>
            </div>
            <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
              <div className="vc-ea-row" style={{ gap: 16 }}>
                <label className="vc-ea-check"><input type="checkbox" checked={confirmedOnly} onChange={(e) => setConfirmedOnly(e.target.checked)} /> Confirmed only</label>
                <label className="vc-ea-check"><input type="checkbox" checked={notifyConfirmed} onChange={(e) => setNotifyConfirmed(e.target.checked)} /> Email participants</label>
              </div>
              <button type="submit" disabled={submitting} className="vc-ea-btn vc-ea-btn-primary">{submitting ? 'Saving...' : 'Save Resource'}</button>
            </div>
          </>
        )}
      </form>

      <div className="vc-ea-card">
        <div className="vc-ea-card-head">
          <h2 className="vc-ea-card-title">All Resources ({filteredResources.length})</h2>
          <select className="vc-ea-select" style={{ maxWidth: 200 }} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading resources...</div>
        ) : filteredResources.length === 0 ? (
          <div className="vc-ea-empty">{catFilter === 'all' ? 'No resources uploaded yet.' : 'No resources in this category.'}</div>
        ) : (
          <div className="vc-ea-grid-3">
            {filteredResources.map((r) => (
              <div key={r.id} className="vc-ea-card" style={{ padding: 14 }}>
                <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                  <span className="vc-ea-pill is-blue">{r.category}</span>
                  <span className={`vc-ea-pill ${r.confirmed_only ? 'is-amber' : 'is-green'}`}>{r.confirmed_only ? 'Confirmed' : 'Public'}</span>
                </div>
                <strong>{r.title}</strong>
                {r.description && <div className="vc-ea-small vc-ea-muted">{r.description}</div>}
                <div className="vc-ea-small vc-ea-muted">
                  {r.event_title}<br />
                  {r.resource_kind === 'file' ? `${r.original_filename} (${fmtSize(r.file_size_bytes)})` : 'External Link'}
                </div>
                <div className="vc-ea-row" style={{ marginTop: 'auto' }}>
                  {r.resource_kind === 'file' && r.download_url ? (
                    <a className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" href={eventsApiUrl(r.download_url)}><IconDownload size={13} /> Download</a>
                  ) : r.external_url ? (
                    <a className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" href={r.external_url} target="_blank" rel="noreferrer"><IconExternal size={13} /> Open</a>
                  ) : null}
                  <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => handleDelete(r)}><IconTrash size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
