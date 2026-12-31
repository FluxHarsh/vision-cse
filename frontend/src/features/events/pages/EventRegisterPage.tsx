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
  RegistrationTier,
} from '../lib/eventsTypes'

function getEventTiers(ev: EventRecord | null): RegistrationTier[] {
  if (!ev) return []
  if (ev.registration_tiers && ev.registration_tiers.length > 0) return ev.registration_tiers
  const tiers: RegistrationTier[] = [
    {
      key: 'size_1',
      label: 'Individual',
      team_size: 1,
      fee_inr: ev.is_paid ? ev.fee_inr : 0,
      qr_url: ev.upi_qr_url,
    },
  ]
  if (ev.team_registration_enabled) {
    const sz = Math.max(2, ev.max_team_size || 3)
    tiers.push({
      key: `size_${sz}`,
      label: `Team of ${sz}`,
      team_size: sz,
      fee_inr: ev.is_paid ? (ev.team_fee_inr > 0 ? ev.team_fee_inr : ev.fee_inr) : 0,
      qr_url: ev.upi_qr_url,
    })
  }
  return tiers
}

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

  // Multi-tier registration selection (Individual, Team of 3, Team of 5, etc.)
  const [selectedTierKey, setSelectedTierKey] = useState<string>('')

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
        const tiers = getEventTiers(ev)
        const initialTier =
          (forceMode === 'team' ? tiers.find((t) => t.team_size >= 2) : tiers.find((t) => t.team_size === 1)) ??
          tiers[0]
        if (initialTier) {
          setSelectedTierKey(initialTier.key)
          const extraCount = Math.max(0, initialTier.team_size - 1)
          setTeamMembers(Array.from({ length: extraCount }, () => ({ name: '', email: '', phone: '' })))
        }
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
  }, [eventId, forceMode])

  const tiers = getEventTiers(event)
  const activeTier = tiers.find((t) => t.key === selectedTierKey) ?? tiers[0] ?? null
  const isClosed =
    !event ||
    !event.registrations_enabled ||
    event.is_archived ||
    event.is_completed === true ||
    event.is_reg_open === false ||
    event.status === 'closed'
  const teamEnabled = tiers.some((t) => t.team_size >= 2)
  const isTeamMode = Boolean(activeTier && activeTier.team_size >= 2)
  const teamUnavailable = Boolean(forceMode === 'team' && event && !teamEnabled)

  // Show MANIT vs Non-MANIT chooser when landing on /events/:id/register or /events/register
  const showChooser = Boolean(
    event && !isClosed && !receipt && !forceMode && event.free_for_manit,
  )

  const selectTier = (tier: RegistrationTier) => {
    if (tier.key === activeTier?.key) return
    setSelectedTierKey(tier.key)
    const extraCount = Math.max(0, tier.team_size - 1)
    setTeamMembers((prev) =>
      Array.from({ length: extraCount }, (_, i) => prev[i] ?? { name: '', email: '', phone: '' }),
    )
    setCouponResult(null)
    setError('')
  }

  const teamSize = Math.max(1, activeTier?.team_size ?? 1)
  const extraMembersNeeded = Math.max(0, teamSize - 1)
  const baseAmount = event?.is_paid ? Math.max(0, activeTier?.fee_inr ?? event.fee_inr) : 0
  const appliedCouponCode = couponResult?.valid && couponResult.code ? couponResult.code : ''
  const payableAmount = couponResult?.valid ? couponResult.final_amount_inr : baseAmount
  const activeQrUrl =
    couponResult?.valid && couponResult.qr_url
      ? couponResult.qr_url
      : activeTier?.qr_url ?? event?.upi_qr_url ?? null
  const activeUpiId =
    (activeTier?.upi_id && activeTier.upi_id.trim()) ||
    event?.upi_id?.trim() ||
    ''
  const usingCouponQr = Boolean(couponResult?.valid && couponResult.qr_url)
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
          tier_key: activeTier?.key ?? null,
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
        qr_url: null,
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
    if (activeTier?.key) form.append('tier_key', activeTier.key)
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
    if (!activeUpiId) return
    try {
      await navigator.clipboard.writeText(activeUpiId)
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

  const participationText =
    tiers.length > 0
      ? tiers.map((t) => t.label).join(' · ')
      : teamEnabled
        ? `Individual or Team of ${Math.max(2, ...tiers.map((t) => t.team_size), event?.max_team_size ?? 2)}`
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
                        ? tiers.length > 0
                          ? tiers.map((t) => `${t.label} ₹${t.fee_inr}`).join(' · ')
                          : `₹${baseAmount}`
                        : 'Free'}
                    </div>
                    <p>
                      {teamEnabled
                        ? 'Students from other colleges — choose your registration tier (Single / Team sizes) inside the form.'
                        : baseAmount > 0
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
                  <strong style={{ fontSize: 'var(--fs-body)' }}>
                    ✓ {receipt.status === 'confirmed' ? 'REGISTRATION CONFIRMED' : 'REGISTRATION SUBMITTED'}
                  </strong>
                  <div style={{ whiteSpace: 'pre-line', lineHeight: 1.7, overflowX: 'auto', overflowWrap: 'anywhere' }}>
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
                  {tiers.length > 1 && (
                    <div
                      role="tablist"
                      aria-label="Registration tier selector"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${Math.min(tiers.length, 4)}, minmax(0, 1fr))`,
                        gap: 8,
                      }}
                    >
                      {tiers.map((t) => {
                        const selected = t.key === activeTier?.key
                        return (
                          <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            className={`vc-btn ${selected ? 'vc-btn-primary' : 'vc-btn-ghost'}`}
                            style={{ width: '100%', padding: '10px 12px', fontSize: 'var(--fs-small)', justifyContent: 'center' }}
                            onClick={() => selectTier(t)}
                          >
                            {t.label}{event.is_paid && t.fee_inr > 0 ? ` · ₹${t.fee_inr}` : ' · Free'}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <div>
                    <h2>
                      {isTeamMode
                        ? `${activeTier?.label || `Team of ${teamSize}`} Registration (All ${teamSize} Members)`
                        : 'Non-MANIT — Single Registration'}
                    </h2>
                    <p className="vc-manit-hint" style={{ marginTop: 6 }}>
                      {isTeamMode
                        ? `Enter your team name and complete details for all ${teamSize} members below.${baseAmount > 0 ? ` Flat tier fee: ₹${baseAmount}.` : ''}`
                        : baseAmount > 0
                          ? `Fill in your details, apply a coupon if you have one, pay ₹${baseAmount} via UPI, and upload the payment screenshot.`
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
                      .filter(
                        (cf) =>
                          (!cf.audience || cf.audience === 'all' || cf.audience === 'outside') &&
                          !isDuplicateBuiltInField(cf),
                      )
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
                              fontSize: 'var(--fs-body)',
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
                            {couponResult?.valid && (
                              <button
                                type="button"
                                className="vc-btn vc-btn-ghost vc-btn-sm"
                                onClick={() => {
                                  setCouponInput('')
                                  setCouponResult(null)
                                }}
                              >
                                Remove
                              </button>
                            )}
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
                                fontSize: 'var(--fs-display)',
                                fontWeight: 700,
                                color: 'var(--vc-accent)',
                              }}
                            >
                              ₹{payableAmount}
                              {couponResult?.valid && couponResult.discount_amount_inr > 0 && (
                                <span
                                  style={{
                                    marginLeft: 10,
                                    fontSize: 'var(--fs-body)',
                                    color: 'var(--vc-muted)',
                                    textDecoration: 'line-through',
                                  }}
                                >
                                  ₹{baseAmount}
                                </span>
                              )}
                            </div>
                            {requiresScreenshot && activeUpiId && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <span className="vc-manit-hint">
                                  UPI ID: <code>{activeUpiId}</code>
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
                          {requiresScreenshot && activeQrUrl && (
                            <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
                              <img
                                key={activeQrUrl}
                                className="vc-reg-upi-qr"
                                src={eventsApiUrl(activeQrUrl)}
                                alt={`UPI QR code for ₹${payableAmount}`}
                              />
                              <span
                                className="vc-manit-hint"
                                style={{
                                  color: usingCouponQr ? 'var(--vc-accent)' : 'var(--vc-muted)',
                                  textAlign: 'center',
                                }}
                              >
                                {usingCouponQr
                                  ? `QR updated for ${appliedCouponCode} (₹${payableAmount})`
                                  : `Scan to pay ₹${payableAmount}`}
                              </span>
                            </div>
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
