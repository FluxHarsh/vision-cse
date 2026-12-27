import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Editor, { type Monaco } from '@monaco-editor/react'
import ReactMarkdown from 'react-markdown'
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react'
import { VerdictPill } from '../components/VerdictPill'
import { useArenaTheme } from '../context/ArenaThemeContext'
import { useIntegrityMonitor } from '../hooks/useIntegrityMonitor'
import { arenaApi, ArenaApiError } from '../lib/api'
import { DIFFICULTY_META, formatCountdown, LANGUAGE_META } from '../lib/format'
import type {
  ContestProblemListItem,
  Language,
  SampleRunResult,
  StudentContest,
  StudentProblemDetail,
  SubmissionDetail,
  SubmissionSummary,
} from '../lib/types'

function defineArenaThemes(monaco: Monaco) {
  monaco.editor.defineTheme('arena-matte', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '7b868e', fontStyle: 'italic' },
      { token: 'keyword', foreground: '34d373' },
      { token: 'string', foreground: '86efac' },
      { token: 'number', foreground: 'e5e9ec' },
      { token: 'type', foreground: 'a7f3d0' },
    ],
    colors: {
      'editor.background': '#16191b',
      'editor.foreground': '#f0f2f1',
      'editorLineNumber.foreground': '#5a646b',
      'editorLineNumber.activeForeground': '#34d373',
      'editor.lineHighlightBackground': '#1f2326',
      'editor.selectionBackground': '#34d3732e',
      'editorCursor.foreground': '#34d373',
      'editorGutter.background': '#16191b',
      'editorIndentGuide.background': '#272c30',
      'editorWidget.background': '#1c1f21',
      'editorWidget.border': '#32383d',
    },
  })

  monaco.editor.defineTheme('arena-paper', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '7b857e', fontStyle: 'italic' },
      { token: 'keyword', foreground: '15803d', fontStyle: 'bold' },
      { token: 'string', foreground: '166534' },
      { token: 'number', foreground: '0c120e' },
      { token: 'type', foreground: '14532d' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#0c120e',
      'editorLineNumber.foreground': '#9aa39d',
      'editorLineNumber.activeForeground': '#15803d',
      'editor.lineHighlightBackground': '#f2f4f0',
      'editor.selectionBackground': '#15803d20',
      'editorCursor.foreground': '#15803d',
      'editorGutter.background': '#ffffff',
      'editorIndentGuide.background': '#e5e8e2',
      'editorWidget.background': '#f5f6f4',
      'editorWidget.border': '#d4d8d2',
    },
  })
}

