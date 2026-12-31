import { useState } from 'react'
import { CheckCircle2, Clock, Cpu, Play, RotateCw, Terminal } from 'lucide-react'

type ConsoleMode = 'judge' | 'bigo'
type PreviewLang = 'CPP' | 'PYTHON' | 'JS'

interface CodeToken {
  t: string
  c?: 'kw' | 'fn' | 'num' | 'dim' | 'str'
}

const SNIPPETS: Record<
  PreviewLang,
  {
    file: string
    label: string
    badge: string
    runtime: string
    memory: string
    beats: string
    peakBar: number
    times: [string, string, string]
    lines: CodeToken[][]
  }
> = {
  CPP: {
    file: 'two_sum.cpp',
    label: 'C++',
    badge: 'GCC 13 · C++17',
    runtime: '11 ms',
    memory: '14.2 MB',
    beats: '94.8%',
    peakBar: 15,
    times: ['9 ms', '11 ms', '14 ms'],
    lines: [
      [{ t: 'vector', c: 'kw' }, { t: '<' }, { t: 'int', c: 'kw' }, { t: '> ' }, { t: 'twoSum', c: 'fn' }, { t: '(' }, { t: 'vector', c: 'kw' }, { t: '<' }, { t: 'int', c: 'kw' }, { t: '>& a, ' }, { t: 'int', c: 'kw' }, { t: ' k) {' }],
      [{ t: '  unordered_map', c: 'kw' }, { t: '<' }, { t: 'int', c: 'kw' }, { t: ', ' }, { t: 'int', c: 'kw' }, { t: '> seen;' }],
      [{ t: '  ' }, { t: 'for', c: 'kw' }, { t: ' (' }, { t: 'int', c: 'kw' }, { t: ' i = ' }, { t: '0', c: 'num' }, { t: '; i < a.size(); ++i) {' }],
      [{ t: '    ' }, { t: 'int', c: 'kw' }, { t: ' need = k - a[i];' }],
      [{ t: '    ' }, { t: 'if', c: 'kw' }, { t: ' (seen.count(need))' }],
      [{ t: '      ' }, { t: 'return', c: 'kw' }, { t: ' {seen[need], i};' }],
      [{ t: '    seen[a[i]] = i;' }],
      [{ t: '  }' }],
      [{ t: '  ' }, { t: 'return', c: 'kw' }, { t: ' {};' }],
      [{ t: '}' }],
    ],
  },
  PYTHON: {
    file: 'two_sum.py',
    label: 'PY',
    badge: 'CPython 3.11',
    runtime: '24 ms',
    memory: '18.6 MB',
    beats: '89.2%',
    peakBar: 13,
    times: ['21 ms', '24 ms', '29 ms'],
    lines: [
      [{ t: 'def ', c: 'kw' }, { t: 'two_sum', c: 'fn' }, { t: '(nums: list[int], target: int):' }],
      [{ t: '    seen = {}' }],
      [{ t: '    ' }, { t: 'for', c: 'kw' }, { t: ' i, x ' }, { t: 'in', c: 'kw' }, { t: ' enumerate(nums):' }],
      [{ t: '        need = target - x' }],
      [{ t: '        ' }, { t: 'if', c: 'kw' }, { t: ' need ' }, { t: 'in', c: 'kw' }, { t: ' seen:' }],
      [{ t: '            ' }, { t: 'return', c: 'kw' }, { t: ' [seen[need], i]' }],
      [{ t: '        seen[x] = i' }],
      [{ t: '    ' }, { t: 'return', c: 'kw' }, { t: ' []' }],
    ],
  },
  JS: {
    file: 'two_sum.js',
    label: 'JS',
    badge: 'Node.js 22 LTS',
    runtime: '18 ms',
    memory: '41.8 MB',
    beats: '91.4%',
    peakBar: 14,
    times: ['15 ms', '18 ms', '22 ms'],
    lines: [
      [{ t: 'function ', c: 'kw' }, { t: 'twoSum', c: 'fn' }, { t: '(nums, target) {' }],
      [{ t: '  ' }, { t: 'const', c: 'kw' }, { t: ' seen = ' }, { t: 'new', c: 'kw' }, { t: ' Map();' }],
      [{ t: '  ' }, { t: 'for', c: 'kw' }, { t: ' (' }, { t: 'let', c: 'kw' }, { t: ' i = ' }, { t: '0', c: 'num' }, { t: '; i < nums.length; i++) {' }],
      [{ t: '    ' }, { t: 'const', c: 'kw' }, { t: ' need = target - nums[i];' }],
      [{ t: '    ' }, { t: 'if', c: 'kw' }, { t: ' (seen.has(need))' }],
      [{ t: '      ' }, { t: 'return', c: 'kw' }, { t: ' [seen.get(need), i];' }],
      [{ t: '    seen.set(nums[i], i);' }],
      [{ t: '  }' }],
      [{ t: '  ' }, { t: 'return', c: 'kw' }, { t: ' [];' }],
      [{ t: '}' }],
    ],
  },
}

