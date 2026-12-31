import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RECRUITMENT_OPEN, SITE_ARENA_URL, SITE_EMAIL, SITE_INSTAGRAM_URL, SITE_LINKEDIN_URL, SITE_WHATSAPP_CHANNEL_URL } from '../../../config/siteConfig'
import { usePageSeo } from '../../../utils/usePageSeo'
import { eventsApiUrl, eventsRequest } from '../../events/lib/eventsApi'
import { useEventsUserAuth } from '../../events/context/EventsUserAuthContext'
import type { PublicEventCard, PublicEventsResponse } from '../../events/lib/eventsTypes'
import {
  ARENA_STANDINGS,
  CLI_RESPONSES,
  EVENTS,
  FAQS,
  STACK,
  TEAM,
  VERTICALS,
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
  regState?: 'open' | 'not_started' | 'closed'
}

const STATIC_PAST_EVENTS: DisplayEvent[] = EVENTS.filter(
  (ev) => ev.id === 'WEBWIZARDS-2026' || ev.id === 'CODECRUX-2' || ev.id === 'MAFFICK-2026' || ev.id === 'CODECRUX-1',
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

function mapStatusBadge(card: PublicEventCard): { label: string; cls: DisplayEvent['statusClass'] } {
  switch (card.status) {
    case 'open':
      return { label: 'OPEN · LIVE', cls: 'status-open' }
    case 'closing_soon':
      return { label: 'CLOSING SOON', cls: 'status-fast' }
    case 'upcoming':
      return { label: 'STARTING SOON', cls: 'status-soon' }
    case 'closed':
      return { label: 'CLOSED', cls: 'status-soon' }
    case 'archived':
    default:
      return { label: 'COMPLETED', cls: 'status-soon' }
  }
}

function mapBackendEvent(card: PublicEventCard, isPast: boolean): DisplayEvent {
  const badge = mapStatusBadge(card)
  const msgLower = (card.reg_status_message || '').toLowerCase()
  const isNotStarted = !isPast && (card.status === 'upcoming' || msgLower.startsWith('registrations open'))
  const regState: DisplayEvent['regState'] = isNotStarted
    ? 'not_started'
    : !isPast && card.status !== 'closed' && card.is_reg_open !== false
      ? 'open'
      : 'closed'
  const regAllowed = regState === 'open'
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
    type: isPast ? 'COMPLETED EVENT' : card.status.replace('_', ' ').toUpperCase(),
    status: isNotStarted
      ? card.reg_status_message
        ? card.reg_status_message.toUpperCase().replace(/\.$/, '')
        : 'STARTING SOON'
      : !regAllowed && card.reg_status_message && !isPast
        ? card.reg_status_message.toUpperCase().replace(/\.$/, '')
        : badge.label,
    statusClass: isNotStarted ? 'status-soon' : badge.cls,
    date: card.event_date || 'Date TBA',
    time: card.event_time || 'Time TBA',
    venue: card.venue || 'MANIT Bhopal',
    desc: card.summary || 'Official Vision CSE event — open details to register or view highlights.',
    tags,
    note: !regAllowed && card.reg_status_message && !isPast
      ? card.reg_status_message
      : card.is_paid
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
    registrationsAllowed: regAllowed,
    regState,
  }
}

