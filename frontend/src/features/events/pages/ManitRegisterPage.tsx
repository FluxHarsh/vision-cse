
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import { isDuplicateBuiltInField } from '../lib/customFields'
import type {
  EventRecord,
  ManitRegisterResponse,
  ManitVerificationConfirmedResponse,
  ManitVerificationRequestResponse,
} from '../lib/eventsTypes'

const MANIT_DOMAIN = 'stu.manit.ac.in'
const SCHOLAR_RE = /^[0-9]{7,12}$/

type Step = 'email' | 'otp' | 'form' | 'done'

function extractScholarInput(raw: string): string {
  const cleaned = raw.trim().toLowerCase()
  if (cleaned.endsWith(`@${MANIT_DOMAIN}`)) {
    return cleaned.slice(0, -(MANIT_DOMAIN.length + 1))
  }
  return cleaned
}

export default function ManitRegisterPage() {
  const { eventId } = useParams<{ eventId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const [event, setEvent] = useState<EventRecord | null>(null)
  const [loadingEvent, setLoadingEvent] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [step, setStep] = useState<Step>('email')
  const [scholarInput, setScholarInput] = useState('')
  const [verifiedEmail, setVerifiedEmail] = useState('')
  const [verifiedScholar, setVerifiedScholar] = useState('')
  const [verificationToken, setVerificationToken] = useState('')

  const [otp, setOtp] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
  const [busy, setBusy] = useState(false)
  const [verifyingLink, setVerifyingLink] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  // Registration form fields (MANIT is always individual; no team, no coupon)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [customAnswers, setCustomAnswers] = useState<Record<string, string | boolean>>({})
  const [verifiedPricing, setVerifiedPricing] = useState<{
    isPaid: boolean
    feeInr: number
    upiId: string
    qrUrl: string | null
  }>({ isPaid: false, feeInr: 0, upiId: '', qrUrl: null })
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null)
  const [copiedUpi, setCopiedUpi] = useState(false)

  const [receipt, setReceipt] = useState<ManitRegisterResponse | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const handledLinkTokenRef = useRef<string | null>(null)

  // Countdown timer for resend OTP
  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

  // Load event detail (specific eventId or currently active event)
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
      })
      .catch((err) => {
        if (!active) return
        setEvent(null)
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Could not find an active event for MANIT student registration.',
        )
      })
      .finally(() => {
        if (active) setLoadingEvent(false)
      })

    return () => {
      active = false
    }
  }, [eventId])

  // Auto-verify direct link token (?token=...) if present once event is loaded
  const verifyDirectToken = useCallback(
    async (evId: string, rawToken: string) => {
      setVerifyingLink(true)
      setError('')
      setInfo('Verifying your MANIT student link...')
      try {
        const res = await eventsRequest<ManitVerificationConfirmedResponse>(
          `/api/v1/public/events/${encodeURIComponent(evId)}/manit/verify-link`,
          {
            method: 'POST',
            body: JSON.stringify({ token: rawToken }),
          },
        )
        setVerificationToken(res.verification_token)
        setVerifiedEmail(res.email)
        setVerifiedScholar(res.scholar_number)
        setScholarInput(res.scholar_number)
        setVerifiedPricing({
          isPaid: Boolean(res.manit_is_paid && (res.manit_fee_inr ?? 0) > 0),
          feeInr: Number(res.manit_fee_inr ?? 0),
          upiId: res.manit_upi_id ?? '',
          qrUrl: res.manit_upi_qr_url ?? null,
        })
        setInfo(res.message)
        setStep('form')
      } catch (err) {
        setInfo('')
        setError(err instanceof Error ? err.message : 'Verification link is invalid or expired.')
        setStep('email')
      } finally {
        setVerifyingLink(false)
        // Strip raw token from URL bar immediately for security
        const next = new URLSearchParams(searchParams)
        next.delete('token')
        setSearchParams(next, { replace: true })
      }
    },
    [searchParams, setSearchParams],
  )

  useEffect(() => {
    const token = searchParams.get('token')
    if (
      event &&
      token &&
      handledLinkTokenRef.current !== token &&
      !verificationToken &&
      !verifyingLink &&
      step !== 'done'
    ) {
      handledLinkTokenRef.current = token
      void verifyDirectToken(event.id, token)
    }
  }, [event, searchParams, verificationToken, verifyingLink, step, verifyDirectToken])

  const normalizedScholar = extractScholarInput(scholarInput)
  const previewEmail = normalizedScholar ? `${normalizedScholar}@${MANIT_DOMAIN}` : ''
  const isClosed =
    !event ||
    !event.registrations_enabled ||
    event.is_archived ||
    event.is_completed === true ||
    event.is_reg_open === false ||
    event.status === 'closed'
  const manitFreeDisabled = Boolean(event && !event.free_for_manit)

  const handleRequestVerification = async (e?: FormEvent) => {
    if (e) e.preventDefault()
    if (!event) return
    setError('')
    setInfo('')

    if (!SCHOLAR_RE.test(normalizedScholar)) {
      setError(`Enter a valid numeric MANIT scholar number (7–12 digits, e.g. 231112001).`)
      return
    }

    setBusy(true)
    try {
      const res = await eventsRequest<ManitVerificationRequestResponse>(
        `/api/v1/public/events/${encodeURIComponent(event.id)}/manit/request-verification`,
        {
          method: 'POST',
          body: JSON.stringify({
            scholar_number: normalizedScholar,
            email: `${normalizedScholar}@${MANIT_DOMAIN}`,
          }),
        },
      )
      setVerifiedEmail(res.email)
      setVerifiedScholar(res.scholar_number)
      setResendCooldown(res.resend_after_seconds)
      setOtp('')
      setInfo(res.message)
      setStep('otp')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email.')
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault()
    if (!event) return
    setError('')
    setInfo('')

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6)
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit verification code sent to your @stu.manit.ac.in inbox.')
      return
    }

    setBusy(true)
    try {
      const res = await eventsRequest<ManitVerificationConfirmedResponse>(
        `/api/v1/public/events/${encodeURIComponent(event.id)}/manit/verify-otp`,
        {
          method: 'POST',
          body: JSON.stringify({
            scholar_number: verifiedScholar || normalizedScholar,
            email: verifiedEmail || `${normalizedScholar}@${MANIT_DOMAIN}`,
            otp: cleanOtp,
          }),
        },
      )
      setVerificationToken(res.verification_token)
      setVerifiedEmail(res.email)
      setVerifiedScholar(res.scholar_number)
      setVerifiedPricing({
        isPaid: Boolean(res.manit_is_paid && (res.manit_fee_inr ?? 0) > 0),
        feeInr: Number(res.manit_fee_inr ?? 0),
        upiId: res.manit_upi_id ?? '',
        qrUrl: res.manit_upi_qr_url ?? null,
      })
      setInfo(res.message)
      setStep('form')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.')
    } finally {
      setBusy(false)
    }
  }

  const handleCompleteRegistration = async (e: FormEvent) => {
    e.preventDefault()
    if (!event) return
    setError('')
    setInfo('')

    setBusy(true)
    try {
      let res: ManitRegisterResponse
      if (verifiedPricing.isPaid && verifiedPricing.feeInr > 0) {
        if (!screenshotFile) {
          setError('Please upload your payment screenshot to submit your registration.')
          setBusy(false)
          return
        }
        const form = new FormData()
        form.append('verification_token', verificationToken)
        form.append('full_name', fullName.trim())
        form.append('phone', phone.trim())
        form.append('custom_answers_json', JSON.stringify(customAnswers))
        form.append('screenshot', screenshotFile)
        res = await eventsUploadForm<ManitRegisterResponse>(
          `/api/v1/public/events/${encodeURIComponent(event.id)}/manit/register-paid`,
          form,
        )
      } else {
        res = await eventsRequest<ManitRegisterResponse>(
          `/api/v1/public/events/${encodeURIComponent(event.id)}/manit/register`,
          {
            method: 'POST',
            body: JSON.stringify({
              verification_token: verificationToken,
              full_name: fullName.trim(),
              phone: phone.trim(),
              team_name: '',
              team_members: [],
              custom_answers: customAnswers,
            }),
          },
        )
      }
      setReceipt(res)
      setStep('done')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete registration.')
    } finally {
      setBusy(false)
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

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-manit-wrap">
        {loadingEvent ? (
          <div className="vc-card vc-manit-card">
            <div className="vc-manit-hint">Loading MANIT student registration portal...</div>
          </div>
        ) : loadError || !event ? (
          <div className="vc-card vc-manit-card">
            <h2>Event Unavailable</h2>
            <div className="vc-admin-alert is-error" role="alert">
              {loadError || 'No event found for this registration link.'}
            </div>
            <div>
              <Link to="/#events" className="vc-btn vc-btn-ghost vc-btn-sm">
                ← Browse Events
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
                  <span className="vc-manit-badge is-free">FOR MANIT STUDENTS</span>
                  <span className="vc-manit-badge">Individual</span>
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
                    <small>Participation</small>
                    <strong>Individual (MANIT Student)</strong>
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

            {manitFreeDisabled ? (
              <div className="vc-card vc-manit-card">
                <h2>MANIT Portal Unavailable</h2>
                <div className="vc-admin-alert is-info">
                  MANIT student registration is not enabled for this event. Please register
                  through the standard events portal.
                </div>
                <div>
                  <Link to="/#events" className="vc-btn vc-btn-primary vc-btn-sm">
                    Go to Standard Registration →
                  </Link>
                </div>
              </div>
            ) : isClosed ? (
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
            ) : (
              <>
                {step === 'form' && (
                  <div className="vc-manit-steps" aria-label="Registration steps">
                    <div className="vc-manit-step is-done">
                      <small>STEP 01</small>
                      <strong>Student Email</strong>
                    </div>
                    <div className="vc-manit-step is-done">
                      <small>STEP 02</small>
                      <strong>OTP / Email Link</strong>
                    </div>
                    <div className="vc-manit-step is-active">
                      <small>STEP 03</small>
                      <strong>{verifiedPricing.isPaid ? `Payment (₹${verifiedPricing.feeInr})` : 'Free Seat (₹0)'}</strong>
                    </div>
                  </div>
                )}

                <section className="vc-card vc-manit-card">
                  {verifyingLink && (
                    <div className="vc-admin-alert is-info">
                      Checking your direct verification link...
                    </div>
                  )}

                  {error && (
                    <div className="vc-admin-alert is-error" role="alert">
                      {error}
                    </div>
                  )}

                  {info && step !== 'done' && (
                    <div className="vc-receipt" role="status">
                      <strong>✓ {info}</strong>
                    </div>
                  )}

                  {step === 'email' && (
                    <form onSubmit={handleRequestVerification} style={{ display: 'grid', gap: 16 }}>
                      <div>
                        <h2>Verify Your MANIT Student ID</h2>
                        <p className="vc-manit-hint" style={{ marginTop: 6 }}>
                          Enter your scholar number to receive a <strong>6-digit OTP</strong> and a{' '}
                          <strong>direct verification link</strong> on your official{' '}
                          <code>@{MANIT_DOMAIN}</code> email to continue your registration.
                        </p>
                      </div>

                      <div className="vc-field">
                        <label htmlFor="vc-scholar-id">
                          scholar_number / manit_email <b>*</b>
                        </label>
                        <div className="vc-manit-email-group">
                          <input
                            id="vc-scholar-id"
                            type="text"
                            autoComplete="username"
                            placeholder="e.g. 231112001"
                            value={scholarInput}
                            onChange={(e) => setScholarInput(extractScholarInput(e.target.value))}
                            required
                          />
                          <span className="vc-manit-domain-suffix">@{MANIT_DOMAIN}</span>
                        </div>
                        {previewEmail && (
                          <div className="vc-manit-hint">
                            Verification email will be sent to: <code>{previewEmail}</code>
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        className="vc-btn vc-btn-primary"
                        disabled={busy || verifyingLink}
                      >
                        {busy ? 'Sending Verification Email...' : 'Send OTP & Verification Link →'}
                      </button>
                    </form>
                  )}

                  {step === 'otp' && (
                    <form onSubmit={handleVerifyOtp} style={{ display: 'grid', gap: 16 }}>
                      <div>
                        <h2>Check Your MANIT Inbox</h2>
                        <p className="vc-manit-hint" style={{ marginTop: 6 }}>
                          We sent a 6-digit code and a one-click link to{' '}
                          <code>{verifiedEmail || previewEmail}</code>. You can either enter the
                          OTP below <strong>or</strong> click the direct link in that email.
                        </p>
                      </div>

                      <div className="vc-field">
                        <label htmlFor="vc-manit-otp">
                          6_digit_otp <b>*</b>
                        </label>
                        <input
                          id="vc-manit-otp"
                          className="vc-manit-otp-input"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          placeholder="000000"
                          value={otp}
                          onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          required
                        />
                      </div>

                      <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                        {busy ? 'Verifying Code...' : 'Verify OTP & Continue →'}
                      </button>

                      <div className="vc-manit-actions">
                        <button
                          type="button"
                          className="vc-btn vc-btn-ghost vc-btn-sm"
                          onClick={() => {
                            setStep('email')
                            setError('')
                            setInfo('')
                          }}
                        >
                          ← Change Scholar Number
                        </button>
                        <button
                          type="button"
                          className="vc-btn vc-btn-ghost vc-btn-sm"
                          disabled={busy || resendCooldown > 0}
                          onClick={() => void handleRequestVerification()}
                        >
                          {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Email'}
                        </button>
                      </div>
                    </form>
                  )}

                  {step === 'form' && (
                    <form onSubmit={handleCompleteRegistration} style={{ display: 'grid', gap: 16 }}>
                      <div className="vc-receipt" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                        <span>
                          <strong>✓ VERIFIED:</strong> {verifiedEmail} · Scholar number: {verifiedScholar}
                        </span>
                        <strong>
                          {verifiedPricing.isPaid ? `FEE: ₹${verifiedPricing.feeInr} (INDIVIDUAL)` : 'FEE: ₹0 (FREE)'}
                        </strong>
                      </div>

                      <h2>{verifiedPricing.isPaid ? 'Complete Your Registration & Payment' : 'Complete Your Free Registration'}</h2>

                      <div className="vc-form-row-2">
                        <div className="vc-field">
                          <label htmlFor="vc-m-name">
                            full_name <b>*</b>
                          </label>
                          <input
                            id="vc-m-name"
                            type="text"
                            required
                            minLength={2}
                            placeholder="Your full name"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                          />
                        </div>
                        <div className="vc-field">
                          <label htmlFor="vc-m-phone">Mobile number <b>*</b></label>
                          <input id="vc-m-phone" type="tel" required placeholder="+91 9876543210" value={phone} onChange={(e) => setPhone(e.target.value)} />
                        </div>
                      </div>

                      {event.custom_fields
                        .filter(
                          (cf) =>
                            (!cf.audience ||
                              cf.audience === 'all' ||
                              cf.audience === 'manit') &&
                            !isDuplicateBuiltInField(cf, { isManit: true }),
                        )
                        .map((cf) => (
                          <div className="vc-field" key={cf.key}>
                            <label htmlFor={`vc-m-cf-${cf.key}`}>
                              {cf.label.toLowerCase()} {cf.required && <b>*</b>}
                            </label>
                            {cf.type === 'select' ? (
                              <select
                                id={`vc-m-cf-${cf.key}`}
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
                                id={`vc-m-cf-${cf.key}`}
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
                                id={`vc-m-cf-${cf.key}`}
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

                      {verifiedPricing.isPaid && (
                        <div className="vc-receipt" style={{ display: 'grid', gap: 12 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <strong>MANIT Student Fee: ₹{verifiedPricing.feeInr}</strong>
                            <span className="vc-manit-hint">Individual only · No teams · No coupons</span>
                          </div>
                          {verifiedPricing.qrUrl && (
                            <div style={{ display: 'grid', justifyItems: 'start', gap: 6 }}>
                              <img
                                src={eventsApiUrl(verifiedPricing.qrUrl)}
                                alt={`UPI QR for ₹${verifiedPricing.feeInr}`}
                                style={{ width: 220, maxWidth: '100%', borderRadius: 10, border: '1px solid var(--vc-border)', background: '#fff', padding: 6 }}
                              />
                            </div>
                          )}
                          {verifiedPricing.upiId && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                              <span>UPI ID: <code>{verifiedPricing.upiId}</code></span>
                              <button
                                type="button"
                                className="vc-btn vc-btn-ghost vc-btn-sm"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(verifiedPricing.upiId)
                                    setCopiedUpi(true)
                                    window.setTimeout(() => setCopiedUpi(false), 1800)
                                  } catch {
                                    // ignore clipboard errors
                                  }
                                }}
                              >
                                {copiedUpi ? 'Copied UPI ✓' : 'Copy UPI ID'}
                              </button>
                            </div>
                          )}
                          <div className="vc-field">
                            <label htmlFor="vc-m-screenshot">
                              payment_screenshot (PNG / JPG / WEBP) <b>*</b>
                            </label>
                            <input
                              id="vc-m-screenshot"
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              required
                              onChange={(e) => setScreenshotFile(e.target.files?.[0] ?? null)}
                            />
                          </div>
                        </div>
                      )}

                      <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                        {busy
                          ? (verifiedPricing.isPaid ? 'Submitting Payment...' : 'Confirming Seat...')
                          : (verifiedPricing.isPaid ? `Submit Registration & Payment (₹${verifiedPricing.feeInr}) →` : 'Confirm FREE MANIT Seat →')}
                      </button>
                    </form>
                  )}

                  {step === 'done' && receipt && (
                    <div style={{ display: 'grid', gap: 16 }}>
                      <div className="vc-receipt" style={{ display: 'grid', gap: 8 }}>
                        <strong style={{ fontSize: 'var(--fs-body)' }}>
                          {receipt.status === 'confirmed'
                            ? '✓ MANIT FREE REGISTRATION CONFIRMED'
                            : '⏳ REGISTRATION SUBMITTED — UNDER REVIEW'}
                        </strong>
                        <div style={{ whiteSpace: 'pre-line', lineHeight: 1.7, overflowX: 'auto', overflowWrap: 'anywhere' }}>
                          {receipt.status === 'confirmed'
                            ? `registration_id: ${receipt.registration_code}\nscholar_number:  ${receipt.scholar_number}\nverified_email:  ${receipt.email}\namount_paid:     ₹0 (MANIT Bhopal Student Waiver)\nstatus:          CONFIRMED\nqr_pass_token:   ${receipt.qr_token}`
                            : `registration_id: ${receipt.registration_code}\nscholar_number:  ${receipt.scholar_number}\nverified_email:  ${receipt.email}\namount_paid:     ₹${receipt.final_amount_inr} (MANIT Student Fee)\nstatus:          UNDER REVIEW`}
                        </div>
                      </div>
                      <p className="vc-manit-hint">
                        {receipt.status === 'confirmed' ? (
                          <>A confirmation email with your registration details and portal login has been sent to <code>{receipt.email}</code>. Please bring your MANIT student ID card at the venue check-in desk.</>
                        ) : (
                          <>We received your payment screenshot for <code>{receipt.registration_code}</code>. Once our team verifies your payment, we will email your login password and QR pass to <code>{receipt.email}</code>. You can track status anytime on the Status page.</>
                        )}
                      </p>
                      <div className="vc-manit-actions">
                        <button
                          type="button"
                          className="vc-btn vc-btn-primary vc-btn-sm"
                          onClick={copyRegCode}
                        >
                          {copiedCode ? 'Copied Registration ID ✓' : 'Copy Registration ID'}
                        </button>
                        <Link to="/login" className="vc-btn vc-btn-ghost vc-btn-sm">
                          Open Participant Portal →
                        </Link>
                        <Link to="/#events" className="vc-btn vc-btn-ghost vc-btn-sm">
                          ← Back to Events
                        </Link>
                      </div>
                    </div>
                  )}
                </section>

                <div className="vc-manit-footer-note">
                  From outside MANIT Bhopal?{' '}
                  <Link to={`/events/${event.id}/register/outside`}>
                    Go to outside college registration →
                  </Link>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}
