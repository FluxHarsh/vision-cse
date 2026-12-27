import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import { isDuplicateBuiltInField } from '../lib/customFields'
import type {
  CouponValidateResponse,
  EventRecord,
  PublicRegisterResponse,
} from '../lib/eventsTypes'

interface TeamMemberDraft {
  name: string
  email: string
  phone: string
}

interface EventRegisterPageProps {
  forceMode?: 'outside' | 'team'
}

export default function EventRegisterPage({ forceMode }: EventRegisterPageProps) {
  const { eventId } = useParams<{ eventId?: string }>()

  const [event, setEvent] = useState<EventRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Non-MANIT Single vs Team slider state
  const [selectedType, setSelectedType] = useState<'individual' | 'team'>(
    forceMode === 'team' ? 'team' : 'individual',
  )

  // Member 1 (Leader / Single registrant)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')

  // Team fields (Members 2..N for Outside Team registration only)
  const [teamName, setTeamName] = useState('')
  const [teamMembers, setTeamMembers] = useState<TeamMemberDraft[]>([])
  const [customAnswers, setCustomAnswers] = useState<Record<string, string | boolean>>({})

  // Coupon & payment
  const [couponInput, setCouponInput] = useState('')
  const [couponBusy, setCouponBusy] = useState(false)
  const [couponResult, setCouponResult] = useState<CouponValidateResponse | null>(null)
  const [screenshot, setScreenshot] = useState<File | null>(null)
  const [copiedUpi, setCopiedUpi] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<PublicRegisterResponse | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)

  useEffect(() => {
    let active = true
    const endpoint = eventId
      ? `/api/v1/public/events/${encodeURIComponent(eventId)}`
      : '/api/v1/public/events/active'

    eventsRequest<EventRecord>(endpoint)
      .then((ev) => {
        if (!active) return
        setEvent(ev)
        setLoadError('')
        const extraCount = Math.max(0, (ev.max_team_size || 1) - 1)
        setTeamMembers(Array.from({ length: extraCount }, () => ({ name: '', email: '', phone: '' })))
      })
      .catch((err) => {
        if (!active) return
        setEvent(null)
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Could not load event registration details. Please try again later.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [eventId])

  const isClosed =
    !event ||
    !event.registrations_enabled ||
    event.is_archived ||
    event.is_completed === true ||
    event.is_reg_open === false ||
    event.status === 'closed'
  const teamEnabled = Boolean(event?.team_registration_enabled)
  const isTeamMode = Boolean(teamEnabled && selectedType === 'team')
  const teamUnavailable = Boolean(forceMode === 'team' && event && !teamEnabled)

  // Show MANIT vs Non-MANIT chooser when landing on /events/:id/register or /events/register
  const showChooser = Boolean(
    event && !isClosed && !receipt && !forceMode && event.free_for_manit,
  )

  const switchRegistrationType = (nextType: 'individual' | 'team') => {
    if (nextType === selectedType) return
    setSelectedType(nextType)
    setCouponResult(null)
    setError('')
  }

  const teamSize = Math.max(2, event?.max_team_size || 3)
  const extraMembersNeeded = teamSize - 1
  const singleFee = event?.is_paid ? event.fee_inr : 0
  const teamFee = event?.is_paid
    ? event.team_fee_inr > 0
      ? event.team_fee_inr
      : event.fee_inr
    : 0
  const baseAmount = isTeamMode ? teamFee : singleFee
  const appliedCouponCode = couponResult?.valid && couponResult.code ? couponResult.code : ''
  const payableAmount = couponResult?.valid ? couponResult.final_amount_inr : baseAmount
  const requiresScreenshot = Boolean(event?.is_paid && payableAmount > 0)

  const handleApplyCoupon = async () => {
    if (!event) return
    const code = couponInput.trim().toUpperCase()
    if (!code) {
      setCouponResult(null)
      return
    }
    setCouponBusy(true)
    setError('')
    try {
      const res = await eventsRequest<CouponValidateResponse>('/api/v1/public/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({
          event_id: event.id,
          code,
          registration_type: isTeamMode ? 'team' : 'individual',
        }),
      })
      setCouponResult(res)
    } catch (err) {
      setCouponResult({
        valid: false,
        code: null,
        base_amount_inr: baseAmount,
        discount_amount_inr: 0,
        final_amount_inr: baseAmount,
        message: err instanceof Error ? err.message : 'Could not validate coupon.',
      })
    } finally {
      setCouponBusy(false)
    }
  }

  const updateTeamMember = (idx: number, field: keyof TeamMemberDraft, value: string) => {
    setTeamMembers((prev) => {
      const next = Array.from({ length: extraMembersNeeded }, (_, i) => prev[i] ?? { name: '', email: '', phone: '' })
      next[idx] = { ...next[idx], [field]: value }
      return next
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!event) return
    setError('')

    const membersPayload: TeamMemberDraft[] = isTeamMode
      ? Array.from({ length: extraMembersNeeded }, (_, i) => {
          const m = teamMembers[i] ?? { name: '', email: '', phone: '' }
          return {
            name: m.name.trim(),
            email: m.email.trim(),
            phone: m.phone.trim(),
          }
        })
      : []

    if (isTeamMode) {
      if (teamName.trim().length < 2) {
        setError('Please enter your team name.')
        return
      }
      for (let i = 0; i < membersPayload.length; i++) {
        const m = membersPayload[i]
        if (m.name.length < 2 || !m.email.includes('@') || m.phone.replace(/\D/g, '').length < 7) {
          setError(`Please fill valid name, email, and phone for Member ${i + 2}.`)
          return
        }
      }
    }

    if (requiresScreenshot && !screenshot) {
      setError('Please upload your payment screenshot to complete registration.')
      return
    }

    const form = new FormData()
    form.append('registration_type', isTeamMode ? 'team' : 'individual')
    form.append('full_name', fullName.trim())
    form.append('email', email.trim())
    form.append('phone', phone.trim())
    form.append('team_name', isTeamMode ? teamName.trim() : '')
    form.append('team_members_json', JSON.stringify(membersPayload))
    form.append('custom_answers_json', JSON.stringify(customAnswers))
    if (appliedCouponCode) {
      form.append('coupon_code', appliedCouponCode)
    } else if (couponInput.trim()) {
      form.append('coupon_code', couponInput.trim().toUpperCase())
    }
    if (requiresScreenshot && screenshot) {
      form.append('screenshot', screenshot)
    }

    setSubmitting(true)
    try {
      const res = await eventsUploadForm<PublicRegisterResponse>(
        `/api/v1/public/events/${encodeURIComponent(event.id)}/register`,
        form,
      )
      setReceipt(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const copyUpi = async () => {
    if (!event?.upi_id) return
    try {
      await navigator.clipboard.writeText(event.upi_id)
      setCopiedUpi(true)
      window.setTimeout(() => setCopiedUpi(false), 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  const copyRegCode = async () => {
    if (!receipt) return
    try {
      await navigator.clipboard.writeText(receipt.registration_code)
      setCopiedCode(true)
      window.setTimeout(() => setCopiedCode(false), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  const participationText = teamEnabled
    ? `Individual or Team of ${teamSize} (outside)`
    : 'Individual'

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-manit-wrap">
        {loading ? (
          <div className="vc-card vc-manit-card">
            <div className="vc-manit-hint">Loading event registration portal...</div>
          </div>
        ) : loadError || !event ? (
          <div className="vc-card vc-manit-card">
            <h2>Event Unavailable</h2>
            <div className="vc-admin-alert is-error" role="alert">
              {loadError || 'No event found for this registration link.'}
            </div>
            <div>
              <Link to="/#events" className="vc-btn vc-btn-ghost vc-btn-sm">
                ← Back to Events
              </Link>
            </div>
          </div>
        ) : (
          <>
            <section className="vc-manit-hero">
              {event.banner_url && (
                <img
                  className="vc-manit-banner"
                  src={eventsApiUrl(event.banner_url)}
                  alt={event.title}
                />
              )}
              <div className="vc-manit-hero-body">
                <div className="vc-manit-badges">
                  <span className="vc-manit-badge">
                    {showChooser
                      ? 'EVENT REGISTRATION'
                      : isTeamMode
                        ? `NON-MANIT · TEAM OF ${teamSize}`
                        : 'NON-MANIT REGISTRATION'}
                  </span>
                  <span className="vc-manit-badge">{participationText}</span>
                </div>

                <h1 className="vc-manit-title">{event.title}</h1>
                {event.summary && <p className="vc-manit-summary">{event.summary}</p>}

                <div className="vc-manit-specs">
                  {event.event_date && (
                    <div className="vc-manit-spec">
                      <small>Date</small>
                      <strong>{event.event_date}</strong>
                    </div>
                  )}
                  {event.event_time && (
                    <div className="vc-manit-spec">
                      <small>Time</small>
                      <strong>{event.event_time}</strong>
                    </div>
                  )}
                  {event.venue && (
                    <div className="vc-manit-spec">
                      <small>Venue</small>
                      <strong>{event.venue}</strong>
                    </div>
                  )}
                  <div className="vc-manit-spec">
                    <small>Options</small>
                    <strong>{participationText}</strong>
                  </div>
                  {event.reg_close_at && (
                    <div className="vc-manit-spec">
                      <small>Reg. Deadline</small>
                      <strong>{event.reg_close_at}</strong>
                    </div>
                  )}
                  {event.coordinators.length > 0 && (
                    <div className="vc-manit-spec">
                      <small>Coordinators</small>
                      <strong>{event.coordinators.join(', ')}</strong>
                    </div>
                  )}
                </div>

                {event.description && (
                  <div className="vc-manit-about">
                    <h2>About This Event</h2>
                    <p>{event.description}</p>
                  </div>
                )}
              </div>
            </section>

            {isClosed ? (
              <div className="vc-card vc-manit-card">
                <h2>{event?.is_completed ? 'Event Completed' : event?.reg_status_message ? 'Registrations Not Open' : 'Registrations Closed'}</h2>
                <div className="vc-admin-alert is-error">
                  {event?.reg_status_message || 'Registrations are currently closed for this event.'}
                  Registrations are currently closed for {event.title}.
                </div>
                <div>
                  <Link to="/#events" className="vc-btn vc-btn-ghost vc-btn-sm">
                    ← Back to Events
                  </Link>
                </div>
              </div>
            ) : teamUnavailable ? (
              <div className="vc-card vc-manit-card">
                <h2>Team Registration Unavailable</h2>
                <div className="vc-admin-alert is-info">
                  Team registration is not enabled for this event. You can register individually
                  instead.
                </div>
                <div>
                  <Link
                    to={`/events/${event.id}/register/outside`}
                    className="vc-btn vc-btn-primary vc-btn-sm"
                  >
                    Go to Single Registration →
                  </Link>
                </div>
              </div>
            ) : showChooser ? (
              <section className="vc-card vc-manit-card">
                <div>
                  <h2>Who is registering?</h2>
                  <p className="vc-manit-hint" style={{ marginTop: 6 }}>
                    Choose your registration category below before opening the form.
                  </p>
                </div>

                <div className="vc-reg-choice-grid">
                  <Link
                    to={event.manit_register_path || `/events/${event.id}/register/manit`}
                    className="vc-reg-choice-card is-manit"
                  >
                    <span className="vc-manit-badge is-free">FOR MANIT STUDENTS</span>
                    <h3>MANIT Student</h3>
                    <p>
                      Verify your official <code>&lt;scholar_number&gt;@stu.manit.ac.in</code>{' '}
                      email via 6-digit OTP or direct email link.
                    </p>
                    <span className="vc-btn vc-btn-primary vc-btn-sm">
                      Continue as MANIT →
                    </span>
                  </Link>

                  <Link
                    to={`/events/${event.id}/register/outside`}
                    className="vc-reg-choice-card"
                  >
                    <span className="vc-manit-badge">NON-MANIT</span>
                    <h3>Non-MANIT Student</h3>
                    <div className="vc-reg-choice-price">
                      {event.is_paid
                        ? teamEnabled
                          ? `₹${singleFee} · Team ₹${teamFee}`
                          : `₹${singleFee}`
                        : 'Free'}
                    </div>
                    <p>
                      {teamEnabled
                        ? `Students from other colleges — choose Single or Team of ${teamSize} inside the form.`
                        : singleFee > 0
                          ? 'Students from other colleges — pay via UPI QR and upload your payment screenshot.'
                          : 'Students from other colleges — register directly with your college email.'}
                    </p>
                    <span className="vc-btn vc-btn-ghost vc-btn-sm">
                      Continue as Non-MANIT →
                    </span>
                  </Link>
                </div>

                <div className="vc-manit-footer-note">
                  <Link to="/#events">← Back to Events</Link>
                </div>
              </section>
            ) : receipt ? (
              <section className="vc-card vc-manit-card">
                <div className="vc-receipt" style={{ display: 'grid', gap: 8 }}>
                  <strong style={{ fontSize: '0.92rem' }}>
                    ✓ {receipt.status === 'confirmed' ? 'REGISTRATION CONFIRMED' : 'REGISTRATION SUBMITTED'}
                  </strong>
                  <div style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>
                    {`registration_id: ${receipt.registration_code}\n` +
                      (isTeamMode ? `team_name:       ${teamName} (${teamSize} members)\n` : '') +
                      `leader:          ${fullName}\nemail:           ${email}\namount:          ₹${receipt.final_amount_inr}\nstatus:          ${receipt.status.replace('_', ' ').toUpperCase()}`}
                  </div>
                </div>
                <p className="vc-manit-hint">{receipt.message}</p>
                <div className="vc-manit-actions">
                  <button
                    type="button"
                    className="vc-btn vc-btn-primary vc-btn-sm"
                    onClick={copyRegCode}
                  >
                    {copiedCode ? 'Copied Registration ID ✓' : 'Copy Registration ID'}
                  </button>
                  <Link to="/#events" className="vc-btn vc-btn-ghost vc-btn-sm">
                    ← Back to Events
                  </Link>
                </div>
              </section>
            ) : (
              <>
                <section className="vc-card vc-manit-card">
                  {teamEnabled && (
                    <div className="vc-reg-slider" role="tablist" aria-label="Single or Team registration">
                      <span
                        className="vc-reg-slider-thumb"
                        style={{ transform: isTeamMode ? 'translateX(100%)' : 'translateX(0%)' }}
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        role="tab"
                        aria-selected={!isTeamMode}
                        className={`vc-reg-slider-btn ${!isTeamMode ? 'is-active' : ''}`}
                        onClick={() => switchRegistrationType('individual')}
                      >
                        Single{singleFee > 0 ? ` · ₹${singleFee}` : ' · Free'}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={isTeamMode}
                        className={`vc-reg-slider-btn ${isTeamMode ? 'is-active' : ''}`}
                        onClick={() => switchRegistrationType('team')}
                      >
                        Team of {teamSize}{teamFee > 0 ? ` · ₹${teamFee}` : ' · Free'}
                      </button>
                    </div>
                  )}

                  <div>
                    <h2>
                      {isTeamMode
                        ? `Team Registration (All ${teamSize} Members)`
                        : 'Non-MANIT — Single Registration'}
                    </h2>
                    <p className="vc-manit-hint" style={{ marginTop: 6 }}>
                      {isTeamMode
                        ? `Enter your team name and complete details for all ${teamSize} members below.${teamFee > 0 ? ` Flat team fee: ₹${teamFee}.` : ''}`
                        : singleFee > 0
                          ? `Fill in your details, apply a coupon if you have one, pay ₹${singleFee} via UPI, and upload the payment screenshot.`
                          : 'Fill in your details below to confirm your seat.'}
                    </p>
                  </div>

                  {error && (
                    <div className="vc-admin-alert is-error" role="alert">
                      {error}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
                    {isTeamMode && (
                      <div className="vc-field">
                        <label htmlFor="vc-out-team">
                          team_name <b>*</b>
                        </label>
                        <input
                          id="vc-out-team"
                          type="text"
                          required
                          minLength={2}
                          placeholder="Your team name"
                          value={teamName}
                          onChange={(e) => setTeamName(e.target.value)}
                        />
                      </div>
                    )}

                    {isTeamMode ? (
                      <>
                        <div className="vc-reg-member-card">
                          <div className="vc-reg-member-head">
                            <strong>Member 1 (Team Leader)</strong>
                            <span className="vc-manit-badge is-free">PRIMARY CONTACT</span>
                          </div>
                          <div className="vc-reg-member-grid">
                            <div className="vc-field">
                              <label htmlFor="vc-out-name">full_name <b>*</b></label>
                              <input
                                id="vc-out-name"
                                type="text"
                                required
                                minLength={2}
                                placeholder="Full name"
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                              />
                            </div>
                            <div className="vc-field">
                              <label htmlFor="vc-out-email">email <b>*</b></label>
                              <input
                                id="vc-out-email"
                                type="email"
                                required
                                placeholder="leader@college.edu"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                              />
                            </div>
                            <div className="vc-field">
                              <label htmlFor="vc-out-phone">phone <b>*</b></label>
                              <input
                                id="vc-out-phone"
                                type="tel"
                                required
                                placeholder="+91 9876543210"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                              />
                            </div>
                          </div>
                        </div>

                        {Array.from({ length: extraMembersNeeded }, (_, idx) => {
                          const m = teamMembers[idx] ?? { name: '', email: '', phone: '' }
                          return (
                            <div className="vc-reg-member-card" key={idx}>
                              <div className="vc-reg-member-head">
                                <strong>Member {idx + 2}</strong>
                                <span className="vc-manit-badge">REQUIRED</span>
                              </div>
                              <div className="vc-reg-member-grid">
                                <div className="vc-field">
                                  <label htmlFor={`vc-tm-name-${idx}`}>full_name <b>*</b></label>
                                  <input
                                    id={`vc-tm-name-${idx}`}
                                    type="text"
                                    required
                                    minLength={2}
                                    placeholder="Full name"
                                    value={m.name}
                                    onChange={(e) => updateTeamMember(idx, 'name', e.target.value)}
                                  />
                                </div>
                                <div className="vc-field">
                                  <label htmlFor={`vc-tm-email-${idx}`}>email <b>*</b></label>
                                  <input
                                    id={`vc-tm-email-${idx}`}
                                    type="email"
                                    required
                                    placeholder={`member${idx + 2}@college.edu`}
                                    value={m.email}
                                    onChange={(e) => updateTeamMember(idx, 'email', e.target.value)}
                                  />
                                </div>
                                <div className="vc-field">
                                  <label htmlFor={`vc-tm-phone-${idx}`}>phone <b>*</b></label>
                                  <input
                                    id={`vc-tm-phone-${idx}`}
                                    type="tel"
                                    required
                                    placeholder="+91 9876543210"
                                    value={m.phone}
                                    onChange={(e) => updateTeamMember(idx, 'phone', e.target.value)}
                                  />
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </>
                    ) : (
                      <>
                        <div className="vc-field">
                          <label htmlFor="vc-out-name">
                            full_name <b>*</b>
                          </label>
                          <input
                            id="vc-out-name"
                            type="text"
                            required
                            minLength={2}
                            placeholder="Your full name"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                          />
                        </div>

                        <div className="vc-form-row-2">
                          <div className="vc-field">
                            <label htmlFor="vc-out-email">
                              email <b>*</b>
                            </label>
                            <input
                              id="vc-out-email"
                              type="email"
                              required
                              placeholder="you@college.edu"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                            />
                          </div>
                          <div className="vc-field">
                            <label htmlFor="vc-out-phone">
                              phone <b>*</b>
                            </label>
                            <input
                              id="vc-out-phone"
                              type="tel"
                              required
                              placeholder="+91 9876543210"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                            />
                          </div>
                        </div>
                      </>
                    )}

                    {event.custom_fields
                      .filter((cf) => !isDuplicateBuiltInField(cf))
                      .map((cf) => (
                      <div className="vc-field" key={cf.key}>
                        <label htmlFor={`vc-out-cf-${cf.key}`}>
                          {cf.label.toLowerCase()} {cf.required && <b>*</b>}
                        </label>
                        {cf.type === 'select' ? (
                          <select
                            id={`vc-out-cf-${cf.key}`}
                            required={cf.required}
                            value={String(customAnswers[cf.key] ?? '')}
                            onChange={(e) =>
                              setCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))
                            }
                          >
                            <option value="">Select</option>
                            {cf.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : cf.type === 'textarea' ? (
                          <textarea
                            id={`vc-out-cf-${cf.key}`}
                            required={cf.required}
                            value={String(customAnswers[cf.key] ?? '')}
                            onChange={(e) =>
                              setCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))
                            }
                          />
                        ) : cf.type === 'checkbox' ? (
                          <label
                            style={{
                              display: 'flex',
                              gap: 8,
                              alignItems: 'center',
                              fontSize: '0.84rem',
                              color: 'var(--vc-text)',
                            }}
                          >
                            <input
                              type="checkbox"
                              style={{ width: 'auto', height: 'auto' }}
                              required={cf.required}
                              checked={Boolean(customAnswers[cf.key])}
                              onChange={(e) =>
                                setCustomAnswers((prev) => ({
                                  ...prev,
                                  [cf.key]: e.target.checked,
                                }))
                              }
                            />
                            <span>Yes</span>
                          </label>
                        ) : (
                          <input
                            id={`vc-out-cf-${cf.key}`}
                            type={
                              cf.type === 'number' || cf.type === 'email' || cf.type === 'url'
                                ? cf.type
                                : 'text'
                            }
                            required={cf.required}
                            value={String(customAnswers[cf.key] ?? '')}
                            onChange={(e) =>
                              setCustomAnswers((prev) => ({ ...prev, [cf.key]: e.target.value }))
                            }
                          />
                        )}
                      </div>
                    ))}

                    {event.is_paid && baseAmount > 0 && (
                      <>
                        <div className="vc-field">
                          <label htmlFor="vc-out-coupon">coupon_code (optional)</label>
                          <div className="vc-reg-coupon-row">
                            <input
                              id="vc-out-coupon"
                              type="text"
                              placeholder="e.g. VISION20"
                              value={couponInput}
                              onChange={(e) => {
                                setCouponInput(e.target.value.toUpperCase())
                                if (couponResult) setCouponResult(null)
                              }}
                            />
                            <button
                              type="button"
                              className="vc-btn vc-btn-ghost vc-btn-sm"
                              disabled={couponBusy || !couponInput.trim()}
                              onClick={() => void handleApplyCoupon()}
                            >
                              {couponBusy ? 'Checking...' : 'Apply'}
                            </button>
                          </div>
                          {couponResult && (
                            <div
                              className="vc-manit-hint"
                              style={{
                                color: couponResult.valid ? 'var(--vc-accent)' : '#ff6b6b',
                              }}
                            >
                              {couponResult.message}
                            </div>
                          )}
                        </div>

                        <div className="vc-reg-upi-box">
                          <div style={{ display: 'grid', gap: 6 }}>
                            <div className="vc-manit-hint">
                              {isTeamMode ? `TEAM OF ${teamSize} PAYABLE` : 'AMOUNT PAYABLE'}
                            </div>
                            <div
                              style={{
                                fontFamily: 'var(--vc-font-display)',
                                fontSize: '1.6rem',
                                fontWeight: 700,
                                color: 'var(--vc-accent)',
                              }}
                            >
                              ₹{payableAmount}
                              {couponResult?.valid && couponResult.discount_amount_inr > 0 && (
                                <span
                                  style={{
                                    marginLeft: 10,
                                    fontSize: '0.88rem',
                                    color: 'var(--vc-muted)',
                                    textDecoration: 'line-through',
                                  }}
                                >
                                  ₹{baseAmount}
                                </span>
                              )}
                            </div>
                            {requiresScreenshot && event.upi_id && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <span className="vc-manit-hint">
                                  UPI ID: <code>{event.upi_id}</code>
                                </span>
                                <button
                                  type="button"
                                  className="vc-btn vc-btn-ghost vc-btn-sm"
                                  onClick={() => void copyUpi()}
                                >
                                  {copiedUpi ? 'Copied ✓' : 'Copy UPI'}
                                </button>
                              </div>
                            )}
                          </div>
                          {requiresScreenshot && event.upi_qr_url && (
                            <img
                              className="vc-reg-upi-qr"
                              src={eventsApiUrl(event.upi_qr_url)}
                              alt="UPI QR code"
                            />
                          )}
                        </div>

                        {requiresScreenshot && (
                          <div className="vc-field">
                            <label htmlFor="vc-out-ss">
                              payment_screenshot (PNG/JPG/WEBP ≤ 5 MB) <b>*</b>
                            </label>
                            <input
                              id="vc-out-ss"
                              className="vc-reg-file-input"
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              required
                              onChange={(e) => setScreenshot(e.target.files?.[0] ?? null)}
                            />
                            {screenshot && (
                              <div className="vc-manit-hint">Selected: {screenshot.name}</div>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    <button type="submit" className="vc-btn vc-btn-primary" disabled={submitting}>
                      {submitting
                        ? 'Submitting Registration...'
                        : requiresScreenshot
                          ? isTeamMode
                            ? `Submit Team Registration (₹${payableAmount}) →`
                            : `Submit Registration (₹${payableAmount}) →`
                          : isTeamMode
                            ? `Confirm Team of ${teamSize} →`
                            : 'Confirm Seat →'}
                    </button>
                  </form>
                </section>

                <div className="vc-manit-footer-note">
                  <Link to={`/events/${event.id}/register`}>← Change registration option</Link>
                  {' · '}
                  <Link to="/login">Already registered? Login →</Link>
                  {' · '}
                  <Link to="/#events">Back to Events</Link>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}
