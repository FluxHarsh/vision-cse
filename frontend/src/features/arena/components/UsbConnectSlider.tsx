import { useRef, useState } from 'react'
import { CheckCircle2, Usb } from 'lucide-react'

interface UsbConnectSliderProps {
  connected: boolean
  onConnect: () => void
}

/**
 * Tactile "Swipe-to-Connect USB" slider for the Arena sign-in page.
 * Drag the USB plug across the track into the port to illuminate the green LED
 * and unlock the Google Sign-In action. (Also supports clicking for accessibility.)
 */
export function UsbConnectSlider({ connected, onConnect }: UsbConnectSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(connected ? 1 : 0) // 0 = left, 1 = plugged in
  const [dragging, setDragging] = useState(false)

  const computeRatio = (clientX: number) => {
    const track = trackRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    const startPad = 14
    const plugWidth = 68
    const portZone = 54
    const usable = Math.max(1, rect.width - startPad - plugWidth - portZone + 14)
    return Math.max(0, Math.min(1, (clientX - rect.left - startPad - plugWidth / 2) / usable))
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (connected) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    setRatio(computeRatio(e.clientX))
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || connected) return
    const next = computeRatio(e.clientX)
    setRatio(next)
    if (next >= 0.88) {
      setDragging(false)
      setRatio(1)
      onConnect()
    }
  }

  const handlePointerUp = () => {
    if (!dragging || connected) return
    setDragging(false)
    if (ratio >= 0.82) {
      setRatio(1)
      onConnect()
    } else {
      setRatio(0)
    }
  }

  const handleClickConnect = () => {
    if (connected) return
    setRatio(1)
    onConnect()
  }

  const displayRatio = connected ? 1 : ratio
  // Pixel positions inside an SVG viewBox (width 360, height 64) for the braided cable
  const plugCenterX = 48 + displayRatio * 222
  const cableSag = 18 * Math.sin(displayRatio * Math.PI * 0.85) + (connected ? 12 : 0)

  return (
    <div className="a-usb-wrap">
      <div
        ref={trackRef}
        className={`a-usb-track ${connected ? 'is-connected' : ''} ${dragging ? 'is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="slider"
        aria-label="Swipe to connect USB to sign in"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(displayRatio * 100)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleClickConnect()
          }
        }}
      >
        {/* Braided SVG cable stretching behind the USB plug */}
        <svg className="a-usb-cable" viewBox="0 0 360 64" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <pattern id="a-braid" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="#181b1d" />
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,255,255,0.12)" strokeWidth="2.4" />
            </pattern>
          </defs>
          <path
            d={`M -4 32 C ${plugCenterX * 0.35} ${32 + cableSag}, ${plugCenterX * 0.72} ${32 + cableSag * 0.6}, ${plugCenterX - 24} 32`}
            fill="none"
            stroke="url(#a-braid)"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d={`M -4 32 C ${plugCenterX * 0.35} ${32 + cableSag}, ${plugCenterX * 0.72} ${32 + cableSag * 0.6}, ${plugCenterX - 24} 32`}
            fill="none"
            stroke="rgba(0,0,0,0.45)"
            strokeWidth="1"
          />
        </svg>

        {/* Center instruction / connected state */}
        <div className="a-usb-label" style={{ opacity: connected ? 1 : Math.max(0.18, 1 - displayRatio * 0.9) }}>
          {connected ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: 'var(--a-green)' }}>
              <CheckCircle2 size={16} strokeWidth={2.2} />
              Connected
            </span>
          ) : (
            <span>Swipe to connect</span>
          )}
        </div>

        {/* Draggable USB Plug */}
        <div
          className="a-usb-plug"
          style={{
            left: `calc(10px + ${displayRatio} * (100% - 122px))`,
            transition: dragging ? 'none' : 'left 320ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div className="a-usb-boot" />
          <div className="a-usb-body">
            <span className="a-usb-ring" />
            <Usb size={16} strokeWidth={2} color="#f5f5f4" />
          </div>
          <div className="a-usb-tip" />
        </div>

        {/* Right Hardware Socket with LED */}
        <div className="a-usb-port">
          <div className="a-usb-slot" />
          <span className={`a-usb-led ${connected ? 'is-on' : ''}`} />
        </div>
      </div>

      {!connected && (
        <button
          type="button"
          onClick={handleClickConnect}
          className="arena-mono"
          style={{
            marginTop: 10,
            background: 'none',
            border: 0,
            color: 'var(--a-dim)',
            fontSize: 11,
            cursor: 'pointer',
            padding: 0,
            textDecoration: 'underline',
            textUnderlineOffset: 3,
          }}
        >
          or click here to connect instantly
        </button>
      )}
    </div>
  )
}
