import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RECRUITMENT_OPEN, SITE_EMAIL, SITE_INSTAGRAM_URL, SITE_LINKEDIN_URL } from '../../../config/siteConfig'
import { eventsApiUrl, eventsRequest } from '../../events/lib/eventsApi'
import type { PublicEventCard, PublicEventsResponse } from '../../events/lib/eventsTypes'
import {
  ARENA_STANDINGS,
  CLI_RESPONSES,
  EVENTS,
  FAQS,
  GALLERY_PHOTOS,
  STACK,
  TEAM,
  VERTICALS,
  type GalleryPhoto,
  type VisionEvent,
} from '../data/siteData'
import HeroEyes from '../components/HeroEyes'
import IntroOverlay from '../components/IntroOverlay'
import PcbBackground from '../components/PcbBackground'
import SiteHeader from '../components/SiteHeader'
import '../styles/home.css'
import '../styles/placements.css'
import '../../events/styles/manitRegister.css'

interface DisplayEvent extends VisionEvent {
  source: 'static' | 'backend'
  backendId?: string
  bannerUrl?: string | null
  isPaid?: boolean
  feeInr?: number
  teamRegistrationEnabled?: boolean
  teamFeeInr?: number
  maxTeamSize?: number
  freeForManit?: boolean
  manitRegisterPath?: string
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
    card.team_registration_enabled ? `Team of ${Math.max(2, card.max_team_size || 3)}` : 'Individual',
  ]
  if (card.is_active) tags.push('Featured')

  return {
    id: `BE-${card.id}`,
    backendId: card.id,
    source: 'backend',
    galleryKey: 'codecrux2',
    title: card.title,
    kind: isPast ? 'completed' : 'upcoming',
    type: isPast ? 'PAST EVENT' : card.status.replace('_', ' ').toUpperCase(),
    status: badge.label,
    statusClass: badge.cls,
    date: card.event_date || 'Date TBA',
    time: card.event_time || 'Time TBA',
    venue: card.venue || 'MANIT Bhopal',
    desc: card.summary || 'Official Vision CSE event — open details to register or view highlights.',
    tags,
    note: card.is_paid
      ? card.team_registration_enabled
        ? `Single: ₹${card.fee_inr} · Team(${Math.max(2, card.max_team_size || 3)}): ₹${card.team_fee_inr > 0 ? card.team_fee_inr : card.fee_inr}`
        : `Fee: ₹${card.fee_inr}`
      : 'Free entry',
    bannerUrl: card.banner_url ? eventsApiUrl(card.banner_url) : null,
    isPaid: card.is_paid,
    feeInr: card.fee_inr,
    teamRegistrationEnabled: card.team_registration_enabled,
    teamFeeInr: card.team_fee_inr,
    maxTeamSize: card.max_team_size,
    freeForManit: card.free_for_manit,
    manitRegisterPath: card.manit_register_path || `/events/${card.id}/register/manit`,
    registrationMode: card.registration_mode,
    registrationsAllowed: !isPast && card.status !== 'closed',
  }
}

