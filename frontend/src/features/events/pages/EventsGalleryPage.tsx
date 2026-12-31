import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { IconExternal, IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import type { EventRecord, GalleryItemRecord } from '../lib/eventsTypes'

export default function EventsGalleryPage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'

  const [events, setEvents] = useState<EventRecord[]>([])
  const [items, setItems] = useState<GalleryItemRecord[]>([])
  const [fetching, setFetching] = useState(true)

  const [kind, setKind] = useState<'upload' | 'link'>('upload')
  const [eventId, setEventId] = useState('')
  const [album, setAlbum] = useState('General')
  const [caption, setCaption] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [publishNow, setPublishNow] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [galList, pubEvs] = await Promise.all([
        eventsRequest<GalleryItemRecord[]>('/api/v1/staff/gallery', {}, activeRealm),
        eventsRequest<{ upcoming: EventRecord[]; past: EventRecord[] }>('/api/v1/public/events'),
      ])
      setItems(galList)
      const combined = [...pubEvs.upcoming, ...pubEvs.past]
      setEvents(combined)
      setEventId((prev) => prev || (combined.length > 0 ? (combined.find((e) => e.is_active) ?? combined[0]).id : ''))
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load gallery', 'err')
    } finally {
      setFetching(false)
    }
  }, [activeRealm, notify])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault()
    if (!eventId) return
    setSubmitting(true)
    try {
      if (kind === 'link') {
        await eventsRequest(
          '/api/v1/staff/gallery/link',
          { method: 'POST', body: JSON.stringify({ event_id: eventId, album: album.trim() || 'General', external_url: externalUrl.trim(), caption: caption.trim(), is_published: publishNow }) },
          activeRealm,
        )
      } else {
        if (!file) {
          notify('Select a photo or video file first.', 'err')
          setSubmitting(false)
          return
        }
        const form = new FormData()
        form.append('event_id', eventId)
        form.append('album', album.trim() || 'General')
        form.append('caption', caption.trim())
        form.append('is_published', String(publishNow))
        form.append('file', file)
        await eventsUploadForm('/api/v1/staff/gallery/upload', form, activeRealm)
      }
      setCaption('')
      setExternalUrl('')
      setFile(null)
      notify('Gallery item added.', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const togglePublish = async (item: GalleryItemRecord) => {
    try {
      await eventsRequest(`/api/v1/staff/gallery/${item.id}`, { method: 'PATCH', body: JSON.stringify({ is_published: !item.is_published }) }, activeRealm)
      notify(item.is_published ? 'Moved to draft.' : 'Published.', 'ok')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'err')
    }
  }

  const removeItem = async (item: GalleryItemRecord) => {
    if (!confirm('Delete this gallery item?')) return
    try {
      await eventsRequest(`/api/v1/staff/gallery/${item.id}`, { method: 'DELETE' }, activeRealm)
      notify('Deleted.', 'warn')
      await loadAll()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Event Gallery</h1>
          <p className="vc-ea-sub">Upload photos/videos or external links. Published items appear inside event gallery modals.</p>
        </div>
      </div>

      <form className="vc-ea-card" onSubmit={handleAdd}>
        <div className="vc-ea-card-head">
          <h2 className="vc-ea-card-title">Add Media</h2>
          <div className="vc-ea-row">
            <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${kind === 'upload' ? 'vc-ea-btn-primary' : ''}`} onClick={() => setKind('upload')}>Upload File</button>
            <button type="button" className={`vc-ea-btn vc-ea-btn-sm ${kind === 'link' ? 'vc-ea-btn-primary' : ''}`} onClick={() => setKind('link')}>Video Link</button>
          </div>
        </div>

        {events.length === 0 ? (
          <div className="vc-ea-small vc-ea-muted">Create &amp; publish an event first.</div>
        ) : (
          <>
            <div className="vc-ea-form-grid">
              <div className="vc-ea-field"><label>Event *</label><select required value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></div>
              <div className="vc-ea-field"><label>Album *</label><input required value={album} onChange={(e) => setAlbum(e.target.value)} placeholder="Workshop Day 1" /></div>
              <div className="vc-ea-field vc-ea-span-2"><label>Caption</label><input value={caption} onChange={(e) => setCaption(e.target.value)} /></div>
              {kind === 'upload' ? (
                <div className="vc-ea-field vc-ea-span-2"><label>File (PNG/JPG/WEBP ≤ 10 MB or MP4/WEBM ≤ 50 MB) *</label><input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
              ) : (
                <div className="vc-ea-field vc-ea-span-2"><label>External Video URL *</label><input type="url" required placeholder="https://youtube.com/watch?v=..." value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} /></div>
              )}
            </div>
            <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
              <label className="vc-ea-check"><input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} /> Publish immediately</label>
              <button type="submit" disabled={submitting} className="vc-ea-btn vc-ea-btn-primary">{submitting ? 'Saving...' : 'Add to Gallery'}</button>
            </div>
          </>
        )}
      </form>

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">All Media ({items.length})</h2>
        {fetching ? (
          <div className="vc-ea-muted">Loading gallery...</div>
        ) : items.length === 0 ? (
          <div className="vc-ea-empty">No gallery media uploaded yet.</div>
        ) : (
          <div className="vc-ea-grid-3">
            {items.map((g) => (
              <div key={g.id} style={{ border: '1px solid var(--ea-line)', borderRadius: 12, overflow: 'hidden', background: 'var(--ea-surface)' }}>
                {g.media_type === 'photo' && g.media_url ? (
                  <img src={eventsApiUrl(g.media_url)} alt={g.caption} style={{ width: '100%', height: 155, objectFit: 'cover', display: 'block' }} />
                ) : g.media_type === 'video_upload' && g.media_url ? (
                  <video src={eventsApiUrl(g.media_url)} controls style={{ width: '100%', height: 155, background: '#000', display: 'block' }} />
                ) : (
                  <div style={{ height: 155, display: 'grid', placeItems: 'center', background: 'var(--ea-surface-3)', gap: 8, padding: 12, textAlign: 'center' }}>
                    <span className="vc-ea-small vc-ea-muted">External Video</span>
                    {g.external_url && <a href={g.external_url} target="_blank" rel="noreferrer" className="vc-ea-btn vc-ea-btn-sm">Watch <IconExternal size={12} /></a>}
                  </div>
                )}
                <div style={{ padding: 12, display: 'grid', gap: 6 }}>
                  <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                    <span className="vc-ea-small vc-ea-muted">{g.album}</span>
                    <span className={`vc-ea-pill ${g.is_published ? 'is-green' : ''}`}>{g.is_published ? 'Published' : 'Draft'}</span>
                  </div>
                  <strong style={{ fontSize: 'var(--fs-body)' }}>{g.caption || 'Untitled'}</strong>
                  <div className="vc-ea-small vc-ea-muted">{g.event_title}</div>
                  <div className="vc-ea-row">
                    <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => togglePublish(g)}>{g.is_published ? 'Unpublish' : 'Publish'}</button>
                    <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => removeItem(g)}><IconTrash size={13} /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
