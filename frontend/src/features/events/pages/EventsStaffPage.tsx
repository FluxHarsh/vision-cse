import { useCallback, useEffect, useState, type FormEvent } from 'react'
import AdminModal from '../components/AdminModal'
import { IconPlus, IconRefresh, IconTrash } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsRequest } from '../lib/eventsApi'
import type { StaffMemberRecord } from '../lib/eventsTypes'

export default function EventsStaffPage() {
  const { identity } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const isSuperadmin = identity?.role === 'superadmin'

  const [staff, setStaff] = useState<StaffMemberRecord[]>([])
  const [fetching, setFetching] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'moderator'>('moderator')
  const [password, setPassword] = useState('')
  const [creating, setCreating] = useState(false)

  const [resetTarget, setResetTarget] = useState<StaffMemberRecord | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [resetting, setResetting] = useState(false)

  const loadStaff = useCallback(async (showSpinner = false) => {
    if (!isSuperadmin) return
    if (showSpinner) setRefreshing(true)
    try {
      const list = await eventsRequest<StaffMemberRecord[]>('/api/v1/superadmin/staff', {}, 'admin')
      setStaff(list)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load staff accounts', 'err')
    } finally {
      setFetching(false)
      setRefreshing(false)
    }
  }, [isSuperadmin, notify])

  useEffect(() => {
    void loadStaff(false)
  }, [loadStaff])

  if (!isSuperadmin) {
    return <div className="vc-ea-banner is-err">Superadmin access required to manage admins and moderators.</div>
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setCreating(true)
    try {
      await eventsRequest<StaffMemberRecord>(
        '/api/v1/superadmin/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim().toLowerCase(),
            role,
            password,
          }),
        },
        'admin',
      )
      setFullName('')
      setEmail('')
      setPassword('')
      setRole('moderator')
      notify('Staff account created.', 'ok')
      await loadStaff(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create account', 'err')
    } finally {
      setCreating(false)
    }
  }

  const handleRoleChange = async (member: StaffMemberRecord, nextRole: 'admin' | 'moderator') => {
    if (member.role === nextRole) return
    try {
      await eventsRequest<StaffMemberRecord>(
        `/api/v1/superadmin/staff/${member.id}`,
        { method: 'PATCH', body: JSON.stringify({ role: nextRole }) },
        'admin',
      )
      notify(`Updated ${member.full_name} to ${nextRole}. Their old sessions were revoked.`, 'ok')
      await loadStaff(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Role update failed', 'err')
    }
  }

  const handleToggleActive = async (member: StaffMemberRecord) => {
    try {
      await eventsRequest<StaffMemberRecord>(
        `/api/v1/superadmin/staff/${member.id}`,
        { method: 'PATCH', body: JSON.stringify({ is_active: !member.is_active }) },
        'admin',
      )
      notify(
        `${member.full_name} ${member.is_active ? 'deactivated (sessions revoked)' : 'activated'}.`,
        member.is_active ? 'warn' : 'ok',
      )
      await loadStaff(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Status update failed', 'err')
    }
  }

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!resetTarget) return
    setResetting(true)
    try {
      await eventsRequest(
        `/api/v1/superadmin/staff/${resetTarget.id}/reset-password`,
        { method: 'POST', body: JSON.stringify({ new_password: newPassword }) },
        'admin',
      )
      notify(`Password updated for ${resetTarget.email}.`, 'ok')
      setResetTarget(null)
      setNewPassword('')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Password reset failed', 'err')
    } finally {
      setResetting(false)
    }
  }

  const handleDelete = async (member: StaffMemberRecord) => {
    if (!confirm(`Delete ${member.role} account "${member.full_name}" (${member.email})?`)) return
    try {
      await eventsRequest(`/api/v1/superadmin/staff/${member.id}`, { method: 'DELETE' }, 'admin')
      notify('Staff account deleted.', 'warn')
      await loadStaff(true)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  const superCount = staff.filter((s) => s.role === 'superadmin').length
  const adminCount = staff.filter((s) => s.role === 'admin').length
  const modCount = staff.filter((s) => s.role === 'moderator').length

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Admins &amp; Moderators</h1>
          <p className="vc-ea-sub">Superadmin control panel to add, promote, deactivate, or reset staff accounts.</p>
        </div>
        <button type="button" className="vc-ea-btn vc-ea-btn-sm" disabled={refreshing} onClick={() => void loadStaff(true)}>
          <IconRefresh size={13} /> {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="vc-ea-grid-3">
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Superadmins</div><div className="vc-ea-kpi-val">{superCount}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Admins</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>{adminCount}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Moderators</div><div className="vc-ea-kpi-val">{modCount}</div></div>
      </div>

      <form className="vc-ea-card" onSubmit={handleCreate}>
        <h2 className="vc-ea-card-title"><IconPlus size={15} /> Add Admin / Moderator</h2>
        <div className="vc-ea-form-grid">
          <div className="vc-ea-field">
            <label>Full Name *</label>
            <input required minLength={2} placeholder="e.g. Aarav Sharma" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="vc-ea-field">
            <label>Email *</label>
            <input required type="email" placeholder="member@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="vc-ea-field">
            <label>Role *</label>
            <select value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'moderator')}>
              <option value="moderator">Moderator (Registrations, Payments, QR, My Tasks)</option>
              <option value="admin">Admin (Full Event Management)</option>
            </select>
          </div>
          <div className="vc-ea-field">
            <label>Initial Password (min 8 chars) *</label>
            <input required minLength={8} type="password" placeholder="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </div>
        <div>
          <button type="submit" disabled={creating} className="vc-ea-btn vc-ea-btn-primary">
            {creating ? 'Creating...' : '+ Add Account'}
          </button>
        </div>
      </form>

      <div className="vc-ea-card">
        <h2 className="vc-ea-card-title">All Staff Accounts ({staff.length})</h2>
        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading staff accounts...</div>
        ) : staff.length === 0 ? (
          <div className="vc-ea-empty">No staff accounts found.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((m) => {
                  const isSelf = m.id === identity?.id
                  const isProtected = m.role === 'superadmin'
                  return (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.full_name}</strong>
                        {isSelf && <span className="vc-ea-pill is-green" style={{ marginLeft: 8 }}>You</span>}
                      </td>
                      <td className="vc-ea-small">{m.email}</td>
                      <td>
                        {isProtected ? (
                          <span className="vc-ea-pill is-green">Superadmin</span>
                        ) : (
                          <select
                            className="vc-ea-select"
                            style={{ maxWidth: 140, padding: '6px 8px' }}
                            value={m.role}
                            onChange={(e) => void handleRoleChange(m, e.target.value as 'admin' | 'moderator')}
                          >
                            <option value="admin">Admin</option>
                            <option value="moderator">Moderator</option>
                          </select>
                        )}
                      </td>
                      <td>
                        <span className={`vc-ea-pill ${m.is_active ? 'is-green' : 'is-red'}`}>
                          {m.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="vc-ea-nowrap">
                        <div className="vc-ea-row">
                          {(!isProtected || isSelf) && (
                            <button
                              type="button"
                              className="vc-ea-btn vc-ea-btn-sm"
                              onClick={() => {
                                setResetTarget(m)
                                setNewPassword('')
                              }}
                            >
                              Reset Password
                            </button>
                          )}
                          {!isProtected && !isSelf && (
                            <>
                              <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => void handleToggleActive(m)}>
                                {m.is_active ? 'Disable' : 'Enable'}
                              </button>
                              <button type="button" className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-danger" onClick={() => void handleDelete(m)}>
                                <IconTrash size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {resetTarget && (
        <AdminModal
          title={`Reset Password — ${resetTarget.full_name}`}
          onClose={() => setResetTarget(null)}
          footer={
            <>
              <button type="button" className="vc-ea-btn" onClick={() => setResetTarget(null)}>Cancel</button>
              <button type="submit" form="vc-reset-staff-pw" disabled={resetting} className="vc-ea-btn vc-ea-btn-primary">
                {resetting ? 'Updating...' : 'Update Password'}
              </button>
            </>
          }
        >
          <form id="vc-reset-staff-pw" onSubmit={handleResetPassword} style={{ display: 'grid', gap: 12 }}>
            <div className="vc-ea-small vc-ea-muted">
              Setting a new password for <strong>{resetTarget.email}</strong> will immediately revoke their active sessions.
            </div>
            <div className="vc-ea-field">
              <label>New Password (min 8 chars) *</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
              />
            </div>
          </form>
        </AdminModal>
      )}
    </>
  )
}
