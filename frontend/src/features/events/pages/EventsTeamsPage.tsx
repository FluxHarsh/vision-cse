import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import AdminModal from '../components/AdminModal'
import { IconPlus, IconTrash, IconUsers } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type { EventRecord, StaffSummary, TeamRecord } from '../lib/eventsTypes'

export default function EventsTeamsPage() {
  const { realm, identity } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const isAdmin = realm === 'admin'

  const [events, setEvents] = useState<EventRecord[]>([])
  const [staff, setStaff] = useState<StaffSummary[]>([])
  const [teams, setTeams] = useState<TeamRecord[]>([])
  const [fetching, setFetching] = useState(true)

  const [filterEventId, setFilterEventId] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [eventId, setEventId] = useState('')
  const [name, setName] = useState('')
  const [workDesc, setWorkDesc] = useState('')
  const [leaderId, setLeaderId] = useState('')

  const [taskTeam, setTaskTeam] = useState<TeamRecord | null>(null)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskInstructions, setTaskInstructions] = useState('')

  const [membersTeam, setMembersTeam] = useState<TeamRecord | null>(null)
  const [pickedMembers, setPickedMembers] = useState<string[]>([])

  const loadAll = useCallback(async (evFilter = '') => {
    try {
      if (!isAdmin) {
        const myTeams = await eventsRequest<TeamRecord[]>('/api/v1/moderator/teams', {}, 'moderator')
        setTeams(myTeams)
        return
      }
      const [evList, staffList, teamList] = await Promise.all([
        eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin'),
        eventsRequest<StaffSummary[]>('/api/v1/admin/staff-users', {}, 'admin'),
        eventsRequest<TeamRecord[]>(`/api/v1/admin/teams${evFilter ? `?event_id=${encodeURIComponent(evFilter)}` : ''}`, {}, 'admin'),
      ])
      setEvents(evList)
      setStaff(staffList)
      setTeams(teamList)
      setEventId((prev) => prev || (evList.length > 0 ? (evList.find((e) => e.is_active) ?? evList[0]).id : ''))
      setLeaderId((prev) => prev || (staffList.length > 0 ? (staffList.find((s) => s.role === 'moderator') ?? staffList[0]).id : ''))
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load teams', 'err')
    } finally {
      setFetching(false)
    }
  }, [isAdmin, notify])

  useEffect(() => {
    void loadAll('')
  }, [loadAll])

  if (!isAdmin) {
    return (
      <>
        <div className="vc-ea-head">
          <div>
            <h1 className="vc-ea-title">My Teams &amp; Tasks</h1>
            <p className="vc-ea-sub">View the teams you belong to, your teammates, and tasks assigned by admins.</p>
          </div>
        </div>

        {fetching ? (
          <div className="vc-ea-card vc-ea-muted">Loading your teams and tasks...</div>
        ) : teams.length === 0 ? (
          <div className="vc-ea-card vc-ea-empty">
            You haven&apos;t been assigned to any team yet. Once an admin adds you to a team, your team details and tasks will appear here.
          </div>
        ) : (
          <div className="vc-ea-grid-2">
            {teams.map((tm) => {
              const isLeader = tm.leader.id === identity?.id
              return (
                <div className="vc-ea-card" key={tm.id}>
                  <div className="vc-ea-card-head">
                    <div>
                      <div className="vc-ea-small vc-ea-muted">{tm.event_title}</div>
                      <h2 className="vc-ea-card-title">{tm.name}</h2>
                      {tm.work_description && <p className="vc-ea-card-sub">{tm.work_description}</p>}
                    </div>
                    <span className={`vc-ea-pill ${isLeader ? 'is-green' : 'is-blue'}`}>
                      {isLeader ? 'Team Leader' : `Leader: ${tm.leader.full_name}`}
                    </span>
                  </div>

                  <div className="vc-ea-list-item" style={{ flexDirection: 'column', gap: 8 }}>
                    <div className="vc-ea-kpi-label">Team Members ({tm.members.length})</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {tm.members.map((m) => {
                        const lead = m.id === tm.leader.id
                        const self = m.id === identity?.id
                        return (
                          <span key={m.id} className={`vc-ea-pill ${lead ? 'is-blue' : ''}`}>
                            {m.full_name}{self ? ' (You)' : ''}{lead ? ' · Leader' : ''}
                          </span>
                        )
                      })}
                    </div>
                  </div>

                  <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                    <span className="vc-ea-kpi-label">Assigned Tasks ({tm.tasks.length})</span>
                  </div>

                  {tm.tasks.length === 0 ? (
                    <div className="vc-ea-small vc-ea-muted">No tasks assigned to this team yet.</div>
                  ) : (
                    tm.tasks.map((tk) => (
                      <div key={tk.id} className="vc-ea-list-item" style={{ flexDirection: 'column', gap: 4 }}>
                        <strong style={{ fontSize: 'var(--fs-body)' }}>{tk.title}</strong>
                        {tk.instructions && (
                          <div className="vc-ea-small vc-ea-muted" style={{ whiteSpace: 'pre-wrap' }}>
                            {tk.instructions}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )
            })}
          </div>
        )}
      </>
    )
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (!eventId || !name.trim() || !leaderId) return
    try {
      await eventsRequest(
        '/api/v1/admin/teams',
        { method: 'POST', body: JSON.stringify({ event_id: eventId, name: name.trim(), work_description: workDesc.trim(), leader_id: leaderId, member_ids: [] }) },
        'admin',
      )
      setShowCreate(false)
      setName('')
      setWorkDesc('')
      notify('Team created.', 'ok')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Create failed', 'err')
    }
  }

  const handleChangeLeader = async (teamId: string, newLeaderId: string) => {
    try {
      await eventsRequest(`/api/v1/admin/teams/${teamId}`, { method: 'PATCH', body: JSON.stringify({ leader_id: newLeaderId }) }, 'admin')
      notify('Leader updated.', 'ok')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'err')
    }
  }

  const handleSaveMembers = async () => {
    if (!membersTeam) return
    try {
      await eventsRequest(`/api/v1/admin/teams/${membersTeam.id}/members`, { method: 'PUT', body: JSON.stringify({ member_ids: pickedMembers }) }, 'admin')
      setMembersTeam(null)
      notify('Members updated.', 'ok')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed', 'err')
    }
  }

  const handleAssignTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!taskTeam || !taskTitle.trim()) return
    try {
      await eventsRequest(
        `/api/v1/admin/teams/${taskTeam.id}/tasks`,
        { method: 'POST', body: JSON.stringify({ title: taskTitle.trim(), instructions: taskInstructions.trim() }) },
        'admin',
      )
      setTaskTeam(null)
      setTaskTitle('')
      setTaskInstructions('')
      notify('Task assigned.', 'ok')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Assign failed', 'err')
    }
  }

  const handleRemoveTask = async (teamId: string, taskId: string) => {
    try {
      await eventsRequest(`/api/v1/admin/teams/${teamId}/tasks/${taskId}`, { method: 'DELETE' }, 'admin')
      notify('Task removed.', 'warn')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Remove failed', 'err')
    }
  }

  const handleDeleteTeam = async (tm: TeamRecord) => {
    if (!confirm(`Delete team "${tm.name}"?`)) return
    try {
      await eventsRequest(`/api/v1/admin/teams/${tm.id}`, { method: 'DELETE' }, 'admin')
      notify('Team deleted.', 'warn')
      await loadAll(filterEventId)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Teams &amp; Assigned Tasks</h1>
          <p className="vc-ea-sub">Create work teams, assign leaders and members, and delegate tasks.</p>
        </div>
        <button type="button" className="vc-ea-btn vc-ea-btn-primary" disabled={events.length === 0} onClick={() => setShowCreate(true)}>
          <IconPlus size={14} /> Create Team
        </button>
      </div>

      {events.length > 0 && (
        <div className="vc-ea-row">
          <span className="vc-ea-small vc-ea-muted">Filter by Event:</span>
          <select className="vc-ea-select" style={{ maxWidth: 280 }} value={filterEventId} onChange={(e) => { setFilterEventId(e.target.value); loadAll(e.target.value) }}>
            <option value="">All Events</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}{ev.is_active ? ' (Active)' : ''}</option>)}
          </select>
        </div>
      )}

      {fetching ? (
        <div className="vc-ea-card vc-ea-muted">Loading teams...</div>
      ) : events.length === 0 ? (
        <div className="vc-ea-card vc-ea-muted"><p style={{ margin: 0 }}>Create an event first in <Link to="/event/admin/events" style={{ color: 'var(--ea-accent)' }}>Events</Link>.</p></div>
      ) : teams.length === 0 ? (
        <div className="vc-ea-empty">No teams created yet.</div>
      ) : (
        <div className="vc-ea-grid-2">
          {teams.map((tm) => (
            <div className="vc-ea-card" key={tm.id}>
              <div className="vc-ea-card-head">
                <div>
                  <div className="vc-ea-small vc-ea-muted">{tm.event_title}</div>
                  <h2 className="vc-ea-card-title">{tm.name}</h2>
                  {tm.work_description && <p className="vc-ea-card-sub">{tm.work_description}</p>}
                </div>
                <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => handleDeleteTeam(tm)}>
                  <IconTrash size={13} />
                </button>
              </div>

              <div className="vc-ea-list-item" style={{ flexDirection: 'column', gap: 10 }}>
                <div className="vc-ea-row">
                  <strong className="vc-ea-small">Leader:</strong>
                  <select className="vc-ea-select" style={{ maxWidth: 240, padding: '6px 10px' }} value={tm.leader.id} onChange={(e) => handleChangeLeader(tm.id, e.target.value)}>
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.role})</option>)}
                  </select>
                </div>
                <div className="vc-ea-row">
                  <span className="vc-ea-small"><strong>Members:</strong> {tm.members.map((m) => m.full_name).join(', ')}</span>
                  <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => { setMembersTeam(tm); setPickedMembers(tm.members.map((m) => m.id)) }}>
                    <IconUsers size={12} /> Edit
                  </button>
                </div>
              </div>

              <div className="vc-ea-row" style={{ justifyContent: 'space-between' }}>
                <span className="vc-ea-kpi-label">Tasks ({tm.tasks.length})</span>
                <button type="button" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" onClick={() => setTaskTeam(tm)}>+ Assign Task</button>
              </div>

              {tm.tasks.length === 0 ? (
                <div className="vc-ea-small vc-ea-muted">No tasks assigned yet.</div>
              ) : (
                tm.tasks.map((tk) => (
                  <div key={tk.id} className="vc-ea-list-item">
                    <div>
                      <strong style={{ fontSize: 'var(--fs-body)' }}>{tk.title}</strong>
                      {tk.instructions && <div className="vc-ea-small vc-ea-muted">{tk.instructions}</div>}
                    </div>
                    <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => handleRemoveTask(tm.id, tk.id)}>
                      <IconTrash size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          ))}
        </div>
      )}

      {showCreate && (
        <AdminModal
          title="Create Work Team"
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button type="button" className="vc-ea-btn" onClick={() => setShowCreate(false)}>Cancel</button>
              <button type="submit" form="vc-create-team" className="vc-ea-btn vc-ea-btn-primary">Create Team</button>
            </>
          }
        >
          <form id="vc-create-team" onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
            <div className="vc-ea-field">
              <label>Event *</label>
              <select value={eventId} onChange={(e) => setEventId(e.target.value)} required>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
              </select>
            </div>
            <div className="vc-ea-field">
              <label>Team Name *</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tech Desk, Media, Sponsorship" />
            </div>
            <div className="vc-ea-field">
              <label>Description</label>
              <textarea value={workDesc} onChange={(e) => setWorkDesc(e.target.value)} />
            </div>
            <div className="vc-ea-field">
              <label>Team Leader *</label>
              <select value={leaderId} onChange={(e) => setLeaderId(e.target.value)} required>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} — {s.email} ({s.role})</option>)}
              </select>
            </div>
          </form>
        </AdminModal>
      )}

      {taskTeam && (
        <AdminModal
          title={`Assign Task — ${taskTeam.name}`}
          onClose={() => setTaskTeam(null)}
          footer={
            <>
              <button type="button" className="vc-ea-btn" onClick={() => setTaskTeam(null)}>Cancel</button>
              <button type="submit" form="vc-assign-task" className="vc-ea-btn vc-ea-btn-primary">Assign</button>
            </>
          }
        >
          <form id="vc-assign-task" onSubmit={handleAssignTask} style={{ display: 'grid', gap: 12 }}>
            <div className="vc-ea-field"><label>Task Title *</label><input required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} /></div>
            <div className="vc-ea-field"><label>Instructions</label><textarea value={taskInstructions} onChange={(e) => setTaskInstructions(e.target.value)} /></div>
          </form>
        </AdminModal>
      )}

      {membersTeam && (
        <AdminModal
          title={`Edit Members — ${membersTeam.name}`}
          onClose={() => setMembersTeam(null)}
          footer={
            <>
              <button type="button" className="vc-ea-btn" onClick={() => setMembersTeam(null)}>Cancel</button>
              <button type="button" className="vc-ea-btn vc-ea-btn-primary" onClick={handleSaveMembers}>Save Members</button>
            </>
          }
        >
          <div className="vc-ea-small vc-ea-muted">Leader ({membersTeam.leader.full_name}) is always included.</div>
          {staff.map((s) => {
            const isLead = s.id === membersTeam.leader.id
            const checked = isLead || pickedMembers.includes(s.id)
            return (
              <label key={s.id} className="vc-ea-list-item" style={{ alignItems: 'center', cursor: isLead ? 'default' : 'pointer' }}>
                <span className="vc-ea-row">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isLead}
                    onChange={(e) => setPickedMembers((p) => (e.target.checked ? [...p, s.id] : p.filter((id) => id !== s.id)))}
                  />
                  <span><strong>{s.full_name}</strong> <span className="vc-ea-small vc-ea-muted">({s.email})</span></span>
                </span>
                {isLead && <span className="vc-ea-pill is-blue">Leader</span>}
              </label>
            )
          })}
        </AdminModal>
      )}
    </>
  )
}
