import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Code2,
  History,
  Lock,
  Play,
  RotateCw,
  Search,
  Terminal,
  Trophy,
} from 'lucide-react'
import { ArenaShell } from '../components/ArenaShell'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { arenaApi } from '../lib/api'
import { formatDateTime } from '../lib/format'
import type { StudentContest } from '../lib/types'

type FilterTab = 'all' | 'running' | 'upcoming' | 'ended'
type PreviewLang = 'CPP' | 'PYTHON' | 'JS'

const PREVIEW_SNIPPETS: Record<PreviewLang, { file: string; badge: string; lines: string[]; times: [string, string, string] }> = {
  CPP: {
    file: 'A_two_sum.cpp',
    badge: 'C++17',
    lines: [
      'vector<int> twoSum(vector<int>& nums, int target) {',
      '    unordered_map<int, int> seen;',
      '    for (int i = 0; i < nums.size(); ++i) {',
      '        int need = target - nums[i];',
      '        if (seen.count(need))',
      '            return {seen[need], i};',
      '        seen[nums[i]] = i;',
      '    }',
      '    return {};',
      '}',
    ],
    times: ['11 ms', '16 ms', '19 ms'],
  },
  PYTHON: {
    file: 'A_two_sum.py',
    badge: 'PY 3.11',
    lines: [
      'def two_sum(nums: list[int], target: int) -> list[int]:',
      '    seen: dict[int, int] = {}',
      '    for i, x in enumerate(nums):',
      '        need = target - x',
      '        if need in seen:',
      '            return [seen[need], i]',
      '        seen[x] = i',
      '    return []',
    ],
    times: ['24 ms', '31 ms', '38 ms'],
  },
  JS: {
    file: 'A_two_sum.js',
    badge: 'NODE 22',
    lines: [
      'function twoSum(nums, target) {',
      '  const seen = new Map();',
      '  for (let i = 0; i < nums.length; i++) {',
      '    const need = target - nums[i];',
      '    if (seen.has(need))',
      '      return [seen.get(need), i];',
      '    seen.set(nums[i], i);',
      '  }',
      '  return [];',
      '}',
    ],
    times: ['18 ms', '22 ms', '29 ms'],
  },
}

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

