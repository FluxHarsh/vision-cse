import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Copy, Pencil, Plus, Trash2, Upload, X } from 'lucide-react'
import { arenaApi, ArenaApiError } from '../../lib/api'
import { DIFFICULTY_META } from '../../lib/format'
import type { AdminProblem, AdminTestCase, Difficulty, TestCaseKind } from '../../lib/types'

export default function ArenaAdminProblemsPage() {
  const [problems, setProblems] = useState<AdminProblem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [testCases, setTestCases] = useState<AdminTestCase[]>([])
  const [caseKind, setCaseKind] = useState<TestCaseKind>('SAMPLE')
  const [caseWeight, setCaseWeight] = useState(1)
  const [inputFile, setInputFile] = useState<File | null>(null)
  const [outputFile, setOutputFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)

  // Create form
  const [title, setTitle] = useState('')
  const [statement, setStatement] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty>('MEDIUM')
  const [timeLimitMs, setTimeLimitMs] = useState(1000)
  const [memoryLimitMb, setMemoryLimitMb] = useState(256)

  // Edit modal
  const [editing, setEditing] = useState<AdminProblem | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editStatement, setEditStatement] = useState('')
  const [editInputFormat, setEditInputFormat] = useState('')
  const [editOutputFormat, setEditOutputFormat] = useState('')
  const [editConstraints, setEditConstraints] = useState('')
  const [editDifficulty, setEditDifficulty] = useState<Difficulty>('MEDIUM')
  const [editTimeLimit, setEditTimeLimit] = useState(1000)
  const [editMemoryLimit, setEditMemoryLimit] = useState(256)
  const [savingEdit, setSavingEdit] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await arenaApi.adminListProblems()
      setProblems(res.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load problems.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadTestCases = useCallback(async (problemId: string) => {
    try {
      const res = await arenaApi.adminListTestCases(problemId)
      setTestCases(res.testCases)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not load test cases.')
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  const openEdit = (p: AdminProblem) => {
    setEditing(p)
    setEditTitle(p.title)
    setEditStatement(p.statement)
    setEditInputFormat(p.inputFormat)
    setEditOutputFormat(p.outputFormat)
    setEditConstraints(p.constraints)
    setEditDifficulty(p.difficulty)
    setEditTimeLimit(p.timeLimitMs)
    setEditMemoryLimit(p.memoryLimitMb)
    setError(null)
    setStatusMsg(null)
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSavingEdit(true)
    setError(null)
    setStatusMsg(null)
    try {
      const body: Record<string, unknown> = {
        title: editTitle,
        statement: editStatement,
        inputFormat: editInputFormat,
        outputFormat: editOutputFormat,
        constraints: editConstraints,
        difficulty: editDifficulty,
      }
      if (editing.status === 'DRAFT') {
        body.timeLimitMs = editTimeLimit
        body.memoryLimitMb = editMemoryLimit
      }
      await arenaApi.adminUpdateProblem(editing.id, body)
      setEditing(null)
      setStatusMsg('Problem updated.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not update problem.')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setStatusMsg(null)
    try {
      await arenaApi.adminCreateProblem({
        title,
        statement,
        difficulty,
        timeLimitMs,
        memoryLimitMb,
        allowedLanguages: ['CPP', 'JAVA', 'PYTHON', 'JAVASCRIPT'],
      })
      setTitle('')
      setStatement('')
      setShowCreate(false)
      setStatusMsg('Draft problem created. Upload at least one sample and one hidden test case to publish.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not create problem.')
    }
  }

  const handleUploadTestCase = async (e: React.FormEvent, problemId: string) => {
    e.preventDefault()
    if (!inputFile || !outputFile) {
      setError('Select both an input file and an output file.')
      return
    }
    setUploading(true)
    setError(null)
    setStatusMsg(null)
    try {
      const presigned = await arenaApi.adminCreateUploadUrls(problemId, [
        {
          kind: caseKind,
          weight: caseWeight,
          inputSizeBytes: inputFile.size,
          outputSizeBytes: outputFile.size,
        },
      ])
      const slot = presigned.cases[0]
      if (!slot) throw new Error('Server returned no upload slots.')

      const [inRes, outRes] = await Promise.all([
        fetch(slot.input.url, { method: 'PUT', body: inputFile }),
        fetch(slot.output.url, { method: 'PUT', body: outputFile }),
      ])
      if (!inRes.ok) throw new Error(`Input upload failed (${inRes.status})`)
      if (!outRes.ok) throw new Error(`Output upload failed (${outRes.status})`)

      const confirm = await arenaApi.adminConfirmTestCases(problemId, [slot.id])
      const result = confirm.results[0]
      if (result?.result !== 'CONFIRMED' && result?.result !== 'ALREADY_CONFIRMED') {
        throw new Error(result?.reason ?? 'Confirm failed.')
      }

      setInputFile(null)
      setOutputFile(null)
      setStatusMsg('Test case uploaded and verified.')
      await loadTestCases(problemId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setUploading(false)
    }
  }

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null)
      setTestCases([])
      return
    }
    setExpandedId(id)
    await loadTestCases(id)
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
            Problem Bank
          </div>
          <h1 className="arena-display" style={{ fontSize: 28, fontWeight: 700, margin: '0 0 6px' }}>
            Problems
          </h1>
          <p style={{ fontSize: 13, color: 'var(--a-muted)', margin: 0, maxWidth: 620, lineHeight: 1.55 }}>
            Author Markdown statements, edit limits, upload sample &amp; hidden test files straight to object storage,
            clone locked problems, or publish once ready.
          </p>
        </div>
        <button type="button" className="a-btn a-btn-primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={14} />
          New Problem
        </button>
      </div>

      {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 14 }}>{error}</div>}
      {statusMsg && <div style={{ color: 'var(--a-green)', fontSize: 13, marginBottom: 14 }}>{statusMsg}</div>}

      {showCreate && (
        <form onSubmit={(e) => void handleCreate(e)} className="a-panel" style={{ padding: 20, marginBottom: 20, display: 'grid', gap: 14 }}>
          <label className="a-label">
            Title
            <input className="a-input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Two Sum" />
          </label>
          <label className="a-label">
            Statement (Markdown)
            <textarea className="a-textarea" rows={5} required value={statement} onChange={(e) => setStatement(e.target.value)} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            <label className="a-label">
              Difficulty
              <select className="a-select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </label>
            <label className="a-label">
              Time Limit (ms)
              <input className="a-input" type="number" min={100} max={15000} value={timeLimitMs} onChange={(e) => setTimeLimitMs(Number(e.target.value))} />
            </label>
            <label className="a-label">
              Memory Limit (MB)
              <input className="a-input" type="number" min={16} max={1024} value={memoryLimitMb} onChange={(e) => setMemoryLimitMb(Number(e.target.value))} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="a-btn" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" className="a-btn a-btn-primary">Create Draft</button>
          </div>
        </form>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {loading && <div style={{ color: 'var(--a-muted)', fontSize: 13 }}>Loading…</div>}
        {!loading && problems.length === 0 && (
          <div className="a-panel" style={{ padding: 32, textAlign: 'center', color: 'var(--a-muted)', fontSize: 13 }}>
            No problems created yet.
          </div>
        )}
        {!loading &&
          problems.map((p) => {
            const open = expandedId === p.id
            return (
              <div key={p.id} className="a-panel" style={{ overflow: 'hidden' }}>
                <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ color: 'var(--a-text)', fontWeight: 600 }}>{p.title}</span>
                      <span className={`a-pill ${DIFFICULTY_META[p.difficulty].tone}`}>{DIFFICULTY_META[p.difficulty].label}</span>
                      <span className={`a-pill ${p.status === 'PUBLISHED' ? 'a-pill-green' : 'a-pill-amber'}`}>{p.status}</span>
                    </div>
                    <div className="arena-mono" style={{ fontSize: 11.5, color: 'var(--a-dim)', marginTop: 4 }}>
                      {p.timeLimitMs}ms · {p.memoryLimitMb}MB
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="a-btn a-btn-sm" onClick={() => openEdit(p)} title="Edit problem">
                      <Pencil size={12} />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="a-btn a-btn-sm"
                      title="Clone into a new editable draft"
                      onClick={() =>
                        void arenaApi
                          .adminCloneProblem(p.id)
                          .then(() => {
                            setStatusMsg(`Cloned "${p.title}" into a new draft.`)
                            return load()
                          })
                          .catch((e) => setError(e.message))
                      }
                    >
                      <Copy size={12} />
                      Clone
                    </button>
                    {p.status === 'DRAFT' ? (
                      <>
                        <button
                          type="button"
                          className="a-btn a-btn-sm a-btn-primary"
                          onClick={() => void arenaApi.adminPublishProblem(p.id).then(load).catch((e) => setError(e.message))}
                        >
                          Publish
                        </button>
                        <button
                          type="button"
                          className="a-btn a-btn-ghost a-btn-sm"
                          style={{ color: 'var(--a-red)' }}
                          title="Delete unused draft"
                          onClick={() =>
                            void arenaApi
                              .adminDeleteProblem(p.id)
                              .then(() => {
                                setStatusMsg('Draft problem deleted.')
                                return load()
                              })
                              .catch((e) => setError(e.message))
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="a-btn a-btn-sm"
                        onClick={() => void arenaApi.adminUnpublishProblem(p.id).then(load).catch((e) => setError(e.message))}
                      >
                        Unpublish
                      </button>
                    )}
                    <button type="button" className="a-btn a-btn-sm" onClick={() => void toggleExpand(p.id)}>
                      {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      Test Cases
                    </button>
                  </div>
                </div>

                {open && (
                  <div style={{ borderTop: '1px solid var(--a-border)', padding: '18px 20px', background: 'var(--a-bg)', display: 'grid', gap: 14 }}>
                    <div className="a-table-wrap">
                      <table className="a-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Kind</th>
                            <th>Weight</th>
                            <th>Input Size</th>
                            <th>Output Size</th>
                            <th>Status</th>
                            <th style={{ textAlign: 'right' }}>Delete</th>
                          </tr>
                        </thead>
                        <tbody>
                          {testCases.length === 0 && (
                            <tr>
                              <td colSpan={7} style={{ textAlign: 'center', color: 'var(--a-dim)', padding: 18 }}>
                                No test cases uploaded yet.
                              </td>
                            </tr>
                          )}
                          {testCases.map((tc) => (
                            <tr key={tc.id}>
                              <td className="arena-mono">{tc.position + 1}</td>
                              <td><span className={`a-pill ${tc.kind === 'SAMPLE' ? 'a-pill-green' : 'a-pill-zinc'}`}>{tc.kind}</span></td>
                              <td className="arena-mono">{tc.weight}</td>
                              <td className="arena-mono">{tc.inputSizeBytes} B</td>
                              <td className="arena-mono">{tc.outputSizeBytes} B</td>
                              <td><span className={`a-pill ${tc.status === 'READY' ? 'a-pill-green' : 'a-pill-amber'}`}>{tc.status}</span></td>
                              <td style={{ textAlign: 'right' }}>
                                {p.status === 'DRAFT' && (
                                  <button
                                    type="button"
                                    className="a-btn a-btn-ghost a-btn-sm"
                                    style={{ color: 'var(--a-red)' }}
                                    onClick={() => void arenaApi.adminDeleteTestCase(p.id, tc.id).then(() => loadTestCases(p.id)).catch((e) => setError(e.message))}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {p.status === 'DRAFT' && (
                      <form onSubmit={(e) => void handleUploadTestCase(e, p.id)} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', paddingTop: 6 }}>
                        <label className="a-label" style={{ width: 120 }}>
                          Kind
                          <select className="a-select" value={caseKind} onChange={(e) => setCaseKind(e.target.value as TestCaseKind)}>
                            <option value="SAMPLE">Sample</option>
                            <option value="HIDDEN">Hidden</option>
                          </select>
                        </label>
                        <label className="a-label" style={{ width: 80 }}>
                          Weight
                          <input className="a-input" type="number" min={1} max={1000} value={caseWeight} onChange={(e) => setCaseWeight(Number(e.target.value))} />
                        </label>
                        <label className="a-label" style={{ flex: '1 1 180px' }}>
                          Input File
                          <input className="a-input" type="file" onChange={(e) => setInputFile(e.target.files?.[0] ?? null)} style={{ paddingTop: 7 }} />
                        </label>
                        <label className="a-label" style={{ flex: '1 1 180px' }}>
                          Output File
                          <input className="a-input" type="file" onChange={(e) => setOutputFile(e.target.files?.[0] ?? null)} style={{ paddingTop: 7 }} />
                        </label>
                        <button type="submit" className="a-btn a-btn-primary" disabled={uploading}>
                          <Upload size={13} />
                          {uploading ? 'Uploading…' : 'Upload & Verify'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )
          })}
      </div>

      {/* Edit Problem Modal */}
      {editing && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="a-panel" style={{ width: '100%', maxWidth: 620, maxHeight: '90vh', overflowY: 'auto', padding: '24px 26px', display: 'grid', gap: 13 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  {editing.status} problem
                </div>
                <h2 className="arena-display" style={{ fontSize: 20, fontWeight: 600, margin: '2px 0 0' }}>
                  Edit Problem
                </h2>
              </div>
              <button type="button" className="a-btn a-btn-ghost a-btn-sm" style={{ width: 30, padding: 0 }} onClick={() => setEditing(null)}>
                <X size={15} />
              </button>
            </div>

            {editing.status === 'PUBLISHED' && (
              <div style={{ fontSize: 12, color: 'var(--a-amber)', padding: '8px 10px', borderRadius: 5, background: 'var(--a-amber-soft)', border: '1px solid rgba(234,179,8,0.28)' }}>
                Published problems only accept wording updates. To change limits or test cases, unpublish or clone it.
              </div>
            )}

            <label className="a-label">Title<input className="a-input" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></label>
            <label className="a-label">Statement (Markdown)<textarea className="a-textarea" rows={4} required value={editStatement} onChange={(e) => setEditStatement(e.target.value)} /></label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label className="a-label">Input Format<textarea className="a-textarea" rows={2} value={editInputFormat} onChange={(e) => setEditInputFormat(e.target.value)} /></label>
              <label className="a-label">Output Format<textarea className="a-textarea" rows={2} value={editOutputFormat} onChange={(e) => setEditOutputFormat(e.target.value)} /></label>
            </div>
            <label className="a-label">Constraints<textarea className="a-textarea" rows={2} value={editConstraints} onChange={(e) => setEditConstraints(e.target.value)} /></label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
              <label className="a-label">
                Difficulty
                <select className="a-select" value={editDifficulty} onChange={(e) => setEditDifficulty(e.target.value as Difficulty)}>
                  <option value="EASY">Easy</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HARD">Hard</option>
                </select>
              </label>
              <label className="a-label">
                Time Limit (ms)
                <input className="a-input" type="number" min={100} max={15000} disabled={editing.status !== 'DRAFT'} value={editTimeLimit} onChange={(e) => setEditTimeLimit(Number(e.target.value))} />
              </label>
              <label className="a-label">
                Memory Limit (MB)
                <input className="a-input" type="number" min={16} max={1024} disabled={editing.status !== 'DRAFT'} value={editMemoryLimit} onChange={(e) => setEditMemoryLimit(Number(e.target.value))} />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="a-btn" onClick={() => setEditing(null)} disabled={savingEdit}>Cancel</button>
              <button type="submit" className="a-btn a-btn-primary" disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
