import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react'
import { arenaApi, ArenaApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import type { AdminAssessment, AdminAssessmentQuestion, QuestionType } from '../../lib/types'

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function ArenaAdminAssessmentsPage() {
  const [items, setItems] = useState<AdminAssessment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [questions, setQuestions] = useState<AdminAssessmentQuestion[]>([])

  // Create Assessment form
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [durationMinutes, setDurationMinutes] = useState(30)
  const [showResultImmediately, setShowResultImmediately] = useState(false)

  // Edit / Reschedule modal
  const [editing, setEditing] = useState<AdminAssessment | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editStartsAt, setEditStartsAt] = useState('')
  const [editEndsAt, setEditEndsAt] = useState('')
  const [editDuration, setEditDuration] = useState(30)
  const [editShuffleQ, setEditShuffleQ] = useState(true)
  const [editShuffleO, setEditShuffleO] = useState(true)
  const [editShowResult, setEditShowResult] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)

  // Add Question form
  const [qPrompt, setQPrompt] = useState('')
  const [qType, setQType] = useState<QuestionType>('SINGLE_CHOICE')
  const [qMarks, setQMarks] = useState(4)
  const [qNeg, setQNeg] = useState(1)
  const [qOptions, setQOptions] = useState([
    { text: '', isCorrect: true },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
    { text: '', isCorrect: false },
  ])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await arenaApi.adminListAssessments()
      setItems(res.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load assessments.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await arenaApi.adminGetAssessment(id)
      setQuestions(res.assessment.questions)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load questions.')
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  const openEdit = (a: AdminAssessment) => {
    setEditing(a)
    setEditTitle(a.title)
    setEditDescription(a.description)
    setEditStartsAt(toLocalInput(a.startsAt))
    setEditEndsAt(toLocalInput(a.endsAt))
    setEditDuration(a.durationMinutes)
    setEditShuffleQ(a.shuffleQuestions)
    setEditShuffleO(a.shuffleOptions)
    setEditShowResult(a.showResultImmediately)
    setError(null)
    setNotice(null)
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSavingEdit(true)
    setError(null)
    setNotice(null)
    try {
      await arenaApi.adminUpdateAssessment(editing.id, {
        title: editTitle,
        description: editDescription,
        startsAt: new Date(editStartsAt).toISOString(),
        endsAt: new Date(editEndsAt).toISOString(),
        durationMinutes: editDuration,
        shuffleQuestions: editShuffleQ,
        shuffleOptions: editShuffleO,
        showResultImmediately: editShowResult,
      })
      setEditing(null)
      setNotice('Assessment updated and rescheduled successfully.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not update assessment.')
    } finally {
      setSavingEdit(false)
    }
  }

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null)
      setQuestions([])
      return
    }
    setExpandedId(id)
    await loadDetail(id)
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    try {
      await arenaApi.adminCreateAssessment({
        title,
        description,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        durationMinutes,
        showResultImmediately,
      })
      setTitle('')
      setDescription('')
      setStartsAt('')
      setEndsAt('')
      setShowCreate(false)
      setNotice('Draft assessment created. Add questions and publish when ready.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not create assessment.')
    }
  }

  const handleAddQuestion = async (e: React.FormEvent, assessmentId: string) => {
    e.preventDefault()
    setError(null)
    const filled = qOptions.filter((o) => o.text.trim().length > 0)
    try {
      await arenaApi.adminAddQuestion(assessmentId, {
        prompt: qPrompt,
        type: qType,
        marks: qMarks,
        negativeMarks: qNeg,
        options: filled,
      })
      setQPrompt('')
      setQOptions([
        { text: '', isCorrect: true },
        { text: '', isCorrect: false },
        { text: '', isCorrect: false },
        { text: '', isCorrect: false },
      ])
      await loadDetail(assessmentId)
      await load()
      setNotice('Question added.')
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not add question.')
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
            MCQ Quiz Manager
          </div>
          <h1 className="arena-display" style={{ fontSize: 28, fontWeight: 700, margin: '0 0 6px' }}>
            Assessments
          </h1>
          <p style={{ fontSize: 13, color: 'var(--a-muted)', margin: 0, maxWidth: 620, lineHeight: 1.55 }}>
            Author timed quizzes with single- or multiple-choice questions. Use <strong>Edit / Reschedule</strong> on any
            draft or published assessment to adjust start/end windows, duration, shuffling, or score release timing.
          </p>
        </div>
        <button type="button" className="a-btn a-btn-primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={14} />
          New Assessment
        </button>
      </div>

      {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 14 }}>{error}</div>}
      {notice && <div style={{ color: 'var(--a-green)', fontSize: 13, marginBottom: 14 }}>{notice}</div>}

      {showCreate && (
        <form onSubmit={(e) => void handleCreate(e)} className="a-panel" style={{ padding: 20, marginBottom: 20, display: 'grid', gap: 14 }}>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Create Draft Assessment
          </div>
          <label className="a-label">
            Title
            <input className="a-input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="DSA Quiz #2" />
          </label>
          <label className="a-label">
            Description
            <textarea className="a-textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <label className="a-label">
              Starts At
              <input className="a-input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </label>
            <label className="a-label">
              Ends At
              <input className="a-input" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </label>
            <label className="a-label">
              Duration (min)
              <input className="a-input" type="number" min={1} max={360} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--a-muted)' }}>
            <input type="checkbox" checked={showResultImmediately} onChange={(e) => setShowResultImmediately(e.target.checked)} />
            Release score immediately after student submits
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="a-btn" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" className="a-btn a-btn-primary">Create Draft</button>
          </div>
        </form>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {loading && <div style={{ color: 'var(--a-muted)', fontSize: 13 }}>Loading…</div>}
        {!loading && items.length === 0 && (
          <div className="a-panel" style={{ padding: 32, textAlign: 'center', color: 'var(--a-muted)', fontSize: 13 }}>
            No assessments created yet.
          </div>
        )}
        {!loading &&
          items.map((a) => {
            const open = expandedId === a.id
            return (
              <div key={a.id} className="a-panel" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 15 }}>{a.title}</span>
                      <span className={`a-pill ${a.status === 'PUBLISHED' ? 'a-pill-green' : a.status === 'ARCHIVED' ? 'a-pill-zinc' : 'a-pill-amber'}`}>
                        {a.status}
                      </span>
                    </div>
                    <div className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-dim)', marginTop: 4 }}>
                      {formatDateTime(a.startsAt)} — {formatDateTime(a.endsAt)} · {a.durationMinutes}m · {a._count?.questions ?? 0} Qs · {a._count?.attempts ?? 0} attempts
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {a.status !== 'ARCHIVED' && (
                      <button type="button" className="a-btn a-btn-sm" onClick={() => openEdit(a)}>
                        <CalendarClock size={12} />
                        Edit / Reschedule
                      </button>
                    )}
                    {a.status === 'DRAFT' && (
                      <button
                        type="button"
                        className="a-btn a-btn-sm a-btn-primary"
                        onClick={() => void arenaApi.adminPublishAssessment(a.id).then(load).catch((e) => setError(e.message))}
                      >
                        Publish
                      </button>
                    )}
                    {a.status === 'PUBLISHED' && (
                      <button
                        type="button"
                        className="a-btn a-btn-sm"
                        onClick={() => void arenaApi.adminArchiveAssessment(a.id).then(load).catch((e) => setError(e.message))}
                      >
                        Archive
                      </button>
                    )}
                    <button type="button" className="a-btn a-btn-sm" onClick={() => void toggleExpand(a.id)}>
                      {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      Questions
                    </button>
                  </div>
                </div>

                {open && (
                  <div style={{ borderTop: '1px solid var(--a-border)', padding: '18px 20px', background: 'var(--a-bg)', display: 'grid', gap: 16 }}>
                    {a.status !== 'DRAFT' && (
                      <div style={{ fontSize: 12, color: 'var(--a-amber)', padding: '8px 10px', borderRadius: 5, background: 'var(--a-amber-soft)', border: '1px solid rgba(234,179,8,0.28)' }}>
                        Questions are locked after publishing so active student attempts stay fair. You can still edit timing/settings via <strong>Edit / Reschedule</strong>.
                      </div>
                    )}
                    {questions.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: 'var(--a-dim)' }}>No questions yet.</div>
                    ) : (
                      questions.map((q, idx) => (
                        <div key={q.id} style={{ border: '1px solid var(--a-border)', borderRadius: 4, padding: 14, background: 'var(--a-surface)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 500 }}>
                              <span className="arena-mono" style={{ color: 'var(--a-green)', marginRight: 8 }}>Q{idx + 1}.</span>
                              {q.prompt}
                              <span className="arena-mono" style={{ marginLeft: 10, fontSize: 11, color: 'var(--a-dim)' }}>
                                (+{q.marks} / -{q.negativeMarks})
                              </span>
                            </div>
                            {a.status === 'DRAFT' && (
                              <button
                                type="button"
                                className="a-btn a-btn-ghost a-btn-sm"
                                style={{ color: 'var(--a-red)' }}
                                onClick={() => void arenaApi.adminDeleteQuestion(a.id, q.id).then(() => loadDetail(a.id)).then(load)}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--a-muted)' }}>
                            {q.options.map((o) => (
                              <div key={o.id} style={{ color: o.isCorrect ? 'var(--a-green)' : 'var(--a-muted)' }}>
                                {o.isCorrect ? '✓' : '○'} {o.text}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))
                    )}

                    {a.status === 'DRAFT' && (
                      <form onSubmit={(e) => void handleAddQuestion(e, a.id)} style={{ borderTop: '1px solid var(--a-border)', paddingTop: 14, display: 'grid', gap: 10 }}>
                        <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                          Add Question
                        </div>
                        <textarea className="a-textarea" rows={2} required placeholder="Question prompt…" value={qPrompt} onChange={(e) => setQPrompt(e.target.value)} />
                        <div style={{ display: 'grid', gridTemplateColumns: '180px 100px 100px', gap: 10 }}>
                          <select className="a-select" value={qType} onChange={(e) => setQType(e.target.value as QuestionType)}>
                            <option value="SINGLE_CHOICE">Single Choice</option>
                            <option value="MULTIPLE_CHOICE">Multiple Choice</option>
                          </select>
                          <input className="a-input" type="number" step="0.5" min={0.5} value={qMarks} onChange={(e) => setQMarks(Number(e.target.value))} placeholder="Marks" />
                          <input className="a-input" type="number" step="0.5" min={0} value={qNeg} onChange={(e) => setQNeg(Number(e.target.value))} placeholder="Neg" />
                        </div>
                        <div style={{ display: 'grid', gap: 6 }}>
                          {qOptions.map((opt, idx) => (
                            <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                              <input
                                type="checkbox"
                                checked={opt.isCorrect}
                                title="Mark as correct"
                                onChange={(e) => {
                                  const next = [...qOptions]
                                  if (qType === 'SINGLE_CHOICE' && e.target.checked) {
                                    for (const o of next) o.isCorrect = false
                                  }
                                  next[idx] = { ...opt, isCorrect: e.target.checked }
                                  setQOptions(next)
                                }}
                              />
                              <input
                                className="a-input"
                                placeholder={`Option ${idx + 1}`}
                                value={opt.text}
                                onChange={(e) => {
                                  const next = [...qOptions]
                                  next[idx] = { ...opt, text: e.target.value }
                                  setQOptions(next)
                                }}
                              />
                            </div>
                          ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="submit" className="a-btn a-btn-primary a-btn-sm">
                            <Plus size={12} />
                            Add Question
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )
          })}
      </div>

      {/* Edit / Reschedule Assessment Modal */}
      {editing && (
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
          <form onSubmit={(e) => void handleSaveEdit(e)} className="a-panel" style={{ width: '100%', maxWidth: 520, padding: '24px 26px', display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  {editing.status} assessment
                </div>
                <h2 className="arena-display" style={{ fontSize: 20, fontWeight: 600, margin: '2px 0 0' }}>
                  Edit & Reschedule
                </h2>
              </div>
              <button type="button" className="a-btn a-btn-ghost a-btn-sm" style={{ width: 30, padding: 0 }} onClick={() => setEditing(null)}>
                <X size={15} />
              </button>
            </div>

            <label className="a-label">
              Title
              <input className="a-input" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </label>
            <label className="a-label">
              Description
              <textarea className="a-textarea" rows={2} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
              <label className="a-label">
                Starts At
                <input className="a-input" type="datetime-local" required value={editStartsAt} onChange={(e) => setEditStartsAt(e.target.value)} />
              </label>
              <label className="a-label">
                Ends At
                <input className="a-input" type="datetime-local" required value={editEndsAt} onChange={(e) => setEditEndsAt(e.target.value)} />
              </label>
              <label className="a-label">
                Duration (min)
                <input className="a-input" type="number" min={1} max={360} required value={editDuration} onChange={(e) => setEditDuration(Number(e.target.value))} />
              </label>
            </div>

            <div style={{ display: 'grid', gap: 8, fontSize: 12.5, color: 'var(--a-muted)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={editShuffleQ} onChange={(e) => setEditShuffleQ(e.target.checked)} />
                Shuffle question order per student
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={editShuffleO} onChange={(e) => setEditShuffleO(e.target.checked)} />
                Shuffle option order per student
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={editShowResult} onChange={(e) => setEditShowResult(e.target.checked)} />
                Release score immediately after student submits
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="a-btn" onClick={() => setEditing(null)} disabled={savingEdit}>Cancel</button>
              <button type="submit" className="a-btn a-btn-primary" disabled={savingEdit}>
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
