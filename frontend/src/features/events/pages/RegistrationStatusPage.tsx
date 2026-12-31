import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PcbBackground from '../../home/components/PcbBackground'
import SiteHeader from '../../home/components/SiteHeader'
import { eventsApiUrl, eventsRequest, eventsUploadForm } from '../lib/eventsApi'
import '../../home/styles/home.css'
import '../styles/manitRegister.css'
import '../styles/userPortal.css'

interface StatusLookup {
  registration_id: string
  registration_code: string
  event_id: string
  event_title: string
  full_name: string
  email: string
  final_amount_inr: number
  status: string
  allow_payment_resubmit: boolean
  latest_payment_status: string | null
  latest_rejection_reason: string
  latest_attempt: number
  upi_id?: string
  upi_qr_url?: string | null
}

function statusPillClass(status: string): string {
  const s = status.toLowerCase()
  if (s === 'confirmed') return 'is-confirmed'
  if (s.includes('reject') || s === 'cancelled') return 'is-rejected'
  return 'is-pending'
}

export default function RegistrationStatusPage() {
  const [searchParams] = useSearchParams()
  const [code, setCode] = useState(searchParams.get('code') ?? '')
  const [email, setEmail] = useState(searchParams.get('email') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<StatusLookup | null>(null)

  const [screenshot, setScreenshot] = useState<File | null>(null)
  const [reuploadBusy, setReuploadBusy] = useState(false)
  const [reuploadMsg, setReuploadMsg] = useState('')
  const [copiedUpi, setCopiedUpi] = useState(false)

  const copyUpi = async () => {
    if (!result?.upi_id) return
    try {
      await navigator.clipboard.writeText(result.upi_id)
      setCopiedUpi(true)
      window.setTimeout(() => setCopiedUpi(false), 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setReuploadMsg('')
    setResult(null)
    setBusy(true)
    try {
      const qs = new URLSearchParams({
        code: code.trim().toUpperCase(),
        email: email.trim().toLowerCase(),
      })
      const data = await eventsRequest<StatusLookup>(
        `/api/v1/public/registrations/status?${qs.toString()}`,
      )
      setResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not find that registration.')
    } finally {
      setBusy(false)
    }
  }

  const handleResubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!result || !screenshot) return
    setError('')
    setReuploadMsg('')
    setReuploadBusy(true)
    try {
      const form = new FormData()
      form.append('code', result.registration_code)
      form.append('email', result.email)
      form.append('screenshot', screenshot)
      const res = await eventsUploadForm<{ message: string; attempt_number: number }>(
        '/api/v1/public/registrations/resubmit',
        form,
      )
      setReuploadMsg(res.message)
      setScreenshot(null)
      setResult((prev) =>
        prev
          ? {
              ...prev,
              status: 'under_review',
              latest_payment_status: 'submitted',
              latest_attempt: res.attempt_number,
            }
          : prev,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload updated payment proof.')
    } finally {
      setReuploadBusy(false)
    }
  }

  return (
    <div className="vc-site vc-reg-shell">
      <div className="vc-reg-pcb-layer" aria-hidden="true">
        <PcbBackground />
      </div>
      <SiteHeader scrolled />

      <main className="vc-subpage-main" style={{ position: 'relative', zIndex: 2 }}>
        <div className="vc-auth-wrap" style={{ width: 'min(100% - 28px, 560px)' }}>
          <div className="vc-card vc-auth-card">
            <div>
              <div className="vc-kicker">registration status</div>
              <h1>Check Status &amp; Re-upload Proof</h1>
              <p className="vc-auth-sub">
                Enter your Registration ID and email address to check approval status or resubmit a
                rejected payment screenshot.
              </p>
            </div>

            {error && (
              <div className="vc-admin-alert is-error" role="alert">
                {error}
              </div>
            )}
            {reuploadMsg && (
              <div className="vc-receipt" role="status">
                <strong>✓ submitted</strong>
                <div>{reuploadMsg}</div>
              </div>
            )}

            <form onSubmit={handleLookup} style={{ display: 'grid', gap: 14 }}>
              <div className="vc-field">
                <label htmlFor="vc-st-code">registration_id <b>*</b></label>
                <input
                  id="vc-st-code"
                  type="text"
                  required
                  placeholder="e.g. VCSE-AB12CD"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="vc-field">
                <label htmlFor="vc-st-email">registered_email <b>*</b></label>
                <input
                  id="vc-st-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <button type="submit" className="vc-btn vc-btn-primary" disabled={busy}>
                {busy ? 'Checking...' : 'Check Status →'}
              </button>
            </form>

            {result && (
              <div
                style={{
                  display: 'grid',
                  gap: 12,
                  paddingTop: 14,
                  borderTop: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <span className="vc-portal-tag">{result.event_title}</span>
                    <div style={{ fontFamily: 'var(--vc-font-mono)', fontSize: 'var(--fs-body)', color: 'var(--vc-text-pure)' }}>
                      {result.registration_code} · ₹{result.final_amount_inr}
                    </div>
                  </div>
                  <span className={`vc-portal-status-pill ${statusPillClass(result.status)}`}>
                    {result.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {result.status === 'confirmed' && (
                  <div className="vc-receipt">
                    Your seat is confirmed!{' '}
                    <Link to="/login" style={{ color: 'var(--vc-accent)', textDecoration: 'underline' }}>
                      Sign in to view your QR pass →
                    </Link>
                  </div>
                )}

                {result.status === 'rejected' && (
                  <div style={{ display: 'grid', gap: 12 }}>
                    <div className="vc-admin-alert is-error">
                      <strong>Payment Rejected:</strong>{' '}
                      {result.latest_rejection_reason || 'Please upload a clearer payment screenshot.'}
                    </div>
                    {result.allow_payment_resubmit ? (
                      <form onSubmit={handleResubmit} style={{ display: 'grid', gap: 12 }}>
                        {result.final_amount_inr > 0 && (result.upi_qr_url || result.upi_id) && (
                          <div className="vc-reg-upi-box">
                            <div style={{ display: 'grid', gap: 4 }}>
                              <span className="vc-manit-hint">PAYABLE AMOUNT</span>
                              <strong style={{ color: 'var(--vc-accent)', fontSize: 'var(--fs-heading)' }}>
                                ₹{result.final_amount_inr}
                              </strong>
                              {result.upi_id && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span className="vc-manit-hint">UPI ID: <code>{result.upi_id}</code></span>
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
                            {result.upi_qr_url && (
                              <img
                                className="vc-reg-upi-qr"
                                src={eventsApiUrl(result.upi_qr_url)}
                                alt={`UPI QR for ₹${result.final_amount_inr}`}
                              />
                            )}
                          </div>
                        )}
                        <div className="vc-field">
                          <label htmlFor="vc-st-file">
                            new_payment_screenshot (PNG/JPG/WEBP ≤ 5 MB) <b>*</b>
                          </label>
                          <input
                            id="vc-st-file"
                            className="vc-reg-file-input"
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            required
                            onChange={(e) => setScreenshot(e.target.files?.[0] ?? null)}
                          />
                        </div>
                        <button type="submit" className="vc-btn vc-btn-primary" disabled={reuploadBusy}>
                          {reuploadBusy ? 'Uploading...' : 'Submit Updated Screenshot →'}
                        </button>
                      </form>
                    ) : (
                      <p className="vc-auth-sub">
                        Resubmission is disabled for this event. Please contact the Vision CSE organizers.
                      </p>
                    )}
                  </div>
                )}

                {result.status === 'under_review' && (
                  <p className="vc-auth-sub">
                    Attempt #{result.latest_attempt || 1} is currently under review by our organizers. You will receive an email once verified.
                  </p>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 'var(--fs-small)', color: 'var(--vc-muted)' }}>
              <Link to="/login" style={{ color: 'var(--vc-accent)' }}>Already confirmed? Login →</Link>
              <Link to="/">← Back to Home</Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