function JudgePreviewCard() {
  const [lang, setLang] = useState<PreviewLang>('CPP')
  const [stage, setStage] = useState<number>(3) // 0=idle, 1=tc1, 2=tc2, 3=done
  const [running, setRunning] = useState(false)

  const snippet = PREVIEW_SNIPPETS[lang]

  const runSimulation = () => {
    if (running) return
    setRunning(true)
    setStage(0)
    window.setTimeout(() => setStage(1), 240)
    window.setTimeout(() => setStage(2), 560)
    window.setTimeout(() => {
      setStage(3)
      setRunning(false)
    }, 900)
  }

  return (
    <div className="a-preview-window a-spotlight a-corner-ticks a-hero-float a-enter a-enter-delay-1">
      <i className="a-tick a-tick-tl" />
      <i className="a-tick a-tick-tr" />
      <i className="a-tick a-tick-bl" />
      <i className="a-tick a-tick-br" />
      <div className="a-preview-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="a-preview-dots">
            <i />
            <i />
            <i className="is-green" />
          </span>
          <span>{snippet.file}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {(['CPP', 'PYTHON', 'JS'] as PreviewLang[]).map((k) => (
            <button
              key={k}
              type="button"
              className={`a-lang-pill ${lang === k ? 'is-active' : ''}`}
              onClick={() => {
                setLang(k)
                runSimulation()
              }}
            >
              {k === 'CPP' ? 'C++' : k === 'PYTHON' ? 'PY' : 'JS'}
            </button>
          ))}
          <button
            type="button"
            className="a-btn a-btn-sm"
            style={{ height: 24, padding: '0 8px', fontSize: 10.5, marginLeft: 4 }}
            onClick={runSimulation}
            disabled={running}
            title="Simulate Judge0 execution"
          >
            {running ? <RotateCw size={11} className="animate-spin" /> : <Play size={11} />}
            Run
          </button>
        </div>
      </div>

      <pre className="a-preview-code" style={{ minHeight: 215 }}>
        {snippet.lines.map((line, idx) => (
          <div key={`${lang}-${idx}`}>
            <span className="a-tok-dim" style={{ display: 'inline-block', width: 22, userSelect: 'none' }}>
              {idx + 1}
            </span>
            <span>{line}</span>
            {idx === snippet.lines.length - 1 && <span className="a-caret" />}
          </div>
        ))}
      </pre>

      <div className="a-preview-verdicts">
        <div className="a-verdict-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--a-text-secondary)' }}>
            <CheckCircle2 size={13} color={stage >= 1 ? 'var(--a-green)' : 'var(--a-dim)'} />
            Test Case #01 (Sample)
          </span>
          <span style={{ color: stage >= 1 ? 'var(--a-green)' : 'var(--a-dim)', fontWeight: 600 }}>
            {stage >= 1 ? `AC · ${snippet.times[0]}` : 'JUDGING…'}
          </span>
        </div>
        <div className="a-verdict-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--a-text-secondary)' }}>
            <CheckCircle2 size={13} color={stage >= 2 ? 'var(--a-green)' : 'var(--a-dim)'} />
            Test Case #02 (Hidden)
          </span>
          <span style={{ color: stage >= 2 ? 'var(--a-green)' : 'var(--a-dim)', fontWeight: 600 }}>
            {stage >= 2 ? `AC · ${snippet.times[1]}` : stage >= 1 ? 'RUNNING…' : 'QUEUED'}
          </span>
        </div>
        <div
          className="a-verdict-row"
          style={{
            borderColor: stage >= 3 ? 'var(--a-green-border)' : 'var(--a-border)',
            background: stage >= 3 ? 'var(--a-green-soft)' : 'var(--a-bg)',
            transition: 'all 220ms ease',
          }}
        >
          <span style={{ color: stage >= 3 ? 'var(--a-green)' : 'var(--a-muted)', fontWeight: 600 }}>
            {stage >= 3 ? 'FINAL VERDICT · ACCEPTED' : 'EVALUATING IN SANDBOX…'}
          </span>
          <span style={{ color: 'var(--a-text)', fontWeight: 600 }}>
            {stage >= 3 ? '100 / 100' : '-- / 100'}
          </span>
        </div>
      </div>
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
    <ArenaShell>
      <div className="a-container">
        {/* ================= SIGNED-OUT LANDING ================= */}
        {!authLoading && !user && (
          <>
            <section className="a-landing-hero">
              <div className="a-enter">
                <div
                  className="arena-mono a-badge-breathe"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'var(--a-green)',
                    padding: '5px 10px',
                    borderRadius: 999,
                    border: '1px solid var(--a-green-border)',
                    background: 'var(--a-green-soft)',
                    marginBottom: 22,
                  }}
                >
                  <span className="a-live-dot" />
                  MANIT Bhopal · Competitive Platform
                </div>

                <h1
                  className="arena-display"
                  style={{
                    fontSize: 'clamp(40px, 5.4vw, 60px)',
                    fontWeight: 700,
                    lineHeight: 1.03,
                    letterSpacing: '-0.04em',
                    margin: '0 0 18px',
                  }}
                >
                  Where MANIT
                  <br />
                  competes{' '}
                  <span style={{ color: 'var(--a-dim)' }}>in code.</span>
                </h1>

                <p
                  style={{
                    fontSize: 15.5,
                    color: 'var(--a-muted)',
                    lineHeight: 1.65,
                    margin: '0 0 30px',
                    maxWidth: 480,
                  }}
                >
                  Timed coding contests, sandboxed multi-language judging, and distraction-free MCQ assessments —
                  engineered by Vision CSE.
                </p>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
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
                  className="arena-mono"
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

              <JudgePreviewCard />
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
            <section className="a-big-stats">
              <div className="a-big-stat">
                <div className="a-big-stat-val is-green">4</div>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Languages Supported
                </div>
              </div>
              <div className="a-big-stat">
                <div className="a-big-stat-val">1000+</div>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Concurrent Ready
                </div>
              </div>
              <div className="a-big-stat">
                <div className="a-big-stat-val is-green">7</div>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Secure Mode Controls
                </div>
              </div>
              <div className="a-big-stat">
                <div className="a-big-stat-val">0</div>
                <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginTop: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Distractions or Clutter
                </div>
              </div>
            </section>

            {/* Loud Editorial USP Showcase */}
            <section style={{ marginTop: 58 }}>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
                <div style={{ maxWidth: 660 }}>
                  <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: 10 }}>
                    Built Different · Our USPs
                  </div>
                  <h2 className="arena-display" style={{ fontSize: 'clamp(30px, 4.4vw, 46px)', fontWeight: 700, margin: 0, lineHeight: 1.04, letterSpacing: '-0.035em' }}>
                    Not another boring judge.
                    <br />
                    <span style={{ color: 'var(--a-dim)' }}>Built to feel like a real sport.</span>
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
                      <p style={{ fontSize: 13.5, color: 'var(--a-muted)', lineHeight: 1.65, margin: 0 }}>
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
            </section>

            {/* Quick 3-Track Strip */}
            <section className="a-track-grid a-enter a-enter-delay-2" style={{ marginTop: 48 }}>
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
            <section className="a-panel a-spotlight a-lift" style={{ marginTop: 48, padding: '48px 32px', textAlign: 'center' }}>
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
