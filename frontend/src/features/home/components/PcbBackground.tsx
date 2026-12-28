import { useEffect, useRef } from 'react'

interface Pt { x: number; y: number }
interface Trace { pts: Pt[]; weight: number; alpha: number; bus: number; len: number }
interface Chip { x: number; y: number; cw: number; ch: number }
interface Via { x: number; y: number; r: number; hollow: boolean }
interface Pulse { tIdx: number; pos: number; speed: number; tail: number }

export default function PcbBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const pcbCanvas = canvasRef.current
    const ctx = pcbCanvas?.getContext('2d')
    if (!pcbCanvas || !ctx) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0
    let h = 0
    let rafId = 0
    let lastT = 0
    let seed = 4207
    let traces: Trace[] = []
    let chips: Chip[] = []
    let vias: Via[] = []
    let pulses: Pulse[] = []

    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }

    const buildCircuit = () => {
      const parent = pcbCanvas.parentElement
      if (!parent) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = parent.getBoundingClientRect()
      w = Math.max(320, rect.width)
      h = Math.max(480, rect.height)
      pcbCanvas.width = Math.floor(w * dpr)
      pcbCanvas.height = Math.floor(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      seed = 4207
      traces = []
      chips = []
      vias = []
      pulses = []

      const unit = Math.max(22, Math.min(34, Math.round(w / 46)))
      const snap = (v: number) => Math.round(v / unit) * unit

      const addTrace = (pts: Pt[], weight = 1, alpha = 0.22, bus = 0) => {
        if (pts.length < 2) return
        let len = 0
        for (let i = 1; i < pts.length; i++) {
          len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
        }
        traces.push({ pts, weight, alpha, bus, len })
        vias.push({ x: pts[0].x, y: pts[0].y, r: weight > 1 ? 3.2 : 2.5, hollow: rand() > 0.35 })
        vias.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y, r: weight > 1 ? 3.2 : 2.5, hollow: true })
      }

      const addWingTraces = (side: -1 | 1) => {
        const xEdge = side === -1 ? 0 : w
        const dir = -side
        const rows = Math.floor(h / unit)

        for (let i = 0; i < 16; i++) {
          const r0 = 1 + Math.floor(rand() * Math.max(1, rows - 2))
          let x = xEdge
          let y = snap(r0 * unit)
          const pts: Pt[] = [{ x, y }]

          const seg1 = snap((2 + rand() * 5) * unit)
          x += dir * seg1
          pts.push({ x, y })

          const diag = snap((1 + Math.floor(rand() * 2.4)) * unit)
          const dySign = rand() > 0.5 ? 1 : -1
          x += dir * diag
          y = Math.max(unit, Math.min(h - unit, y + dySign * diag))
          pts.push({ x, y })

          const seg2 = snap((2 + rand() * 4) * unit)
          const limit = side === -1 ? w * 0.38 : w * 0.62
          x = side === -1 ? Math.min(limit, x + seg2) : Math.max(limit, x - seg2)
          pts.push({ x, y })

          if (rand() > 0.45) {
            const vSeg = snap((1 + Math.floor(rand() * 2.5)) * unit) * (rand() > 0.5 ? 1 : -1)
            y = Math.max(unit, Math.min(h - unit, y + vSeg))
            pts.push({ x, y })
          }

          const isBus = i % 4 === 0 ? 1 : 0
          addTrace(pts, isBus ? 1.2 : 0.9, isBus ? 0.24 : 0.16 + rand() * 0.08, isBus)
        }

        for (let j = 0; j < 4; j++) {
          const xBase = side === -1
            ? snap((1.5 + j * 2.5) * unit)
            : snap(w - (1.5 + j * 2.5) * unit)
          const topStart = rand() > 0.4
          const yStart = topStart ? 0 : h
          const vDir = topStart ? 1 : -1
          const l1 = snap((2 + rand() * 5) * unit)
          const d = snap(unit * (rand() > 0.5 ? 1 : 2))
          const pts: Pt[] = [
            { x: xBase, y: yStart },
            { x: xBase, y: yStart + vDir * l1 },
            { x: xBase + dir * d, y: yStart + vDir * (l1 + d) },
            { x: xBase + dir * d, y: yStart + vDir * (l1 + d + snap((1 + rand() * 2.5) * unit)) },
          ]
          addTrace(pts, 0.9, 0.15 + rand() * 0.07, 0)
        }

        const chipCoords: Chip[] = [
          { x: side === -1 ? snap(w * 0.08) : snap(w * 0.88), y: snap(h * 0.24), cw: unit * 1.8, ch: unit * 1.3 },
          { x: side === -1 ? snap(w * 0.15) : snap(w * 0.80), y: snap(h * 0.72), cw: unit * 2.1, ch: unit * 1.5 },
        ]
        for (const c of chipCoords) {
          if (c.x > unit && c.x + c.cw < w - unit) chips.push(c)
        }
      }

      addWingTraces(-1)
      addWingTraces(1)

      for (let i = 0; i < traces.length; i += 3) {
        if (traces[i].len > 140) {
          pulses.push({ tIdx: i, pos: rand() * traces[i].len, speed: 32 + rand() * 34, tail: 36 + rand() * 32 })
        }
      }
    }

    const samplePoly = (pts: Pt[], dist: number): Pt => {
      let acc = 0
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i].x - pts[i - 1].x
        const dy = pts[i].y - pts[i - 1].y
        const seg = Math.hypot(dx, dy)
        if (acc + seg >= dist) {
          const f = seg > 0 ? (dist - acc) / seg : 0
          return { x: pts[i - 1].x + dx * f, y: pts[i - 1].y + dy * f }
        }
        acc += seg
      }
      return pts[pts.length - 1]
    }

    const renderPCB = (now: number) => {
      if (!reduceMotion) rafId = window.requestAnimationFrame(renderPCB)
      const dt = Math.min(0.05, (now - (lastT || now)) / 1000)
      lastT = now
      if (window.scrollY > h * 1.15) return

      ctx.clearRect(0, 0, w, h)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'

      for (const t of traces) {
        ctx.strokeStyle = `rgba(24, 242, 118, ${t.alpha.toFixed(3)})`
        ctx.lineWidth = t.weight
        ctx.beginPath()
        ctx.moveTo(t.pts[0].x, t.pts[0].y)
        for (let i = 1; i < t.pts.length; i++) ctx.lineTo(t.pts[i].x, t.pts[i].y)
        ctx.stroke()

        if (t.bus) {
          ctx.strokeStyle = `rgba(24, 242, 118, ${(t.alpha * 0.55).toFixed(3)})`
          ctx.lineWidth = 0.7
          ctx.beginPath()
          ctx.moveTo(t.pts[0].x, t.pts[0].y + 6)
          for (let i = 1; i < t.pts.length; i++) ctx.lineTo(t.pts[i].x, t.pts[i].y + 6)
          ctx.stroke()
        }
      }

      for (const c of chips) {
        ctx.strokeStyle = 'rgba(24, 242, 118, 0.22)'
        ctx.lineWidth = 0.9
        ctx.strokeRect(c.x, c.y, c.cw, c.ch)
        ctx.strokeStyle = 'rgba(24, 242, 118, 0.14)'
        ctx.strokeRect(c.x + 5, c.y + 5, c.cw - 10, c.ch - 10)
        for (let p = 0; p < 4; p++) {
          const py = c.y + 8 + (p / 3) * (c.ch - 16)
          ctx.beginPath()
          ctx.moveTo(c.x - 7, py)
          ctx.lineTo(c.x, py)
          ctx.moveTo(c.x + c.cw, py)
          ctx.lineTo(c.x + c.cw + 7, py)
          ctx.stroke()
        }
      }

      for (const v of vias) {
        ctx.beginPath()
        ctx.arc(v.x, v.y, v.r, 0, Math.PI * 2)
        if (v.hollow) {
          ctx.fillStyle = '#030503'
          ctx.fill()
          ctx.strokeStyle = 'rgba(24, 242, 118, 0.34)'
          ctx.lineWidth = 1
          ctx.stroke()
        } else {
          ctx.fillStyle = 'rgba(24, 242, 118, 0.26)'
          ctx.fill()
        }
      }

      if (!reduceMotion) {
        for (const p of pulses) {
          const t = traces[p.tIdx]
          p.pos = (p.pos + p.speed * dt) % (t.len + p.tail + 90)
          const headD = Math.min(t.len, p.pos)
          const tailD = Math.max(0, p.pos - p.tail)
          if (headD <= tailD || p.pos > t.len + p.tail) continue

          const ph = samplePoly(t.pts, headD)
          const pt = samplePoly(t.pts, tailD)
          const pg = ctx.createLinearGradient(pt.x, pt.y, ph.x, ph.y)
          pg.addColorStop(0, 'rgba(24, 242, 118, 0)')
          pg.addColorStop(1, 'rgba(110, 255, 170, 0.42)')
          ctx.strokeStyle = pg
          ctx.lineWidth = 1.5
          ctx.beginPath()
          for (let s = 0; s <= 6; s++) {
            const sp = samplePoly(t.pts, tailD + ((headD - tailD) * s) / 6)
            if (s === 0) ctx.moveTo(sp.x, sp.y)
            else ctx.lineTo(sp.x, sp.y)
          }
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(ph.x, ph.y, 1.5, 0, Math.PI * 2)
          ctx.fillStyle = 'rgba(190, 255, 215, 0.52)'
          ctx.fill()
        }
      }
    }

    const onResize = () => {
      buildCircuit()
      if (reduceMotion) renderPCB(performance.now())
    }

    buildCircuit()
    window.addEventListener('resize', onResize)
    renderPCB(performance.now())

    return () => {
      window.removeEventListener('resize', onResize)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [])

  return <canvas className="vc-hero-pcb" ref={canvasRef} aria-hidden="true" />
}
