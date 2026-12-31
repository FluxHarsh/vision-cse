import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  Calendar,
  ClipboardList,
  Code2,
  History,
  Lock,
  Search,
  Terminal,
  Trophy,
} from 'lucide-react'
import { ArenaHeroConsole } from '../components/ArenaHeroConsole'
import { ArenaShell } from '../components/ArenaShell'
import { Cubes } from '../components/Cubes'
import { FadeContent } from '../components/FadeContent'
import { FoldText } from '../components/FoldText'
import { SplashCursor } from '../components/SplashCursor'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { useArenaTheme } from '../context/ArenaThemeContext'
import { arenaApi } from '../lib/api'
import { formatDateTime } from '../lib/format'
import type { StudentContest } from '../lib/types'

type FilterTab = 'all' | 'running' | 'upcoming' | 'ended'

function KeycapCountdown({ seconds, live }: { seconds: number; live: boolean }) {
  const s = Math.max(0, Math.floor(seconds))
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const secs = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  const parts =
    days > 0
      ? [
          { val: pad(days), label: 'Day' },
          { val: pad(hours), label: 'Hrs' },
          { val: pad(mins), label: 'Min' },
          { val: pad(secs), label: 'Sec' },
        ]
      : [
          { val: pad(hours), label: 'Hrs' },
          { val: pad(mins), label: 'Min' },
          { val: pad(secs), label: 'Sec' },
        ]

  return (
    <div className="a-keycap-timer">
      {parts.map((p, i) => (
        <div key={p.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="a-keycap-unit">
            <span className={`a-keycap-num ${live ? 'is-live' : ''}`}>{p.val}</span>
            <span className="a-keycap-label">{p.label}</span>
          </div>
          {i < parts.length - 1 && (
            <span className="arena-mono" style={{ color: 'var(--a-dim)', fontSize: 18 }}>
              :
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function CountUpStat({ target, suffix = '', className = '' }: { target: number; suffix?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [val, setVal] = useState(target)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || target === 0) return

    let started = false
    let raf = 0

    const observer = new IntersectionObserver(
      (entries) => {
        if (!started && entries.some((e) => e.isIntersecting)) {
          started = true
          observer.disconnect()
          const duration = 900
          const start = performance.now()
          const step = (now: number) => {
            const t = Math.min(1, (now - start) / duration)
            const eased = 1 - Math.pow(1 - t, 3)
            setVal(Math.round(eased * target))
            if (t < 1) raf = window.requestAnimationFrame(step)
          }
          raf = window.requestAnimationFrame(step)
        }
      },
      { threshold: 0.35 },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      window.cancelAnimationFrame(raf)
    }
  }, [target])

  return (
    <div ref={ref} className={`a-big-stat-val arena-mono ${className}`}>
      {val}
      {suffix}
    </div>
  )
}

const TICKER_ITEMS = [
  'VISION CSE · MANIT BHOPAL',
  'WEEKLY CODING CONTESTS',
  'INSTANT CODE FEEDBACK',
  'C++ · JAVA · PYTHON · JS',
  'REAL-TIME LEADERBOARDS',
  'FAIR & TIMED ROUNDS',
  'PRACTICE PAST CONTESTS',
  'TIMED MCQ QUIZZES',
  'AUTO-SAVED PROGRESS',
]

const USPs = [
  {
    num: '01',
    kicker: 'SECURE MODE · ANTI-CHEAT',
    title: 'Zero cheating. Fair ranks. Zero creepy webcams.',
    desc: 'Every live official round locks into fullscreen mode, blocks copy/paste/cut inside the editor, and logs tab switches and focus loss with timestamps for coordinator review — never unfair auto-bans.',
    tags: ['Fullscreen Gate', 'Copy/Paste Blocked', 'Tab Alerts', 'CSV Audit Report'],
  },
  {
    num: '02',
    kicker: 'ISOLATED SANDBOX JUDGING',
    title: 'Submit in 4 languages. Get verdicts in seconds.',
    desc: 'Write in C++17, Java, Python 3, or Node.js inside a sleek Monaco editor with custom stdin testing, per-test pass/fail feedback, and rock-solid sandbox isolation.',
    tags: ['C++17', 'Java', 'Python 3', 'Node.js', 'Custom Input'],
  },
  {
    num: '03',
    kicker: 'MANIT BHOPAL ONLY',
    title: 'Your campus. Your peers. No random bots.',
    desc: 'Student access is strictly locked to verified @stu.manit.ac.in Google accounts, while pre-authorized club admins can manage rounds with their own assigned admin email.',
    tags: ['@stu.manit.ac.in', 'Server Clock', 'Live Standings', 'Virtual Replay'],
  },
  {
    num: '04',
    kicker: 'MCQ + CONTESTS IN ONE PLACE',
    title: 'From coding sprints to club quizzes.',
    desc: 'Take timed single- and multiple-choice assessments with shuffled questions, instant auto-save on every click, negative marking transparency, and clean result breakdowns.',
    tags: ['Auto-Saved', 'Shuffled Per Student', 'Negative Marking', 'Instant Results'],
  },
] as const

const TRACKS = [
  {
    code: '01',
    icon: Code2,
    title: 'Algorithmic Rounds',
    desc: 'Weekly timed contests with multi-language judging, custom test runner, and live standings.',
  },
  {
    code: '02',
    icon: ClipboardList,
    title: 'MCQ Assessments',
    desc: 'Focused quiz rooms with shuffled options, live autosave, negative marking, and integrity logs.',
  },
  {
    code: '03',
    icon: History,
    title: 'Virtual Replays',
    desc: 'Re-enter archived contests under your own personal timer without affecting official rankings.',
  },
] as const

export default function ArenaLobbyPage() {
  const { user, loading: authLoading } = useArenaAuth()
  const { theme } = useArenaTheme()
  const isLanding = !authLoading && !user
  const [tab, setTab] = useState<FilterTab>('all')
  const [query, setQuery] = useState('')
  const [contests, setContests] = useState<StudentContest[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nowTick, setNowTick] = useState(0)

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      const res = await arenaApi.listContests({ limit: 50 })
      setContests(res.items)
      setNowTick(0)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load contests.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  useEffect(() => {
    const id = window.setInterval(() => setNowTick((t) => t + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  // IntersectionObserver scroll-reveal for landing page sections
  useEffect(() => {
    const elements = document.querySelectorAll<HTMLElement>('.a-reveal')
    if (elements.length === 0) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      elements.forEach((el) => el.classList.add('is-in'))
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in')
            observer.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' },
    )
    elements.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [authLoading, user])

  const counts = useMemo(
    () => ({
      all: contests.length,
      running: contests.filter((c) => c.phase === 'running').length,
      upcoming: contests.filter((c) => c.phase === 'upcoming').length,
      ended: contests.filter((c) => c.phase === 'ended').length,
    }),
    [contests],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return contests.filter((c) => {
      if (tab !== 'all' && c.phase !== tab) return false
      if (q && !c.title.toLowerCase().includes(q) && !c.description.toLowerCase().includes(q)) return false
      return true
    })
  }, [contests, tab, query])

  const featured =
    contests.find((c) => c.phase === 'running') ??
    contests.find((c) => c.phase === 'upcoming') ??
    null

  const featuredRemaining = featured
    ? featured.phase === 'running'
      ? Math.max(0, (featured.endsInSeconds ?? 0) - nowTick)
      : Math.max(0, (featured.startsInSeconds ?? 0) - nowTick)
    : 0

  return (
    <ArenaShell hideBackground={isLanding}>
      {isLanding && (
        <>
          <div className="a-landing-cubes-backdrop" aria-hidden="true">
            <Cubes
              gridSize={10}
              faceColor={theme === 'light' ? '#eceee9' : '#0b0b0c'}
              edgeColor={theme === 'light' ? 'rgba(12,18,14,0.28)' : '#ffffff'}
              maxAngle={45}
              radius={3}
              rippleColor={theme === 'light' ? '#15803d' : '#ffffff'}
              gap={0.18}
              edgeStyle="solid"
              edgeWidth={1}
              faceOpacity={1}
              shading={0.6}
              perspective={0}
              speed={1}
              bounce={0.4}
              brush={1}
              rippleSpeed={1}
              autoAnimate
              rippleOnClick
              intro
            />
          </div>
          <SplashCursor
            colors={theme === 'light' ? ['#15803d', '#16a34a', '#0c120e'] : ['#34d373', '#22c55e', '#f0f2f1']}
            rainbow={false}
            intensity={0.75}
            theme={theme}
            zIndex={2}
          />
        </>
      )}
      <div className="a-container" style={{ position: 'relative', zIndex: 4 }}>
        {/* ================= SIGNED-OUT LANDING ================= */}
        {isLanding && (
          <>
            <section className="a-landing-hero">
              <div>
                <h1
                  className="arena-display"
                  style={{
                    fontSize: 'clamp(56px, 7.4vw, 88px)',
                    fontWeight: 400,
                    lineHeight: 0.96,
                    letterSpacing: '-0.025em',
                    margin: '0 0 22px',
                  }}
                >
                  <FoldText
                    text="Where MANIT"
                    foldStyle="paper"
                    splitBy="char"
                    hinge="top"
                    trigger="mount"
                    foldAngle={92}
                    duration={0.65}
                    stagger={0.045}
                    staggerFrom="start"
                    ease="power3.out"
                    hoverRefold
                    refoldRadius={140}
                    refoldAngle={45}
                    perspective={700}
                    creaseShading={0.55}
                    fontSize="clamp(56px, 7.4vw, 88px)"
                    fontWeight={400}
                  />
                  <br />
                  <FoldText
                    text="competes "
                    foldStyle="paper"
                    splitBy="char"
                    hinge="top"
                    trigger="mount"
                    foldAngle={92}
                    duration={0.65}
                    stagger={0.045}
                    staggerFrom="start"
                    ease="power3.out"
                    hoverRefold
                    refoldRadius={140}
                    refoldAngle={45}
                    perspective={700}
                    creaseShading={0.55}
                    fontSize="clamp(56px, 7.4vw, 88px)"
                    fontWeight={400}
                  />
                  <em style={{ color: 'var(--a-green)', fontStyle: 'italic' }}>
                    <FoldText
                      text="in code."
                      foldStyle="paper"
                      splitBy="char"
                      hinge="top"
                      trigger="mount"
                      foldAngle={92}
                      duration={0.65}
                      stagger={0.045}
                      staggerFrom="start"
                      ease="power3.out"
                      hoverRefold
                      refoldRadius={140}
                      refoldAngle={45}
                      perspective={700}
                      creaseShading={0.55}
                      fontSize="clamp(56px, 7.4vw, 88px)"
                      fontWeight={400}
                      color="var(--a-green)"
                    />
                  </em>
                </h1>

                <p
                  className="a-hero-in-up"
                  style={{
                    fontSize: 15,
                    fontWeight: 400,
                    color: 'var(--a-text-secondary)',
                    lineHeight: '22px',
                    margin: '0 0 30px',
                    maxWidth: 460,
                  }}
                >
                  Timed coding contests, sandboxed multi-language judging, and distraction-free MCQ assessments —
                  engineered by Vision CSE.
                </p>

                <div className="a-hero-in-up-late" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <Link to="/arena/login" className="a-btn a-btn-primary a-btn-lg">
                    Continue with Google
                    <ArrowRight size={16} className="a-arrow-nudge" />
                  </Link>
                  <Link to="/arena/assessments" className="a-btn a-btn-lg">
                    <ClipboardList size={15} />
                    Assessments
                  </Link>
                </div>

                <div
                  className="arena-mono a-hero-in-up-late"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 18,
                    flexWrap: 'wrap',
                    marginTop: 28,
                    paddingTop: 20,
                    borderTop: '1px solid var(--a-border)',
                    fontSize: 11.5,
                    color: 'var(--a-dim)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Lock size={12} color="var(--a-muted)" />
                    @stu.manit.ac.in only
                  </span>
                  <span>·</span>
                  <span>UTC Server Clock</span>
                  <span>·</span>
                  <span>Sandbox Isolated</span>
                </div>
              </div>

              <div>
                <ArenaHeroConsole />
              </div>
            </section>

            <div className="a-ticker a-enter a-enter-delay-1" aria-hidden="true">
              <div className="a-ticker-track">
                {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, i) => (
                  <span key={`${item}-${i}`} className="a-ticker-item">
                    <span className="a-ticker-sep" />
                    {item}
                  </span>
                ))}
              </div>
            </div>

            {/* Loud Bold Metric Band */}
            <section className="a-big-stats a-reveal">
              <div className="a-big-stat">
                <CountUpStat target={4} className="is-green" />
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Languages Supported
                </div>
              </div>
              <div className="a-big-stat">
                <CountUpStat target={1000} suffix="+" />
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Concurrent Ready
                </div>
              </div>
              <div className="a-big-stat">
                <CountUpStat target={7} className="is-green" />
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Secure Mode Controls
                </div>
              </div>
              <div className="a-big-stat">
                <CountUpStat target={0} />
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Distractions or Clutter
                </div>
              </div>
            </section>

            {/* Loud Editorial USP Showcase */}
            <section style={{ marginTop: 68 }}>
              <FadeContent effect="mist" duration={1.8} ease="power2.out" stagger={0.1} threshold={0.1}>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
                  <div style={{ maxWidth: 660 }}>
                    <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 10 }}>
                      Built Different · Our USPs
                    </div>
                    <h2 className="arena-display" style={{ fontSize: 'clamp(36px, 5vw, 56px)', fontWeight: 400, margin: 0, lineHeight: 1.0, letterSpacing: '-0.02em' }}>
                      Not another boring judge.
                      <br />
                      <em style={{ color: 'var(--a-dim)', fontStyle: 'italic' }}>Built to feel like a real sport.</em>
                    </h2>
                  </div>
                  <Link to="/arena/login" className="a-btn a-btn-primary">
                    Start Competing
                    <ArrowRight size={14} className="a-arrow-nudge" />
                  </Link>
                </div>

                <div className="a-usp-stack">
                  {USPs.map((usp) => (
                    <div key={usp.num} className="a-usp-row a-spotlight">
                      <div className="a-usp-num">{usp.num}</div>
                      <div>
                        <div className="a-usp-kicker">{usp.kicker}</div>
                        <h3 className="a-usp-title">{usp.title}</h3>
                      </div>
                      <div className="a-usp-proof">
                        <p style={{ fontSize: 14, color: 'var(--a-text-secondary)', lineHeight: '20px', margin: 0 }}>
                          {usp.desc}
                        </p>
                        <div className="a-usp-tags">
                          {usp.tags.map((tag) => (
                            <span key={tag} className="a-pill a-pill-zinc" style={{ height: 22, fontSize: 10 }}>
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </FadeContent>
            </section>

            {/* Quick 3-Track Strip */}
            <section className="a-track-grid a-reveal" style={{ marginTop: 52 }}>
              {TRACKS.map(({ code, icon: Icon, title, desc }) => (
                <div key={code} className="a-track-card a-spotlight">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 7,
                        display: 'grid',
                        placeItems: 'center',
                        background: 'var(--a-bg)',
                        border: '1px solid var(--a-border-strong)',
                        color: 'var(--a-green)',
                      }}
                    >
                      <Icon size={16} strokeWidth={1.7} />
                    </span>
                    <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                      {code}
                    </span>
                  </div>
                  <h3 className="arena-display" style={{ fontSize: 17, fontWeight: 600, margin: '6px 0 0' }}>
                    {title}
                  </h3>
                  <p style={{ fontSize: 13, color: 'var(--a-muted)', lineHeight: 1.6, margin: 0 }}>
                    {desc}
                  </p>
                </div>
              ))}
            </section>

            {/* Final CTA Banner */}
            <section className="a-panel a-spotlight a-lift a-reveal" style={{ marginTop: 52, padding: '54px 32px', textAlign: 'center' }}>
              <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 10 }}>
                MANIT Bhopal · Vision CSE
              </div>
              <h2 className="arena-display" style={{ fontSize: 'clamp(28px, 4vw, 40px)', fontWeight: 700, margin: '0 0 12px', letterSpacing: '-0.03em' }}>
                Ready to climb the board?
              </h2>
              <p style={{ fontSize: 14.5, color: 'var(--a-muted)', maxWidth: 500, margin: '0 auto 26px', lineHeight: 1.6 }}>
                Students sign in with <span className="arena-mono" style={{ color: 'var(--a-text)' }}>@stu.manit.ac.in</span>. Coordinators can sign in with their pre-authorized admin email.
              </p>
              <div style={{ display: 'inline-flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Link to="/arena/login" className="a-btn a-btn-primary a-btn-lg">
                  Join Arena Now
                  <ArrowRight size={16} className="a-arrow-nudge" />
                </Link>
                <Link to="/arena/assessments" className="a-btn a-btn-lg">
                  Explore Quizzes
                </Link>
              </div>
            </section>
          </>
        )}

        {/* ================= SIGNED-IN DASHBOARD ================= */}
        {user && (
          <>
            <div
              className="a-enter"
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 20,
                marginBottom: 26,
              }}
            >
              <div>
                <div
                  className="arena-mono"
                  style={{
                    fontSize: 11,
                    letterSpacing: '0.13em',
                    textTransform: 'uppercase',
                    color: 'var(--a-green)',
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <span className="a-live-dot" />
                  Vision CSE · Arena
                </div>
                <h1
                  className="arena-display"
                  style={{
                    fontSize: 'clamp(32px, 4.5vw, 44px)',
                    fontWeight: 700,
                    margin: 0,
                    lineHeight: 1.05,
                  }}
                >
                  Contests
                </h1>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Link to="/arena/assessments" className="a-btn">
                  <ClipboardList size={14} />
                  Assessments
                </Link>
                {user.role === 'ADMIN' && (
                  <Link to="/arena/admin" className="a-btn">
                    <Terminal size={14} />
                    Control Room
                  </Link>
                )}
              </div>
            </div>

            <div className="a-stat-strip a-enter a-enter-delay-1" style={{ marginBottom: 24 }}>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.12em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Live Rounds
                </div>
                <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: counts.running > 0 ? 'var(--a-green)' : 'var(--a-text)' }}>
                  {counts.running}
                </div>
              </div>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.12em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Upcoming
                </div>
                <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>
                  {counts.upcoming}
                </div>
              </div>
              <div className="a-stat-cell">
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.12em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Past Rounds
                </div>
                <div className="arena-mono" style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: 'var(--a-muted)' }}>
                  {counts.ended}
                </div>
              </div>
              <Link to="/arena/profile" className="a-stat-cell" style={{ display: 'block', transition: 'background 120ms ease' }}>
                <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.12em', color: 'var(--a-dim)', textTransform: 'uppercase' }}>
                  Profile · View Stats
                </div>
                <div
                  className="arena-mono"
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    marginTop: 12,
                    color: 'var(--a-green)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {user.scholarNumber ?? user.name ?? user.email}
                </div>
              </Link>
            </div>

            {featured && (
              <div
                className="a-hero-frame a-spotlight a-corner-ticks a-enter a-enter-delay-2"
                style={{
                  padding: '32px 34px',
                  marginBottom: 28,
                  borderLeft: featured.phase === 'running' ? '3px solid var(--a-green)' : '3px solid var(--a-amber)',
                }}
              >
                <i className="a-tick a-tick-tl" />
                <i className="a-tick a-tick-tr" />
                <i className="a-tick a-tick-bl" />
                <i className="a-tick a-tick-br" />
                <div
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 28,
                  }}
                >
                  <div style={{ minWidth: 260, flex: '1 1 380px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                      {featured.phase === 'running' ? (
                        <span className="a-pill a-pill-green">
                          <span className="a-live-dot" />
                          Live Now
                        </span>
                      ) : (
                        <span className="a-pill a-pill-amber">Next Round</span>
                      )}
                      <span className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-dim)' }}>
                        {featured.problemCount} problems · {featured.durationMinutes} min
                      </span>
                    </div>

                    <h2 className="arena-display" style={{ fontSize: 'clamp(24px, 3vw, 32px)', fontWeight: 700, margin: '0 0 10px' }}>
                      {featured.title}
                    </h2>

                    <p style={{ fontSize: 13.5, color: 'var(--a-muted)', margin: '0 0 22px', lineHeight: 1.55, maxWidth: 520 }}>
                      {featured.description || `Starts ${formatDateTime(featured.startsAt)} · Ends ${formatDateTime(featured.endsAt)}`}
                    </p>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <Link to={`/arena/contests/${featured.id}`} className="a-btn a-btn-primary">
                        {featured.phase === 'running' ? 'Enter Workspace' : 'Open Details'}
                        <ArrowRight size={14} />
                      </Link>
                      <Link to={`/arena/contests/${featured.id}/leaderboard`} className="a-btn">
                        <BarChart3 size={14} />
                        Standings
                      </Link>
                    </div>
                  </div>

                  <div>
                    <div
                      className="arena-mono"
                      style={{
                        fontSize: 10,
                        letterSpacing: '0.14em',
                        textTransform: 'uppercase',
                        color: 'var(--a-dim)',
                        marginBottom: 8,
                      }}
                    >
                      {featured.phase === 'running' ? 'Remaining Time' : 'Starts In'}
                    </div>
                    <KeycapCountdown seconds={featuredRemaining} live={featured.phase === 'running'} />
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
                borderBottom: '1px solid var(--a-border)',
                marginBottom: 20,
              }}
            >
              <div className="a-tabs" style={{ borderBottom: 0 }}>
                {([
                  ['all', 'All', counts.all],
                  ['running', 'Live', counts.running],
                  ['upcoming', 'Upcoming', counts.upcoming],
                  ['ended', 'Past', counts.ended],
                ] as const).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className={`a-tab ${tab === key ? 'is-active' : ''}`}
                    onClick={() => setTab(key)}
                  >
                    {label}
                    <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                      {count}
                    </span>
                  </button>
                ))}
              </div>

              <div style={{ position: 'relative', width: 240, marginBottom: 8 }}>
                <Search size={13} color="var(--a-dim)" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  className="a-input"
                  style={{ height: 34, paddingLeft: 32, fontSize: 12.5 }}
                  placeholder="Filter contests…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            {error && <div style={{ padding: 14, color: 'var(--a-red)', fontSize: 13 }}>{error}</div>}

            {loading && (
              <div className="a-panel" style={{ padding: 40, textAlign: 'center', color: 'var(--a-muted)' }}>
                Loading contests…
              </div>
            )}

            {!loading && filtered.length === 0 && (
              <div className="a-panel" style={{ padding: 56, textAlign: 'center' }}>
                <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 8,
                      display: 'grid',
                      placeItems: 'center',
                      background: 'var(--a-bg)',
                      border: '1px solid var(--a-border-strong)',
                      color: 'var(--a-dim)',
                    }}
                  >
                    <Trophy size={18} strokeWidth={1.6} />
                  </span>
                  <div style={{ fontWeight: 500, color: 'var(--a-text-secondary)' }}>
                    {contests.length === 0 ? 'No contests published yet' : 'No matching contests'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--a-dim)', maxWidth: 340 }}>
                    {contests.length === 0
                      ? 'New rounds will appear here as soon as Vision CSE publishes them.'
                      : 'Try clearing your search or switching status tabs.'}
                  </div>
                </div>
              </div>
            )}

            {!loading && filtered.length > 0 && (
              <div className="a-contest-grid">
                {filtered.map((contest) => {
                  const totalSec = Math.max(1, contest.durationMinutes * 60)
                  const remSec = contest.phase === 'running' ? Math.max(0, (contest.endsInSeconds ?? 0) - nowTick) : 0
                  const elapsedPct = contest.phase === 'running' ? Math.min(100, Math.max(4, ((totalSec - remSec) / totalSec) * 100)) : 0

                  return (
                    <div
                      key={contest.id}
                      className={`a-contest-card a-spotlight ${contest.phase === 'running' ? 'is-live' : contest.phase === 'upcoming' ? 'is-upcoming' : 'is-ended'}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {contest.phase === 'running' && (
                            <span className="a-pill a-pill-green">
                              <span className="a-live-dot" />
                              Live
                            </span>
                          )}
                          {contest.phase === 'upcoming' && <span className="a-pill a-pill-amber">Upcoming</span>}
                          {contest.phase === 'ended' && <span className="a-pill a-pill-zinc">Ended</span>}
                          {contest.registration.isRegistered && (
                            <span className="a-pill a-pill-green" style={{ height: 21, fontSize: 9.5 }}>
                              Registered
                            </span>
                          )}
                        </div>
                        <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                          {contest.durationMinutes}m
                        </span>
                      </div>

                      <div>
                        <Link
                          to={`/arena/contests/${contest.id}`}
                          className="arena-display"
                          style={{ fontSize: 19, fontWeight: 600, color: 'var(--a-text)', display: 'block', marginBottom: 6 }}
                        >
                          {contest.title}
                        </Link>
                        <p style={{ fontSize: 12.5, color: 'var(--a-muted)', lineHeight: 1.55, margin: 0, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {contest.description || 'Competitive programming round hosted by Vision CSE.'}
                        </p>
                      </div>

                      {contest.phase === 'running' && (
                        <div>
                          <div className="a-progress-track">
                            <div className="a-progress-fill" style={{ width: `${elapsedPct}%` }} />
                          </div>
                          <div className="arena-mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--a-dim)', marginTop: 6 }}>
                            <span>Round in progress</span>
                            <span style={{ color: 'var(--a-green)' }}>{Math.round(elapsedPct)}% elapsed</span>
                          </div>
                        </div>
                      )}

                      <div
                        className="arena-mono"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 11.5,
                          color: 'var(--a-muted)',
                          paddingTop: 12,
                          borderTop: '1px solid var(--a-border)',
                          marginTop: 'auto',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Calendar size={12} />
                          {formatDateTime(contest.startsAt)}
                        </span>
                        <span>{contest.problemCount} problems</span>
                      </div>

                      <div style={{ display: 'flex', gap: 8 }}>
                        <Link to={`/arena/contests/${contest.id}`} className={`a-btn a-btn-sm ${contest.phase === 'running' ? 'a-btn-primary' : ''}`} style={{ flex: 1 }}>
                          {contest.phase === 'running' ? 'Enter Contest' : contest.phase === 'ended' && contest.virtualEnabled ? 'Practice / Virtual' : 'View Details'}
                          <ArrowRight size={12} className="a-arrow-nudge" />
                        </Link>
                        <Link to={`/arena/contests/${contest.id}/leaderboard`} className="a-btn a-btn-sm" title="Standings">
                          <BarChart3 size={13} />
                        </Link>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </ArenaShell>
  )
}
