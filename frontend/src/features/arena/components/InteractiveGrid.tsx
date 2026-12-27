import { useEffect, useRef } from 'react'
import { useArenaTheme } from '../context/ArenaThemeContext'

/**
 * Clean minimal dot-grid backdrop with occasional subtle straight orthogonal pulses.
 * Automatically adapts between dark matte and light alabaster themes.
 * Respects prefers-reduced-motion.
 */
export function InteractiveGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { theme } = useArenaTheme()
  const themeRef = useRef(theme)

  useEffect(() => {
    themeRef.current = theme
  }, [theme])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const SPACING = 32
    const CURSOR_RADIUS = 175

    let width = 0
    let height = 0
    let dpr = 1
    let raf = 0
    let mouseX = -9999
    let mouseY = -9999
    let targetX = -9999
    let targetY = -9999

    interface Pulse {
      axis: 'x' | 'y'
      lineIndex: number
      pos: number
      speed: number
      dir: 1 | -1
      length: number
      alpha: number
    }

    const pulses: Pulse[] = []

    const spawnPulse = () => {
      if (pulses.length >= 6 || width === 0 || height === 0) return
      const axis: 'x' | 'y' = Math.random() > 0.5 ? 'x' : 'y'
      const maxLines = axis === 'x' ? Math.floor(height / SPACING) : Math.floor(width / SPACING)
      if (maxLines < 2) return
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1
      const span = axis === 'x' ? width : height
      pulses.push({
        axis,
        lineIndex: Math.floor(Math.random() * maxLines),
        pos: dir === 1 ? -120 : span + 120,
        speed: 1.1 + Math.random() * 1.4,
        dir,
        length: 70 + Math.random() * 90,
        alpha: 0.14 + Math.random() * 0.14,
      })
    }

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const onMove = (e: MouseEvent) => {
      targetX = e.clientX
      targetY = e.clientY
    }

    const onLeave = () => {
      targetX = -9999
      targetY = -9999
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', onMove, { passive: true })
    window.addEventListener('mouseleave', onLeave)

    const draw = () => {
      const isLight = themeRef.current === 'light'
      mouseX += (targetX - mouseX) * 0.14
      mouseY += (targetY - mouseY) * 0.14

      ctx.clearRect(0, 0, width, height)

      const cols = Math.ceil(width / SPACING) + 1
      const rows = Math.ceil(height / SPACING) + 1

      for (let r = 0; r < rows; r++) {
        const y = r * SPACING
        for (let c = 0; c < cols; c++) {
          const x = c * SPACING
          const dist = Math.hypot(x - mouseX, y - mouseY)

          if (dist < CURSOR_RADIUS) {
            const t = 1 - dist / CURSOR_RADIUS
            const eased = t * t
            const radius = 1 + eased * 1.45
            ctx.fillStyle = isLight
              ? `rgba(21, 128, 61, ${0.14 + eased * 0.36})`
              : `rgba(34, 197, 94, ${0.14 + eased * 0.42})`
            ctx.beginPath()
            ctx.arc(x, y, radius, 0, Math.PI * 2)
            ctx.fill()
          } else {
            ctx.fillStyle = isLight ? 'rgba(12, 18, 14, 0.08)' : 'rgba(255, 255, 255, 0.065)'
            ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5)
          }
        }
      }

      if (!reducedMotion) {
        if (Math.random() < 0.028) spawnPulse()

        for (let i = pulses.length - 1; i >= 0; i--) {
          const p = pulses[i]!
          p.pos += p.speed * p.dir
          const span = p.axis === 'x' ? width : height

          if ((p.dir === 1 && p.pos - p.length > span) || (p.dir === -1 && p.pos + p.length < 0)) {
            pulses.splice(i, 1)
            continue
          }

          const lineRgb = isLight ? '21, 128, 61' : '34, 197, 94'
          const headColor = isLight
            ? `rgba(21, 128, 61, ${Math.min(0.65, p.alpha * 2.2)})`
            : `rgba(134, 239, 172, ${Math.min(0.65, p.alpha * 2.2)})`

          if (p.axis === 'x') {
            const y = p.lineIndex * SPACING
            const x1 = p.pos - p.length * p.dir
            const grad = ctx.createLinearGradient(x1, y, p.pos, y)
            grad.addColorStop(0, `rgba(${lineRgb}, 0)`)
            grad.addColorStop(1, `rgba(${lineRgb}, ${p.alpha})`)
            ctx.strokeStyle = grad
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(x1, y)
            ctx.lineTo(p.pos, y)
            ctx.stroke()

            ctx.fillStyle = headColor
            ctx.beginPath()
            ctx.arc(p.pos, y, 1.6, 0, Math.PI * 2)
            ctx.fill()
          } else {
            const x = p.lineIndex * SPACING
            const y1 = p.pos - p.length * p.dir
            const grad = ctx.createLinearGradient(x, y1, x, p.pos)
            grad.addColorStop(0, `rgba(${lineRgb}, 0)`)
            grad.addColorStop(1, `rgba(${lineRgb}, ${p.alpha})`)
            ctx.strokeStyle = grad
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(x, y1)
            ctx.lineTo(x, p.pos)
            ctx.stroke()

            ctx.fillStyle = headColor
            ctx.beginPath()
            ctx.arc(x, p.pos, 1.6, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        raf = window.requestAnimationFrame(draw)
      }
    }

    draw()

    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseleave', onLeave)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
      }}
    />
  )
}
