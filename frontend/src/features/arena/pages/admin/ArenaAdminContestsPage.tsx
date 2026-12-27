import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, ListChecks, Plus, RefreshCw, Trash2, Users, X } from 'lucide-react'
import { arenaApi, ArenaApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import type { AdminContest, AdminProblem } from '../../lib/types'

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function ArenaAdminContestsPage() {
  const [contests, setContests] = useState<AdminContest[]>([])
  const [allProblems, setAllProblems] = useState<AdminProblem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  // Create form
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [startsAt, setStartsAt] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [virtualEnabled, setVirtualEnabled] = useState(false)

  // Edit / Reschedule modal
  const [editing, setEditing] = useState<AdminContest | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editStartsAt, setEditStartsAt] = useState('')
  const [editEndsAt, setEditEndsAt] = useState('')
  const [editRegClosesAt, setEditRegClosesAt] = useState('')
  const [editVirtual, setEditVirtual] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)

  // Attach Problems modal
  const [managingProblemsFor, setManagingProblemsFor] = useState<AdminContest | null>(null)
  const [attachedRows, setAttachedRows] = useState<{ problemId: string; points: number }[]>([])
  const [savingProblems, setSavingProblems] = useState(false)

  // Registrations modal
  const [regModalFor, setRegModalFor] = useState<AdminContest | null>(null)
  const [registrations, setRegistrations] = useState<
    { userId: string; email: string; name: string | null; scholarNumber: string | null; registeredAt: string }[]
  >([])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [cRes, pRes] = await Promise.all([arenaApi.adminListContests(), arenaApi.adminListProblems()])
      setContests(cRes.items)
      setAllProblems(pRes.items.filter((p) => p.status === 'PUBLISHED'))
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Failed to load contests.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(id)
  }, [load])

  const openEdit = (c: AdminContest) => {
    setEditing(c)
    setEditTitle(c.title)
    setEditDescription(c.description)
    setEditStartsAt(toLocalInput(c.startsAt))
    setEditEndsAt(toLocalInput(c.endsAt))
    setEditRegClosesAt(toLocalInput(c.registrationClosesAt))
    setEditVirtual(c.virtualEnabled)
    setError(null)
    setNotice(null)
  }

  const openManageProblems = async (c: AdminContest) => {
    setManagingProblemsFor(c)
    setError(null)
    try {
      const res = await arenaApi.adminGetContestProblems(c.id)
      setAttachedRows(res.problems.map((p) => ({ problemId: p.problemId, points: p.points })))
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not load contest problems.')
    }
  }

  const saveContestProblems = async () => {
    if (!managingProblemsFor) return
    setSavingProblems(true)
    setError(null)
    try {
      await arenaApi.adminSetContestProblems(managingProblemsFor.id, attachedRows)
      setManagingProblemsFor(null)
      setNotice('Contest problem list updated.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not update contest problems.')
    } finally {
      setSavingProblems(false)
    }
  }

  const openRegistrations = async (c: AdminContest) => {
    setRegModalFor(c)
    setRegistrations([])
    setError(null)
    try {
      const res = await arenaApi.adminListRegistrations(c.id)
      setRegistrations(res.items)
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not load registrations.')
    }
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSavingEdit(true)
    setError(null)
    setNotice(null)
    try {
      const body: Record<string, unknown> = {
        title: editTitle,
        description: editDescription,
        virtualEnabled: editVirtual,
      }
      if (editing.phase === 'draft' || editing.phase === 'upcoming') {
        body.startsAt = new Date(editStartsAt).toISOString()
        body.endsAt = new Date(editEndsAt).toISOString()
        body.registrationClosesAt = editRegClosesAt ? new Date(editRegClosesAt).toISOString() : null
      } else if (editing.phase === 'running') {
        body.endsAt = new Date(editEndsAt).toISOString()
        body.registrationClosesAt = editRegClosesAt ? new Date(editRegClosesAt).toISOString() : null
      }
      await arenaApi.adminUpdateContest(editing.id, body)
      setEditing(null)
      setNotice('Contest updated and rescheduled successfully.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not update contest.')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    try {
      await arenaApi.adminCreateContest({
        title,
        description,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        virtualEnabled,
      })
      setTitle('')
      setDescription('')
      setStartsAt('')
      setEndsAt('')
      setVirtualEnabled(false)
      setShowCreate(false)
      setNotice('Draft contest created. Attach problems and reschedule anytime before publishing.')
      await load()
    } catch (err) {
      setError(err instanceof ArenaApiError ? err.message : 'Could not create contest.')
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
            Scheduling & Rounds
          </div>
          <h1 className="arena-display" style={{ fontSize: 28, fontWeight: 700, margin: '0 0 6px' }}>
            Contests
          </h1>
          <p style={{ fontSize: 13, color: 'var(--a-muted)', margin: 0, maxWidth: 640, lineHeight: 1.55 }}>
            Create drafts, attach published problems with custom points, view registered students, and reschedule
            start/end timings anytime before a contest begins.
          </p>
        </div>
        <button type="button" className="a-btn a-btn-primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus size={14} />
          New Contest
        </button>
      </div>

      {error && <div style={{ color: 'var(--a-red)', fontSize: 13, marginBottom: 14 }}>{error}</div>}
      {notice && <div style={{ color: 'var(--a-green)', fontSize: 13, marginBottom: 14 }}>{notice}</div>}

      {showCreate && (
        <form onSubmit={(e) => void handleCreate(e)} className="a-panel" style={{ padding: 22, marginBottom: 20, display: 'grid', gap: 14 }}>
          <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Create Draft Contest
          </div>
          <label className="a-label">
            Title
            <input className="a-input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly Round #15" />
          </label>
          <label className="a-label">
            Description (Markdown)
            <textarea className="a-textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label className="a-label">
              Starts At (Local Time)
              <input className="a-input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </label>
            <label className="a-label">
              Ends At (Local Time)
              <input className="a-input" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--a-muted)' }}>
            <input type="checkbox" checked={virtualEnabled} onChange={(e) => setVirtualEnabled(e.target.checked)} />
            Allow virtual replay after the contest ends
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="a-btn" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" className="a-btn a-btn-primary">Create Draft</button>
          </div>
        </form>
      )}

      <div className="a-table-wrap">
        <table className="a-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Status</th>
              <th>Starts</th>
              <th>Ends</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 32, color: 'var(--a-muted)' }}>
                  Loading contests…
                </td>
              </tr>
            )}
            {!loading && contests.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 32, color: 'var(--a-muted)' }}>
                  No contests created yet.
                </td>
              </tr>
            )}
            {!loading &&
              contests.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div style={{ color: 'var(--a-text)', fontWeight: 500 }}>{c.title}</div>
                    {c.description && (
                      <div style={{ fontSize: 11.5, color: 'var(--a-dim)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`a-pill ${c.phase === 'running' ? 'a-pill-green' : c.phase === 'upcoming' || c.phase === 'draft' ? 'a-pill-amber' : 'a-pill-zinc'}`}>
                      {c.phase}
                    </span>
                  </td>
                  <td className="arena-mono" style={{ fontSize: 12, color: 'var(--a-muted)' }}>{formatDateTime(c.startsAt)}</td>
                  <td className="arena-mono" style={{ fontSize: 12, color: 'var(--a-muted)' }}>{formatDateTime(c.endsAt)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {(c.phase === 'draft' || c.phase === 'upcoming') && (
                        <button type="button" className="a-btn a-btn-sm" onClick={() => void openManageProblems(c)} title="Attach/remove problems & points">
                          <ListChecks size={12} />
                          Problems
                        </button>
                      )}
                      {c.status === 'PUBLISHED' && (
                        <button type="button" className="a-btn a-btn-sm" onClick={() => void openRegistrations(c)} title="View registered students">
                          <Users size={12} />
                          Registered
                        </button>
                      )}
                      {c.phase !== 'archived' && (
                        <button type="button" className="a-btn a-btn-sm" onClick={() => openEdit(c)}>
                          <CalendarClock size={12} />
                          Edit
                        </button>
                      )}
                      {c.status === 'DRAFT' && (
                        <>
                          <button
                            type="button"
                            className="a-btn a-btn-sm a-btn-primary"
                            onClick={() => void arenaApi.adminPublishContest(c.id).then(load).catch((e) => setError(e.message))}
                          >
                            Publish
                          </button>
                          <button
                            type="button"
                            className="a-btn a-btn-ghost a-btn-sm"
                            style={{ color: 'var(--a-red)' }}
                            title="Delete draft contest"
                            onClick={() =>
                              void arenaApi
                                .adminDeleteContest(c.id)
                                .then(() => {
                                  setNotice('Draft contest deleted.')
                                  return load()
                                })
                                .catch((e) => setError(e.message))
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                      {c.status === 'PUBLISHED' && (
                        <button
                          type="button"
                          className="a-btn a-btn-sm"
                          title="Rebuild Redis leaderboard from Postgres"
                          onClick={() =>
                            void arenaApi
                              .adminRebuildLeaderboard(c.id)
                              .then((res) => setNotice(`Leaderboard rebuilt for ${res.userCount} participant(s).`))
                              .catch((e) => setError(e.message))
                          }
                        >
                          <RefreshCw size={12} />
                          Rebuild LB
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Edit / Reschedule Modal */}
      {editing && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="a-panel" style={{ width: '100%', maxWidth: 520, padding: '24px 26px', display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  {editing.phase} contest
                </div>
                <h2 className="arena-display" style={{ fontSize: 20, fontWeight: 600, margin: '2px 0 0' }}>
                  Edit & Reschedule
                </h2>
              </div>
              <button type="button" className="a-btn a-btn-ghost a-btn-sm" style={{ width: 30, padding: 0 }} onClick={() => setEditing(null)}>
                <X size={15} />
              </button>
            </div>
            {editing.phase === 'running' && (
              <div style={{ fontSize: 12, color: 'var(--a-amber)', padding: '8px 10px', borderRadius: 5, background: 'var(--a-amber-soft)', border: '1px solid rgba(234,179,8,0.28)' }}>
                This contest is live — you can extend the end time and registration close time, but cannot shorten it or move the start time.
              </div>
            )}
            <label className="a-label">Title<input className="a-input" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></label>
            <label className="a-label">Description (Markdown)<textarea className="a-textarea" rows={3} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} /></label>
            {(editing.phase === 'draft' || editing.phase === 'upcoming' || editing.phase === 'running') && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <label className="a-label">Starts At<input className="a-input" type="datetime-local" required disabled={editing.phase === 'running'} value={editStartsAt} onChange={(e) => setEditStartsAt(e.target.value)} /></label>
                <label className="a-label">Ends At<input className="a-input" type="datetime-local" required value={editEndsAt} onChange={(e) => setEditEndsAt(e.target.value)} /></label>
              </div>
            )}
            {(editing.phase === 'draft' || editing.phase === 'upcoming' || editing.phase === 'running') && (
              <label className="a-label">Registration Closes At (optional)<input className="a-input" type="datetime-local" value={editRegClosesAt} onChange={(e) => setEditRegClosesAt(e.target.value)} /></label>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--a-muted)' }}>
              <input type="checkbox" checked={editVirtual} onChange={(e) => setEditVirtual(e.target.checked)} />
              Enable virtual replay after contest ends
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="a-btn" onClick={() => setEditing(null)} disabled={savingEdit}>Cancel</button>
              <button type="submit" className="a-btn a-btn-primary" disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save Changes'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Problems Modal */}
      {managingProblemsFor && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}>
          <div className="a-panel" style={{ width: '100%', maxWidth: 560, padding: '24px 26px', display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  {managingProblemsFor.title}
                </div>
                <h2 className="arena-display" style={{ fontSize: 20, fontWeight: 600, margin: '2px 0 0' }}>
                  Contest Problems
                </h2>
              </div>
              <button type="button" className="a-btn a-btn-ghost a-btn-sm" style={{ width: 30, padding: 0 }} onClick={() => setManagingProblemsFor(null)}>
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
              {attachedRows.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--a-dim)' }}>No problems attached yet. Add a published problem below.</div>}
              {attachedRows.map((row, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className="arena-mono" style={{ width: 24, color: 'var(--a-green)', fontWeight: 700 }}>{String.fromCharCode(65 + idx)}</span>
                  <select
                    className="a-select"
                    value={row.problemId}
                    onChange={(e) => {
                      const next = [...attachedRows]
                      next[idx] = { ...row, problemId: e.target.value }
                      setAttachedRows(next)
                    }}
                  >
                    {allProblems.map((p) => (
                      <option key={p.id} value={p.id}>{p.title} ({p.difficulty})</option>
                    ))}
                  </select>
                  <input
                    className="a-input arena-mono"
                    type="number"
                    min={1}
                    max={10000}
                    style={{ width: 92 }}
                    value={row.points}
                    onChange={(e) => {
                      const next = [...attachedRows]
                      next[idx] = { ...row, points: Number(e.target.value) }
                      setAttachedRows(next)
                    }}
                  />
                  <button
                    type="button"
                    className="a-btn a-btn-ghost a-btn-sm"
                    style={{ color: 'var(--a-red)' }}
                    onClick={() => setAttachedRows(attachedRows.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="a-btn a-btn-sm"
              disabled={allProblems.length === 0}
              onClick={() => setAttachedRows([...attachedRows, { problemId: allProblems[0]!.id, points: 100 }])}
            >
              <Plus size={12} />
              Add Published Problem
            </button>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="a-btn" onClick={() => setManagingProblemsFor(null)}>Cancel</button>
              <button type="button" className="a-btn a-btn-primary" disabled={savingProblems} onClick={() => void saveContestProblems()}>
                {savingProblems ? 'Saving…' : 'Save Problem List'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Registrations Modal */}
      {regModalFor && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}>
          <div className="a-panel" style={{ width: '100%', maxWidth: 560, padding: '24px 26px', display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="arena-mono" style={{ fontSize: 10.5, color: 'var(--a-green)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  {registrations.length} participants
                </div>
                <h2 className="arena-display" style={{ fontSize: 20, fontWeight: 600, margin: '2px 0 0' }}>
                  {regModalFor.title}
                </h2>
              </div>
              <button type="button" className="a-btn a-btn-ghost a-btn-sm" style={{ width: 30, padding: 0 }} onClick={() => setRegModalFor(null)}>
                <X size={15} />
              </button>
            </div>
            <div style={{ maxHeight: 320, overflowY: 'auto', display: 'grid', gap: 6 }}>
              {registrations.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--a-dim)', padding: 12 }}>No registrations yet.</div>
              ) : (
                registrations.map((r) => (
                  <div key={r.userId} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 6, border: '1px solid var(--a-border)', background: 'var(--a-bg)', fontSize: 12.5 }}>
                    <div>
                      <div style={{ fontWeight: 500, color: 'var(--a-text)' }}>{r.name ?? r.scholarNumber ?? r.email}</div>
                      <div className="arena-mono" style={{ fontSize: 11, color: 'var(--a-dim)' }}>{r.email}</div>
                    </div>
                    <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-muted)' }}>{formatDateTime(r.registeredAt)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