const DIST_BARS = [12, 18, 26, 38, 52, 68, 84, 96, 88, 72, 60, 48, 38, 30, 22, 16, 11, 8]

interface BigOItem {
  key: string
  label: string
  ops: string
  est: string
  ok: boolean
  path: string
}

const BIG_O_CURVES: BigOItem[] = [
  { key: 'o1', label: 'O(1)', ops: '1 op', est: '< 1 ms', ok: true, path: 'M 14 148 L 306 146' },
  { key: 'ologn', label: 'O(log n)', ops: '17 ops', est: '2 ms', ok: true, path: 'M 14 148 Q 70 124, 306 120' },
  { key: 'on', label: 'O(n)', ops: '10⁵ ops', est: '11 ms', ok: true, path: 'M 14 148 L 306 72' },
  { key: 'onlogn', label: 'O(n log n)', ops: '1.7×10⁶', est: '84 ms', ok: true, path: 'M 14 148 Q 160 112, 306 38' },
  { key: 'on2', label: 'O(n²)', ops: '10¹⁰ ops', est: 'TLE > 1s', ok: false, path: 'M 14 148 Q 130 140, 178 14' },
]

const STAGES = ['PARSE', 'COMPILE', 'TC #01', 'TC #02', 'VERDICT']

export function ArenaHeroConsole() {
  const [mode, setMode] = useState<ConsoleMode>('judge')
  const [lang, setLang] = useState<PreviewLang>('CPP')
  const [stage, setStage] = useState<number>(4) // 0..4
  const [running, setRunning] = useState(false)
  const [selectedBigO, setSelectedBigO] = useState<string>('on')

  const snippet = SNIPPETS[lang]
  const activeCurve = BIG_O_CURVES.find((c) => c.key === selectedBigO) ?? BIG_O_CURVES[2]!

  const runSimulation = (nextLang?: PreviewLang) => {
    if (nextLang) setLang(nextLang)
    setRunning(true)
    setStage(0)
    window.setTimeout(() => setStage(1), 190)
    window.setTimeout(() => setStage(2), 400)
    window.setTimeout(() => setStage(3), 650)
    window.setTimeout(() => {
      setStage(4)
      setRunning(false)
    }, 900)
  }

  return (
    <div className="a-hc-shell a-corner-ticks a-spotlight a-hero-in-panel">
      <i className="a-tick a-tick-tl" />
      <i className="a-tick a-tick-tr" />
      <i className="a-tick a-tick-bl" />
      <i className="a-tick a-tick-br" />

      {/* Instrument top bar */}
      <div className="a-hc-header">
        <div className="a-hc-brand">
          <span className={`a-hc-status-dot ${running ? 'is-busy' : ''}`} />
          <span className="arena-mono">{running ? 'JUDGING' : 'JUDGE0 · LIVE'}</span>
        </div>

        <div className="a-hc-tabs" role="tablist" aria-label="Console view">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'judge'}
            className={`a-hc-tab ${mode === 'judge' ? 'is-active' : ''}`}
            onClick={() => setMode('judge')}
          >
            <Terminal size={11} />
            Code
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'bigo'}
            className={`a-hc-tab ${mode === 'bigo' ? 'is-active' : ''}`}
            onClick={() => setMode('bigo')}
          >
            <Cpu size={11} />
            Big-O
          </button>
        </div>
      </div>

      {/* ================= MODE 1: INTERACTIVE JUDGE ================= */}
      {mode === 'judge' && (
        <div className="a-hc-body">
          <div className="a-hc-filebar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-text)' }}>
                {snippet.file}
              </span>
              <span className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)' }}>
                {snippet.badge}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {(['CPP', 'PYTHON', 'JS'] as PreviewLang[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`a-lang-pill ${lang === k ? 'is-active' : ''}`}
                  onClick={() => runSimulation(k)}
                >
                  {SNIPPETS[k].label}
                </button>
              ))}
              <button
                type="button"
                className="a-hc-run-btn"
                onClick={() => runSimulation()}
                disabled={running}
                title="Run sandbox simulation"
              >
                {running ? <RotateCw size={11} className="animate-spin" /> : <Play size={10} fill="currentColor" />}
                Run
              </button>
            </div>
          </div>

          <pre className="a-hc-code">
            {snippet.lines.map((tokens, lineIdx) => (
              <div key={`${lang}-${lineIdx}`} className="a-hc-code-line">
                <span className="a-hc-ln">{lineIdx + 1}</span>
                <span>
                  {tokens.map((tok, ti) => (
                    <span key={ti} className={tok.c ? `a-tok-${tok.c}` : undefined}>
                      {tok.t}
                    </span>
                  ))}
                  {lineIdx === snippet.lines.length - 1 && <span className="a-caret" />}
                </span>
              </div>
            ))}
          </pre>

          {/* 5-stage pipeline visualizer */}
          <div className="a-hc-pipeline">
            {STAGES.map((label, i) => {
              const done = stage >= i && !(running && i === stage)
              const active = running && stage === i
              return (
                <div key={label} className={`a-hc-stage ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                  <span className="a-hc-stage-bar" />
                  <span className="arena-mono">{label}</span>
                </div>
              )
            })}
          </div>

          {/* Runtime percentile spark chart + verdict summary */}
          <div className="a-hc-telemetry">
            <div className="a-hc-chart-box">
              <div className="a-hc-chart-meta">
                <span className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)', letterSpacing: '0.08em' }}>
                  RUNTIME DIST.
                </span>
                <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', fontWeight: 600 }}>
                  {stage >= 4 ? `Beats ${snippet.beats}` : 'Profiling…'}
                </span>
              </div>
              <div className="a-hc-bars" aria-hidden="true">
                {DIST_BARS.map((h, i) => (
                  <span
                    key={i}
                    className={`a-hc-bar ${i === snippet.peakBar && stage >= 4 ? 'is-peak' : i < snippet.peakBar && stage >= 4 ? 'is-fast' : ''}`}
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </div>

            <div className="a-hc-metrics">
              <div className="a-hc-metric">
                <span className="a-hc-metric-k">TIME</span>
                <span className="a-hc-metric-v">{stage >= 4 ? snippet.runtime : '-- ms'}</span>
              </div>
              <div className="a-hc-metric">
                <span className="a-hc-metric-k">MEM</span>
                <span className="a-hc-metric-v">{stage >= 4 ? snippet.memory : '-- MB'}</span>
              </div>
              <div className={`a-hc-verdict-chip ${stage >= 4 ? 'is-ac' : ''}`}>
                {stage >= 4 ? (
                  <>
                    <CheckCircle2 size={12} />
                    AC · 100/100
                  </>
                ) : (
                  <>
                    <Clock size={12} />
                    EVALUATING
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODE 2: INTERACTIVE BIG-O LAB ================= */}
      {mode === 'bigo' && (
        <div className="a-hc-body">
          <div className="a-hc-subhead">
            <span className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-muted)' }}>
              Time-limit budget at n = 10⁵ · 1000 ms
            </span>
            <span
              className="arena-mono"
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: activeCurve.ok ? 'var(--a-green)' : 'var(--a-red)',
              }}
            >
              {activeCurve.ok ? `PASS · ${activeCurve.est}` : activeCurve.est}
            </span>
          </div>

          <div className="a-hc-bigo-graph">
            <svg viewBox="0 0 320 164" width="100%" height="164" aria-label="Time complexity comparison">
              {/* Subtle horizontal grid */}
              {[36, 72, 108, 148].map((y) => (
                <line key={y} x1="14" y1={y} x2="306" y2={y} stroke="var(--a-border)" strokeDasharray="3 4" />
              ))}
              {/* TLE threshold line */}
              <line x1="14" y1="26" x2="306" y2="26" stroke="var(--a-red)" strokeOpacity="0.4" strokeDasharray="4 3" />
              <text x="18" y="21" fill="var(--a-red)" fontSize="8.5" fontFamily="var(--a-font-mono)" opacity="0.85">
                TLE LIMIT · 1000 ms
              </text>

              {BIG_O_CURVES.map((c) => {
                const isSel = c.key === selectedBigO
                const stroke = isSel
                  ? c.ok
                    ? 'var(--a-green)'
                    : 'var(--a-red)'
                  : 'var(--a-dim)'
                return (
                  <path
                    key={c.key}
                    d={c.path}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSel ? 2.4 : 1.15}
                    strokeOpacity={isSel ? 1 : 0.35}
                    strokeLinecap="round"
                    style={{ transition: 'stroke 200ms ease, stroke-width 200ms ease, stroke-opacity 200ms ease' }}
                  />
                )
              })}
            </svg>
          </div>

          <div className="a-hc-bigo-pills">
            {BIG_O_CURVES.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`a-hc-bigo-pill ${selectedBigO === c.key ? (c.ok ? 'is-active' : 'is-tle') : ''}`}
                onClick={() => setSelectedBigO(c.key)}
                onMouseEnter={() => setSelectedBigO(c.key)}
              >
                <span>{c.label}</span>
              </button>
            ))}
          </div>

          <div className="a-hc-bigo-foot">
            <div>
              <span className="a-hc-metric-k">SELECTED</span>
              <div className="arena-mono" style={{ fontSize: 13, color: 'var(--a-text)', fontWeight: 600 }}>
                {activeCurve.label}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className="a-hc-metric-k">OPS AT n=10⁵</span>
              <div className="arena-mono" style={{ fontSize: 13, color: activeCurve.ok ? 'var(--a-green)' : 'var(--a-red)', fontWeight: 600 }}>
                {activeCurve.ops}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