export default function ArenaWorkspacePage() {
  const { contestId, label } = useParams<{ contestId: string; label: string }>()
  const [searchParams] = useSearchParams()
  const virtualSessionId = searchParams.get('virtual') ?? undefined
  const navigate = useNavigate()
  const { theme, toggleTheme } = useArenaTheme()

  const [contest, setContest] = useState<StudentContest | null>(null)
  const [problemList, setProblemList] = useState<ContestProblemListItem[]>([])
  const [problem, setProblem] = useState<StudentProblemDetail | null>(null)
  const [contestSubs, setContestSubs] = useState<SubmissionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  const [leftTab, setLeftTab] = useState<'statement' | 'submissions'>('statement')
  const [outputTab, setOutputTab] = useState<'results' | 'custom'>('results')
  const [outputCollapsed, setOutputCollapsed] = useState(false)

  // Resizable split-pane width % (desktop)
  const [leftWidthPct, setLeftWidthPct] = useState(45)
  const [dragging, setDragging] = useState(false)
  const splitRef = useRef<HTMLDivElement>(null)

  const [language, setLanguage] = useState<Language>('CPP')
  const [fontSize, setFontSize] = useState(13.5)
  const [code, setCode] = useState<string>(LANGUAGE_META.CPP.starter)
  const [customStdin, setCustomStdin] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)

  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([])
  const [activeSubmission, setActiveSubmission] = useState<SubmissionDetail | null>(null)
  const [sampleResults, setSampleResults] = useState<SampleRunResult[] | null>(null)
  const [outputMessage, setOutputMessage] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null)

  const storageKey = (lang: Language) => `arena:code:${contestId}:${label}:${lang}`

  const loadWorkspace = useCallback(async () => {
    if (!contestId || !label) return
    setLoading(true)
    setError(null)
    try {
      const [{ contest: c }, { problems }, { problem: p }, allSubRes] = await Promise.all([
        arenaApi.getContest(contestId),
        arenaApi.listContestProblems(contestId),
        arenaApi.getContestProblem(contestId, label),
        arenaApi.listSubmissions({ contestId, limit: 100 }).catch(() => ({ items: [], total: 0 })),
      ])
      setContest(c)
      setProblemList(problems)
      setProblem(p)
      setContestSubs(allSubRes.items)
      setSubmissions(allSubRes.items.filter((s) => s.problemId === p.id))
      setTick(0)

      const initialLang = p.allowedLanguages.includes(language)
        ? language
        : (p.allowedLanguages[0] ?? 'CPP')
      setLanguage(initialLang)
      const saved = localStorage.getItem(`arena:code:${contestId}:${label}:${initialLang}`)
      setCode(saved ?? LANGUAGE_META[initialLang].starter)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not load problem.')
    } finally {
      setLoading(false)
    }
  }, [contestId, label]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = window.setTimeout(() => void loadWorkspace(), 0)
    return () => window.clearTimeout(id)
  }, [loadWorkspace])

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  // Drag-to-resize split pane
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const container = splitRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const pct = ((e.clientX - rect.left) / rect.width) * 100
      setLeftWidthPct(Math.max(28, Math.min(68, pct)))
    }
    const onUp = () => setDragging(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [dragging])

  // Poll active submission while QUEUED or RUNNING
  useEffect(() => {
    if (!activeSubmission) return
    if (activeSubmission.status === 'JUDGED' || activeSubmission.status === 'INFRA_FAILURE') return

    const id = window.setInterval(() => {
      arenaApi
        .getSubmission(activeSubmission.id)
        .then(({ submission }) => {
          setActiveSubmission(submission)
          setSubmissions((prev) =>
            prev.map((item) => (item.id === submission.id ? { ...item, ...submission } : item)),
          )
          setContestSubs((prev) =>
            prev.map((item) => (item.id === submission.id ? { ...item, ...submission } : item)),
          )
        })
        .catch(() => {
          /* ignore transient poll error */
        })
    }, 1500)
    return () => window.clearInterval(id)
  }, [activeSubmission])

  const solvedProblemIds = useMemo(
    () => new Set(contestSubs.filter((s) => s.verdict === 'ACCEPTED').map((s) => s.problemId)),
    [contestSubs],
  )

  const handleLanguageChange = (next: Language) => {
    if (contestId && label) {
      localStorage.setItem(storageKey(language), code)
    }
    setLanguage(next)
    const saved = contestId && label ? localStorage.getItem(storageKey(next)) : null
    setCode(saved ?? LANGUAGE_META[next].starter)
  }

  const handleCodeChange = (val: string | undefined) => {
    const next = val ?? ''
    setCode(next)
    if (contestId && label) {
      localStorage.setItem(storageKey(language), next)
    }
  }

  const handleResetCode = () => {
    const starter = LANGUAGE_META[language].starter
    setCode(starter)
    if (contestId && label) localStorage.setItem(storageKey(language), starter)
  }

  const handleCopyCode = () => {
    void navigator.clipboard.writeText(code)
    setCopiedCode(true)
    window.setTimeout(() => setCopiedCode(false), 1200)
  }

  const handleRun = useCallback(async () => {
    if (!contestId || !label || running) return
    setRunning(true)
    setOutputCollapsed(false)
    setOutputTab('results')
    setOutputMessage(null)
    setActiveSubmission(null)
    setSampleResults(null)
    try {
      const res = await arenaApi.runSamples(contestId, label, {
        language,
        sourceCode: code,
        ...(outputTab === 'custom' && customStdin.length > 0 ? { customStdin } : {}),
      })
      setSampleResults(res.results)
    } catch (err) {
      setOutputMessage(err instanceof ArenaApiError ? err.message : 'Run failed. Is Judge0 configured?')
    } finally {
      setRunning(false)
    }
  }, [contestId, label, language, code, customStdin, outputTab, running])

  const handleSubmit = useCallback(async () => {
    if (!contestId || !label || submitting) return
    setSubmitting(true)
    setOutputCollapsed(false)
    setOutputTab('results')
    setOutputMessage(null)
    setSampleResults(null)
    try {
      const res = await arenaApi.submitCode(contestId, label, {
        language,
        sourceCode: code,
        ...(virtualSessionId ? { virtualSessionId } : {}),
      })
      setSubmissions((prev) => [res.submission, ...prev])
      setContestSubs((prev) => [res.submission, ...prev])
      const detail = await arenaApi.getSubmission(res.submissionId)
      setActiveSubmission(detail.submission)
    } catch (err) {
      setOutputMessage(err instanceof ArenaApiError ? err.message : 'Submission failed.')
    } finally {
      setSubmitting(false)
    }
  }, [contestId, label, language, code, virtualSessionId, submitting])

  // Keyboard shortcuts: Cmd/Ctrl + Enter to Submit, Cmd/Ctrl + ' to Run
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void handleSubmit()
      } else if ((e.metaKey || e.ctrlKey) && e.key === "'") {
        e.preventDefault()
        void handleRun()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleSubmit, handleRun])

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text)
    setCopiedIdx(key)
    window.setTimeout(() => setCopiedIdx(null), 1200)
  }

  const isLiveOfficial = contest?.phase === 'running' && !virtualSessionId
  const integrity = useIntegrityMonitor({
    enabled: Boolean(isLiveOfficial),
    ...(contestId ? { contestId } : {}),
  })

  const remaining = contest
    ? contest.phase === 'running'
      ? Math.max(0, (contest.endsInSeconds ?? 0) - tick)
      : Math.max(0, (contest.startsInSeconds ?? 0) - tick)
    : 0

  return (
    <div className="arena-root a-workspace">
      {/* Topbar */}
      <header className="a-workspace-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <Link
            to={`/arena/contests/${contestId}`}
            className="a-btn a-btn-ghost a-btn-sm"
            style={{ paddingInline: 8 }}
            title="Back to contest"
          >
            <ArrowLeft size={15} />
          </Link>

          <span
            className="arena-display"
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: 210,
            }}
          >
            {contest?.title ?? 'Contest'}
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 4 }}>
            {problemList.map((p) => {
              const isSolved = problem && p.label === problem.label && solvedProblemIds.has(problem.id)
              return (
                <button
                  key={p.label}
                  type="button"
                  className={`a-prob-pill ${p.label === label ? 'is-active' : ''}`}
                  onClick={() => navigate(`/arena/contests/${contestId}/problems/${p.label}${virtualSessionId ? `?virtual=${virtualSessionId}` : ''}`)}
                  title={`${p.label}. ${p.title} (${p.points} pts)`}
                >
                  {p.label}
                  {isSolved && <span className="a-prob-pill-dot" />}
                </button>
              )
            })}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {virtualSessionId && (
            <span className="a-pill a-pill-amber" style={{ height: 22, fontSize: 10 }}>
              Virtual Mode
            </span>
          )}
          {contest?.phase === 'running' && (
            <span
              className="a-clock-chip"
              style={{
                color: remaining < 300 ? 'var(--a-red)' : 'var(--a-green)',
                fontWeight: 600,
                borderColor: remaining < 300 ? 'rgba(239,68,68,0.35)' : 'var(--a-green-border)',
              }}
            >
              {formatCountdown(remaining)}
            </span>
          )}
          {isLiveOfficial && (
            <span
              className={`a-pill ${integrity.warningCount > 0 ? 'a-pill-amber' : 'a-pill-green'}`}
              title="Tab switches, focus loss, fullscreen exit, and copy/paste hints are recorded for human review."
              style={{ height: 24, fontSize: 10 }}
            >
              {integrity.warningCount > 0 ? (
                <>
                  <AlertTriangle size={11} />
                  {integrity.warningCount} Alert{integrity.warningCount > 1 ? 's' : ''}
                </>
              ) : (
                <>
                  <ShieldCheck size={11} />
                  Monitored
                </>
              )}
            </span>
          )}
          <button
            type="button"
            className="a-btn a-btn-sm"
            style={{ width: 31, padding: 0 }}
            onClick={() => void integrity.toggleFullscreen()}
            title={integrity.isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen mode'}
            aria-label="Toggle fullscreen"
          >
            {integrity.isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            type="button"
            className="a-btn a-btn-sm"
            style={{ width: 31, padding: 0 }}
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>
          <Link to={`/arena/contests/${contestId}/leaderboard`} className="a-btn a-btn-sm">
            <BarChart3 size={13} />
            Standings
          </Link>
        </div>
      </header>

      {integrity.lastWarning && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 16px',
            background: 'var(--a-amber-soft)',
            borderBottom: '1px solid rgba(234, 179, 8, 0.35)',
            color: 'var(--a-amber)',
            fontSize: 12,
            flexShrink: 0,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={13} />
            <strong>Integrity Notice:</strong> {integrity.lastWarning} (Events are reviewed by coordinators only.)
          </span>
          <button
            type="button"
            onClick={integrity.clearWarning}
            style={{ background: 'none', border: 0, color: 'var(--a-amber)', cursor: 'pointer', display: 'inline-flex', padding: 2 }}
            aria-label="Dismiss warning"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading && (
        <div style={{ padding: 36, color: 'var(--a-muted)', fontSize: 13 }}>Loading workspace…</div>
      )}
      {error && (
        <div style={{ padding: 36, color: 'var(--a-red)', fontSize: 13 }}>{error}</div>
      )}

      {!loading && !error && problem && (
        <div
          ref={splitRef}
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            overflow: 'hidden',
            userSelect: dragging ? 'none' : 'auto',
          }}
        >
          {/* LEFT PANE: Statement / Submissions */}
          <section
            className="a-pane-left"
            style={{ width: `${leftWidthPct}%`, flexShrink: 0, borderRight: 0 }}
          >
            <div className="a-tabs" style={{ padding: '0 24px', background: 'var(--a-surface)', flexShrink: 0 }}>
              <button
                type="button"
                className={`a-tab ${leftTab === 'statement' ? 'is-active' : ''}`}
                onClick={() => setLeftTab('statement')}
              >
                Description
              </button>
              <button
                type="button"
                className={`a-tab ${leftTab === 'submissions' ? 'is-active' : ''}`}
                onClick={() => setLeftTab('submissions')}
              >
                Submissions
                {submissions.length > 0 && (
                  <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>
                    {submissions.length}
                  </span>
                )}
              </button>
            </div>

            <div className="a-pane-scroll">
              {leftTab === 'statement' ? (
                <>
                  <div style={{ marginBottom: 22, paddingBottom: 18, borderBottom: '1px solid var(--a-border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                      <span className="arena-mono" style={{ fontSize: 12.5, color: 'var(--a-green)', fontWeight: 700 }}>
                        {problem.label}.
                      </span>
                      <h1 className="arena-display" style={{ fontSize: 23, fontWeight: 700, margin: 0 }}>
                        {problem.title}
                      </h1>
                      {solvedProblemIds.has(problem.id) && (
                        <span className="a-pill a-pill-green" style={{ marginLeft: 'auto' }}>
                          <Check size={11} />
                          Solved
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className={`a-pill ${DIFFICULTY_META[problem.difficulty].tone}`}>
                        {DIFFICULTY_META[problem.difficulty].label}
                      </span>
                      <span className="a-pill a-pill-zinc">{problem.points} pts</span>
                      <span className="a-pill a-pill-zinc">TL · {problem.timeLimitMs} ms</span>
                      <span className="a-pill a-pill-zinc">ML · {problem.memoryLimitMb} MB</span>
                    </div>
                  </div>

                  <div className="a-prose">
                    <ReactMarkdown>{problem.statement}</ReactMarkdown>
                  </div>

                  {problem.inputFormat && (
                    <div style={{ marginTop: 22 }}>
                      <h3 className="arena-mono" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.09em', color: 'var(--a-dim)', marginBottom: 6 }}>
                        Input Format
                      </h3>
                      <div className="a-prose">
                        <ReactMarkdown>{problem.inputFormat}</ReactMarkdown>
                      </div>
                    </div>
                  )}

                  {problem.outputFormat && (
                    <div style={{ marginTop: 18 }}>
                      <h3 className="arena-mono" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.09em', color: 'var(--a-dim)', marginBottom: 6 }}>
                        Output Format
                      </h3>
                      <div className="a-prose">
                        <ReactMarkdown>{problem.outputFormat}</ReactMarkdown>
                      </div>
                    </div>
                  )}

                  {problem.constraints && (
                    <div style={{ marginTop: 18 }}>
                      <h3 className="arena-mono" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.09em', color: 'var(--a-dim)', marginBottom: 6 }}>
                        Constraints
                      </h3>
                      <div className="a-prose">
                        <ReactMarkdown>{problem.constraints}</ReactMarkdown>
                      </div>
                    </div>
                  )}

                  {problem.samples.length > 0 && (
                    <div style={{ marginTop: 26 }}>
                      <h3 className="arena-mono" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.09em', color: 'var(--a-dim)', marginBottom: 10 }}>
                        Sample Cases
                      </h3>
                      {problem.samples.map((s, idx) => (
                        <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                          <div className="a-sample-block" style={{ marginBottom: 0 }}>
                            <div className="a-sample-head">
                              <span>Input #{idx + 1}</span>
                              <button
                                type="button"
                                onClick={() => copyText(`in-${idx}`, s.input)}
                                style={{ background: 'none', border: 0, color: 'var(--a-muted)', cursor: 'pointer', display: 'inline-flex', padding: 0 }}
                                title="Copy input"
                              >
                                {copiedIdx === `in-${idx}` ? <Check size={12} color="var(--a-green)" /> : <Copy size={12} />}
                              </button>
                            </div>
                            <pre className="a-sample-pre">{s.input}</pre>
                          </div>

                          <div className="a-sample-block" style={{ marginBottom: 0 }}>
                            <div className="a-sample-head">
                              <span>Output #{idx + 1}</span>
                              <button
                                type="button"
                                onClick={() => copyText(`out-${idx}`, s.output)}
                                style={{ background: 'none', border: 0, color: 'var(--a-muted)', cursor: 'pointer', display: 'inline-flex', padding: 0 }}
                                title="Copy output"
                              >
                                {copiedIdx === `out-${idx}` ? <Check size={12} color="var(--a-green)" /> : <Copy size={12} />}
                              </button>
                            </div>
                            <pre className="a-sample-pre">{s.output}</pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <thead>
                      <tr>
                        <th>Verdict</th>
                        <th>Lang</th>
                        <th style={{ textAlign: 'right' }}>Tests</th>
                        <th style={{ textAlign: 'right' }}>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.length === 0 && (
                        <tr>
                          <td colSpan={4} style={{ textAlign: 'center', color: 'var(--a-muted)', padding: 28 }}>
                            No submissions yet.
                          </td>
                        </tr>
                      )}
                      {submissions.map((sub) => (
                        <tr
                          key={sub.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            void arenaApi.getSubmission(sub.id).then(({ submission }) => {
                              setActiveSubmission(submission)
                              setSampleResults(null)
                              setOutputTab('results')
                              setOutputCollapsed(false)
                            })
                          }}
                        >
                          <td>
                            <VerdictPill verdict={sub.verdict} status={sub.status} compact />
                          </td>
                          <td className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-muted)' }}>
                            {LANGUAGE_META[sub.language].label}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right', fontSize: 12 }}>
                            {sub.passedTests}/{sub.totalTests}
                          </td>
                          <td className="arena-mono" style={{ textAlign: 'right', fontSize: 12, color: 'var(--a-muted)' }}>
                            {sub.executionTimeMs !== null ? `${sub.executionTimeMs}ms` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* DRAGGABLE RESIZE HANDLE */}
          <div
            className={`a-split-handle ${dragging ? 'is-dragging' : ''}`}
            onMouseDown={() => setDragging(true)}
            title="Drag to resize panes"
          />

          {/* RIGHT PANE: Monaco Editor + Collapsible Output Drawer */}
          <section className="a-pane-right" style={{ flex: 1, minWidth: 0 }}>
            <div className="a-editor-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <select
                  className="a-select arena-mono"
                  value={language}
                  onChange={(e) => handleLanguageChange(e.target.value as Language)}
                  style={{ width: 132, height: 30, fontSize: 12, padding: '0 8px' }}
                >
                  {problem.allowedLanguages.map((lang) => (
                    <option key={lang} value={lang}>
                      {LANGUAGE_META[lang].label}
                    </option>
                  ))}
                </select>

                <div style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid var(--a-border)', borderRadius: 5, background: 'var(--a-bg)' }}>
                  <button
                    type="button"
                    className="a-btn a-btn-ghost a-btn-sm"
                    style={{ width: 26, height: 26, padding: 0 }}
                    onClick={() => setFontSize((s) => Math.max(11, s - 1))}
                    title="Decrease font size"
                  >
                    <Minus size={11} />
                  </button>
                  <span className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-muted)', minWidth: 26, textAlign: 'center' }}>
                    {fontSize}
                  </span>
                  <button
                    type="button"
                    className="a-btn a-btn-ghost a-btn-sm"
                    style={{ width: 26, height: 26, padding: 0 }}
                    onClick={() => setFontSize((s) => Math.min(20, s + 1))}
                    title="Increase font size"
                  >
                    <Plus size={11} />
                  </button>
                </div>

                <button
                  type="button"
                  className="a-btn a-btn-ghost a-btn-sm"
                  style={{ width: 28, height: 28, padding: 0 }}
                  onClick={handleCopyCode}
                  title="Copy code"
                >
                  {copiedCode ? <Check size={13} color="var(--a-green)" /> : <Copy size={13} />}
                </button>
                <button
                  type="button"
                  className="a-btn a-btn-ghost a-btn-sm"
                  style={{ width: 28, height: 28, padding: 0 }}
                  onClick={handleResetCode}
                  title="Reset to starter code"
                >
                  <RotateCcw size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)' }}>
                  ⌘+Enter
                </span>
                <button
                  type="button"
                  className="a-btn a-btn-sm"
                  onClick={() => void handleRun()}
                  disabled={running || submitting}
                >
                  <Play size={12} />
                  {running ? 'Running…' : 'Run'}
                </button>
                <button
                  type="button"
                  className="a-btn a-btn-primary a-btn-sm"
                  onClick={() => void handleSubmit()}
                  disabled={running || submitting}
                >
                  <Send size={12} />
                  {submitting ? 'Submitting…' : 'Submit'}
                </button>
              </div>
            </div>

            <div
              className="a-editor-area"
              onCopyCapture={(e) => {
                if (!isLiveOfficial) return
                e.preventDefault()
                integrity.reportEvent('COPY_ATTEMPT', 'Copy is disabled inside the editor during live contests', false)
              }}
              onPasteCapture={(e) => {
                if (!isLiveOfficial) return
                e.preventDefault()
                integrity.reportEvent('PASTE_ATTEMPT', 'Paste is disabled inside the editor during live contests', true)
              }}
              onCutCapture={(e) => {
                if (!isLiveOfficial) return
                e.preventDefault()
                integrity.reportEvent('COPY_ATTEMPT', 'Cut is disabled inside the editor during live contests', false)
              }}
              onContextMenuCapture={(e) => {
                if (!isLiveOfficial) return
                e.preventDefault()
                integrity.reportEvent('RIGHT_CLICK', 'Right-click is disabled in the editor during live contests', false)
              }}
            >
              <Editor
                height="100%"
                language={LANGUAGE_META[language].monaco}
                value={code}
                theme={theme === 'light' ? 'arena-paper' : 'arena-matte'}
                beforeMount={defineArenaThemes}
                onChange={handleCodeChange}
                onMount={(editor, monaco) => {
                  if (!isLiveOfficial) return
                  // Block Ctrl/Cmd + C / V / X inside Monaco during live official contests
                  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyC, () => {
                    integrity.reportEvent('COPY_ATTEMPT', 'Copy is disabled inside the editor during live contests', false)
                  })
                  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyV, () => {
                    integrity.reportEvent('PASTE_ATTEMPT', 'Paste is disabled inside the editor during live contests', true)
                  })
                  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyX, () => {
                    integrity.reportEvent('COPY_ATTEMPT', 'Cut is disabled inside the editor during live contests', false)
                  })
                }}
                options={{
                  fontFamily: '"JetBrains Mono", monospace',
                  fontSize,
                  lineHeight: Math.round(fontSize * 1.65),
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  padding: { top: 14, bottom: 14 },
                  smoothScrolling: true,
                  cursorBlinking: 'smooth',
                  renderLineHighlight: 'line',
                  bracketPairColorization: { enabled: true },
                  contextmenu: !isLiveOfficial,
                  automaticLayout: true,
                }}
              />
            </div>

            {/* Collapsible Output / Console Drawer */}
            <div className="a-output-drawer" style={{ height: outputCollapsed ? 38 : 220, transition: 'height 180ms ease' }}>
              <div
                className="a-tabs"
                style={{
                  padding: '0 14px',
                  flexShrink: 0,
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div style={{ display: 'flex', gap: 18 }}>
                  <button
                    type="button"
                    className={`a-tab ${outputTab === 'results' ? 'is-active' : ''}`}
                    style={{ height: 37, fontSize: 12 }}
                    onClick={() => {
                      setOutputTab('results')
                      setOutputCollapsed(false)
                    }}
                  >
                    Console & Verdict
                  </button>
                  <button
                    type="button"
                    className={`a-tab ${outputTab === 'custom' ? 'is-active' : ''}`}
                    style={{ height: 37, fontSize: 12 }}
                    onClick={() => {
                      setOutputTab('custom')
                      setOutputCollapsed(false)
                    }}
                  >
                    Custom Input
                  </button>
                </div>

                <button
                  type="button"
                  className="a-btn a-btn-ghost a-btn-sm"
                  style={{ width: 26, height: 26, padding: 0 }}
                  onClick={() => setOutputCollapsed((v) => !v)}
                  title={outputCollapsed ? 'Expand console' : 'Collapse console'}
                >
                  {outputCollapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>

              {!outputCollapsed && (
                <div className="a-output-body">
                  {outputTab === 'custom' ? (
                    <textarea
                      className="a-textarea arena-mono"
                      style={{ height: '100%', minHeight: 130, fontSize: 12 }}
                      placeholder="Paste custom stdin here and click Run…"
                      value={customStdin}
                      onChange={(e) => setCustomStdin(e.target.value)}
                    />
                  ) : (
                    <>
                      {outputMessage && <div style={{ color: 'var(--a-red)' }}>{outputMessage}</div>}

                      {activeSubmission && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                            <VerdictPill verdict={activeSubmission.verdict} status={activeSubmission.status} />
                            <span style={{ color: 'var(--a-muted)' }}>
                              {activeSubmission.passedTests}/{activeSubmission.totalTests} tests passed · Score{' '}
                              <strong style={{ color: 'var(--a-text)' }}>
                                {activeSubmission.score}/{activeSubmission.maxScore}
                              </strong>
                            </span>
                            {activeSubmission.executionTimeMs !== null && (
                              <span style={{ color: 'var(--a-dim)' }}>{activeSubmission.executionTimeMs}ms</span>
                            )}
                          </div>
                          {activeSubmission.compileOutput && (
                            <pre style={{ margin: '0 0 10px', color: 'var(--a-red)', whiteSpace: 'pre-wrap' }}>
                              {activeSubmission.compileOutput}
                            </pre>
                          )}
                          {activeSubmission.errorMessage && (
                            <div style={{ color: 'var(--a-amber)', marginBottom: 8 }}>{activeSubmission.errorMessage}</div>
                          )}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {activeSubmission.tests.map((t) => (
                              <span
                                key={t.position}
                                className={`a-pill ${
                                  t.verdict === 'ACCEPTED'
                                    ? 'a-pill-green'
                                    : t.verdict === null
                                      ? 'a-pill-zinc'
                                      : 'a-pill-red'
                                }`}
                              >
                                #{t.position + 1} {t.verdict ? (t.verdict === 'ACCEPTED' ? 'AC' : 'FAIL') : '…'}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {sampleResults && (
                        <div style={{ display: 'grid', gap: 10 }}>
                          {sampleResults.map((r, i) => (
                            <div key={i} style={{ borderBottom: '1px solid var(--a-border)', paddingBottom: 8 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                <span style={{ color: 'var(--a-text)', fontWeight: 600 }}>{r.label}</span>
                                <span
                                  className={`a-pill ${
                                    r.passed === true ? 'a-pill-green' : r.passed === false ? 'a-pill-red' : 'a-pill-zinc'
                                  }`}
                                >
                                  {r.passed === true ? 'PASS' : r.passed === false ? 'FAIL' : r.status}
                                </span>
                                {r.timeMs !== null && (
                                  <span style={{ color: 'var(--a-dim)', fontSize: 11 }}>{r.timeMs}ms</span>
                                )}
                              </div>
                              {r.compileOutput && (
                                <pre style={{ margin: '4px 0 0', color: 'var(--a-red)', whiteSpace: 'pre-wrap' }}>
                                  {r.compileOutput}
                                </pre>
                              )}
                              {r.stdout !== null && (
                                <div style={{ color: 'var(--a-text-secondary)' }}>stdout: {r.stdout}</div>
                              )}
                              {r.stderr && <div style={{ color: 'var(--a-amber)' }}>stderr: {r.stderr}</div>}
                            </div>
                          ))}
                        </div>
                      )}

                      {!outputMessage && !activeSubmission && !sampleResults && (
                        <div style={{ color: 'var(--a-dim)' }}>
                          Press Run (⌘+') to test against sample cases, or Submit (⌘+Enter) to judge on all hidden tests.
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* HackerRank-style Secure Mode Fullscreen Gate (live official contests only) */}
      {!loading && !error && problem && integrity.needsFullscreenGate && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: 'rgba(12, 14, 15, 0.88)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <div className="a-panel" style={{ width: '100%', maxWidth: 480, padding: '32px 30px', borderTop: `3px solid ${integrity.hasEnteredOnce ? 'var(--a-amber)' : 'var(--a-green)'}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              {integrity.hasEnteredOnce ? (
                <AlertTriangle size={22} color="var(--a-amber)" />
              ) : (
                <ShieldCheck size={22} color="var(--a-green)" />
              )}
              <h2 className="arena-display" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
                {integrity.hasEnteredOnce ? 'Fullscreen Required' : 'Secure Contest Mode'}
              </h2>
            </div>

            <p style={{ fontSize: 13.5, color: 'var(--a-muted)', lineHeight: 1.6, margin: '0 0 18px' }}>
              {integrity.hasEnteredOnce
                ? `You exited fullscreen mode during a live round (${integrity.warningCount}/${integrity.violationThreshold} warnings recorded). Return to fullscreen to continue solving.`
                : 'This live official contest runs in Secure Mode to keep rankings fair for every participant:'}
            </p>

            {!integrity.hasEnteredOnce && (
              <ul style={{ margin: '0 0 22px', paddingLeft: 18, display: 'grid', gap: 6, fontSize: 12.5, color: 'var(--a-text-secondary)', lineHeight: 1.5 }}>
                <li>Fullscreen is required while solving problems.</li>
                <li>Tab switches, window blurs, and fullscreen exits are logged with timestamps.</li>
                <li>Copy, paste, and cut are disabled inside the coding editor.</li>
                <li>After {integrity.violationThreshold} warnings your timeline is flagged for admin review (never auto-disqualified).</li>
              </ul>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <Link to={`/arena/contests/${contestId}`} className="a-btn">
                Exit Contest
              </Link>
              <button
                type="button"
                className="a-btn a-btn-primary"
                onClick={() => void integrity.enterFullscreen()}
              >
                <Maximize2 size={14} />
                {integrity.hasEnteredOnce ? 'Return to Fullscreen' : 'Enter Fullscreen & Start'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