export default function HomePage() {
  const navigate = useNavigate()
  const { user: portalUser } = useEventsUserAuth()
  const [scrollPct, setScrollPct] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState('#home')
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [cliEntries, setCliEntries] = useState<{ cmd: string; res: string }[]>([
    { cmd: 'vision_cse --init', res: "Connected to Vision CSE shell v3.0.\nClick a pill above or type 'help' below." },
  ])
  const [cliInput, setCliInput] = useState('')
  const cliOutputRef = useRef<HTMLDivElement | null>(null)
  const cliMountedRef = useRef(false)

  // Live backend events state (CodeCrux 1.0 & 2.0 always preserved)
  const [backendEvents, setBackendEvents] = useState<PublicEventsResponse | null>(null)
  const [eventsFeedState, setEventsFeedState] = useState<'loading' | 'live' | 'offline'>('loading')

  // Offline fallback notice modal (live events navigate directly to /events/:id/register)
  const [offlineEventTitle, setOfflineEventTitle] = useState<string | null>(null)

  const [contactReceipt, setContactReceipt] = useState<string | null>(null)
  const [contactError, setContactError] = useState<string | null>(null)
  const [contactSending, setContactSending] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  usePageSeo({
    title: 'Vision CSE — MANIT Bhopal | Official CSE Technical Society',
    description:
      'Vision CSE is the official Computer Science & Engineering technical society of MANIT Bhopal. Home to CodeCrux, WebVision, Vision Arena coding contests, workshops, and peer mentorship.',
    path: '/',
  })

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
        .filter((e) => !isStaticPastDuplicate(e.title))
        .map((e) => mapBackendEvent(e, false))
      const livePast = backendEvents.past
        .filter((e) => !isStaticPastDuplicate(e.title))
        .map((e) => mapBackendEvent(e, true))
      return [...liveUpcoming, ...STATIC_PAST_EVENTS, ...livePast]
    }
    return STATIC_PAST_EVENTS
  }, [backendEvents, eventsFeedState])

  useEffect(() => {
    if (!cliMountedRef.current) {
      cliMountedRef.current = true
      return
    }
    const el = cliOutputRef.current
    if (!el || cliEntries.length === 0) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [cliEntries])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2800)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const ids = ['home', 'placements', 'events', 'about', 'verticals', 'portals', 'arena', 'faq', 'contact']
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
      if (e.key === 'Escape' && offlineEventTitle) {
        setOfflineEventTitle(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [offlineEventTitle])

  const openRegisterModal = (ev: DisplayEvent) => {
    if (ev.source === 'backend' && ev.backendId) {
      navigate(`/events/${encodeURIComponent(ev.backendId)}/register`)
      return
    }
    setOfflineEventTitle(ev.title)
  }

  const upcomingEvents = allEvents.filter((ev) => ev.kind === 'upcoming')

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

    const parseLpa = (raw?: string): number | null => {
      if (!raw) return null
      const match = raw.match(/[\d.]+/)
      return match ? Number(match[0]) : null
    }
    const parseMonthlyK = (raw?: string): number | null => {
      if (!raw) return null
      const match = raw.match(/([\d.]+)\s*(L|K)/i)
      if (!match) return null
      const num = Number(match[1])
      return match[2].toUpperCase() === 'L' ? num * 100 : num
    }

    const packages = TEAM.map((m) => parseLpa(m.placementPackage)).filter((v): v is number => v !== null)
    const stipendsK = TEAM.map((m) => parseMonthlyK(m.internStipend)).filter((v): v is number => v !== null)

    const highestPackage = packages.length ? `${Math.max(...packages)}` : '—'
    const highestStipendK = stipendsK.length ? Math.max(...stipendsK) : 0
    const highestStipend = highestStipendK >= 100 ? `₹${(highestStipendK / 100).toFixed(2)}L` : highestStipendK > 0 ? `₹${highestStipendK}K` : '—'

    return {
      totalFourthYear: fourthYear.length,
      placedCount,
      internCount,
      companyCount: companies.length,
      icpcCount,
      companies,
      highestPackage,
      highestStipend,
    }
  }, [])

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

  const handleContactSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const fd = new FormData(formEl)
    const name = String(fd.get('name') ?? '').trim()
    const email = String(fd.get('email') ?? '').trim()
    const topic = String(fd.get('topic') ?? 'General Inquiry').trim()
    const message = String(fd.get('message') ?? '').trim()

    setContactSending(true)
    setContactReceipt(null)
    setContactError(null)
    try {
      const res = await eventsRequest<{ message: string }>('/api/v1/public/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, topic, message }),
      })
      setContactReceipt(res.message)
      formEl.reset()
      notify('Message sent to Vision CSE!')
    } catch (err) {
      setContactError(
        err instanceof Error
          ? err.message
          : `Could not send message right now. Please email ${SITE_EMAIL} directly.`,
      )
    } finally {
      setContactSending(false)
    }
  }

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SITE_EMAIL)
      notify(`Copied ${SITE_EMAIL}`)
    } catch {
      notify(SITE_EMAIL)
    }
  }

  return (
    <div className="vc-site">
      <IntroOverlay />
      <div className="vc-scroll-progress" role="progressbar" aria-label="Scroll progress" aria-valuenow={Math.round(scrollPct * 100)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ transform: `scaleX(${scrollPct})` }} />
      </div>

      <SiteHeader
        scrolled={scrolled}
        activeSection={activeSection}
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
              <a href={SITE_WHATSAPP_CHANNEL_URL} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp Channel" title="Follow our WhatsApp Channel">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2m5.79 14.01c-.24.68-1.42 1.3-1.95 1.38-.5.07-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.19-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.77-.36h.56c.18 0 .42-.07.65.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.09.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.23 1.6 1.99 1.1.98 2.02 1.29 2.31 1.43.29.15.46.12.63-.07.17-.19.72-.84.91-1.13.2-.29.39-.24.65-.14.27.09 1.69.8 1.98.94.29.15.48.22.55.34.07.12.07.7-.17 1.38" /></svg>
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
              The student-driven technical society of the CSE Department at MANIT Bhopal — building strong coding foundations through workshops, contests, AI competitions, and our official WhatsApp channel.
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
                <small style={{ fontFamily: 'var(--vc-font-mono)', fontSize: 'var(--fs-small)', color: 'var(--vc-muted)' }}>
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
                <ul className="vc-pl-spot-list">
                  <li><strong>Big Tech &amp; Product:</strong> Microsoft, Amazon, Myntra, Pocket FM</li>
                  <li><strong>Fintech &amp; Payments:</strong> Goldman Sachs, PayPal, Visa, Mastercard, Barclays, HSBC</li>
                  <li><strong>Silicon &amp; Research:</strong> Qualcomm, Texas Instruments, Schrödinger</li>
                </ul>
              </article>
              <article className="vc-card vc-pl-spot">
                <small>// competitive edge</small>
                <h3>Algorithmic Powerhouse</h3>
                <ul className="vc-pl-spot-list">
                  <li><strong>ICPC:</strong> {placementStats.icpcCount} Regionalists in the active 3rd-year squad</li>
                  <li><strong>Ratings:</strong> LeetCode Knight (up to 2095), Codeforces Specialists (up to 1508), CodeChef 3★</li>
                  <li><strong>Hackathons:</strong> JPMC &amp; CIIS Hackathon finalists</li>
                </ul>
              </article>
              <article className="vc-card vc-pl-spot">
                <small>// academic standouts</small>
                <h3>Excellence Beyond Contests</h3>
                <ul className="vc-pl-spot-list">
                  <li><strong>Top Ranks:</strong> 9.82 SGPA (4th Sem CSE) &amp; 9.81 CGPA (3rd Year highest)</li>
                  <li><strong>Perfect Score:</strong> 10.0 SGPA alongside active society leadership</li>
                  <li><strong>Compensation:</strong> Up to {placementStats.highestPackage} LPA CTC &amp; {placementStats.highestStipend}/mo internship stipend</li>
                </ul>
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
              <Link to="/past-events" className="vc-btn vc-btn-ghost vc-btn-sm">View Past Events →</Link>
            </div>
            <div className="vc-events-grid">
              {upcomingEvents.length === 0 ? (
                <div className="vc-empty">
                  {eventsFeedState === 'loading'
                    ? 'Checking upcoming events...'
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
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {!(ev.source === 'backend' && ev.regState === 'not_started') && (
                        <Link
                          to={portalUser ? '/portal' : '/login'}
                          className="vc-btn vc-btn-ghost vc-btn-sm"
                        >
                          {portalUser ? 'My Events →' : 'Already Registered? Login'}
                        </Link>
                      )}
                      {ev.source === 'backend' && ev.regState === 'not_started' ? (
                        <span className="vc-event-static-status">Starting Soon</span>
                      ) : ev.source === 'backend' && ev.regState === 'closed' ? (
                        <span className="vc-event-static-status is-closed">Closed</span>
                      ) : (
                        <button
                          className="vc-btn vc-btn-primary vc-btn-sm"
                          type="button"
                          onClick={() => openRegisterModal(ev)}
                        >
                          Register →
                        </button>
                      )}
                    </div>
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
                <p>The student-driven technical society of the Computer Science &amp; Engineering Department at MANIT Bhopal.</p>
                <div className="vc-about-pillars">
                  <div className="vc-about-pillar">
                    <strong>Workshops &amp; Technical Labs</strong>
                    <span>Hands-on sessions across CP, DSA, Web Development, and AI to turn theory into real projects.</span>
                  </div>
                  <div className="vc-about-pillar">
                    <strong>Coding &amp; AI Competitions</strong>
                    <span>Regular MANIT coding contests and AI-based challenges built for interview and placement readiness.</span>
                  </div>
                  <div className="vc-about-pillar">
                    <strong>Peer &amp; Senior Guidance</strong>
                    <span>Updates, roadmaps, and internship preparation shared on our open WhatsApp Channel.</span>
                  </div>
                </div>
                <div className="vc-chip-row">
                  <span className="vc-chip">Programming &amp; DSA</span>
                  <span className="vc-chip">Software Development</span>
                  <span className="vc-chip">Competitive Coding</span>
                  <span className="vc-chip">AI Competitions</span>
                  <span className="vc-chip">MANIT Contests</span>
                  <span className="vc-chip">WhatsApp Channel</span>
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
                  <div className="vc-cli-output" aria-live="polite" ref={cliOutputRef}>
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
                  <span>Stay updated on events, roadmaps, and career guidance through our official WhatsApp Channel.</span>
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

        <div className="vc-marquee-band" aria-label="Technologies">
          <div className="vc-marquee-track">
            {[...STACK, ...STACK].map((s, i) => <span className="vc-marquee-item" key={i}><i />{s}</span>)}
          </div>
        </div>

        {/* SECTION 6: EXPLORE PAGES (TEAM, GALLERY & RECRUITMENT) */}
        <section className="vc-section" id="portals">
          <div className="vc-container">
            <div className="vc-section-head">
              <div>
                <div className="vc-kicker">explore vision cse</div>
                <h2 className="vc-title">Team, Gallery &amp; <span className="accent">Recruitment.</span></h2>
                <p className="vc-sub">Dedicated pages keep the home screen concise — jump straight into member profiles, event archives, or recruitment.</p>
              </div>
            </div>
            <div className="vc-portal-grid">
              <article className="vc-card vc-portal-card">
                <span className="vc-pill-open">● {TEAM.length} ACTIVE MEMBERS</span>
                <h3>Meet the Team</h3>
                <p>Explore our 4th-year placed seniors and 3rd-year core team, with larger portraits, structured highlights, placements, and internships.</p>
                <Link to="/team" className="vc-btn vc-btn-primary">Open Team Page →</Link>
              </article>
              <article className="vc-card vc-portal-card" id="gallery">
                <span className="vc-pill-open">● ARCHIVE &amp; PHOTOS</span>
                <h3>Past Events &amp; Gallery</h3>
                <p>Explore dedicated past event archives (WebVision, CodeCrux, Maffick) or browse club highlights in the photo gallery.</p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Link to="/past-events" className="vc-btn vc-btn-ghost">Past Events →</Link>
                  <Link to="/gallery" className="vc-btn vc-btn-ghost">Open Gallery →</Link>
                </div>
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
                <div className="vc-kicker">vision arena</div>
                <h2 className="vc-title">Compete, Practice &amp; <span className="accent">Level Up.</span></h2>
                <p className="vc-sub">Vision Arena is live at arena.visioncse.in — built for MANIT Bhopal students with timed coding contests, proctored MCQ assessments, and updates on our WhatsApp Channel.</p>
              </div>
            </div>
            <div className="vc-arena-grid">
              <div className="vc-card vc-arena-main">
                <span className="vc-pill-open">● LIVE · ARENA.VISIONCSE.IN</span>
                <p style={{ margin: 0, color: 'var(--vc-muted)', fontSize: 'var(--fs-body)', lineHeight: 1.7 }}>
                  Solve problems in a built-in Monaco workspace, take timed Round-1 MCQ assessments with auto-save and focus checks, and track your rank in real time.
                </p>
                <div className="vc-arena-features">
                  <div className="vc-arena-feat"><strong>Contests &amp; Virtual Mode</strong><span>Live and upcoming timed rounds with countdowns, past contest archives, and virtual practice.</span></div>
                  <div className="vc-arena-feat"><strong>Monaco Code Workspace</strong><span>Code in C++17, Python 3, Java, and Node.js with sample runs and instant AC / WA / TLE verdicts.</span></div>
                  <div className="vc-arena-feat"><strong>Proctored MCQ Assessments</strong><span>Shuffled questions and options, auto-saved answers, keyboard shortcuts (1–4, N/P), and server timers.</span></div>
                  <div className="vc-arena-feat"><strong>Leaderboards &amp; Profiles</strong><span>Real-time contest standings, personal submission history, and integrity-checked attempts.</span></div>
                </div>
                <div style={{ marginTop: 'auto', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <a href={SITE_ARENA_URL} target="_blank" rel="noopener noreferrer" className="vc-btn vc-btn-primary">Enter Arena →</a>
                  <a href={`${SITE_ARENA_URL}/assessments`} target="_blank" rel="noopener noreferrer" className="vc-btn vc-btn-ghost">Open Assessments</a>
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
                <span className="vc-pill-open">● OPEN TO ALL</span>
                <h3>Official WhatsApp Channel</h3>
                <p>Follow the official Vision CSE WhatsApp Channel — open to everyone for event announcements, contest updates, post-contest editorials, DSA &amp; development roadmaps, and placement guidance.</p>
              </div>
              <a href={SITE_WHATSAPP_CHANNEL_URL} target="_blank" rel="noopener noreferrer" className="vc-btn vc-btn-primary">
                Join WhatsApp Channel →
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
                  <a className="vc-social-tile" href={SITE_WHATSAPP_CHANNEL_URL} target="_blank" rel="noopener noreferrer">WhatsApp Channel</a>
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
                <button className="vc-btn vc-btn-primary" type="submit" disabled={contactSending}>
                  {contactSending ? 'Sending...' : 'Send Message →'}
                </button>
                {contactError && <div className="vc-admin-alert is-error" role="alert">{contactError}</div>}
                {contactReceipt && <div className="vc-receipt" role="status"><strong>✓ message sent</strong><div>{contactReceipt}</div></div>}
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
                <li><Link to="/gallery">Photo Gallery</Link></li>
                <li><a href={SITE_ARENA_URL} target="_blank" rel="noopener noreferrer">Vision Arena</a></li>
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

      {toast && <div className="vc-toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  )
}
