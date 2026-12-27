import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { useArenaTheme } from '../context/ArenaThemeContext'
import { arenaApi, ArenaApiError } from '../lib/api'
import { formatCountdown } from '../lib/format'
import type { AttemptResult, AttemptStateResponse, StudentQuestion } from '../lib/types'

export default function ArenaAssessmentRoomPage() {
  const { assessmentId } = useParams<{ assessmentId: string }>()
  const { theme, toggleTheme } = useArenaTheme()
  const [state, setState] = useState<AttemptStateResponse | null>(null)
  const [result, setResult] = useState<AttemptResult | null>(null)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [flagged, setFlagged] = useState<Record<string, boolean>>({})
  const [currentIdx, setCurrentIdx] = useState(0)
  const [saveState, setSaveState] = useState<'synced' | 'saving' | 'error'>('synced')
  const [tick, setTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const init = useCallback(async () => {
    if (!assessmentId) return
    setLoading(true)
    setError(null)
    try {
      const attemptState = await arenaApi.startOrResumeAssessment(assessmentId)
      if (attemptState.attempt.status !== 'IN_PROGRESS') {
        const res = await arenaApi.getAssessmentResult(assessmentId)
        setResult(res.result)
        setState(null)
      } else {
        setState(attemptState)
        setTick(0)
        const map: Record<string, string[]> = {}
        for (const a of attemptState.answers) {
          map[a.questionId] = a.selectedOptionIds
        }
        setAnswers(map)
      }
    } catch (err) {
      try {
        const res = await arenaApi.getAssessmentResult(assessmentId)
        setResult(res.result)
      } catch {
        setError(err instanceof ArenaApiError ? err.message : 'Could not open assessment.')
      }
    } finally {
      setLoading(false)
    }
  }, [assessmentId])

  useEffect(() => {
    const id = window.setTimeout(() => void init(), 0)
    return () => window.clearTimeout(id)
  }, [init])

  useEffect(() => {
    if (!state) return
    const id = window.setInterval(() => setTick((t) => t + 1), 1000)
    return () => window.clearInterval(id)
  }, [state])

  // Record integrity events (client hints strictly for admin human review)
  useEffect(() => {
    if (!state || !assessmentId) return
    const attemptId = state.attempt.id
    const report = (type: 'TAB_SWITCH' | 'WINDOW_BLUR') => {
      void arenaApi.recordIntegrityEvent({ assessmentId, attemptId, type }).catch(() => undefined)
    }
    const onVis = () => {
      if (document.hidden) report('TAB_SWITCH')
    }
    const onBlur = () => report('WINDOW_BLUR')
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('blur', onBlur)
    }
  }, [state, assessmentId])

  const saveQuestion = useCallback(
    async (questionId: string, next: string[]) => {
      if (!assessmentId || !state) return
      setAnswers((cur) => ({ ...cur, [questionId]: next }))
      setSaveState('saving')
      try {
        await arenaApi.autosaveAssessmentAnswer(assessmentId, questionId, next)
        setSaveState('synced')
      } catch (err) {
        setSaveState('error')
        if (err instanceof ArenaApiError && err.code === 'ATTEMPT_EXPIRED') {
          void init()
        }
      }
    },
    [assessmentId, state, init],
  )

  const selectOption = useCallback(
    async (question: StudentQuestion, optionId: string) => {
      const prev = answers[question.id] ?? []
      let next: string[]
      if (question.type === 'SINGLE_CHOICE') {
        next = prev.includes(optionId) ? [] : [optionId]
      } else {
        next = prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
      }
      await saveQuestion(question.id, next)
    },
    [answers, saveQuestion],
  )

  const handleSubmit = useCallback(async () => {
    if (!assessmentId || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await arenaApi.submitAssessmentAttempt(assessmentId)
      setResult(res.result)
      setState(null)
      setShowConfirm(false)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to submit attempt.')
    } finally {
      setSubmitting(false)
    }
  }, [assessmentId, submitting])

  useEffect(() => {
    if (!state || showConfirm) return
    const q = state.questions[currentIdx]
    if (!q) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'n' || e.key === 'N' || e.key === 'ArrowRight') {
        setCurrentIdx((i) => Math.min(state.questions.length - 1, i + 1))
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'ArrowLeft') {
        setCurrentIdx((i) => Math.max(0, i - 1))
      } else if (/^[1-9]$/.test(e.key)) {
        const opt = q.options[Number(e.key) - 1]
        if (opt) void selectOption(q, opt.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, currentIdx, selectOption, showConfirm])

  const totalQuestions = state?.questions.length ?? 0
  const answeredCount = state ? state.questions.filter((q) => (answers[q.id] ?? []).length > 0).length : 0
  const flaggedCount = state ? state.questions.filter((q) => flagged[q.id]).length : 0
  const unansweredCount = totalQuestions - answeredCount
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0
  const remaining = state ? Math.max(0, state.attempt.remainingSeconds - tick) : 0

  return (
    <div className="arena-root" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--a-bg)' }}>
      {/* Topbar */}
      <header className="a-workspace-topbar" style={{ height: 54 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Link to="/arena/assessments" className="a-btn a-btn-ghost a-btn-sm">
            <ArrowLeft size={14} />
            Assessments
          </Link>

          {state && (
            <span
              className="arena-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
                padding: '3px 9px',
                borderRadius: 999,
                border: '1px solid var(--a-border)',
                background: 'var(--a-bg)',
                color: saveState === 'error' ? 'var(--a-red)' : saveState === 'saving' ? 'var(--a-amber)' : 'var(--a-muted)',
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: saveState === 'error' ? 'var(--a-red)' : saveState === 'saving' ? 'var(--a-amber)' : 'var(--a-green)',
                }}
              />
              {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : 'All changes saved'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {state && (
            <>
              <span
                className="a-clock-chip"
                style={{
                  color: remaining < 180 ? 'var(--a-red)' : 'var(--a-green)',
                  borderColor: remaining < 180 ? 'rgba(239,68,68,0.35)' : 'var(--a-green-border)',
                  fontWeight: 600,
                }}
              >
                <Clock size={12} />
                {formatCountdown(remaining)}
              </span>

              <button
                type="button"
                className="a-btn a-btn-sm"
                style={{ width: 31, padding: 0 }}
                onClick={toggleTheme}
                title="Toggle color theme"
              >
                {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
              </button>

              <button
                type="button"
                className="a-btn a-btn-primary a-btn-sm"
                onClick={() => setShowConfirm(true)}
                disabled={submitting}
              >
                Submit Test
              </button>
            </>
          )}
        </div>
      </header>

      {/* Progress Strip */}
      {state && (
        <div style={{ height: 3, background: 'var(--a-surface-2)', flexShrink: 0 }}>
          <div
            style={{
              height: '100%',
              width: `${progressPct}%`,
              background: 'var(--a-green)',
              transition: 'width 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        </div>
      )}

      {loading && <div style={{ padding: 48, textAlign: 'center', color: 'var(--a-muted)', fontSize: 13.5 }}>Loading assessment…</div>}
      {error && <div style={{ padding: 48, textAlign: 'center', color: 'var(--a-red)', fontSize: 13.5 }}>{error}</div>}

      {/* Result View */}
      {!loading && result && (
        <div style={{ maxWidth: 560, margin: '64px auto', padding: '0 24px', width: '100%' }}>
          <div className="a-hero-frame a-enter" style={{ padding: '36px 32px', textAlign: 'center', borderTop: '3px solid var(--a-green)' }}>
            <div style={{ position: 'relative', zIndex: 1 }}>
              <CheckCircle2 size={38} color="var(--a-green)" style={{ marginBottom: 14 }} />
              <h1 className="arena-display" style={{ fontSize: 26, fontWeight: 700, margin: '0 0 8px' }}>
                Attempt {result.status === 'AUTO_SUBMITTED' ? 'Auto-Submitted' : 'Submitted'}
              </h1>
              <p style={{ fontSize: 13.5, color: 'var(--a-muted)', margin: '0 0 26px', lineHeight: 1.6 }}>
                {result.resultsReleased
                  ? 'Your responses have been evaluated. Here is your final breakdown.'
                  : 'Your answers are safely recorded. Scores will be released after the assessment window ends.'}
              </p>

              {result.resultsReleased && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 28 }}>
                  {[
                    ['Score', `${result.score ?? 0}/${result.maxScore ?? 0}`, 'var(--a-text)'],
                    ['Correct', result.correctCount ?? 0, 'var(--a-green)'],
                    ['Wrong', result.wrongCount ?? 0, 'var(--a-red)'],
                    ['Skipped', result.skippedCount ?? 0, 'var(--a-muted)'],
                  ].map(([label, val, color]) => (
                    <div key={String(label)} style={{ border: '1px solid var(--a-border-strong)', borderRadius: 8, padding: '14px 8px', background: 'var(--a-bg)' }}>
                      <div className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                        {label}
                      </div>
                      <div className="arena-mono" style={{ fontSize: 18, fontWeight: 700, marginTop: 6, color: String(color) }}>
                        {val}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <Link to="/arena/assessments" className="a-btn a-btn-primary">
                Back to Assessments
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Active Exam Room */}
      {!loading && state && state.questions[currentIdx] && (() => {
        const q = state.questions[currentIdx]!
        const selected = answers[q.id] ?? []
        const isFlagged = Boolean(flagged[q.id])
        const isLast = currentIdx === state.questions.length - 1

        return (
          <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '280px minmax(0, 1fr)' }}>
            {/* Left Sidebar */}
            <aside
              style={{
                borderRight: '1px solid var(--a-border)',
                padding: 20,
                background: 'var(--a-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: 20,
              }}
            >
              {/* Summary Counters */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {[
                  ['Done', answeredCount, 'var(--a-green)'],
                  ['Flagged', flaggedCount, 'var(--a-amber)'],
                  ['Left', unansweredCount, 'var(--a-muted)'],
                ].map(([label, val, color]) => (
                  <div
                    key={String(label)}
                    style={{
                      padding: '10px 6px',
                      borderRadius: 6,
                      border: '1px solid var(--a-border)',
                      background: 'var(--a-bg)',
                      textAlign: 'center',
                    }}
                  >
                    <div className="arena-mono" style={{ fontSize: 16, fontWeight: 700, color: String(color) }}>
                      {val}
                    </div>
                    <div className="arena-mono" style={{ fontSize: 9.5, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>
                      {label}
                    </div>
                  </div>
                ))}
              </div>

              {/* Question Palette */}
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 10 }}>
                  Question Map · {progressPct}% Complete
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 7 }}>
                  {state.questions.map((item, idx) => {
                    const answered = (answers[item.id] ?? []).length > 0
                    const active = idx === currentIdx
                    const fl = Boolean(flagged[item.id])
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCurrentIdx(idx)}
                        className="arena-mono"
                        style={{
                          position: 'relative',
                          height: 36,
                          borderRadius: 5,
                          fontSize: 12.5,
                          cursor: 'pointer',
                          transition: 'all 120ms ease',
                          border: active
                            ? '1.5px solid var(--a-green)'
                            : fl
                              ? '1px solid var(--a-amber)'
                              : answered
                                ? '1px solid var(--a-green-border)'
                                : '1px solid var(--a-border-strong)',
                          background: active
                            ? 'var(--a-green)'
                            : answered
                              ? 'var(--a-green-soft)'
                              : 'var(--a-bg)',
                          color: active ? '#041108' : answered ? 'var(--a-green)' : 'var(--a-muted)',
                          fontWeight: active ? 700 : 500,
                        }}
                      >
                        {idx + 1}
                        {fl && !active && (
                          <span style={{ position: 'absolute', top: 3, right: 3, width: 5, height: 5, borderRadius: '50%', background: 'var(--a-amber)' }} />
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Legend */}
              <div style={{ display: 'grid', gap: 7, fontSize: 11.5, color: 'var(--a-muted)', paddingTop: 14, borderTop: '1px solid var(--a-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--a-green-soft)', border: '1px solid var(--a-green-border)' }} />
                  Answered
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--a-bg)', border: '1px solid var(--a-amber)' }} />
                  Flagged for review
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--a-bg)', border: '1px solid var(--a-border-strong)' }} />
                  Not answered
                </div>
              </div>

              {/* Shortcuts Card */}
              <div
                style={{
                  marginTop: 'auto',
                  padding: '12px 14px',
                  borderRadius: 7,
                  border: '1px solid var(--a-border)',
                  background: 'var(--a-bg)',
                  fontSize: 11,
                  color: 'var(--a-dim)',
                  lineHeight: 1.75,
                }}
                className="arena-mono"
              >
                <div style={{ color: 'var(--a-muted)', marginBottom: 4, fontWeight: 600 }}>KEYS</div>
                <div>1–4 · Select option</div>
                <div>N / → · Next question</div>
                <div>P / ← · Previous</div>
              </div>
            </aside>

            {/* Center Framed Question Card */}
            <main style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '44px 32px 64px', overflowY: 'auto' }}>
              <div style={{ width: '100%', maxWidth: 760 }}>
                <div className="a-panel a-enter" style={{ padding: '32px 34px' }}>
                  {/* Meta Header */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 22, paddingBottom: 16, borderBottom: '1px solid var(--a-border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="a-pill a-pill-green">
                        Question {currentIdx + 1} of {state.questions.length}
                      </span>
                      <span className="a-pill a-pill-zinc">
                        {q.type === 'SINGLE_CHOICE' ? 'Single Choice' : 'Multiple Choice'}
                      </span>
                      <span className="a-pill a-pill-zinc">
                        +{q.marks} {q.negativeMarks > 0 ? `/ -${q.negativeMarks}` : 'marks'}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="a-btn a-btn-sm"
                      style={{ color: isFlagged ? 'var(--a-amber)' : 'var(--a-muted)', borderColor: isFlagged ? 'rgba(234,179,8,0.4)' : undefined }}
                      onClick={() => setFlagged((f) => ({ ...f, [q.id]: !f[q.id] }))}
                    >
                      <Flag size={12} />
                      {isFlagged ? 'Flagged' : 'Flag for review'}
                    </button>
                  </div>

                  {/* Prompt */}
                  <h2
                    className="arena-display"
                    style={{
                      fontSize: 'clamp(19px, 2.2vw, 22px)',
                      fontWeight: 600,
                      lineHeight: 1.5,
                      margin: '0 0 26px',
                      whiteSpace: 'pre-wrap',
                      color: 'var(--a-text)',
                    }}
                  >
                    {q.prompt}
                  </h2>

                  {q.type === 'MULTIPLE_CHOICE' && (
                    <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)', marginBottom: 14 }}>
                      Select all options that apply.
                    </div>
                  )}

                  {/* Options */}
                  <div style={{ display: 'grid', gap: 11 }}>
                    {q.options.map((opt, idx) => {
                      const isSelected = selected.includes(opt.id)
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void selectOption(q, opt.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            width: '100%',
                            padding: '15px 18px',
                            textAlign: 'left',
                            borderRadius: 7,
                            border: isSelected ? '1.5px solid var(--a-green)' : '1px solid var(--a-border-strong)',
                            background: isSelected ? 'var(--a-green-soft)' : 'var(--a-bg)',
                            color: 'var(--a-text)',
                            cursor: 'pointer',
                            fontSize: 14.5,
                            lineHeight: 1.45,
                            transition: 'all 130ms ease',
                          }}
                        >
                          <span
                            className="arena-mono"
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 5,
                              display: 'grid',
                              placeItems: 'center',
                              fontSize: 11.5,
                              flexShrink: 0,
                              border: isSelected ? '1px solid var(--a-green)' : '1px solid var(--a-border-strong)',
                              background: isSelected ? 'var(--a-green)' : 'var(--a-surface)',
                              color: isSelected ? '#041108' : 'var(--a-muted)',
                              fontWeight: 700,
                            }}
                          >
                            {isSelected ? <Check size={14} strokeWidth={2.5} /> : idx + 1}
                          </span>
                          <span style={{ flex: 1 }}>{opt.text}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Card Footer */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                      marginTop: 28,
                      paddingTop: 20,
                      borderTop: '1px solid var(--a-border)',
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="a-btn"
                        disabled={currentIdx === 0}
                        onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                      >
                        <ChevronLeft size={14} />
                        Previous
                      </button>
                      {selected.length > 0 && (
                        <button
                          type="button"
                          className="a-btn a-btn-ghost"
                          onClick={() => void saveQuestion(q.id, [])}
                        >
                          <RotateCcw size={13} />
                          Clear
                        </button>
                      )}
                    </div>

                    {isLast ? (
                      <button type="button" className="a-btn a-btn-primary" onClick={() => setShowConfirm(true)}>
                        Review & Submit
                        <CheckCircle2 size={14} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="a-btn a-btn-primary"
                        onClick={() => setCurrentIdx((i) => Math.min(state.questions.length - 1, i + 1))}
                      >
                        Next Question
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </main>
          </div>
        )
      })()}

      {/* Submit Confirmation Modal */}
      {showConfirm && state && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            display: 'grid',
            placeItems: 'center',
            padding: 20,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
          }}
        >
          <div className="a-panel" style={{ width: '100%', maxWidth: 430, padding: '26px 26px 22px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <AlertTriangle size={18} color={unansweredCount > 0 ? 'var(--a-amber)' : 'var(--a-green)'} />
              <h3 className="arena-display" style={{ fontSize: 19, fontWeight: 600, margin: 0 }}>
                Submit assessment?
              </h3>
            </div>
            <p style={{ fontSize: 13, color: 'var(--a-muted)', lineHeight: 1.55, margin: '0 0 18px' }}>
              Once submitted, you cannot change your answers.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 22 }}>
              <div style={{ padding: '10px 8px', borderRadius: 6, border: '1px solid var(--a-border)', background: 'var(--a-bg)', textAlign: 'center' }}>
                <div className="arena-mono" style={{ fontSize: 17, fontWeight: 700, color: 'var(--a-green)' }}>{answeredCount}</div>
                <div className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Answered</div>
              </div>
              <div style={{ padding: '10px 8px', borderRadius: 6, border: '1px solid var(--a-border)', background: 'var(--a-bg)', textAlign: 'center' }}>
                <div className="arena-mono" style={{ fontSize: 17, fontWeight: 700, color: unansweredCount > 0 ? 'var(--a-red)' : 'var(--a-muted)' }}>{unansweredCount}</div>
                <div className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Unanswered</div>
              </div>
              <div style={{ padding: '10px 8px', borderRadius: 6, border: '1px solid var(--a-border)', background: 'var(--a-bg)', textAlign: 'center' }}>
                <div className="arena-mono" style={{ fontSize: 17, fontWeight: 700, color: 'var(--a-amber)' }}>{flaggedCount}</div>
                <div className="arena-mono" style={{ fontSize: 10, color: 'var(--a-dim)', textTransform: 'uppercase' }}>Flagged</div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="a-btn" onClick={() => setShowConfirm(false)} disabled={submitting}>
                Keep Reviewing
              </button>
              <button type="button" className="a-btn a-btn-primary" onClick={() => void handleSubmit()} disabled={submitting}>
                {submitting ? 'Submitting…' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
