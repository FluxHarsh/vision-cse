import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { RECRUITMENT_OPEN, SITE_EMAIL } from '../../../config/siteConfig'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../../events/lib/eventsApi'
import type { EventRecord, GalleryItemRecord, PublicEventCard, PublicEventsResponse } from '../../events/lib/eventsTypes'
import {
  ARENA_STANDINGS,
  CLI_RESPONSES,
  EVENTS,
  FAQS,
  GALLERY_PHOTOS,
  STACK,
  VERTICALS,
  type GalleryPhoto,
  type VisionEvent,
} from '../data/siteData'
import HeroEyes from '../components/HeroEyes'
import IntroOverlay from '../components/IntroOverlay'
import PcbBackground from '../components/PcbBackground'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'

interface DisplayEvent extends VisionEvent {
  source: 'static' | 'backend'
  backendId?: string
  bannerUrl?: string | null
  isPaid?: boolean
  feeInr?: number
  registrationMode?: 'individual' | 'team'
  registrationsAllowed?: boolean
}

const STATIC_CODECRUX: DisplayEvent[] = EVENTS.filter(
  (ev) => ev.id === 'CODECRUX-2' || ev.id === 'CODECRUX-1',
).map((ev) => ({ ...ev, source: 'static' }))

const STATIC_FALLBACK: DisplayEvent[] = EVENTS.map((ev) => ({ ...ev, source: 'static' }))

function isCodeCruxClassic(title: string): boolean {
  const t = title.toLowerCase()
  if (!t.includes('codecrux')) return false
  return /\b(1\.?0|2\.?0|first\s+edition|second\s+edition)\b/.test(t) || t.trim() === 'codecrux'
}

function mapStatusBadge(card: PublicEventCard): { label: string; cls: DisplayEvent['statusClass'] } {
  switch (card.status) {
    case 'open':
      return { label: 'OPEN · LIVE', cls: 'status-open' }
    case 'closing_soon':
      return { label: 'CLOSING SOON', cls: 'status-fast' }
    case 'upcoming':
      return { label: 'UPCOMING', cls: 'status-open' }
    case 'closed':
      return { label: 'CLOSED', cls: 'status-soon' }
    case 'archived':
    default:
      return { label: 'ARCHIVED', cls: 'status-fast' }
  }
}

function mapBackendEvent(card: PublicEventCard, isPast: boolean): DisplayEvent {
  const badge = mapStatusBadge(card)
  const tags: string[] = [
    card.is_paid ? `₹${card.fee_inr}` : 'Free',
    card.registration_mode === 'team' ? 'Team Event' : 'Individual',
  ]
  if (card.is_active) tags.push('Featured')

  return {
    id: `BE-${card.id}`,
    backendId: card.id,
    source: 'backend',
    galleryKey: 'codecrux2',
    title: card.title,
    kind: isPast ? 'completed' : 'upcoming',
    type: isPast ? 'PAST EVENT · BACKEND' : `${card.status.replace('_', ' ').toUpperCase()} · LIVE`,
    status: badge.label,
    statusClass: badge.cls,
    date: card.event_date || 'Date TBA',
    time: card.event_time || 'Time TBA',
    venue: card.venue || 'MANIT Bhopal',
    desc: card.summary || 'Official Vision CSE event — open details to register or view highlights.',
    tags,
    note: card.is_paid ? `Fee: ₹${card.fee_inr}` : 'Free entry',
    bannerUrl: card.banner_url ? eventsApiUrl(card.banner_url) : null,
    isPaid: card.is_paid,
    feeInr: card.fee_inr,
    registrationMode: card.registration_mode,
    registrationsAllowed: !isPast && card.status !== 'closed',
  }
}

