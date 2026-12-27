import { useEffect, useRef, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Cpu, ShieldCheck, Timer } from 'lucide-react'
import { UsbConnectSlider } from '../components/UsbConnectSlider'
import { useArenaAuth } from '../context/ArenaAuthContext'
import { ArenaApiError } from '../lib/api'

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (opts: {
            client_id: string
            callback: (res: { credential: string }) => void
          }) => void
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void
        }
      }
    }
  }
}

const SPECS = [
  {
    code: '01',
    icon: Cpu,
    title: 'Isolated Sandbox Judging',
    desc: 'C++, Java, Python, and Node.js evaluated in hardened containers with per-test verdict precision.',
  },
  {
    code: '02',
    icon: Timer,
    title: 'Server-Authoritative Clock',
    desc: 'Registration windows, problem unlocks, and deadlines are strictly governed by UTC server time.',
  },
  {
    code: '03',
    icon: ShieldCheck,
    title: 'Verified Campus Identity',
    desc: 'Restricted to official MANIT Bhopal Google accounts with separate, revocable Arena sessions.',
  },
] as const

export default function ArenaLoginPage() {
  const { user, loginWithGoogle } = useArenaAuth()
  const navigate = useNavigate()
  const btnRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

  useEffect(() => {
    if (user) {
      navigate('/arena', { replace: true })
    }
  }, [user, navigate])

  useEffect(() => {
    if (!connected || !clientId || !btnRef.current) return

    const initGoogle = () => {
      if (!window.google || !btnRef.current) return
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => {
          setError(null)
          setBusy(true)
          loginWithGoogle(response.credential)
            .then(() => navigate('/arena', { replace: true }))
            .catch((err: unknown) => {
              setError(err instanceof ArenaApiError ? err.message : 'Sign-in failed. Please try again.')
            })
            .finally(() => setBusy(false))
        },
      })
      window.google.accounts.id.renderButton(btnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: 316,
      })
    }

    if (window.google) {
      initGoogle()
      return
    }

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = initGoogle
    document.head.appendChild(script)
  }, [connected, clientId, loginWithGoogle, navigate])

  return (
    <div
      className="arena-root a-canvas"
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '32px 24px',
      }}
    >
      <div style={{ width: '100%', maxWidth: 980 }}>
        <Link
          to="/arena"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            color: 'var(--a-muted)',
            marginBottom: 20,
          }}
        >
          <ArrowLeft size={14} strokeWidth={1.7} />
          Back to Arena
        </Link>

        <div
          className="a-hero-frame a-login-split"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.15fr) minmax(340px, 0.85fr)',
          }}
        >
          {/* Left Editorial Column */}
          <div
            className="a-login-left"
            style={{
              padding: '48px 44px',
              borderRight: '1px solid var(--a-border)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 38,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28 }}>
                <img src="/graphics/vision-mark.svg" alt="" width={22} height={22} />
                <span className="arena-display" style={{ fontSize: 14, fontWeight: 700, letterSpacing: '0.06em' }}>
                  VISION <span style={{ color: 'var(--a-dim)', fontWeight: 400 }}>/</span>{' '}
                  <span style={{ color: 'var(--a-green)' }}>ARENA</span>
                </span>
                <span className="a-pill a-pill-zinc" style={{ marginLeft: 'auto', height: 20, fontSize: 10 }}>
                  MANIT BHOPAL
                </span>
              </div>

              <h1
                className="arena-display"
                style={{
                  fontSize: 'clamp(30px, 3.6vw, 42px)',
                  fontWeight: 700,
                  lineHeight: 1.06,
                  margin: '0 0 14px',
                  letterSpacing: '-0.035em',
                }}
              >
                Code under pressure.
                <br />
                <span style={{ color: 'var(--a-muted)' }}>Measured precisely.</span>
              </h1>
              <p style={{ fontSize: 13.5, color: 'var(--a-muted)', lineHeight: 1.6, margin: 0, maxWidth: 420 }}>
                Competitive programming rounds, timed MCQ assessments, and live campus standings — engineered
                by Vision CSE without clutter.
              </p>
            </div>

            <div style={{ display: 'grid', borderTop: '1px solid var(--a-border)' }}>
              {SPECS.map(({ code, icon: Icon, title, desc }) => (
                <div
                  key={code}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '28px 1fr',
                    gap: 14,
                    padding: '15px 0',
                    borderBottom: '1px solid var(--a-border)',
                  }}
                >
                  <span className="arena-mono" style={{ fontSize: 11, color: 'var(--a-green)', paddingTop: 2 }}>
                    {code}
                  </span>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600, color: 'var(--a-text)' }}>
                      <Icon size={13} strokeWidth={1.7} color="var(--a-muted)" />
                      {title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--a-dim)', lineHeight: 1.5, marginTop: 3 }}>
                      {desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Auth Column */}
          <div
            style={{
              padding: '44px 36px',
              background: 'var(--a-bg)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              position: 'relative',
              zIndex: 1,
            }}
          >
            <div className="arena-mono" style={{ fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-green)', marginBottom: 10 }}>
              Authentication
            </div>
            <h2 className="arena-display" style={{ fontSize: 22, fontWeight: 600, margin: '0 0 8px' }}>
              Sign in to compete
            </h2>
            <p style={{ fontSize: 12.5, color: 'var(--a-muted)', lineHeight: 1.6, margin: '0 0 26px' }}>
              Continue with your <span className="arena-mono" style={{ color: 'var(--a-text)' }}>@stu.manit.ac.in</span>{' '}
              Google account. Pre-authorized admin emails are also supported.
            </p>

            {error && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 4,
                  border: '1px solid rgba(239,68,68,0.32)',
                  background: 'var(--a-red-soft)',
                  color: 'var(--a-red)',
                  fontSize: 12,
                  marginBottom: 18,
                  lineHeight: 1.5,
                }}
              >
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            <div style={{ marginBottom: 22 }}>
              <UsbConnectSlider connected={connected} onConnect={() => setConnected(true)} />
            </div>

            {connected && (
              <div className="a-enter">
                {clientId ? (
                  <div
                    style={{
                      minHeight: 46,
                      display: 'flex',
                      justifyContent: 'flex-start',
                      opacity: busy ? 0.6 : 1,
                      pointerEvents: busy ? 'none' : 'auto',
                    }}
                  >
                    <div ref={btnRef} />
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '12px 14px',
                      border: '1px dashed var(--a-border-strong)',
                      borderRadius: 4,
                      fontSize: 12,
                      color: 'var(--a-muted)',
                      lineHeight: 1.6,
                    }}
                  >
                    Set <span className="arena-mono" style={{ color: 'var(--a-text)' }}>VITE_GOOGLE_CLIENT_ID</span> in{' '}
                    <span className="arena-mono">frontend/.env.local</span> to enable Google Sign-In.
                  </div>
                )}
              </div>
            )}

            <div
              style={{
                marginTop: 28,
                paddingTop: 18,
                borderTop: '1px solid var(--a-border)',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                color: 'var(--a-dim)',
              }}
              className="arena-mono"
            >
              <span>COOKIE · HTTPONLY</span>
              <span>SESSION · 7D</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
