import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import { EVENTS, GALLERY_PHOTOS } from '../../home/data/siteData'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { EventRecord, GalleryItemRecord } from '../lib/eventsTypes'

interface GalleryViewItem {
  id: string
  album: string
  caption: string
  date: string
  mediaType: 'photo' | 'video_upload' | 'video_link'
  src: string | null
  externalUrl: string | null
  fit?: 'cover' | 'contain'
}

interface EventViewMeta {
  title: string
  typeLabel: string
  statusLabel: string
  bannerUrl: string | null
  date: string
  time: string
  venue: string
  summary: string
  description: string
  coordinators: string[]
}

function isDriveFolderUrl(url: string | null | undefined): boolean {
  return Boolean(url && /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//i.test(url))
}

export default function EventGalleryPage() {
  const { eventId } = useParams<{ eventId: string }>()
  const decodedId = eventId ?? ''

  const staticEvent = useMemo(
    () => EVENTS.find((ev) => ev.id.toLowerCase() === decodedId.toLowerCase()) ?? null,
    [decodedId],
  )

  const staticData = useMemo<{ meta: EventViewMeta; items: GalleryViewItem[] } | null>(() => {
    if (!staticEvent) return null
    return {
      meta: {
        title: staticEvent.title,
        typeLabel: staticEvent.type,
        statusLabel: staticEvent.status,
        bannerUrl: null,
        date: staticEvent.date,
        time: staticEvent.time,
        venue: staticEvent.venue,
        summary: staticEvent.desc,
        description: staticEvent.note,
        coordinators: [],
      },
      items: GALLERY_PHOTOS.filter((p) => p.event === staticEvent.galleryKey).map((p) => ({
        id: p.id,
        album: p.eventLabel,
        caption: p.title,
        date: p.date,
        mediaType: 'photo',
        src: p.src || null,
        externalUrl: null,
        fit: p.fit ?? 'cover',
      })),
    }
  }, [staticEvent])

  const [liveMeta, setLiveMeta] = useState<EventViewMeta | null>(null)
  const [liveItems, setLiveItems] = useState<GalleryViewItem[]>([])
  const [liveLoading, setLiveLoading] = useState(false)
  const [error, setError] = useState('')
  const [albumFilter, setAlbumFilter] = useState('all')
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)

  useEffect(() => {
    if (!decodedId || staticEvent) return

    let active = true
    Promise.all([
      eventsRequest<EventRecord>(`/api/v1/public/events/${encodeURIComponent(decodedId)}`),
      eventsRequest<GalleryItemRecord[]>(
        `/api/v1/public/gallery?event_id=${encodeURIComponent(decodedId)}`,
      ).catch(() => [] as GalleryItemRecord[]),
    ])
      .then(([ev, gallery]) => {
        if (!active) return
        setLiveMeta({
          title: ev.title,
          typeLabel: ev.is_archived ? 'PAST EVENT' : ev.status.replace('_', ' ').toUpperCase(),
          statusLabel: ev.is_archived ? 'ARCHIVED' : ev.status.replace('_', ' ').toUpperCase(),
          bannerUrl: ev.banner_url ? eventsApiUrl(ev.banner_url) : null,
          date: ev.event_date || 'Date TBA',
          time: ev.event_time || 'Time TBA',
          venue: ev.venue || 'MANIT Bhopal',
          summary: ev.summary || '',
          description: ev.description || '',
          coordinators: ev.coordinators || [],
        })
        setLiveItems(
          gallery.map((g) => ({
            id: g.id,
            album: g.album || 'General',
            caption: (g.caption || '').trim(),
            date: new Date(g.created_at).toLocaleDateString(),
            mediaType: g.media_type,
            src: g.media_url
              ? eventsApiUrl(g.media_url)
              : g.media_type === 'photo'
                ? g.external_url
                : null,
            externalUrl: g.external_url,
          })),
        )
        setError('')
        setAlbumFilter('all')
        setLightboxIdx(null)
      })
      .catch((err) => {
        if (!active) return
        setLiveMeta(null)
        setLiveItems([])
        setError(err instanceof Error ? err.message : 'Could not load event gallery.')
      })
      .finally(() => {
        if (active) setLiveLoading(false)
      })

    return () => {
      active = false
    }
  }, [decodedId, staticEvent])

  const meta = staticData ? staticData.meta : liveMeta
  const items = useMemo(() => (staticData ? staticData.items : liveItems), [staticData, liveItems])
  const loading = !staticData && (liveLoading || (!liveMeta && !error))

  const albums = useMemo(() => {
    const unique = Array.from(new Set(items.map((it) => it.album).filter(Boolean)))
    return unique
  }, [items])

  const filteredItems = useMemo(
    () => (albumFilter === 'all' ? items : items.filter((it) => it.album === albumFilter)),
    [items, albumFilter],
  )

  const photoItems = useMemo(
    () => filteredItems.filter((it) => it.mediaType === 'photo'),
    [filteredItems],
  )

  useEffect(() => {
    if (lightboxIdx === null || photoItems.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null)
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((prev) => (prev === null ? null : (prev - 1 + photoItems.length) % photoItems.length))
      }
      if (e.key === 'ArrowRight') {
        setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % photoItems.length))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxIdx, photoItems.length])

  const activePhoto = lightboxIdx !== null ? photoItems[lightboxIdx] ?? null : null

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-gallery-page-wrap">
        <div className="vc-manit-actions">
          <Link to="/gallery" className="vc-btn vc-btn-ghost vc-btn-sm">
            ← Back to Gallery
          </Link>
        </div>

        {loading ? (
          <div className="vc-card vc-manit-card">
            <div className="vc-manit-hint">Loading event details and gallery...</div>
          </div>
        ) : error || !meta ? (
          <div className="vc-card vc-manit-card">
            <h2>Event Not Found</h2>
            <div className="vc-admin-alert is-error" role="alert">
              {error || 'No event found for this gallery link.'}
            </div>
          </div>
        ) : (
          <>
            <section className="vc-manit-hero">
              {meta.bannerUrl && (
                <img className="vc-manit-banner" src={meta.bannerUrl} alt={meta.title} />
              )}
              <div className="vc-manit-hero-body">
                <div className="vc-manit-badges">
                  <span className="vc-manit-badge">{meta.typeLabel}</span>
                  <span className="vc-manit-badge is-free">{meta.statusLabel}</span>
                </div>

                <h1 className="vc-manit-title">{meta.title}</h1>
                {meta.summary && <p className="vc-manit-summary">{meta.summary}</p>}

                <div className="vc-manit-specs">
                  <div className="vc-manit-spec">
                    <small>Date</small>
                    <strong>{meta.date}</strong>
                  </div>
                  <div className="vc-manit-spec">
                    <small>Time</small>
                    <strong>{meta.time}</strong>
                  </div>
                  <div className="vc-manit-spec">
                    <small>Venue</small>
                    <strong>{meta.venue}</strong>
                  </div>
                  <div className="vc-manit-spec">
                    <small>Gallery</small>
                    <strong>{items.length} Item{items.length === 1 ? '' : 's'}</strong>
                  </div>
                  {meta.coordinators.length > 0 && (
                    <div className="vc-manit-spec">
                      <small>Coordinators</small>
                      <strong>{meta.coordinators.join(', ')}</strong>
                    </div>
                  )}
                </div>

                {meta.description && (
                  <div className="vc-manit-about">
                    <h2>About This Event</h2>
                    <p>{meta.description}</p>
                  </div>
                )}
              </div>
            </section>

            <section className="vc-card vc-manit-card">
              <div className="vc-manit-actions">
                <div>
                  <h2>Event Gallery ({filteredItems.length})</h2>
                  <p className="vc-manit-hint" style={{ marginTop: 4 }}>
                    Click any photo to view it full screen.
                  </p>
                </div>
              </div>

              {albums.length > 1 && (
                <div className="vc-filter-bar" role="tablist" style={{ marginBottom: 4 }}>
                  <button
                    type="button"
                    className={`vc-filter-btn ${albumFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setAlbumFilter('all')}
                  >
                    All ({items.length})
                  </button>
                  {albums.map((alb) => (
                    <button
                      key={alb}
                      type="button"
                      className={`vc-filter-btn ${albumFilter === alb ? 'is-active' : ''}`}
                      onClick={() => setAlbumFilter(alb)}
                    >
                      {alb}
                    </button>
                  ))}
                </div>
              )}

              {filteredItems.length === 0 ? (
                <p className="vc-manit-hint">No published photos or videos for this event yet.</p>
              ) : (
                <div className="vc-gallery-page-grid">
                  {filteredItems.map((item) => {
                    if (item.mediaType === 'photo') {
                      const pIdx = photoItems.findIndex((p) => p.id === item.id)
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`vc-gallery-tile${item.fit === 'contain' ? ' is-contain' : ''}`}
                          onClick={() => setLightboxIdx(pIdx)}
                          aria-label={`Open photo: ${item.caption || item.album}`}
                        >
                          <div className="vc-gallery-art">
                            {item.src ? (
                              <img
                                src={item.src}
                                alt={item.caption || `${meta.title} photo`}
                                loading="lazy"
                                style={item.fit === 'contain' ? { objectFit: 'contain', padding: 8, background: '#050805' } : undefined}
                              />
                            ) : (
                              <div className="vc-gallery-art-badge">
                                <span>{item.album}</span>
                                {item.caption && <strong>{item.caption}</strong>}
                                <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>
                              </div>
                            )}
                          </div>
                          {(item.caption || item.album) && (
                            <div className="vc-gallery-caption">
                              {item.caption && <strong>{item.caption}</strong>}
                              <small>{item.album}</small>
                            </div>
                          )}
                        </button>
                      )
                    }

                    if (item.mediaType === 'video_upload' && item.src) {
                      return (
                        <div key={item.id} className="vc-gallery-video-card">
                          <video src={item.src} controls preload="metadata" />
                          <div className="vc-gallery-caption">
                            {item.caption && <strong>{item.caption}</strong>}
                            <small>{item.album} · Video</small>
                          </div>
                        </div>
                      )
                    }

                    const driveFolder = isDriveFolderUrl(item.externalUrl)
                    return (
                      <a
                        key={item.id}
                        href={item.externalUrl || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vc-gallery-tile"
                      >
                        <div className="vc-gallery-art">
                          <div className="vc-gallery-art-badge">
                            <span>{item.album}</span>
                            {item.caption && <strong>{item.caption}</strong>}
                            <span style={{ color: 'var(--vc-accent)' }}>
                              {driveFolder ? 'Open Google Drive Folder ↗' : 'Watch Video ↗'}
                            </span>
                          </div>
                        </div>
                        <div className="vc-gallery-caption">
                          {item.caption && <strong>{item.caption}</strong>}
                          <small>{item.album} · {driveFolder ? 'Google Drive Album' : 'External Video'}</small>
                        </div>
                      </a>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {activePhoto && lightboxIdx !== null && (
        <div
          className="vc-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIdx(null)
          }}
        >
          <div className="vc-lb-inner">
            <div className="vc-lb-stage">
              <div className="vc-gallery-art">
                {activePhoto.src ? (
                  <img src={activePhoto.src} alt={activePhoto.caption || `${meta?.title ?? 'Event'} photo`} />
                ) : (
                  <div className="vc-gallery-art-badge">
                    <span>
                      {activePhoto.album} · {activePhoto.date}
                    </span>
                    {activePhoto.caption && <strong style={{ fontSize: 'var(--fs-heading)' }}>{activePhoto.caption}</strong>}
                    <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>
                  </div>
                )}
              </div>
            </div>
            <div className="vc-lb-bar">
              <div>
                {activePhoto.caption && (
                  <>
                    <strong>{activePhoto.caption}</strong>
                    <br />
                  </>
                )}
                <span>
                  {activePhoto.album} · {activePhoto.date} ({lightboxIdx + 1} / {photoItems.length})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() =>
                    setLightboxIdx((lightboxIdx - 1 + photoItems.length) % photoItems.length)
                  }
                >
                  ← Prev
                </button>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % photoItems.length)}
                >
                  Next →
                </button>
                <button
                  className="vc-btn vc-btn-primary vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxIdx(null)}
                >
                  Close ✕
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