export default function HomePage() {
  const navigate = useNavigate()
  const [scrollPct, setScrollPct] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState('#home')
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

  // Offline fallback notice modal (live events navigate directly to /events/:id/register)
  const [offlineEventTitle, setOfflineEventTitle] = useState<string | null>(null)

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
    const ids = ['home', 'placements', 'events', 'about', 'verticals', 'gallery', 'portals', 'arena', 'faq', 'contact']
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
        if (offlineEventTitle) setOfflineEventTitle(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxState, offlineEventTitle])

  const openRegisterModal = (ev: DisplayEvent) => {
    if (ev.source === 'backend' && ev.backendId) {
      navigate(`/events/${encodeURIComponent(ev.backendId)}/register`)
      return
    }
    setOfflineEventTitle(ev.title)
  }

  const openGalleryPage = (ev: DisplayEvent) => {
    const targetId = ev.source === 'backend' && ev.backendId ? ev.backendId : ev.id
    navigate(`/events/${encodeURIComponent(targetId)}/gallery`)
  }

  const q = searchQuery.trim().toLowerCase()
  const matchesQuery = (ev: DisplayEvent) =>
    !q || `${ev.title} ${ev.desc} ${ev.type} ${ev.date} ${ev.tags.join(' ')}`.toLowerCase().includes(q)

  const upcomingEvents = allEvents.filter((ev) => ev.kind === 'upcoming' && matchesQuery(ev))
  const pastEvents = allEvents.filter((ev) => ev.kind === 'completed' && matchesQuery(ev))

  const placementStats = useMemo(() => {
    const fourthYear = TEAM.filter((m) => m.year === '4th Year')
    const placedCount = fourthYear.filter((m) => Boolean(m.placement)).length
    const internCount = TEAM.filter((m) => Boolean(m.intern)).length
    const icpcCount = TEAM.filter((m) => (m.achievements || '').toLowerCase().includes('icpc')).length

    const companyCounts = new Map<string, number>()
    const bump = (raw?: string) => {
      if (!raw) return
      const name = raw.replace(/\s*\(upcoming\)\s*/i, '').trim()
      if (!name) return
      companyCounts.set(name, (companyCounts.get(name) ?? 0) + 1)
    }
    for (const m of TEAM) {
      bump(m.placement)
      bump(m.intern)
    }
    const companies = Array.from(companyCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

    return {
      totalFourthYear: fourthYear.length,
      placedCount,
      internCount,
      companyCount: companies.length,
      icpcCount,
      companies,
    }
  }, [])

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

  const handleContactSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const name = String(fd.get('name') ?? '').trim()
    const email = String(fd.get('email') ?? '').trim()
    const topic = String(fd.get('topic') ?? 'General Inquiry').trim()
    const message = String(fd.get('message') ?? '').trim()
    const subject = encodeURIComponent(`[Vision CSE] ${topic} — ${name}`)
    const body = encodeURIComponent(`Name: ${name}\nEmail: ${email}\nTopic: ${topic}\n\n${message}`)
    window.location.href = `mailto:${SITE_EMAIL}?subject=${subject}&body=${body}`
    setContactReceipt(`Opening your email app addressed to ${SITE_EMAIL}. If it didn't open, copy the email address above and send us your message directly.`)
    e.currentTarget.reset()
    notify(`Draft ready for ${SITE_EMAIL}`)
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
          {!p.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>}
        </div>
        {p.src && <img src={p.src} alt={`${p.title} — ${p.eventLabel}`} loading="lazy" />}
      </div>
      <div className="vc-gallery-caption">
        <strong>{p.title}</strong>
        <small>{p.eventLabel}</small>
      </div>
    </button>
  )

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
              <a href={SITE_LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" /></svg>
              </a>
              <a href={SITE_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Instagram">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" y1="6.5" x2="17.51" y2="6.5" /></svg>
              </a>
              <a href={`mailto:${SITE_EMAIL}`} aria-label={`Email ${SITE_EMAIL}`} title={SITE_EMAIL}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
              </a>
            </div>
            <div className="vc-rail-stem" aria-hidden="true" />
          </aside>

          <HeroEyes />

          <div className="vc-hero-top">
            <h1 className="vc-hero-headline">
              Learn. Build.
              <span>Compete. Succeed.</span>
            </h1>
            <p className="vc-hero-sub">
              The student-driven technical society of the CSE Department at MANIT Bhopal — building strong coding foundations through workshops, contests, AI competitions, and WhatsApp guidance.
              <span className="mono-tag">// Dept. of CSE · MANIT Bhopal</span>
            </p>
            <div className="vc-hero-cta">
              <a href="#events" className="vc-btn vc-btn-primary">Explore Events →</a>
              <a href="#arena" className="vc-btn vc-btn-ghost">▸ Vision Arena</a>
            </div>
          </div>

          <div className="vc-wordmark-wrap">
            <div className="vc-wordmark" aria-label="VISION CSE">
              <span className="l">V</span><span className="l">I</span><span className="l">S</span><span className="l">I</span><span className="l">O</span><span className="l">N</span>
              <span className="vc-cse-chip">CSE</span>
            </div>
            <a href="#placements" className="vc-scroll-cue" aria-label="Scroll down to Stats & Placements">
              <span className="vc-scroll-mouse">↓</span>
              <span>Scroll Down</span>
            </a>
          </div>
        </section>

        {/* SECTION 2: STATS & PLACEMENTS */}
        <section className="vc-section" id="placements">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">stats &amp; placements</div>
                <h2 className="vc-title">Built on Campus. <span className="accent">Hired Everywhere.</span></h2>
                <p className="vc-sub">Real outcomes from Vision CSE’s active 4th-year and 3rd-year members across product, silicon, fintech, and competitive programming.</p>
              </div>
              <Link to="/team" className="vc-btn vc-btn-primary vc-btn-sm">Meet All {TEAM.length} Members →</Link>
            </div>

            <div className="vc-pl-kpis">
              <div className="vc-pl-kpi">
                <strong>{placementStats.placedCount}<span> / {placementStats.totalFourthYear}</span></strong>
                <b>Final-Year Placed</b>
                <small>// batch_2027_offers</small>
              </div>
              <div className="vc-pl-kpi">
                <strong>{placementStats.internCount}<span>+</span></strong>
                <b>Internships Secured</b>
                <small>// 3rd_and_4th_year</small>
              </div>
              <div className="vc-pl-kpi">
                <strong>{placementStats.companyCount}</strong>
                <b>Hiring Companies</b>
                <small>// product_silicon_fintech</small>
              </div>
              <div className="vc-pl-kpi">
                <strong>{placementStats.icpcCount}</strong>
                <b>ICPC Regionalists</b>
                <small>// active_3rd_year_squad</small>
              </div>
            </div>

            <div className="vc-pl-companies">
              <div className="vc-pl-companies-head">
                <span>● Where Vision CSE Members Ship</span>
                <small style={{ fontFamily: 'var(--vc-font-mono)', fontSize: '0.68rem', color: 'var(--vc-muted)' }}>
                  Total placements &amp; internships combined
                </small>
              </div>
              <div className="vc-pl-company-grid">
                {placementStats.companies.map((c) => (
                  <span className="vc-pl-company" key={c.name}>
                    {c.name}
                    {c.count > 1 && <span className="vc-pl-count">×{c.count}</span>}
                  </span>
                ))}
              </div>
            </div>

            <div className="vc-pl-spotlights">
              <article className="vc-card vc-pl-spot">
                <small>// product &amp; silicon</small>
                <h3>Global Engineering Teams</h3>
                <p>Members have landed offers and internships at Microsoft, Amazon, Goldman Sachs, PayPal, Visa, Qualcomm, Texas Instruments, Mastercard, Myntra, Barclays, and Schrödinger.</p>
              </article>
              <article className="vc-card vc-pl-spot">
                <small>// competitive edge</small>
                <h3>Algorithmic Powerhouse</h3>
                <p>3 ICPC Regionalists, LeetCode Knight (2095 max rating), Codeforces Specialists (up to 1508), CodeChef 3★ coders, and JPMC / CIIS Hackathon finalists.</p>
              </article>
              <article className="vc-card vc-pl-spot">
                <small>// academic standouts</small>
                <h3>Excellence Beyond Contests</h3>
                <p>Department toppers including 9.82 SGPA (4th Sem CSE), 9.81 CGPA (highest in 3rd Year), and a perfect 10.0 SGPA alongside active society leadership.</p>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 3: UPCOMING EVENTS */}
        <section className="vc-section" id="events">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">upcoming events</div>
                <h2 className="vc-title">What’s Coming <span className="accent">Next.</span></h2>
                <p className="vc-sub">Hands-on workshops, hackathons, and coding competitions — open for MANIT and outside college students.</p>
              </div>
              <a href="#gallery" className="vc-btn vc-btn-ghost vc-btn-sm">View Past Events →</a>
            </div>
            <div className="vc-events-grid">
              {upcomingEvents.length === 0 ? (
                <div className="vc-empty">
                  {q
                    ? `No upcoming events matched “${searchQuery}”.`
                    : 'No upcoming events open right now — check out our past events & photos below!'}
                </div>
              ) : upcomingEvents.map((ev) => (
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
                    <button
                      className="vc-btn vc-btn-primary vc-btn-sm"
                      type="button"
                      disabled={ev.source === 'backend' && ev.registrationsAllowed === false}
                      onClick={() => openRegisterModal(ev)}
                    >
                      {ev.source === 'backend' && ev.registrationsAllowed === false ? 'Closed' : 'Register →'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 4: ABOUT VISION + INTERACTIVE CLI */}
        <section className="vc-section" id="about">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">about vision cse</div>
                <h2 className="vc-title">Department of CSE Society, <span className="accent">MANIT Bhopal.</span></h2>
                <p className="vc-sub">Student-driven excellence in programming, software development, competitive coding, and emerging technologies.</p>
              </div>
            </div>

            <div className="vc-about-grid">
              <article className="vc-card vc-about-card">
                <h3>Practical learning. Industry-ready engineering.</h3>
                <p>Vision CSE is a student-driven technical society of the Computer Science &amp; Engineering Department at MANIT Bhopal, dedicated to fostering excellence in programming, software development, competitive coding, and emerging technologies.</p>
                <p>Throughout the semester, the society organizes hands-on workshops, coding challenges, AI-based competitions, and technical sessions that encourage practical learning, innovation, collaboration, and industry-oriented skill development.</p>
                <p>Going forward, Vision CSE is also hosting regular coding contests exclusively for MANIT students along with active peer and senior guidance on WhatsApp to support every step of your technical journey.</p>
                <div className="vc-chip-row">
                  <span className="vc-chip">Programming &amp; DSA</span>
                  <span className="vc-chip">Software Development</span>
                  <span className="vc-chip">Competitive Coding</span>
                  <span className="vc-chip">AI Competitions</span>
                  <span className="vc-chip">MANIT Contests</span>
                  <span className="vc-chip">WhatsApp Guidance</span>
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
                    {['whoami', 'ls verticals/', 'events --next', 'guidance', 'contact', 'help', 'clear'].map((cmd) => (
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

            <article className="vc-card vc-objectives-card">
              <div className="vc-objectives-head">
                <div>
                  <div className="vc-kicker">our objectives</div>
                  <h3>Preparing Students for Internships, Placements &amp; Real-World Software</h3>
                  <p>Our activities are designed to strengthen technical foundations through hands-on workshops, coding challenges, AI-based competitions, and interactive learning sessions.</p>
                </div>
              </div>
              <div className="vc-objectives-grid">
                <div className="vc-obj-item">
                  <strong>Problem Solving &amp; Logic</strong>
                  <span>Build strong algorithmic intuition through DSA practice, competitive coding, and regular MANIT contests.</span>
                </div>
                <div className="vc-obj-item">
                  <strong>Internships &amp; Placements</strong>
                  <span>Sharpen interview readiness, coding speed, and industry-oriented skills alongside guided preparation.</span>
                </div>
                <div className="vc-obj-item">
                  <strong>Practical Implementation</strong>
                  <span>Learn by building in hands-on workshops, real-world software dev sessions, and AI-based competitions.</span>
                </div>
                <div className="vc-obj-item">
                  <strong>Teamwork &amp; Guidance</strong>
                  <span>Collaborate with peers and get continuous doubt-solving and career guidance on WhatsApp.</span>
                </div>
              </div>
            </article>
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

        {/* SECTION 6: PAST EVENTS & PHOTO GALLERY */}
        <section className="vc-section" id="gallery">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">past events &amp; gallery</div>
                <h2 className="vc-title">Moments From <span className="accent">Vision CSE.</span></h2>
                <p className="vc-sub">Explore event details, highlights, and photo galleries from CodeCrux 2.0, WebWizards, and past campus editions.</p>
              </div>
            </div>

            {pastEvents.length > 0 && (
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
                    <div className="vc-event-date"><span>▸ {ev.date}</span><span>▸ {ev.time}</span></div>
                    <p>{ev.desc}</p>
                    <div className="vc-event-tags">
                      {ev.tags.map((t) => <span className="vc-event-tag" key={t}>#{t}</span>)}
                    </div>
                    <div className="vc-event-footer">
                      <span className="vc-event-venue">@ {ev.venue}</span>
                      <button className="vc-btn vc-btn-ghost vc-btn-sm" type="button" onClick={() => openGalleryPage(ev)}>View Gallery →</button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <div className="vc-filter-bar" role="tablist">
              {([['all', 'All Photos'], ['codecrux2', 'CodeCrux 2.0'], ['webwizards', 'WebWizards'], ['codecrux1', 'CodeCrux 1.0']] as const).map(([val, lbl]) => (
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

        {/* SECTION 7: TEAM & RECRUITMENT */}
        <section className="vc-section" id="portals">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">people &amp; joining</div>
                <h2 className="vc-title">Team &amp; <span className="accent">Recruitment.</span></h2>
                <p className="vc-sub">Meet the students powering Vision CSE or check recruitment status for upcoming drives.</p>
              </div>
            </div>
            <div className="vc-portal-grid">
              <article className="vc-card vc-portal-card">
                <span className="vc-pill-open">● {TEAM.length} ACTIVE MEMBERS</span>
                <h3>Meet the Team</h3>
                <p>Explore our 4th-year placed seniors, 3rd-year heads &amp; executives, their internships, placements, and competitive achievements.</p>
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

        {/* VISION ARENA (PRESERVED #arena ANCHOR) */}
        <section className="vc-section" id="arena">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">contests &amp; guidance</div>
                <h2 className="vc-title">Regular Contests &amp; <span className="accent">WhatsApp Guidance.</span></h2>
                <p className="vc-sub">From now on, Vision CSE conducts coding contests for MANIT Bhopal students and provides active mentorship right on WhatsApp.</p>
              </div>
            </div>
            <div className="vc-arena-grid">
              <div className="vc-card vc-arena-main">
                <span className="vc-pill-open">● COMING SOON</span>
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
                  <span>PREVIEW</span>
                </div>
                {ARENA_STANDINGS.map((row) => (
                  <div className="vc-lb-row" key={row.rank}>
                    <span className="rank">{row.rank}</span>
                    <span className="handle">{row.handle}</span>
                    <span className="pts">{row.solved}</span>
                    <span className="badge-s">{row.status}</span>
                  </div>
                ))}
              </aside>
            </div>

            <article className="vc-card vc-whatsapp-card">
              <div>
                <span className="vc-pill-open">● MANIT STUDENTS ONLY</span>
                <h3>Direct Guidance on WhatsApp</h3>
                <p>Our official Vision CSE WhatsApp community is reserved exclusively for MANIT Bhopal students for contest announcements, post-contest editorials, DSA &amp; development doubts, and placement guidance. Invite links are shared internally on campus — never posted publicly.</p>
              </div>
              <a href="#contact" className="vc-btn vc-btn-ghost">
                Contact Society →
              </a>
            </article>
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
                  <a className="vc-social-tile" href={SITE_LINKEDIN_URL} target="_blank" rel="noopener noreferrer">LinkedIn</a>
                  <a className="vc-social-tile" href={SITE_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">Instagram</a>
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
                {contactReceipt && <div className="vc-receipt" role="status"><strong>✓ ready to send</strong><div>{contactReceipt}</div></div>}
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
                <li><a href="#placements">Placements</a></li>
                <li><a href="#events">Events</a></li>
                <li><a href="#about">About</a></li>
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

      {/* Offline API notice (shown only if clicking a cached fallback card while backend is down) */}
      {offlineEventTitle && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setOfflineEventTitle(null) }}>
          <div className="vc-modal-panel">
            <div className="vc-terminal-bar">
              <span className="vc-t-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>events_api_offline.sh</span>
              <button className="vc-modal-close" type="button" onClick={() => setOfflineEventTitle(null)} aria-label="Close modal">✕</button>
            </div>
            <div className="vc-modal-body">
              <h3>{offlineEventTitle}</h3>
              <div className="vc-admin-alert is-error" role="alert">
                Registration is temporarily unavailable right now. Please check back shortly.
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="vc-btn vc-btn-primary vc-btn-sm" onClick={() => setOfflineEventTitle(null)}>
                  Close
                </button>
              </div>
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
                  {!currentLbPhoto.src && <span style={{ color: 'var(--vc-muted-dim)' }}>Photo coming soon</span>}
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
