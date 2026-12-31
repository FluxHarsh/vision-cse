import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import { useEventsUserAuth } from '../context/EventsUserAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { CertificateRecord, ResourceRecord } from '../lib/eventsTypes'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import '../styles/userPortal.css'

interface UserPass {
  registration_id: string
  registration_code: string
  event_id: string
  event_title: string
  event_date: string
  event_time: string
  venue: string
  status: string
  qr_token: string
  is_present: boolean
  days_attended?: string[]
  total_event_days?: number
  marked_at: string | null
  marked_by_name: string | null
}

interface AnnouncementItem {
  id: string
  event_id: string
  event_title: string
  title: string
  body: string
  audience: string
  is_published: boolean
  created_by_name: string
  created_at: string
}

interface FeedbackEligibility {
  registration_id: string
  event_id: string
  event_title: string
  already_submitted: boolean
  can_submit: boolean
  feedback_open?: boolean
  blocked_reason?: string
}

type PortalTab = 'passes' | 'announcements' | 'resources' | 'certificates' | 'feedback' | 'account'

function formatDate(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function statusClass(status: string): string {
  const s = status.toLowerCase()
  if (s === 'confirmed') return 'is-confirmed'
  if (s.includes('reject') || s === 'cancelled') return 'is-rejected'
  return 'is-pending'
}

function QrPassCard({ pass }: { pass: UserPass }) {
  const [qrUrl, setQrUrl] = useState('')

  useEffect(() => {
    let active = true
    if (!pass.qr_token) return
    QRCode.toDataURL(pass.qr_token, {
      width: 280,
      margin: 1,
      color: { dark: '#0a0f0b', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrUrl(url)
      })
      .catch(() => {
        if (active) setQrUrl('')
      })
    return () => {
      active = false
    }
  }, [pass.qr_token])

  return (
    <article className="vc-card vc-pass-card">
      <div className="vc-pass-head">
        <div>
          <span className="vc-portal-tag">// event pass</span>
          <h3>{pass.event_title}</h3>
        </div>
        <span className={`vc-portal-status-pill ${statusClass(pass.status)}`}>
          {pass.status.replace(/_/g, ' ')}
        </span>
      </div>

      <div className="vc-pass-meta">
        {pass.event_date && <span>▸ {pass.event_date}{pass.event_time ? ` · ${pass.event_time}` : ''}</span>}
        {pass.venue && <span>▸ {pass.venue}</span>}
        <span>
          ▸ Attendance:{' '}
          <strong style={{ color: pass.is_present ? 'var(--vc-accent)' : 'var(--vc-text)' }}>
            {pass.is_present
              ? (pass.days_attended && pass.days_attended.length > 0 && (pass.total_event_days ?? 0) > 1
                ? `Present ${pass.days_attended.length}/${pass.total_event_days} days (${pass.days_attended.join(', ')})`
                : `Present (${formatDate(pass.marked_at)})`)
              : 'Not Checked In Yet'}
          </strong>
        </span>
      </div>

      {pass.status === 'confirmed' && pass.qr_token ? (
        <div className="vc-pass-qr-row">
          <div className="vc-pass-qr-box">
            {qrUrl ? (
              <img src={qrUrl} alt={`QR Pass for ${pass.event_title}`} />
            ) : (
              <span style={{ color: '#111', fontSize: 'var(--fs-small)' }}>Generating...</span>
            )}
          </div>
          <div className="vc-pass-qr-info">
            <small>Registration Code</small>
            <code>{pass.registration_code}</code>
            <small style={{ marginTop: 4 }}>Show this QR at the venue check-in desk.</small>
            {qrUrl && (
              <a
                href={qrUrl}
                download={`vision-pass-${pass.registration_code}.png`}
                className="vc-btn vc-btn-ghost vc-btn-sm"
                style={{ width: 'fit-content', marginTop: 6 }}
              >
                Download QR →
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="vc-pass-qr-row" style={{ fontSize: 'var(--fs-body)', color: 'var(--vc-muted)' }}>
          <span>
            Registration Code: <code style={{ color: 'var(--vc-text-pure)' }}>{pass.registration_code}</code>
            <br />
            Your QR pass unlocks automatically once your registration is confirmed.
          </span>
        </div>
      )}
    </article>
  )
}

function StarRow({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (n: number) => void
}) {
  return (
    <div className="vc-star-field">
      <label>{label}</label>
      <div className="vc-stars" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={`vc-star-btn ${n <= value ? 'is-on' : ''}`}
            aria-label={`${label}: ${n} out of 5`}
            aria-pressed={n === value}
            onClick={() => onChange(n)}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  )
}

function FeedbackCard({
  item,
  onSubmitted,
}: {
  item: FeedbackEligibility
  onSubmitted: () => void
}) {
  const [overall, setOverall] = useState(5)
  const [speaker, setSpeaker] = useState(5)
  const [content, setContent] = useState(5)
  const [organization, setOrganization] = useState(5)
  const [comments, setComments] = useState('')
  const [anonymous, setAnonymous] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [doneMsg, setDoneMsg] = useState('')

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const res = await eventsRequest<{ message: string }>(
        '/api/v1/user/feedback',
        {
          method: 'POST',
          body: JSON.stringify({
            registration_id: item.registration_id,
            is_anonymous: anonymous,
            overall_rating: overall,
            speaker_rating: speaker,
            content_rating: content,
            organization_rating: organization,
            comments,
          }),
        },
        'user',
      )
      setDoneMsg(res.message)
      onSubmitted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit feedback.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="vc-card vc-portal-item">
      <div className="vc-portal-item-head">
        <div>
          <span className="vc-portal-tag">// event feedback</span>
          <h3>{item.event_title}</h3>
        </div>
        <span className={`vc-portal-status-pill ${item.already_submitted || doneMsg ? 'is-confirmed' : item.can_submit ? 'is-pending' : ''}`}>
          {item.already_submitted || doneMsg ? 'Submitted' : item.can_submit ? 'Open' : 'Locked'}
        </span>
      </div>

      {item.already_submitted || doneMsg ? (
        <p style={{ color: 'var(--vc-accent)' }}>
          {doneMsg || 'You have already submitted feedback for this event. Thank you!'}
        </p>
      ) : !item.can_submit ? (
        <p style={{ color: 'var(--vc-muted)' }}>
          {item.blocked_reason || 'Feedback opens after the event ends (or once enabled by organizers).'}
        </p>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
          {error && (
            <div className="vc-admin-alert is-error" role="alert">
              {error}
            </div>
          )}
          <div className="vc-star-grid">
            <StarRow label="Overall" value={overall} onChange={setOverall} />
            <StarRow label="Speaker" value={speaker} onChange={setSpeaker} />
            <StarRow label="Content" value={content} onChange={setContent} />
            <StarRow label="Organization" value={organization} onChange={setOrganization} />
          </div>
          <div className="vc-field">
            <label htmlFor={`vc-fb-${item.registration_id}`}>comments (optional)</label>
            <textarea
              id={`vc-fb-${item.registration_id}`}
              placeholder="Share what worked well or what we can improve..."
              value={comments}
              onChange={(e) => setComments(e.target.value)}
            />
          </div>
          <label className="vc-check-row">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
            />
            Submit anonymously (your name won&apos;t be attached to this response)
          </label>
          <button type="submit" className="vc-btn vc-btn-primary vc-btn-sm" style={{ width: 'fit-content' }} disabled={busy}>
            {busy ? 'Submitting...' : 'Submit Feedback →'}
          </button>
        </form>
      )}
    </article>
  )
}

export default function UserPortalPage() {
  const navigate = useNavigate()
  const { user, checkSession, logout, changePassword } = useEventsUserAuth()

  const [tab, setTab] = useState<PortalTab>('passes')
  const [initializing, setInitializing] = useState(true)
  const [loadingData, setLoadingData] = useState(false)
  const [dataError, setDataError] = useState('')

  const [passes, setPasses] = useState<UserPass[]>([])
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([])
  const [resources, setResources] = useState<ResourceRecord[]>([])
  const [certificates, setCertificates] = useState<CertificateRecord[]>([])
  const [feedbackList, setFeedbackList] = useState<FeedbackEligibility[]>([])

  const [currPw, setCurrPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwBusy, setPwBusy] = useState(false)
  const [pwErr, setPwErr] = useState('')
  const [pwMsg, setPwMsg] = useState('')

  const loadPortalData = useCallback(async () => {
    setLoadingData(true)
    setDataError('')
    try {
      const [p, a, r, c, f] = await Promise.all([
        eventsRequest<UserPass[]>('/api/v1/user/passes', {}, 'user'),
        eventsRequest<AnnouncementItem[]>('/api/v1/user/announcements', {}, 'user'),
        eventsRequest<ResourceRecord[]>('/api/v1/user/resources', {}, 'user'),
        eventsRequest<CertificateRecord[]>('/api/v1/user/certificates', {}, 'user'),
        eventsRequest<FeedbackEligibility[]>('/api/v1/user/feedback/eligibility', {}, 'user'),
      ])
      setPasses(p)
      setAnnouncements(a)
      setResources(r)
      setCertificates(c)
      setFeedbackList(f)
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load portal data.')
    } finally {
      setLoadingData(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    checkSession().then((me) => {
      if (!active) return
      if (!me) {
        navigate('/login?next=/portal', { replace: true })
        return
      }
      if (me.must_change_password) setTab('account')
      setInitializing(false)
      loadPortalData()
    })
    return () => {
      active = false
    }
  }, [checkSession, navigate, loadPortalData])

  const handleLogout = async () => {
    await logout()
    navigate('/', { replace: true })
  }

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault()
    setPwErr('')
    setPwMsg('')
    if (newPw.length < 8) {
      setPwErr('New password must be at least 8 characters long.')
      return
    }
    if (newPw !== confirmPw) {
      setPwErr('New passwords do not match.')
      return
    }
    setPwBusy(true)
    try {
      const msg = await changePassword(currPw, newPw)
      setPwMsg(msg)
      setCurrPw('')
      setNewPw('')
      setConfirmPw('')
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : 'Could not update password.')
    } finally {
      setPwBusy(false)
    }
  }

  if (initializing || !user) {
    return (
      <div className="vc-site vc-reg-shell">
        <div className="vc-reg-pcb-layer" aria-hidden="true">
          <PcbBackground />
        </div>
        <SiteHeader scrolled />
        <main className="vc-subpage-main" style={{ position: 'relative', zIndex: 2 }}>
          <div className="vc-portal-wrap">
            <div className="vc-card vc-portal-empty">Loading your participant portal...</div>
          </div>
        </main>
      </div>
    )
  }

  const tabs: { id: PortalTab; label: string; count?: number }[] = [
    { id: 'passes', label: 'My Passes', count: passes.length },
    { id: 'announcements', label: 'Announcements', count: announcements.length },
    { id: 'resources', label: 'Resources', count: resources.length },
    { id: 'certificates', label: 'Certificates', count: certificates.length },
    { id: 'feedback', label: 'Feedback', count: feedbackList.filter((f) => f.can_submit).length },
    { id: 'account', label: 'Account' },
  ]

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-subpage-main" style={{ position: 'relative', zIndex: 2 }}>
        <div className="vc-portal-wrap">
          <section className="vc-card vc-portal-hero">
            <div>
              <div className="vc-kicker">participant portal</div>
              <h1>Welcome, {user.full_name}</h1>
              <p>{user.email}</p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="vc-btn vc-btn-ghost vc-btn-sm" onClick={loadPortalData} disabled={loadingData}>
                {loadingData ? 'Refreshing...' : 'Refresh'}
              </button>
              <button type="button" className="vc-btn vc-btn-primary vc-btn-sm" onClick={handleLogout}>
                Sign Out
              </button>
            </div>
          </section>

          {user.must_change_password && (
            <div className="vc-portal-warn-banner" role="alert">
              <span>You are using a temporary password. Please update your password under the Account tab.</span>
              {tab !== 'account' && (
                <button type="button" className="vc-btn vc-btn-ghost vc-btn-sm" onClick={() => setTab('account')}>
                  Change Now →
                </button>
              )}
            </div>
          )}

          {dataError && (
            <div className="vc-admin-alert is-error" role="alert">
              {dataError}
            </div>
          )}

          <div className="vc-portal-tabs" role="tablist" aria-label="Portal sections">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`vc-portal-tab ${tab === t.id ? 'is-active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {typeof t.count === 'number' && t.count > 0 && (
                  <span className="vc-portal-count">{t.count}</span>
                )}
              </button>
            ))}
          </div>

          {tab === 'passes' && (
            passes.length === 0 ? (
              <div className="vc-card vc-portal-empty">
                No event registrations found for <strong>{user.email}</strong>.{' '}
                <Link to="/events/register" style={{ color: 'var(--vc-accent)' }}>Register for an event →</Link>
              </div>
            ) : (
              <div className="vc-pass-grid">
                {passes.map((p) => (
                  <QrPassCard key={p.registration_id} pass={p} />
                ))}
              </div>
            )
          )}

          {tab === 'announcements' && (
            announcements.length === 0 ? (
              <div className="vc-card vc-portal-empty">
                No announcements published for your registered events yet.
              </div>
            ) : (
              <div className="vc-portal-list">
                {announcements.map((a) => (
                  <article className="vc-card vc-portal-item" key={a.id}>
                    <div className="vc-portal-item-head">
                      <div>
                        <span className="vc-portal-tag">// {a.event_title}</span>
                        <h3>{a.title}</h3>
                      </div>
                      <span className="vc-portal-meta">{formatDate(a.created_at)}</span>
                    </div>
                    <p>{a.body}</p>
                    <span className="vc-portal-meta">Posted by {a.created_by_name}</span>
                  </article>
                ))}
              </div>
            )
          )}

          {tab === 'resources' && (
            resources.length === 0 ? (
              <div className="vc-card vc-portal-empty">
                No slides, starter kits, or resources shared for your events yet.
              </div>
            ) : (
              <div className="vc-portal-list">
                {resources.map((r) => (
                  <article className="vc-card vc-portal-item" key={r.id}>
                    <div className="vc-portal-item-head">
                      <div>
                        <span className="vc-portal-tag">// {r.event_title} · {r.category}</span>
                        <h3>{r.title}</h3>
                      </div>
                      <span className={`vc-portal-status-pill ${r.accessible ? 'is-confirmed' : 'is-pending'}`}>
                        {r.accessible ? 'Available' : 'Locked'}
                      </span>
                    </div>
                    {r.description && <p>{r.description}</p>}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                      {r.accessible && r.resource_kind === 'link' && r.external_url && (
                        <a
                          href={r.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="vc-btn vc-btn-primary vc-btn-sm"
                        >
                          Open Link →
                        </a>
                      )}
                      {r.accessible && r.resource_kind === 'file' && r.download_url && (
                        <a
                          href={eventsApiUrl(r.download_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="vc-btn vc-btn-primary vc-btn-sm"
                        >
                          Download {r.original_filename || 'File'} →
                        </a>
                      )}
                      {!r.accessible && (
                        <span className="vc-portal-meta">
                          {r.confirmed_only
                            ? 'Available only for confirmed participants during the active window.'
                            : 'Currently outside its availability window.'}
                        </span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )
          )}

          {tab === 'certificates' && (
            certificates.length === 0 ? (
              <div className="vc-card vc-portal-empty">
                No certificates issued yet. Certificates appear here once released by organizers.
              </div>
            ) : (
              <div className="vc-portal-list">
                {certificates.map((c) => (
                  <article className="vc-card vc-portal-item" key={c.id}>
                    <div className="vc-portal-item-head">
                      <div>
                        <span className="vc-portal-tag">// certificate of participation</span>
                        <h3>{c.event_title}</h3>
                      </div>
                      <span className="vc-portal-meta">Issued {formatDate(c.issued_at)}</span>
                    </div>
                    <p>Awarded to <strong style={{ color: 'var(--vc-text-pure)' }}>{c.participant_name}</strong></p>
                    <a
                      href={eventsApiUrl(c.download_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vc-btn vc-btn-primary vc-btn-sm"
                      style={{ width: 'fit-content' }}
                    >
                      Download Certificate (PDF) →
                    </a>
                  </article>
                ))}
              </div>
            )
          )}

          {tab === 'feedback' && (
            feedbackList.length === 0 ? (
              <div className="vc-card vc-portal-empty">
                Feedback forms unlock once you have a confirmed event registration.
              </div>
            ) : (
              <div className="vc-portal-list">
                {feedbackList.map((f) => (
                  <FeedbackCard key={f.registration_id} item={f} onSubmitted={loadPortalData} />
                ))}
              </div>
            )
          )}

          {tab === 'account' && (
            <article className="vc-card vc-portal-item" style={{ maxWidth: 520 }}>
              <div>
                <span className="vc-portal-tag">// account security</span>
                <h3>Change Password</h3>
              </div>
              {pwErr && (
                <div className="vc-admin-alert is-error" role="alert">
                  {pwErr}
                </div>
              )}
              {pwMsg && (
                <div className="vc-receipt" role="status">
                  {pwMsg}
                </div>
              )}
              <form onSubmit={handleChangePassword} style={{ display: 'grid', gap: 14 }}>
                <div className="vc-field">
                  <label htmlFor="vc-pw-curr">current_password <b>*</b></label>
                  <input
                    id="vc-pw-curr"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={currPw}
                    onChange={(e) => setCurrPw(e.target.value)}
                  />
                </div>
                <div className="vc-field">
                  <label htmlFor="vc-pw-new">new_password <b>*</b></label>
                  <input
                    id="vc-pw-new"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    placeholder="At least 8 characters"
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                  />
                </div>
                <div className="vc-field">
                  <label htmlFor="vc-pw-confirm">confirm_new_password <b>*</b></label>
                  <input
                    id="vc-pw-confirm"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                  />
                </div>
                <button type="submit" className="vc-btn vc-btn-primary vc-btn-sm" style={{ width: 'fit-content' }} disabled={pwBusy}>
                  {pwBusy ? 'Updating...' : 'Update Password →'}
                </button>
              </form>
            </article>
          )}
        </div>
      </main>
    </div>
  )
}
