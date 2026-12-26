import { useEffect, useState } from 'react'

// Plays once per full page load/refresh; stays skipped during in-app navigation (/team <-> /)
let hasPlayedThisPageLoad = false

const BOOT_STEPS = [
  { at: 12, label: 'vision_cse.core loaded' },
  { at: 38, label: 'pcb_bus.sync initialized' },
  { at: 66, label: 'optical.array calibrated' },
  { at: 92, label: 'interface ready — welcome' },
]

/**
 * Clean futuristic loading panel:
 * - Blurs the real website behind the panel while loading 0% -> 100%
 * - Smoothly fades out & unblurs once complete (no shutter/line sweep)
 * - Plays once per full page load and supports click-to-skip
 */
export default function IntroOverlay() {
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return false
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    return !hasPlayedThisPageLoad
  })
  const [leaving, setLeaving] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    if (!visible) return
    document.body.style.overflow = 'hidden'
    document.body.classList.add('vc-intro-active')

    const duration = 2300 // ms to animate 0% -> 100%
    const start = performance.now()
    let rafId = 0
    let fadeTimer = 0

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      // Smooth eased progress curve with slight realistic deceleration near the end
      const eased = 1 - Math.pow(1 - t, 2.3)
      setProgress(Math.round(eased * 100))

      if (t < 1) {
        rafId = window.requestAnimationFrame(step)
      } else {
        hasPlayedThisPageLoad = true
        fadeTimer = window.setTimeout(() => {
          setLeaving(true)
          document.body.classList.remove('vc-intro-active')
          fadeTimer = window.setTimeout(() => {
            setVisible(false)
            document.body.style.overflow = ''
          }, 560)
        }, 260)
      }
    }

    rafId = window.requestAnimationFrame(step)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.clearTimeout(fadeTimer)
      document.body.style.overflow = ''
      document.body.classList.remove('vc-intro-active')
    }
  }, [visible])

  const skip = () => {
    hasPlayedThisPageLoad = true
    setLeaving(true)
    document.body.classList.remove('vc-intro-active')
    window.setTimeout(() => {
      setVisible(false)
      document.body.style.overflow = ''
    }, 320)
  }

  if (!visible) return null

  return (
    <div
      className={`vc-intro ${leaving ? 'is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label={`Loading Vision CSE ${progress}%`}
      onClick={skip}
    >
      <div className="vc-intro-panel">
        <div className="vc-intro-bar">
          <span className="vc-t-dots" aria-hidden="true"><i /><i /><i /></span>
          <span>vision_cse.boot</span>
          <span className="vc-intro-skip">click to skip</span>
        </div>

        <div className="vc-intro-lines">
          {BOOT_STEPS.map((s) => {
            const done = progress >= s.at
            return (
              <span key={s.label} className={done ? 'is-shown' : ''}>
                <b>{done ? '[ OK ]' : '[ .. ]'}</b> {s.label}
              </span>
            )
          })}
        </div>

        <div className="vc-intro-progress-meta">
          <span>initializing VISION</span>
          <strong>{progress}%</strong>
        </div>

        <div className="vc-intro-track">
          <i style={{ transform: `scaleX(${progress / 100})` }} />
        </div>
      </div>
    </div>
  )
}
