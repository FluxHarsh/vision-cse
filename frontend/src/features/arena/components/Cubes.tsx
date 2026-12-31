// CREDIT
// Component inspired from Can Tastemel's original work for the lambda.ai landing page
// https://cantastemel.com

import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import './Cubes.css'

export interface CubesProps {
  gridSize?: number
  faceColor?: string
  edgeColor?: string
  maxAngle?: number
  radius?: number
  rippleColor?: string
  gap?: number
  edgeStyle?: 'solid' | 'dashed' | 'dotted' | 'none'
  edgeWidth?: number
  faceOpacity?: number
  shading?: number
  perspective?: number
  speed?: number
  bounce?: number
  brush?: number
  rippleSpeed?: number
  autoAnimate?: boolean
  rippleOnClick?: boolean
  intro?: boolean
  className?: string
  style?: CSSProperties
}

interface CubeState {
  rx: number
  ry: number
  vrx: number
  vry: number
  trX: number
  trY: number
  flash: number
}

interface Ripple {
  r: number
  c: number
  start: number
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean
  const n = parseInt(full.slice(0, 6), 16)
  if (Number.isNaN(n)) return [11, 11, 12]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function shadeColor(hex: string, factor: number, opacity: number): string {
  const [r, g, b] = hexToRgb(hex)
  const clampC = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return `rgba(${clampC(r * factor)}, ${clampC(g * factor)}, ${clampC(b * factor)}, ${opacity})`
}

export function Cubes({
  gridSize = 10,
  faceColor = '#0b0b0c',
  edgeColor = '#ffffff',
  maxAngle = 45,
  radius = 3,
  rippleColor = '#ffffff',
  gap = 0.18,
  edgeStyle = 'solid',
  edgeWidth = 1,
  faceOpacity = 1,
  shading = 0.6,
  perspective = 0,
  speed = 1,
  bounce = 0.4,
  brush = 1,
  rippleSpeed = 1,
  autoAnimate = true,
  rippleOnClick = true,
  intro = true,
  className = '',
  style,
}: CubesProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const cubeRefs = useRef<(HTMLDivElement | null)[]>([])
  const faceRefs = useRef<(HTMLDivElement | null)[][]>([])

  const cells = useMemo(() => {
    const arr: { r: number; c: number; idx: number }[] = []
    let idx = 0
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        arr.push({ r, c, idx: idx++ })
      }
    }
    return arr
  }, [gridSize])

  const edgeBorder = useMemo(() => {
    if (edgeStyle === 'none' || edgeWidth <= 0) return 'none'
    return `${edgeWidth}px ${edgeStyle} ${edgeColor}`
  }, [edgeStyle, edgeWidth, edgeColor])

  const faceColors = useMemo(() => {
    const s = Math.max(0, Math.min(1, shading))
    return {
      front: shadeColor(faceColor, 1, faceOpacity),
      back: shadeColor(faceColor, 1 - s * 0.45, faceOpacity),
      right: shadeColor(faceColor, 1 - s * 0.25, faceOpacity),
      left: shadeColor(faceColor, 1 - s * 0.35, faceOpacity),
      top: shadeColor(faceColor, 1 + s * 0.18, faceOpacity),
      bottom: shadeColor(faceColor, 1 - s * 0.5, faceOpacity),
    }
  }, [faceColor, faceOpacity, shading])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const total = gridSize * gridSize
    const states: CubeState[] = Array.from({ length: total }, () => ({
      rx: 0,
      ry: 0,
      vrx: 0,
      vry: 0,
      trX: 0,
      trY: 0,
      flash: 0,
    }))
    const ripples: Ripple[] = []
    const [ripR, ripG, ripB] = hexToRgb(rippleColor)

    let mouseCol = -999
    let mouseRow = -999
    let userActive = false
    let idleTimer = 0
    let raf = 0
    let autoPhase = 0
    const mountTime = performance.now()

    const updateCubeSizes = () => {
      const rect = wrap.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const cellW = rect.width / gridSize
      const cellH = rect.height / gridSize
      const size = Math.min(cellW, cellH) * (1 - Math.min(0.45, Math.max(0, gap)))
      wrap.style.setProperty('--cube-size', `${Math.max(12, size)}px`)
    }

    updateCubeSizes()
    const ro = new ResizeObserver(updateCubeSizes)
    ro.observe(wrap)

    const onPointerMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const relX = e.clientX - rect.left
      const relY = e.clientY - rect.top
      if (relX < -40 || relX > rect.width + 40 || relY < -40 || relY > rect.height + 40) {
        return
      }
      mouseCol = (relX / rect.width) * gridSize - 0.5
      mouseRow = (relY / rect.height) * gridSize - 0.5
      userActive = true
      window.clearTimeout(idleTimer)
      idleTimer = window.setTimeout(() => {
        userActive = false
      }, 2200)
    }

    const onClick = (e: MouseEvent) => {
      if (!rippleOnClick || reducedMotion) return
      const rect = wrap.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const relX = e.clientX - rect.left
      const relY = e.clientY - rect.top
      if (relX < 0 || relX > rect.width || relY < 0 || relY > rect.height) return
      const col = (relX / rect.width) * gridSize - 0.5
      const row = (relY / rect.height) * gridSize - 0.5
      ripples.push({ r: row, c: col, start: performance.now() })
      if (ripples.length > 4) ripples.shift()
    }

    if (intro && !reducedMotion) {
      ripples.push({ r: (gridSize - 1) / 2, c: (gridSize - 1) / 2, start: mountTime + 120 })
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('click', onClick, { passive: true })

    const stiffness = 0.08 * Math.max(0.2, speed)
    const damping = Math.max(0.68, Math.min(0.92, 0.84 - (bounce - 0.4) * 0.14))

    const tick = (now: number) => {
      if (!userActive && autoAnimate && !reducedMotion) {
        autoPhase += 0.0085 * speed
        mouseCol = gridSize * 0.5 + Math.cos(autoPhase) * (gridSize * 0.34)
        mouseRow = gridSize * 0.5 + Math.sin(autoPhase * 1.37) * (gridSize * 0.32)
      }

      // Prune finished ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        if ((now - ripples[i]!.start) * 0.001 * rippleSpeed > 2.8) {
          ripples.splice(i, 1)
        }
      }

      const effRadius = Math.max(0.5, radius * brush)

      for (let r = 0; r < gridSize; r++) {
        for (let c = 0; c < gridSize; c++) {
          const idx = r * gridSize + c
          const st = states[idx]!
          const el = cubeRefs.current[idx]
          if (!el) continue

          const dr = r - mouseRow
          const dc = c - mouseCol
          const dist = Math.hypot(dr, dc)

          let targetRX = 0
          let targetRY = 0
          if (!reducedMotion && dist < effRadius) {
            const pct = 1 - dist / effRadius
            const eased = pct * pct
            targetRX = (dr / effRadius) * maxAngle * eased * 1.4
            targetRY = (-dc / effRadius) * maxAngle * eased * 1.4
          }

          let flash = 0
          for (let i = 0; i < ripples.length; i++) {
            const rp = ripples[i]!
            const elapsed = (now - rp.start) * 0.001 * rippleSpeed
            if (elapsed < 0) continue
            const waveDist = elapsed * (gridSize * 0.95)
            const dCell = Math.hypot(r - rp.r, c - rp.c)
            const diff = Math.abs(dCell - waveDist)
            if (diff < 1.35) {
              const strength = (1 - diff / 1.35) * Math.max(0, 1 - elapsed / 2.2)
              flash = Math.max(flash, strength)
              targetRX += Math.sin(elapsed * 8) * strength * maxAngle * 0.45
              targetRY += Math.cos(elapsed * 8) * strength * maxAngle * 0.45
            }
          }

          st.vrx += (targetRX - st.rx) * stiffness
          st.vry += (targetRY - st.ry) * stiffness
          st.vrx *= damping
          st.vry *= damping
          st.rx += st.vrx
          st.ry += st.vry
          st.flash += (flash - st.flash) * 0.2

          el.style.transform = `rotateX(${st.rx.toFixed(2)}deg) rotateY(${st.ry.toFixed(2)}deg)`

          const faces = faceRefs.current[idx]
          if (faces && faces[0]) {
            if (st.flash > 0.02) {
              faces[0].style.borderColor = `rgba(${ripR}, ${ripG}, ${ripB}, ${Math.min(1, 0.35 + st.flash * 0.65)})`
              faces[0].style.background = `rgba(${ripR}, ${ripG}, ${ripB}, ${st.flash * 0.14})`
            } else {
              faces[0].style.borderColor = edgeColor
              faces[0].style.background = faceColors.front
            }
          }
        }
      }

      if (!reducedMotion) {
        raf = window.requestAnimationFrame(tick)
      }
    }

    tick(mountTime)

    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(idleTimer)
      ro.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('click', onClick)
    }
  }, [
    gridSize,
    gap,
    maxAngle,
    radius,
    rippleColor,
    edgeColor,
    faceColors.front,
    speed,
    bounce,
    brush,
    rippleSpeed,
    autoAnimate,
    rippleOnClick,
    intro,
  ])

  const gapPct = `${Math.max(0, gap * 100).toFixed(1)}%`

  return (
    <div
      ref={wrapRef}
      className={['rb-cubes-wrap', className].filter(Boolean).join(' ')}
      style={{
        perspective: perspective > 0 ? `${perspective}px` : '1000px',
        ...style,
      }}
      aria-hidden="true"
    >
      <div
        className="rb-cubes-scene"
        style={{
          gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${gridSize}, minmax(0, 1fr))`,
          gap: gapPct,
        }}
      >
        {cells.map(({ idx }) => (
          <div
            key={idx}
            ref={(el) => {
              cubeRefs.current[idx] = el
            }}
            className="rb-cube"
          >
            {(['front', 'back', 'right', 'left', 'top', 'bottom'] as const).map((side, sideIdx) => (
              <div
                key={side}
                ref={(el) => {
                  if (!faceRefs.current[idx]) faceRefs.current[idx] = []
                  faceRefs.current[idx]![sideIdx] = el
                }}
                className={`rb-cube-face rb-cube-face--${side}`}
                style={{
                  background: faceColors[side],
                  border: edgeBorder,
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export default Cubes
