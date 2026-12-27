import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { SITE_EMAIL } from '../../../config/siteConfig'
import { eventsApiUrl, eventsRequest } from '../../events/lib/eventsApi'
import type { PublicEventCard, PublicEventsResponse } from '../../events/lib/eventsTypes'
import { EVENTS, GALLERY_PHOTOS, type GalleryPhoto, type VisionEvent } from '../data/siteData'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'
import '../styles/placements.css'

type GalleryFilter = 'all' | 'codecrux2' | 'webwizards' | 'codecrux1'

interface PastDisplayEvent extends VisionEvent {
  source: 'static' | 'backend'
  backendId?: string
  bannerUrl?: string | null
}

const STATIC_PAST_EVENTS: PastDisplayEvent[] = EVENTS.filter(
  (ev) => ev.kind === 'completed',
).map((ev) => ({ ...ev, source: 'static' }))

function isStaticPastDuplicate(title: string): boolean {
  const t = title.toLowerCase()
  if (t.includes('codecrux')) {
    return /\b(1\.?0|2\.?0|first\s+edition|second\s+edition)\b/.test(t) || t.trim() === 'codecrux'
  }
  if ((t.includes('webwizards') || t.includes('webvision')) && t.includes('2026')) return true
  return false
}

function mapPastBackendEvent(card: PublicEventCard): PastDisplayEvent {
  return {
    id: `BE-${card.id}`,
    backendId: card.id,
    source: 'backend',
    galleryKey: 'codecrux2',
    title: card.title,
    kind: 'completed',
    type: 'PAST EVENT',
    status: card.status === 'archived' ? 'ARCHIVED' : 'CLOSED',
    statusClass: card.status === 'archived' ? 'status-fast' : 'status-soon',
    date: card.event_date || 'Date TBA',
    time: card.event_time || 'Time TBA',
    venue: card.venue || 'MANIT Bhopal',
    desc: card.summary || 'Official Vision CSE event — open details to view photos & highlights.',
    tags: [
      card.is_paid ? `₹${card.fee_inr}` : 'Free',
      card.team_registration_enabled ? `Team of ${Math.max(2, card.max_team_size || 3)}` : 'Individual',
    ],
    note: '',
    bannerUrl: card.banner_url ? eventsApiUrl(card.banner_url) : null,
  }
}

const FILTER_OPTIONS: ReadonlyArray<readonly [GalleryFilter, string]> = [
  ['all', 'All Photos'],
  ['codecrux2', 'CodeCrux 2.0'],
  ['webwizards', 'WebVision'],
  ['codecrux1', 'CodeCrux 1.0'],
]

