import { useEffect, useRef } from 'react'
import { useArenaTheme } from '../context/ArenaThemeContext'

/**
 * Calm static architectural hairline grid for interior Arena pages.
 * The interactive Cubes + SplashCursor effects are mounted exclusively
 * on the signed-out Arena landing page.
 */
export function InteractiveGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { theme } = useArenaTheme()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const CELL = 44

    const draw = () => {
      const isLight = theme === 'light'
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = window.innerWidth
      const height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      ctx.clearRect(0, 0, width, height)

      ctx.strokeStyle = isLight ? 'rgba(12, 18, 14, 0.055)' : 'rgba(255, 255, 255, 0.04)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = 0; x <= width; x += CELL) {
        ctx.moveTo(x + 0.5, 0)
        ctx.lineTo(x + 0.5, height)
      }
      for (let y = 0; y <= height; y += CELL) {
        ctx.moveTo(0, y + 0.5)
        ctx.lineTo(width, y + 0.5)
      }
      ctx.stroke()
    }

    draw()
    window.addEventListener('resize', draw)
    return () => window.removeEventListener('resize', draw)
  }, [theme])

  return (
    <div className="a-bg-stack" aria-hidden="true">
      <div className="a-bg-atmosphere" />
      <canvas ref={canvasRef} className="a-bg-canvas" />
      <div className="a-bg-rails" />
      <div className="a-bg-grain" />
    </div>
  )
}
