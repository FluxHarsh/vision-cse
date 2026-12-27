import { useEffect, useState } from 'react'

/**
 * Cinematic full-page racing launch loader (~3.2s) shown on reload / initial entry to /arena.
 * Big "ARENA" wordmark sweeps in from the LEFT -> holds in the CENTER while progress locks -> launches out RIGHT.
 */
export function ArenaLoader() {
  const [progress, setProgress] = useState(0)
  const [exiting, setExiting] = useState(false)
  const [done, setDone] = useState(() => {
    if (typeof window === 'undefined') return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  useEffect(() => {
    if (done) return

    const DURATION_MS = 3000
    const start = performance.now()
    let raf = 0
    let exitTimer = 0

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION_MS)
      // Smooth racing curve
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      setProgress(Math.round(eased * 100))

      if (t < 1) {
        raf = window.requestAnimationFrame(tick)
      } else {
        exitTimer = window.setTimeout(() => {
          setExiting(true)
          window.setTimeout(() => setDone(true), 460)
        }, 120)
      }
    }

    raf = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(exitTimer)
    }
  }, [done])

  if (done) return null

  return (
    <div
      className={`arena-root a-loader ${exiting ? 'is-exiting' : ''}`}
      role="status"
      aria-label="Loading Vision Arena"
    >
      {/* Racing speed streaks */}
      <div className="a-loader-streaks" aria-hidden="true">
        <span style={{ top: '14%', animationDelay: '0ms', width: 220 }} />
        <span style={{ top: '28%', animationDelay: '350ms', width: 140 }} />
        <span style={{ top: '50%', animationDelay: '180ms', width: 320 }} />
        <span style={{ top: '72%', animationDelay: '520ms', width: 180 }} />
        <span style={{ top: '86%', animationDelay: '260ms', width: 260 }} />
      </div>

      {/* Big cinematic left -> hold center -> right wordmark */}
      <div className="a-loader-stage">
        <div className="a-loader-sweep">
          <div
            className="arena-mono"
            style={{
              fontSize: 11.5,
              letterSpacing: '0.28em',
              textTransform: 'uppercase',
              color: 'var(--a-green)',
              marginBottom: 14,
              textAlign: 'center',
            }}
          >
            VISION CSE · MANIT BHOPAL
          </div>
          <div className="a-loader-giant arena-display">
            ARENA<span style={{ color: 'var(--a-green)' }}>.</span>
          </div>
        </div>
      </div>

      {/* Bottom slim telemetry track */}
      <div className="a-loader-bottom">
        <div className="a-loader-track">
          <div className="a-loader-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="a-loader-meta arena-mono">
          <span style={{ color: progress >= 95 ? 'var(--a-green)' : 'var(--a-muted)' }}>
            {progress < 35
              ? 'LAUNCHING ARENA'
              : progress < 75
                ? 'LOCKING ON GRID'
                : progress < 99
                  ? 'SYNCING CLOCK'
                  : 'GO'}
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--a-text)' }}>
            {String(progress).padStart(3, '0')}%
          </span>
        </div>
      </div>
    </div>
  )
}