export default function GalleryPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialParam = searchParams.get('event')
  const validInitial: GalleryFilter =
    initialParam === 'codecrux2' || initialParam === 'webwizards' || initialParam === 'codecrux1'
      ? initialParam
      : 'all'

  const [galFilter, setGalFilter] = useState<GalleryFilter>(validInitial)
  const [backendEvents, setBackendEvents] = useState<PublicEventsResponse | null>(null)
  const [eventsFeedState, setEventsFeedState] = useState<'loading' | 'live' | 'offline'>('loading')
  const [lightboxState, setLightboxState] = useState<{ list: GalleryPhoto[]; index: number } | null>(null)

  useEffect(() => {
    let active = true
    eventsRequest<PublicEventsResponse>('/api/v1/public/events')
      .then((res) => {
        if (!active) return
        setBackendEvents(res)
        setEventsFeedState('live')
      })
      .catch(() => {
        if (!active) return
        setEventsFeedState('offline')
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!lightboxState) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxState(null)
      if (e.key === 'ArrowLeft') {
        setLightboxState((s) => (s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null))
      }
      if (e.key === 'ArrowRight') {
        setLightboxState((s) => (s ? { ...s, index: (s.index + 1) % s.list.length } : null))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxState])

  const pastEvents = useMemo<PastDisplayEvent[]>(() => {
    if (eventsFeedState === 'live' && backendEvents) {
      const livePast = backendEvents.past
        .filter((e) => !isStaticPastDuplicate(e.title))
        .map(mapPastBackendEvent)
      return [...STATIC_PAST_EVENTS, ...livePast]
    }
    return STATIC_PAST_EVENTS
  }, [backendEvents, eventsFeedState])

  const filteredPhotos = useMemo(
    () => GALLERY_PHOTOS.filter((p) => galFilter === 'all' || p.event === galFilter),
    [galFilter],
  )

  const handleFilterChange = (val: GalleryFilter) => {
    setGalFilter(val)
    if (val === 'all') {
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ event: val }, { replace: true })
    }
  }

  const openEventGallery = (ev: PastDisplayEvent) => {
    const targetId = ev.source === 'backend' && ev.backendId ? ev.backendId : ev.id
    navigate(`/events/${encodeURIComponent(targetId)}/gallery`)
  }

  const currentLbPhoto = lightboxState ? lightboxState.list[lightboxState.index] : null

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <div className="vc-section-head">
            <div>
              <div className="vc-kicker">past events &amp; gallery</div>
              <h1 className="vc-title" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.8rem)' }}>
                Moments From <span className="accent">Vision CSE.</span>
              </h1>
              <p className="vc-sub">
                Explore highlights, event archives, and photo galleries from CodeCrux 2.0, WebVision, and past campus editions.
              </p>
            </div>
            <Link to="/" className="vc-btn vc-btn-ghost">← Back to Home</Link>
          </div>

          {pastEvents.length > 0 && (
            <section className="vc-gallery-section" aria-label="Past Events">
              <div className="vc-team-section-head" style={{ marginBottom: 20 }}>
                <h2>Past Editions &amp; Workshops</h2>
                <span>{pastEvents.length} Events</span>
              </div>
              <div className="vc-past-events-grid">
                {pastEvents.map((ev) => (
                  <article className="vc-card vc-event-card" key={ev.id}>
                    {ev.bannerUrl && (
                      <img className="vc-event-banner" src={ev.bannerUrl} alt={`${ev.title} banner`} loading="lazy" />
                    )}
                    <div className="vc-event-top">
                      <span className="vc-event-type">// {ev.type}</span>
                      <span className={`vc-status-badge ${ev.statusClass}`}>{ev.status}</span>
                    </div>
                    <h3>{ev.title}</h3>
                    <div className="vc-event-date">
                      <span>▸ {ev.date}</span>
                      <span>▸ {ev.time}</span>
                    </div>
                    <p>{ev.desc}</p>
                    <div className="vc-event-tags">
                      {ev.tags.map((t) => (
                        <span className="vc-event-tag" key={t}>#{t}</span>
                      ))}
                    </div>
                    <div className="vc-event-footer">
                      <span className="vc-event-venue">@ {ev.venue}</span>
                      <button
                        className="vc-btn vc-btn-ghost vc-btn-sm"
                        type="button"
                        onClick={() => openEventGallery(ev)}
                      >
                        View Event Gallery →
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section aria-label="Photo Gallery" style={{ marginTop: 48 }}>
            <div className="vc-team-section-head" style={{ marginBottom: 20 }}>
              <h2>Photo Highlights</h2>
              <span>{filteredPhotos.length} Photo{filteredPhotos.length === 1 ? '' : 's'}</span>
            </div>

            <div className="vc-filter-bar" role="tablist">
              {FILTER_OPTIONS.map(([val, lbl]) => (
                <button
                  key={val}
                  className={`vc-filter-btn ${galFilter === val ? 'is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={galFilter === val}
                  onClick={() => handleFilterChange(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="vc-gallery-grid">
              {filteredPhotos.length === 0 ? (
                <div className="vc-empty">No photos matched this filter.</div>
              ) : (
                filteredPhotos.map((p, idx) => (
                  <button
                    key={p.id}
                    className="vc-gallery-tile"
                    type="button"
                    onClick={() => setLightboxState({ list: filteredPhotos, index: idx })}
                    aria-label={`Open photo: ${p.title}`}
                  >
                    <div className="vc-gallery-art">
                      <div className="vc-gallery-art-badge">
                        <span>{p.eventLabel}</span>
                        <strong>{p.title}</strong>
                        {!p.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>}
                      </div>
                      {p.src && <img src={p.src} alt={`${p.title} — ${p.eventLabel}`} loading="lazy" />}
                    </div>
                    <div className="vc-gallery-caption">
                      <strong>{p.title}</strong>
                      <small>{p.eventLabel}</small>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="vc-footer">
        <div className="vc-container vc-footer-bottom" style={{ paddingTop: 0 }}>
          <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <Link to="/">Home</Link>
            <Link to="/team">Team</Link>
            <Link to="/recruitment">Recruitment</Link>
            <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
          </div>
        </div>
      </footer>

      {currentLbPhoto && lightboxState && (
        <div
          className="vc-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          onClick={(e) => { if (e.target === e.currentTarget) setLightboxState(null) }}
        >
          <div className="vc-lb-inner">
            <div className="vc-lb-stage">
              <div className="vc-gallery-art">
                <div className="vc-gallery-art-badge">
                  <span>{currentLbPhoto.eventLabel} · {currentLbPhoto.date}</span>
                  <strong style={{ fontSize: '1.4rem' }}>{currentLbPhoto.title}</strong>
                  {!currentLbPhoto.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>}
                </div>
                {currentLbPhoto.src && <img src={currentLbPhoto.src} alt={currentLbPhoto.title} />}
              </div>
            </div>
            <div className="vc-lb-bar">
              <div>
                <strong>{currentLbPhoto.title}</strong>
                <br />
                <span>
                  {currentLbPhoto.eventLabel} · {currentLbPhoto.date} ({lightboxState.index + 1} / {lightboxState.list.length})
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxState((s) => (s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null))}
                >
                  ← Prev
                </button>
                <button
                  className="vc-btn vc-btn-ghost vc-btn-sm"
                  type="button"
                  onClick={() => setLightboxState((s) => (s ? { ...s, index: (s.index + 1) % s.list.length } : null))}
                >
                  Next →
                </button>
                <button className="vc-btn vc-btn-primary vc-btn-sm" type="button" onClick={() => setLightboxState(null)}>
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
