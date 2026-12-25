import { useEffect, useRef } from 'react'

type EyeDef = {
  x: number
  y: number
  top: number[][]
  bot: number[][]
  bg?: HTMLCanvasElement
}

/**
 * Ported 1:1 from the user's custom blinking + gaze-tracking cybernetic eyes animation.
 * Keeps every timing, ring radius, eyelid stretch, and servo snap identical.
 */
export default function HeroEyes() {
  const boxRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const box = boxRef.current
    const img = imgRef.current
    const cv = canvasRef.current
    if (!box || !img || !cv) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const onParallax = (e: PointerEvent) => {
      if (reduceMotion || e.pointerType !== 'mouse' || window.scrollY > window.innerHeight) return
      const dx = (e.clientX / window.innerWidth - 0.5) * -14
      const dy = (e.clientY / window.innerHeight - 0.5) * -9
      box.style.setProperty('--eye-tx', `${dx.toFixed(1)}px`)
      box.style.setProperty('--eye-ty', `${dy.toFixed(1)}px`)
    }
    window.addEventListener('pointermove', onParallax, { passive: true })

    if (reduceMotion) {
      return () => window.removeEventListener('pointermove', onParallax)
    }

    const g = cv.getContext('2d')
    if (!g) return () => window.removeEventListener('pointermove', onParallax)

    cv.width = 1344
    cv.height = 756
    const P = (s: string) => s.split(' ').map((p) => p.split(',').map(Number))

    const eyes: EyeDef[] = [
      {
        x: 445.6,
        y: 378,
        top: P('343,389 358,368 383,348 410,340 446,337 478,344 505,362 530,385 559,414'),
        bot: P('343,389 361,408 386,421 413,428 444,430 472,428 499,422 536,418 559,414'),
      },
      {
        x: 898,
        y: 378,
        top: P('800,414 816,388 841,362 868,344 898,337 933,340 966,350 991,367 1009,382'),
        bot: P('800,414 813,419 841,422 868,428 898,430 930,428 957,422 985,408 1009,382'),
      },
    ]

    const at = (pts: number[][], x: number) => {
      let i = 1
      while (i < pts.length - 1 && pts[i][0] < x) i++
      const [a, b] = [pts[i - 1], pts[i]]
      return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])
    }
    const TAU = Math.PI * 2

    function ring(e: EyeDef, ox: number, oy: number, r0: number, r1: number, angle: number, wedges: number[][]) {
      if (!g || !img) return
      g.save()
      g.beginPath()
      g.arc(e.x + ox, e.y + oy, r1, 0, TAU)
      g.arc(e.x + ox, e.y + oy, r0, 0, TAU, true)
      g.clip()
      g.fillStyle = '#0d4a3a'
      g.fill('evenodd')
      g.translate(e.x + ox, e.y + oy)
      g.rotate(angle)
      for (const [from, to, turn] of wedges) {
        g.save()
        g.rotate(turn || 0)
        g.beginPath()
        g.moveTo(0, 0)
        g.arc(0, 0, r1 + 1, from, to)
        g.clip()
        g.drawImage(img, e.x - 62, e.y - 62, 124, 124, -62, -62, 124, 124)
        g.restore()
      }
      g.restore()
    }

    function sclera(e: EyeDef) {
      const c = document.createElement('canvas')
      const q = c.getContext('2d')!
      c.width = c.height = 144
      q.translate(72, 72)
      const base = q.createRadialGradient(0, 8, 8, 0, 0, 72)
      base.addColorStop(0, '#3f9a7c')
      base.addColorStop(0.7, '#55a98e')
      base.addColorStop(1, '#4d8f7b')
      q.fillStyle = base
      q.fillRect(-72, -72, 144, 144)
      let n = e.x | 0
      const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647
      q.lineCap = 'butt'
      for (let i = 0; i < 46; i++) {
        const r = 24 + rnd() * 46
        const from = rnd() * TAU
        q.strokeStyle = `rgba(190,255,230,${0.18 + rnd() * 0.35})`
        q.lineWidth = 0.7 + rnd() * 0.7
        q.beginPath()
        q.arc(0, 0, r, from, from + 0.15 + rnd() * 0.6)
        q.stroke()
      }
      for (let i = 0; i < 70; i++) {
        const r = 30 + rnd() * 40
        const t = rnd() * TAU
        const l = 2 + rnd() * 6
        q.strokeStyle = `rgba(200,255,235,${0.15 + rnd() * 0.4})`
        q.lineWidth = 0.8
        q.beginPath()
        q.moveTo(r * Math.cos(t), r * Math.sin(t))
        q.lineTo((r + l) * Math.cos(t), (r + l) * Math.sin(t))
        q.stroke()
      }
      const fade = q.createRadialGradient(0, 0, 59, 0, 0, 72)
      fade.addColorStop(0, '#000')
      fade.addColorStop(1, 'rgba(0,0,0,0)')
      q.globalCompositeOperation = 'destination-in'
      q.fillStyle = fade
      q.fillRect(-72, -72, 144, 144)
      return c
    }

    function drawEye(e: EyeDef, ox: number, oy: number, a: { outer: number; mid: number; inner: number }, lid: number) {
      if (!g || !img) return
      const x0 = e.top[0][0]
      const x1 = e.top[e.top.length - 1][0]
      g.save()
      g.beginPath()
      e.top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
      ;[...e.bot].reverse().forEach(([x, y]) => g.lineTo(x, y))
      g.clip()
      g.drawImage(img, x0, 320, x1 - x0, 125, x0, 320, x1 - x0, 125)
      g.drawImage(e.bg || (e.bg = sclera(e)), e.x - 72, e.y - 72)
      g.save()
      g.translate(e.x + ox, e.y + oy)
      g.scale(0.92, 0.92)
      g.translate(-e.x - ox, -e.y - oy)
      g.save()
      g.beginPath()
      g.arc(e.x + ox, e.y + oy, 49, 0, TAU)
      g.clip()
      g.drawImage(img, e.x - 62, e.y - 62, 124, 124, e.x - 62 + ox, e.y - 62 + oy, 124, 124)
      g.restore()
      const H = Math.PI
      g.save()
      g.translate(e.x + ox, e.y + oy)
      g.rotate(a.outer)
      g.lineCap = 'round'
      g.shadowColor = '#18f276'
      g.shadowBlur = 7
      for (const [r, w, c, from, len] of [
        [56, 2.6, '#8dffd0', -0.8, 1.6],
        [56, 2.6, '#8dffd0', 2.34, 1.6],
        [52, 1, 'rgba(140,255,205,.6)', 0.9, 1.2],
        [52, 1, 'rgba(140,255,205,.6)', 4, 1.2],
      ] as [number, number, string, number, number][]) {
        g.strokeStyle = c
        g.lineWidth = w
        g.beginPath()
        g.arc(0, 0, r, from, from + len)
        g.stroke()
      }
      g.restore()
      ring(e, ox, oy, 39, 49, a.mid, [
        [0, H],
        [0, H, H],
      ])
      ring(e, ox, oy, 23, 39, a.inner, [[0, TAU]])
      g.restore()
      const sh = g.createLinearGradient(0, 336, 0, 362)
      sh.addColorStop(0, 'rgba(0,8,6,.75)')
      sh.addColorStop(1, 'rgba(0,8,6,0)')
      g.fillStyle = sh
      g.fillRect(x0, 330, x1 - x0, 34)
      g.globalCompositeOperation = 'lighter'
      const k = 0.16 + 0.05 * Math.sin(performance.now() / 700)
      const gl = g.createRadialGradient(e.x + ox, e.y + oy, 18, e.x + ox, e.y + oy, 75)
      gl.addColorStop(0, 'rgba(24,242,118,0)')
      gl.addColorStop(0.45, `rgba(24,242,118,${k})`)
      gl.addColorStop(1, 'rgba(24,242,118,0)')
      g.fillStyle = gl
      g.fillRect(x0, 320, x1 - x0, 125)
      g.globalCompositeOperation = 'source-over'
      g.restore()
      if (lid <= 0) return
      for (let x = x0; x < x1; x += 2) {
        const t = at(e.top, x + 1)
        const drop = (at(e.bot, x + 1) - t) * lid
        g.drawImage(img, x, t - 24, 2, 29, x, t - 24, 2, 29 + drop)
      }
      g.strokeStyle = `rgba(2,8,7,${Math.min(1, lid * 1.5)})`
      g.lineWidth = 1.6
      g.lineCap = 'round'
      for (let x = x0 + 14; x < x1 - 12; x += 7) {
        const t = at(e.top, x)
        const y = t + (at(e.bot, x) - t) * lid + 3
        const s = (x - e.x) / 110
        g.beginPath()
        g.moveTo(x, y)
        g.quadraticCurveTo(x + s * 7, y + 8, x + s * 16, y + 7 + 6 * lid)
        g.stroke()
      }
    }

    const gaze = { x: 0, y: 0 }
    const target = { x: 0, y: 0 }
    const a = { outer: 0, mid: 0, inner: 0 }
    let lastMove = -1e4
    let nextScan = 0
    let nextBlink = performance.now() + 2000
    let blinkAt = -1e4
    let tick = 0
    let last = 0
    let rafId = 0

    const snap = (v: number, max: number) => Math.round(Math.max(-max, Math.min(max, v)) / 2.5) * 2.5
    const onPointer = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect()
      target.x = snap(((e.clientX - r.left - r.width / 2) / (window.innerWidth / 2)) * 20, 17)
      target.y = snap(((e.clientY - r.top - r.height / 2) / (window.innerHeight / 2)) * 11, 9)
      lastMove = performance.now()
    }
    window.addEventListener('pointermove', onPointer, { passive: true })

    const frame = (now: number) => {
      rafId = window.requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      last = now
      if (window.scrollY > window.innerHeight) return
      if (now - lastMove > 4000 && now > nextScan) {
        target.x = [-15, -7.5, 0, 7.5, 15][(Math.random() * 5) | 0]
        target.y = 0
        nextScan = now + 1400
      }
      const step = 90 * dt
      const axis: 'x' | 'y' = Math.abs(target.x - gaze.x) > 0.01 ? 'x' : 'y'
      const d = target[axis] - gaze[axis]
      const moving = Math.abs(d) > 0.01
      gaze[axis] += Math.sign(d) * Math.min(step, Math.abs(d))
      const boost = moving ? 4 : 1
      a.outer += dt * 0.55 * boost
      a.inner -= dt * 0.9 * boost
      tick += dt * boost
      if (tick > 0.22) {
        tick = 0
        a.mid += Math.PI / 12
      }
      if (now > nextBlink) {
        blinkAt = now
        nextBlink = now + (Math.random() < 0.2 ? 850 : 3000 + Math.random() * 3000)
      }
      const b = now - blinkAt
      const lid = b < 260 ? b / 260 : b < 380 ? 1 : b < 700 ? 1 - (b - 380) / 320 : 0
      g.clearRect(0, 0, cv.width, cv.height)
      eyes.forEach((e) => drawEye(e, gaze.x, gaze.y, a, lid))
    }

    const start = () => {
      rafId = window.requestAnimationFrame(frame)
    }
    const onLoad = () => start()
    if (img.complete && img.naturalWidth > 0) start()
    else img.addEventListener('load', onLoad)

    return () => {
      window.removeEventListener('pointermove', onParallax)
      window.removeEventListener('pointermove', onPointer)
      img.removeEventListener('load', onLoad)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [])

  return (
    <div className="vc-hero-visual" ref={boxRef} aria-hidden="true">
      <img ref={imgRef} src="/graphics/vision-hero-eyes.jpg" alt="Futuristic glowing emerald cybernetic AI eyes" />
      <canvas ref={canvasRef} />
    </div>
  )
}
