import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SITE_EMAIL } from '../../../config/siteConfig'
import { usePageSeo } from '../../../utils/usePageSeo'
import { eventsApiUrl, eventsRequest } from '../../events/lib/eventsApi'
import type { PublicEventCard, PublicEventsResponse } from '../../events/lib/eventsTypes'
import { EVENTS, type VisionEvent } from '../data/siteData'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'
import '../styles/placements.css'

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
  if (t.includes('maffick')) return true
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

export default function PastEventsPage() {
  usePageSeo({
    title: 'Past Events — Vision CSE | MANIT Bhopal',
    description:
      'Explore past workshops, hackathons, and coding competitions hosted by Vision CSE at MANIT Bhopal including CodeCrux 2.0, CodeCrux 1.0, WebVision, and Maffick.',
    path: '/past-events',
  })
  const navigate = useNavigate()
  const [backendEvents, setBackendEvents] = useState<PublicEventsResponse | null>(null)
  const [eventsFeedState, setEventsFeedState] = useState<'loading' | 'live' | 'offline'>('loading')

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

  const pastEvents = useMemo<PastDisplayEvent[]>(() => {
    if (eventsFeedState === 'live' && backendEvents) {
      const livePast = backendEvents.past
        .filter((e) => !isStaticPastDuplicate(e.title))
        .map(mapPastBackendEvent)
      return [...STATIC_PAST_EVENTS, ...livePast]
    }
    return STATIC_PAST_EVENTS
  }, [backendEvents, eventsFeedState])

  const openEventGallery = (ev: PastDisplayEvent) => {
    const targetId = ev.source === 'backend' && ev.backendId ? ev.backendId : ev.id
    navigate(`/events/${encodeURIComponent(targetId)}/gallery`)
  }

  return (
    <div className="vc-site">
      <SiteHeader scrolled />

      <main className="vc-subpage-main">
        <div className="vc-container">
          <div className="vc-section-head">
            <div>
              <div className="vc-kicker">past events archive</div>
              <h1 className="vc-title" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.8rem)' }}>
                Past Editions &amp; <span className="accent">Workshops.</span>
              </h1>
              <p className="vc-sub">
                Browse completed workshops, fest events, and click any card to view its dedicated event photo gallery.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Link to="/gallery" className="vc-btn vc-btn-primary">Open Photo Gallery →</Link>
              <Link to="/" className="vc-btn vc-btn-ghost">← Back to Home</Link>
            </div>
          </div>

          <section className="vc-gallery-section" aria-label="Past Events">
            <div className="vc-team-section-head" style={{ marginBottom: 20 }}>
              <h2>All Past Events</h2>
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
        </div>
      </main>

      <footer className="vc-footer">
        <div className="vc-container vc-footer-bottom" style={{ paddingTop: 0 }}>
          <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <Link to="/">Home</Link>
            <Link to="/gallery">Gallery</Link>
            <Link to="/team">Team</Link>
            <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
          </div>
        </div>
      </footer>
    </div>
  )
}