export default function HomePage() {
  const [scrollPct, setScrollPct] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState('#home')
  const [eventFilter, setEventFilter] = useState<'all' | 'upcoming' | 'completed'>('all')
  const [galFilter, setGalFilter] = useState<'all' | 'codecrux2' | 'webwizards' | 'codecrux1'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [cliEntries, setCliEntries] = useState<{ cmd: string; res: string }[]>([
    { cmd: 'vision_cse --init', res: "Connected to Vision CSE shell v3.0.\nClick a pill above or type 'help' below." },
  ])
  const [cliInput, setCliInput] = useState('')

  // Live backend events state (CodeCrux 1.0 & 2.0 always preserved)
  const [backendEvents, setBackendEvents] = useState<PublicEventsResponse | null>(null)
  const [eventsFeedState, setEventsFeedState] = useState<'loading' | 'live' | 'offline'>('loading')

  // Registration modal state
  const [regEvent, setRegEvent] = useState<DisplayEvent | null>(null)
  const [regDetail, setRegDetail] = useState<EventRecord | null>(null)
  const [regDetailLoading, setRegDetailLoading] = useState(false)
  const [regSubmitting, setRegSubmitting] = useState(false)
  const [regError, setRegError] = useState('')
  const [regReceipt, setRegReceipt] = useState<{ passId: string; name: string; title: string; statusText: string; isLive: boolean } | null>(null)
  const [regScreenshot, setRegScreenshot] = useState<File | null>(null)
  const [regCoupon, setRegCoupon] = useState('')
  const [regCustomAnswers, setRegCustomAnswers] = useState<Record<string, string | boolean>>({})

  // Event gallery modal state
  const [evGalEvent, setEvGalEvent] = useState<DisplayEvent | null>(null)
  const [backendGalleryPhotos, setBackendGalleryPhotos] = useState<GalleryPhoto[]>([])
  const [backendGalleryLoading, setBackendGalleryLoading] = useState(false)

  const [lightboxState, setLightboxState] = useState<{ list: GalleryPhoto[]; index: number } | null>(null)
  const [contactReceipt, setContactReceipt] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const notify = (msg: string) => {
    setToast(msg)
  }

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

  const allEvents = useMemo<DisplayEvent[]>(() => {
    if (eventsFeedState === 'live' && backendEvents) {
      const liveUpcoming = backendEvents.upcoming
        .filter((e) => !isCodeCruxClassic(e.title))
        .map((e) => mapBackendEvent(e, false))
      const livePast = backendEvents.past
        .filter((e) => !isCodeCruxClassic(e.title))
        .map((e) => mapBackendEvent(e, true))
      return [...liveUpcoming, ...STATIC_CODECRUX, ...livePast]
    }
    return STATIC_FALLBACK
  }, [backendEvents, eventsFeedState])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2800)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const ids = ['home', 'about', 'events', 'gallery', 'arena', 'contact']
    const onScroll = () => {
      const range = document.documentElement.scrollHeight - window.innerHeight
      setScrollPct(range > 0 ? Math.min(1, Math.max(0, window.scrollY / range)) : 0)
      setScrolled(window.scrollY > 36)
      const y = window.scrollY + 180
      let cur = '#home'
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && y >= el.offsetTop) cur = `#${id}`
      }
      setActiveSection(cur)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lightboxState) {
        if (e.key === 'Escape') setLightboxState(null)
        if (e.key === 'ArrowLeft')
          setLightboxState((s) => (s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null))
        if (e.key === 'ArrowRight')
          setLightboxState((s) => (s ? { ...s, index: (s.index + 1) % s.list.length } : null))
        return
      }
      if (e.key === 'Escape') {
        if (evGalEvent) setEvGalEvent(null)
        if (regEvent) setRegEvent(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxState, evGalEvent, regEvent])

  const openRegisterModal = (ev: DisplayEvent) => {
    setRegEvent(ev)
    setRegReceipt(null)
    setRegError('')
    setRegScreenshot(null)
    setRegCoupon('')
    setRegCustomAnswers({})
    setRegDetail(null)
    if (ev.source === 'backend' && ev.backendId) {
      setRegDetailLoading(true)
      eventsRequest<EventRecord>(`/api/v1/public/events/${encodeURIComponent(ev.backendId)}`)
        .then((detail) => setRegDetail(detail))
        .catch(() => setRegError('Could not load event registration details.'))
        .finally(() => setRegDetailLoading(false))
    }
  }

  const openGalleryModal = (ev: DisplayEvent) => {
    setEvGalEvent(ev)
    setBackendGalleryPhotos([])
    if (ev.source === 'backend' && ev.backendId) {
      setBackendGalleryLoading(true)
      eventsRequest<GalleryItemRecord[]>(`/api/v1/public/gallery?event_id=${encodeURIComponent(ev.backendId)}`)
        .then((items) => {
          const mapped: GalleryPhoto[] = items
            .filter((g) => g.media_type === 'photo' && g.media_url)
            .map((g) => ({
              id: g.id,
              event: 'codecrux2',
              eventLabel: g.album || g.event_title,
              date: new Date(g.created_at).toLocaleDateString(),
              title: g.caption || g.event_title,
              src: eventsApiUrl(g.media_url),
            }))
          setBackendGalleryPhotos(mapped)
        })
        .catch(() => setBackendGalleryPhotos([]))
        .finally(() => setBackendGalleryLoading(false))
    }
  }

  const q = searchQuery.trim().toLowerCase()
  const filteredEvents = allEvents.filter((ev) => {
    const matchKind = eventFilter === 'all' || ev.kind === eventFilter
    const matchQ = !q || `${ev.title} ${ev.desc} ${ev.type} ${ev.date} ${ev.tags.join(' ')}`.toLowerCase().includes(q)
    return matchKind && matchQ
  })
  const filteredPhotos = GALLERY_PHOTOS.filter((p) => {
    const matchCat = galFilter === 'all' || p.event === galFilter
    const matchQ = !q || `${p.title} ${p.eventLabel} ${p.date}`.toLowerCase().includes(q)
    return matchCat && matchQ
  })

  const runCli = (raw: string) => {
    const cmd = raw.trim()
    if (!cmd) return
    if (cmd.toLowerCase() === 'clear') {
      setCliEntries([])
      return
    }
    const res = CLI_RESPONSES[cmd.toLowerCase()] ?? `command not found: ${cmd}\nTry 'help'.`
    setCliEntries((prev) => [...prev, { cmd, res }])
  }

  const handleRegSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!regEvent) return
    setRegError('')
    const fd = new FormData(e.currentTarget)
    const name = String(fd.get('name') ?? '').trim()
    const email = String(fd.get('email') ?? '').trim()
    const phone = String(fd.get('phone') ?? '').trim()
    const teamName = String(fd.get('team_name') ?? '').trim()

    if (regEvent.source === 'backend' && regEvent.backendId) {
      if (regDetail?.is_paid && !regScreenshot) {
        setRegError('Please upload your payment screenshot to complete registration.')
        return
      }
      setRegSubmitting(true)
      try {
        const form = new FormData()
        form.append('full_name', name)
        form.append('email', email)
        form.append('phone', phone)
        form.append('team_name', teamName)
        form.append('team_members_json', '[]')
        form.append('custom_answers_json', JSON.stringify(regCustomAnswers))
        if (regCoupon.trim()) form.append('coupon_code', regCoupon.trim().toUpperCase())
        if (regScreenshot) form.append('screenshot', regScreenshot)

        const res = await eventsUploadForm<{ registration_code?: string; status?: string; message?: string }>(
          `/api/v1/public/events/${encodeURIComponent(regEvent.backendId)}/register`,
          form,
        )
        const passId = res.registration_code ?? 'SUBMITTED'
        const statusText = res.status ? res.status.replace('_', ' ').toUpperCase() : 'UNDER REVIEW'
        setRegReceipt({ passId, name, title: regEvent.title, statusText, isLive: true })
        notify(`Registration submitted · ${passId}`)
      } catch (err) {
        setRegError(err instanceof Error ? err.message : 'Registration failed. Please try again.')
      } finally {
        setRegSubmitting(false)
      }
      return
    }

    const passId = 'VCS-' + Math.random().toString(36).slice(2, 8).toUpperCase()
    setRegReceipt({ passId, name, title: regEvent.title, statusText: 'DEMO PREVIEW', isLive: false })
    notify(`Seat reserved · ${passId}`)
  }

  const handleContactSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const name = String(fd.get('name') ?? '').trim()
    const ref = 'MSG-' + Math.random().toString(36).slice(2, 7).toUpperCase()
    setContactReceipt(`ref_id: ${ref} · Thanks, ${name}. We will reply shortly.`)
    e.currentTarget.reset()
    notify(`Message sent (${ref})`)
  }

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SITE_EMAIL)
      notify(`Copied ${SITE_EMAIL}`)
    } catch {
      notify(SITE_EMAIL)
    }
  }

  const renderPhotoTile = (p: GalleryPhoto, idx: number, list: GalleryPhoto[]) => (
    <button
      key={p.id}
      className="vc-gallery-tile"
      type="button"
      onClick={() => setLightboxState({ list, index: idx })}
      aria-label={`Open photo: ${p.title}`}
    >
      <div className="vc-gallery-art">
        <div className="vc-gallery-art-badge">
          <span>{p.eventLabel}</span>
          <strong>{p.title}</strong>
          {!p.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Add photo in GALLERY_PHOTOS</span>}
        </div>
        {p.src && <img src={p.src} alt={`${p.title} — ${p.eventLabel}`} loading="lazy" />}
      </div>
      <div className="vc-gallery-caption">
        <strong>{p.title}</strong>
        <small>{p.eventLabel}</small>
      </div>
    </button>
  )

  const evModalPhotos =
    evGalEvent?.source === 'backend'
      ? backendGalleryPhotos
      : evGalEvent
        ? GALLERY_PHOTOS.filter((p) => p.event === evGalEvent.galleryKey)
        : []
  const currentLbPhoto = lightboxState ? lightboxState.list[lightboxState.index] : null

  return (
    <div className="vc-site">
      <IntroOverlay />
      <div className="vc-scroll-progress" role="progressbar" aria-label="Scroll progress" aria-valuenow={Math.round(scrollPct * 100)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ transform: `scaleX(${scrollPct})` }} />
      </div>

      <SiteHeader
        scrolled={scrolled}
        activeSection={activeSection}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={() => {
          setEventFilter('all')
          document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' })
        }}
      />

      <main>
        {/* SECTION 1: HERO (exact eyes + PCB + VISION centering) */}
        <section className="vc-hero" id="home">
          <div className="vc-hero-streak" aria-hidden="true" />
          <PcbBackground />

          <aside className="vc-social-rail" aria-label="Social links">
            <div className="vc-social-pill">
              <a href="https://github.com/" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.77-.01 3.15 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" /></svg>
              </a>
              <a href="https://linkedin.com/" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" /></svg>
              </a>
              <a href="https://instagram.com/" target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" y1="6.5" x2="17.51" y2="6.5" /></svg>
              </a>
              <a href="https://discord.com/" target="_blank" rel="noopener noreferrer" aria-label="Discord">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20.32 4.37a19.8 19.8 0 0 0-4.93-1.51.07.07 0 0 0-.08.04c-.21.38-.45.87-.62 1.26a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.26.08.08 0 0 0-.08-.04c-1.7.29-3.36.8-4.93 1.51a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.83 19.83 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42z" /></svg>
              </a>
            </div>
            <div className="vc-rail-stem" aria-hidden="true" />
          </aside>

          <HeroEyes />

          <div className="vc-hero-top">
            <h1 className="vc-hero-headline">
              Build The Future
              <span>With Vision</span>
            </h1>
            <p className="vc-hero-sub">
              The Technical Society of MANIT Bhopal — crafting bold software, algorithms, and AI systems that turn ambitious ideas into reality.
              <span className="mono-tag">// code. collaborate. create.</span>
            </p>
            <div className="vc-hero-cta">
              <a href="#events" className="vc-btn vc-btn-primary">Explore Events →</a>
              <Link to="/recruitment" className="vc-btn vc-btn-ghost">▸ Join Recruitment</Link>
            </div>
          </div>

          <div className="vc-wordmark-wrap">
            <div className="vc-wordmark" aria-label="VISION CSE">
              <span className="l">V</span><span className="l">I</span><span className="l">S</span><span className="l">I</span><span className="l">O</span><span className="l">N</span>
              <span className="vc-cse-chip">CSE</span>
            </div>
            <a href="#about" className="vc-scroll-cue" aria-label="Scroll down to About section">
              <span className="vc-scroll-mouse">↓</span>
              <span>Scroll Down</span>
            </a>
          </div>
        </section>

        {/* SECTION 2: STATS + ABOUT VISION + INTERACTIVE CLI */}
        <section className="vc-section" id="about">
          <div className="vc-container">
            <div className="vc-stats-strip">
              <div className="vc-stat-card"><strong>2<span> / yr</span></strong><small>// flagship_events</small></div>
              <div className="vc-stat-card"><strong>500<span>+</span></strong><small>// student_reach</small></div>
              <div className="vc-stat-card"><strong>3</strong><small>// core_verticals</small></div>
              <div className="vc-stat-card"><strong>Arena</strong><small>// manit_contest_platform</small></div>
            </div>

            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">about vision</div>
                <h2 className="vc-title">The Technical Society of <span className="accent">MANIT Bhopal.</span></h2>
                <p className="vc-sub">Maulana Azad National Institute of Technology, Bhopal — strengthening the institute’s technology and innovation ecosystem.</p>
              </div>
            </div>

            <div className="vc-about-grid">
              <article className="vc-card vc-about-card">
                <h3>Learning beyond the classroom. Building what matters.</h3>
                <p>Vision is the Technical Society of MANIT, Bhopal, dedicated to strengthening the institute’s technology and innovation ecosystem. It brings together students with a shared interest in programming, emerging technologies, research, and problem-solving.</p>
                <p>The society provides a platform for students to learn beyond the classroom, collaborate on technical initiatives, and develop industry-relevant skills through workshops, coding competitions, technical sessions, and hands-on activities.</p>
                <p>Over the years, Vision has contributed to building a strong coding and technical culture at MANIT, creating opportunities for students to interact, compete, learn from experienced professionals, and explore diverse areas of technology.</p>
                <div className="vc-chip-row">
                  <span className="vc-chip">Competitive Programming</span>
                  <span className="vc-chip">Web Development</span>
                  <span className="vc-chip">DSA &amp; Problem Solving</span>
                  <span className="vc-chip">Workshops</span>
                  <span className="vc-chip">Coding Contests</span>
                  <span className="vc-chip">Research &amp; Innovation</span>
                </div>
              </article>

              <div className="vc-card vc-terminal-card">
                <div className="vc-terminal-bar">
                  <span className="vc-t-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span>vision_cse@manit:~</span>
                  <span style={{ marginLeft: 'auto' }}>interactive</span>
                </div>
                <div className="vc-cli-body">
                  <div className="vc-cli-chips">
                    {['whoami', 'ls verticals/', 'events --next', 'contact', 'help', 'clear'].map((cmd) => (
                      <button key={cmd} className="vc-cli-chip" type="button" onClick={() => runCli(cmd)}>{cmd}</button>
                    ))}
                  </div>
                  <div className="vc-cli-output" aria-live="polite">
                    {cliEntries.map((entry, idx) => (
                      <div className="vc-cli-entry" key={idx}>
                        <div className="vc-cli-cmd">$ {entry.cmd}</div>
                        <pre className="vc-cli-res">{entry.res}</pre>
                      </div>
                    ))}
                  </div>
                  <form className="vc-cli-input-row" onSubmit={(e) => { e.preventDefault(); runCli(cliInput); setCliInput('') }}>
                    <span>$</span>
                    <input value={cliInput} onChange={(e) => setCliInput(e.target.value)} placeholder="type a command..." aria-label="Terminal command input" />
                  </form>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: VERTICALS */}
        <section className="vc-section" id="verticals">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">core verticals</div>
                <h2 className="vc-title">Three Tracks. <span className="accent">One Vision.</span></h2>
                <p className="vc-sub">Aligned directly with our recruitment portal — pick your engineering core and expand into partnerships or design craft.</p>
              </div>
            </div>
            <div className="vc-verticals-grid">
              {VERTICALS.map((v) => (
                <article className="vc-card vc-vertical-card" key={v.id}>
                  <div className="vc-v-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      {v.id === 'technical' && <><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></>}
                      {v.id === 'sponsorship' && <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a14 14 0 0 1 0 18" /><path d="M12 3a14 14 0 0 0 0 18" /></>}
                      {v.id === 'design' && <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></>}
                    </svg>
                  </div>
                  <h3>{v.title}</h3>
                  <p>{v.desc}</p>
                  <ul className="vc-v-list">
                    {v.items.map((it) => <li key={it}>{it}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 4: VISION EVENTS (CodeCrux 1.0 & 2.0 always kept + live backend events) */}
        <section className="vc-section" id="events">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">vision events</div>
                <h2 className="vc-title">Our Flagship <span className="accent">Annual Events.</span></h2>
                <p className="vc-sub">CodeCrux 1.0 &amp; 2.0 remain pinned alongside upcoming and live events fetched directly from the Events API.</p>
              </div>
            </div>
            <div className="vc-events-status-line">
              <span className={`vc-events-status-dot ${eventsFeedState === 'offline' ? 'is-offline' : ''}`} />
              {eventsFeedState === 'loading' && <span>Checking live events feed...</span>}
              {eventsFeedState === 'live' && (
                <span>
                  Live feed connected · {(backendEvents?.upcoming.length ?? 0) + (backendEvents?.past.length ?? 0)} backend event(s) synced + CodeCrux 1.0 &amp; 2.0
                </span>
              )}
              {eventsFeedState === 'offline' && (
                <span>Showing cached flagship schedule (Events API offline)</span>
              )}
            </div>
            <div className="vc-filter-bar" role="tablist">
              {([['all', 'All'], ['upcoming', 'Upcoming'], ['completed', 'Past Events']] as const).map(([val, lbl]) => (
                <button key={val} className={`vc-filter-btn ${eventFilter === val ? 'is-active' : ''}`} type="button" onClick={() => setEventFilter(val)}>{lbl}</button>
              ))}
            </div>
            <div className="vc-events-grid">
              {filteredEvents.length === 0 ? (
                <div className="vc-empty">No events matched &ldquo;{searchQuery}&rdquo;. Clear search to view all Vision events.</div>
              ) : filteredEvents.map((ev) => (
                <article className="vc-card vc-event-card" key={ev.id}>
                  {ev.bannerUrl && (
                    <img className="vc-event-banner" src={ev.bannerUrl} alt={`${ev.title} banner`} loading="lazy" />
                  )}
                  <div className="vc-event-top">
                    <span className="vc-event-type">// {ev.type}</span>
                    <span className={`vc-status-badge ${ev.statusClass}`}>{ev.status}</span>
                  </div>
                  <h3>{ev.title}</h3>
                  <div className="vc-event-date"><span>▸ {ev.date}</span><span>▸ {ev.time}</span></div>
                  <p>{ev.desc}</p>
                  <div className="vc-event-tags">
                    {ev.tags.map((t) => <span className="vc-event-tag" key={t}>#{t}</span>)}
                  </div>
                  <div className="vc-event-footer">
                    <span className="vc-event-venue">@ {ev.venue} · {ev.note}</span>
                    {ev.kind === 'upcoming' ? (
                      <button
                        className="vc-btn vc-btn-primary vc-btn-sm"
                        type="button"
                        disabled={ev.source === 'backend' && ev.registrationsAllowed === false}
                        onClick={() => openRegisterModal(ev)}
                      >
                        {ev.source === 'backend' && ev.registrationsAllowed === false ? 'Closed' : 'Register →'}
                      </button>
                    ) : (
                      <button className="vc-btn vc-btn-ghost vc-btn-sm" type="button" onClick={() => openGalleryModal(ev)}>View Gallery →</button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5: PHOTO GALLERY */}
        <section className="vc-section" id="gallery">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">photo gallery</div>
                <h2 className="vc-title">Moments From <span className="accent">Vision CSE.</span></h2>
                <p className="vc-sub">Highlights from CodeCrux 2.0, WebWizards, and campus workshops at MANIT Bhopal. Click any tile to open full view.</p>
              </div>
            </div>
            <div className="vc-filter-bar" role="tablist">
              {([['all', 'All'], ['codecrux2', 'CodeCrux 2.0'], ['webwizards', 'WebWizards'], ['codecrux1', 'CodeCrux 1.0']] as const).map(([val, lbl]) => (
                <button key={val} className={`vc-filter-btn ${galFilter === val ? 'is-active' : ''}`} type="button" onClick={() => setGalFilter(val)}>{lbl}</button>
              ))}
            </div>
            <div className="vc-gallery-grid">
              {filteredPhotos.length === 0 ? (
                <div className="vc-empty">No photos matched this filter.</div>
              ) : filteredPhotos.map((p, i) => renderPhotoTile(p, i, filteredPhotos))}
            </div>
          </div>
        </section>

        <div className="vc-marquee-band" aria-label="Technologies">
          <div className="vc-marquee-track">
            {[...STACK, ...STACK].map((s, i) => <span className="vc-marquee-item" key={i}><i />{s}</span>)}
          </div>
        </div>

        {/* SECTION 6: VISION ARENA */}
        <section className="vc-section" id="arena">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">vision arena</div>
                <h2 className="vc-title">Contests Built for <span className="accent">MANIT Students.</span></h2>
                <p className="vc-sub">Our upcoming in-house Arena platform for competitive coding contests and MCQ assessments — engineered specifically for our campus.</p>
              </div>
            </div>
            <div className="vc-arena-grid">
              <div className="vc-card vc-arena-main">
                <span className="vc-pill-open">● PLANNED · POWERED BY ARENA BACKEND</span>
                <p style={{ margin: 0, color: 'var(--vc-muted)', fontSize: '0.9rem', lineHeight: 1.7 }}>
                  Vision Arena brings timed algorithmic contests, objective CS assessments, and instant leaderboards together on one unified platform built for MANIT Bhopal students.
                </p>
                <div className="vc-arena-features">
                  <div className="vc-arena-feat"><strong>Coding Contests</strong><span>Timed ICPC-style rounds testing DSA, graphs, DP, and problem-solving speed.</span></div>
                  <div className="vc-arena-feat"><strong>MCQ Assessments</strong><span>Core CS quizzes and structured Round-1 technical screening evaluations.</span></div>
                  <div className="vc-arena-feat"><strong>Multi-Language Judge</strong><span>Planned support for C++, Python, Java, and JavaScript submissions.</span></div>
                  <div className="vc-arena-feat"><strong>Live Leaderboards</strong><span>Real-time rank tracking, scoreboards, and post-contest editorials.</span></div>
                </div>
                <div style={{ marginTop: 'auto', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <button className="vc-btn vc-btn-primary" type="button" onClick={() => notify('Vision Arena contests for MANIT students launching soon.')}>Enter Arena →</button>
                  <a href="#contact" className="vc-btn vc-btn-ghost">Get Contest Alerts</a>
                </div>
              </div>
              <aside className="vc-card vc-arena-board" aria-label="Arena leaderboard preview">
                <div className="vc-arena-board-head">
                  <strong>// arena_preview.json</strong>
                  <span>DEMO STANDINGS</span>
                </div>
                {ARENA_STANDINGS.map((row) => (
                  <div className="vc-lb-row" key={row.rank}>
                    <span className="rank">{row.rank}</span>
                    <span className="handle">{row.handle}</span>
                    <span className="pts">{row.solved}</span>
                    <span className="badge-s">{row.status}</span>
                  </div>
                ))}
                <p style={{ margin: 'auto 0 0', fontFamily: 'var(--vc-font-mono)', fontSize: '0.68rem', color: 'var(--vc-muted-dim)' }}>
                  &gt; Wire directly to the Vision CSE Arena backend when deployed.
                </p>
              </aside>
            </div>
          </div>
        </section>

        {/* SECTION 7: DEDICATED PAGES (Team & Recruitment) */}
        <section className="vc-section" id="portals">
          <div className="vc-container">
            <div className="vc-portal-grid">
              <article className="vc-card vc-portal-card">
                <span className="vc-pill-open">● SEPARATE PAGE</span>
                <h3>Meet the Core Team</h3>
                <p>Explore the leads, technical developers, designers, and sponsorship coordinators powering Vision CSE across MANIT Bhopal.</p>
                <Link to="/team" className="vc-btn vc-btn-primary">Open Team Page →</Link>
              </article>
              <article className="vc-card vc-portal-card">
                <span className={RECRUITMENT_OPEN ? 'vc-pill-open' : 'vc-pill-warn'}>
                  {RECRUITMENT_OPEN ? '● APPLICATIONS OPEN' : '● NOT STARTED YET'}
                </span>
                <h3>Society Recruitment</h3>
                <p>
                  {RECRUITMENT_OPEN
                    ? 'Recruitment is now live for CSE & MDS branches. Submit your application on the recruitment portal.'
                    : 'Recruitment for CSE & MDS branches has not started yet. View the verticals, selection steps, and get notified when forms open.'}
                </p>
                <Link to="/recruitment" className="vc-btn vc-btn-ghost">Open Recruitment Page →</Link>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 8: FAQ */}
        <section className="vc-section" id="faq">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">faq</div>
                <h2 className="vc-title">Quick <span className="accent">Answers.</span></h2>
              </div>
            </div>
            <div className="vc-faq-list">
              {FAQS.map((item, i) => (
                <div className="vc-faq-item" key={item.q} data-open={openFaq === i}>
                  <button className="vc-faq-trigger" type="button" aria-expanded={openFaq === i} onClick={() => setOpenFaq(openFaq === i ? null : i)}>
                    <span>{item.q}</span>
                    <span className="vc-faq-plus" aria-hidden="true">+</span>
                  </button>
                  <div className="vc-faq-body"><div className="vc-faq-body-inner"><p>{item.a}</p></div></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 9: CONTACT */}
        <section className="vc-section" id="contact">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">contact</div>
                <h2 className="vc-title">Let’s Build <span className="accent">Together.</span></h2>
                <p className="vc-sub">Reach out for event support, sponsorships, speaker talks, or recruitment questions.</p>
              </div>
            </div>
            <div className="vc-contact-grid">
              <div className="vc-card vc-contact-info">
                <div className="vc-contact-row">
                  <div className="vc-c-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <small>EMAIL</small>
                    <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
                  </div>
                  <button className="vc-copy-btn" type="button" onClick={copyEmail}>COPY</button>
                </div>
                <div className="vc-contact-row">
                  <div className="vc-c-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>
                  </div>
                  <div>
                    <small>CAMPUS HQ</small>
                    <strong>Dept. of CSE, MANIT Bhopal<br />Link Road No. 3, Bhopal (M.P.) — 462003</strong>
                  </div>
                </div>
                <div className="vc-contact-row">
                  <div className="vc-c-icon" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                  </div>
                  <div>
                    <small>SESSIONS</small>
                    <strong>Auditorium &amp; CSE Seminar Hall · MANIT Bhopal</strong>
                  </div>
                </div>
                <div className="vc-social-grid">
                  <a className="vc-social-tile" href="https://github.com/" target="_blank" rel="noopener noreferrer">GitHub</a>
                  <a className="vc-social-tile" href="https://linkedin.com/" target="_blank" rel="noopener noreferrer">LinkedIn</a>
                  <a className="vc-social-tile" href="https://instagram.com/" target="_blank" rel="noopener noreferrer">Instagram</a>
                  <a className="vc-social-tile" href="https://discord.com/" target="_blank" rel="noopener noreferrer">Discord</a>
                </div>
              </div>

              <form className="vc-card vc-contact-form" onSubmit={handleContactSubmit}>
                <div className="vc-form-row-2">
                  <div className="vc-field"><label htmlFor="vc-cname">name <b>*</b></label><input id="vc-cname" name="name" type="text" required placeholder="Aarav Sharma" /></div>
                  <div className="vc-field"><label htmlFor="vc-cemail">email <b>*</b></label><input id="vc-cemail" name="email" type="email" required placeholder="you@domain.com" /></div>
                </div>
                <div className="vc-field">
                  <label htmlFor="vc-ctopic">topic <b>*</b></label>
                  <select id="vc-ctopic" name="topic" required defaultValue="">
                    <option value="" disabled>Select a topic</option>
                    <option>Recruitment Query</option>
                    <option>Event Registration / Support</option>
                    <option>Sponsorship / Partnership</option>
                    <option>Speaker / Workshop Proposal</option>
                    <option>General Inquiry</option>
                  </select>
                </div>
                <div className="vc-field"><label htmlFor="vc-cmsg">message <b>*</b></label><textarea id="vc-cmsg" name="message" required placeholder="Tell us how we can help..." /></div>
                <button className="vc-btn vc-btn-primary" type="submit">Send Message →</button>
                {contactReceipt && <div className="vc-receipt" role="status"><strong>✓ message transmitted</strong><div>{contactReceipt}</div></div>}
              </form>
            </div>
          </div>
        </section>
      </main>

      <footer className="vc-footer">
        <div className="vc-container">
          <div className="vc-footer-top">
            <div className="vc-footer-brand">
              <a href="#home" className="vc-brand"><img className="vc-brand-logo" src="/graphics/vision-mark.svg" alt="Vision CSE logo" /><span className="vc-brand-word">VISION</span></a>
              <p>The Technical Society of MANIT Bhopal. Building builders through code, collaboration, AI research, and bold design.</p>
            </div>
            <div className="vc-footer-col">
              <h4>// navigate</h4>
              <ul>
                <li><a href="#about">About</a></li>
                <li><a href="#events">Events</a></li>
                <li><a href="#gallery">Photo Gallery</a></li>
                <li><a href="#arena">Vision Arena</a></li>
                <li><a href="#faq">FAQ</a></li>
              </ul>
            </div>
            <div className="vc-footer-col">
              <h4>// connect</h4>
              <ul>
                <li><Link to="/team">Core Team</Link></li>
                <li><Link to="/recruitment">Recruitment {RECRUITMENT_OPEN ? '(Open)' : '(Not Started)'}</Link></li>
                <li><a href="#contact">Contact</a></li>
                <li><a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a></li>
              </ul>
            </div>
          </div>
          <div className="vc-footer-bottom">
            <span>© {new Date().getFullYear()} Vision CSE — MANIT Bhopal.</span>
            <button className="vc-easter-egg" type="button" onClick={() => notify('> sudo make it happen — access granted.')}>&gt; sudo make it happen</button>
          </div>
        </div>
      </footer>

      {/* Event Registration Modal */}
      {regEvent && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setRegEvent(null) }}>
          <div className="vc-modal-panel">
            <div className="vc-terminal-bar">
              <span className="vc-t-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>{regEvent.source === 'backend' ? 'event_register_live.sh' : 'event_register.sh'}</span>
              <button className="vc-modal-close" type="button" onClick={() => setRegEvent(null)} aria-label="Close modal">✕</button>
            </div>
            <div className="vc-modal-body">
              <h3>{regEvent.title}</h3>
              <p>{regEvent.date} · {regEvent.time} · {regEvent.venue}</p>
              {regReceipt ? (
                <div className="vc-receipt">
                  <strong>✓ {regReceipt.isLive ? 'registration submitted' : 'registration confirmed'}</strong>
                  <div style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{`pass_id: ${regReceipt.passId}\nattendee: ${regReceipt.name}\nevent: ${regReceipt.title}\nstatus: ${regReceipt.statusText}`}</div>
                  <div style={{ color: 'var(--vc-muted-dim)', fontSize: '0.68rem', marginTop: 6 }}>
                    {regReceipt.isLive
                      ? 'Saved in the Events backend. Check your email once verified.'
                      : 'Demo preview — Events API offline.'}
                  </div>
                </div>
              ) : regDetailLoading ? (
                <p>Loading event details...</p>
              ) : (
                <form onSubmit={handleRegSubmit} style={{ display: 'grid', gap: 14 }}>
                  <div className="vc-field"><label htmlFor="vc-rname">full_name <b>*</b></label><input id="vc-rname" name="name" type="text" required placeholder="Your full name" /></div>
                  <div className="vc-form-row-2">
                    <div className="vc-field"><label htmlFor="vc-rem">email <b>*</b></label><input id="vc-rem" name="email" type="email" required placeholder="student@manit.ac.in" /></div>
                    <div className="vc-field"><label htmlFor="vc-rph">phone {regEvent.source === 'backend' ? <b>*</b> : ''}</label><input id="vc-rph" name="phone" type="tel" required={regEvent.source === 'backend'} placeholder="+91 9876543210" /></div>
                  </div>
                  {(regDetail?.registration_mode === 'team' || regEvent.registrationMode === 'team') && (
                    <div className="vc-field"><label htmlFor="vc-rteam">team_name <b>*</b></label><input id="vc-rteam" name="team_name" type="text" required placeholder="Your team name" /></div>
                  )}
                  {regDetail?.custom_fields?.map((cf) => (
                    <div className="vc-field" key={cf.key}>
                      <label htmlFor={`vc-cf-${cf.key}`}>{cf.label.toLowerCase()} {cf.required && <b>*</b>}</label>
                      {cf.type === 'select' ? (
                        <select
                          id={`vc-cf-${cf.key}`}
                          required={cf.required}
                          value={String(regCustomAnswers[cf.key] ?? '')}
                          onChange={(e) => setRegCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                        >
                          <option value="">Select</option>
                          {cf.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      ) : cf.type === 'textarea' ? (
                        <textarea
                          id={`vc-cf-${cf.key}`}
                          required={cf.required}
                          value={String(regCustomAnswers[cf.key] ?? '')}
                          onChange={(e) => setRegCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                        />
                      ) : cf.type === 'checkbox' ? (
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem', color: 'var(--vc-text)' }}>
                          <input
                            type="checkbox"
                            style={{ width: 'auto', height: 'auto' }}
                            required={cf.required}
                            checked={Boolean(regCustomAnswers[cf.key])}
                            onChange={(e) => setRegCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.checked }))}
                          />
                          <span>Yes</span>
                        </label>
                      ) : (
                        <input
                          id={`vc-cf-${cf.key}`}
                          type={cf.type === 'number' || cf.type === 'email' || cf.type === 'url' ? cf.type : 'text'}
                          required={cf.required}
                          value={String(regCustomAnswers[cf.key] ?? '')}
                          onChange={(e) => setRegCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))}
                        />
                      )}
                    </div>
                  ))}
                  {regDetail?.is_paid && (
                    <>
                      <div className="vc-receipt" style={{ display: 'grid', gap: 8 }}>
                        <strong>Fee: ₹{regDetail.fee_inr}{regDetail.upi_id ? ` · UPI: ${regDetail.upi_id}` : ''}</strong>
                        {regDetail.upi_qr_url && (
                          <img
                            src={eventsApiUrl(regDetail.upi_qr_url)}
                            alt="UPI QR code"
                            style={{ width: 150, height: 150, objectFit: 'contain', borderRadius: 8, background: '#fff', padding: 6 }}
                          />
                        )}
                      </div>
                      <div className="vc-form-row-2">
                        <div className="vc-field">
                          <label htmlFor="vc-rcoupon">coupon_code</label>
                          <input id="vc-rcoupon" type="text" value={regCoupon} onChange={(e) => setRegCoupon(e.target.value)} placeholder="Optional" />
                        </div>
                        <div className="vc-field">
                          <label htmlFor="vc-rshot">payment_screenshot <b>*</b></label>
                          <input id="vc-rshot" type="file" accept="image/png,image/jpeg,image/webp" required onChange={(e) => setRegScreenshot(e.target.files?.[0] ?? null)} />
                        </div>
                      </div>
                    </>
                  )}
                  {regError && <div className="vc-admin-alert is-error" role="alert">{regError}</div>}
                  <button className="vc-btn vc-btn-primary" type="submit" disabled={regSubmitting}>
                    {regSubmitting ? 'Submitting...' : 'Confirm Seat →'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Event Gallery Modal */}
      {evGalEvent && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setEvGalEvent(null) }}>
          <div className="vc-modal-panel lg">
            <div className="vc-terminal-bar">
              <span className="vc-t-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>event_gallery.sh</span>
              <button className="vc-modal-close" type="button" onClick={() => setEvGalEvent(null)} aria-label="Close gallery">✕</button>
            </div>
            <div className="vc-modal-body">
              <h3>{evGalEvent.title} — Photo Gallery</h3>
              <p>{evGalEvent.date} · {evGalEvent.venue} ({evModalPhotos.length} photos)</p>
              {backendGalleryLoading ? (
                <p>Loading published gallery...</p>
              ) : evModalPhotos.length === 0 ? (
                <p style={{ color: 'var(--vc-muted-dim)' }}>No published photos for this event yet.</p>
              ) : (
                <div className="vc-ev-gal-grid">{evModalPhotos.map((p, i) => renderPhotoTile(p, i, evModalPhotos))}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {currentLbPhoto && lightboxState && (
        <div className="vc-lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={(e) => { if (e.target === e.currentTarget) setLightboxState(null) }}>
          <div className="vc-lb-inner">
            <div className="vc-lb-stage">
              <div className="vc-gallery-art">
                <div className="vc-gallery-art-badge">
                  <span>{currentLbPhoto.eventLabel} · {currentLbPhoto.date}</span>
                  <strong style={{ fontSize: '1.4rem' }}>{currentLbPhoto.title}</strong>
                  {!currentLbPhoto.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Drop your real .jpg into frontend/public/photos/ and set src in siteData.ts</span>}
                </div>
                {currentLbPhoto.src && <img src={currentLbPhoto.src} alt={currentLbPhoto.title} />}
              </div>
            </div>
            <div className="vc-lb-bar">
              <div>
                <strong>{currentLbPhoto.title}</strong><br />
                <span>{currentLbPhoto.eventLabel} · {currentLbPhoto.date} ({lightboxState.index + 1} / {lightboxState.list.length})</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="vc-btn vc-btn-ghost vc-btn-sm" type="button" onClick={() => setLightboxState((s) => s ? { ...s, index: (s.index - 1 + s.list.length) % s.list.length } : null)}>← Prev</button>
                <button className="vc-btn vc-btn-ghost vc-btn-sm" type="button" onClick={() => setLightboxState((s) => s ? { ...s, index: (s.index + 1) % s.list.length } : null)}>Next →</button>
                <button className="vc-btn vc-btn-primary vc-btn-sm" type="button" onClick={() => setLightboxState(null)}>Close ✕</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="vc-toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  )
}
