import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import './FoldText.css'

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

type Hinge = 'top' | 'bottom' | 'left' | 'right'
type FoldStyle = 'paper' | 'blinds' | 'flip'
type SplitBy = 'char' | 'word' | 'line'
type StaggerFrom = 'start' | 'center' | 'end' | 'edges' | 'random'
type Trigger = 'mount' | 'hover' | 'scroll' | 'loop'

export interface FoldTextProps {
  text?: string
  splitBy?: SplitBy
  hinge?: Hinge
  foldStyle?: FoldStyle
  duration?: number
  stagger?: number
  staggerFrom?: StaggerFrom
  foldAngle?: number
  ease?: string
  perspective?: number
  creaseShading?: number
  trigger?: Trigger
  loopDelay?: number
  hoverRefold?: boolean
  refoldRadius?: number
  refoldAngle?: number
  fontSize?: string | number
  fontWeight?: string | number
  color?: string
  className?: string
  style?: CSSProperties
}

const HINGES: Record<Hinge, { origin: string; axis: 'rotateX' | 'rotateY'; sign: number }> = {
  top: { origin: '50% 0%', axis: 'rotateX', sign: -1 },
  bottom: { origin: '50% 100%', axis: 'rotateX', sign: 1 },
  left: { origin: '0% 50%', axis: 'rotateY', sign: 1 },
  right: { origin: '100% 50%', axis: 'rotateY', sign: -1 },
}

const SLATS: Record<'rotateX' | 'rotateY', { origins: [string, string]; clips: [string, string] }> = {
  rotateX: {
    origins: ['50% 25%', '50% 75%'],
    clips: ['inset(-40% -20% 50% -20%)', 'inset(50% -20% -40% -20%)'],
  },
  rotateY: {
    origins: ['25% 50%', '75% 50%'],
    clips: ['inset(-40% 50% -40% -20%)', 'inset(-40% -20% -40% 50%)'],
  },
}

const FOLD_STYLES: FoldStyle[] = ['paper', 'blinds', 'flip']
const SLAT_DELAY = 0.24

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function getEaseFn(name: string): (t: number) => number {
  switch (name) {
    case 'power1.out':
      return (t) => 1 - (1 - t) * (1 - t)
    case 'power1.in':
      return (t) => t * t
    case 'power2.out':
      return (t) => 1 - Math.pow(1 - t, 3)
    case 'power2.in':
      return (t) => Math.pow(t, 3)
    case 'power3.out':
    default:
      return (t) => 1 - Math.pow(1 - t, 4)
  }
}

function getStaggerOffsets(count: number, each: number, from: StaggerFrom): number[] {
  if (count <= 1 || each <= 0) return Array(count).fill(0)
  if (from === 'end') return Array.from({ length: count }, (_, i) => (count - 1 - i) * each)
  if (from === 'center') {
    const mid = (count - 1) / 2
    return Array.from({ length: count }, (_, i) => Math.abs(i - mid) * each)
  }
  if (from === 'edges') {
    const mid = (count - 1) / 2
    return Array.from({ length: count }, (_, i) => (mid - Math.abs(i - mid)) * each)
  }
  if (from === 'random') {
    // Deterministic pseudo-random shuffle so render stays stable
    const order = Array.from({ length: count }, (_, i) => i)
    for (let i = count - 1; i > 0; i--) {
      const j = (i * 17 + 7) % (i + 1)
      const tmp = order[i]!
      order[i] = order[j]!
      order[j] = tmp
    }
    const offsets = Array(count).fill(0)
    order.forEach((origIdx, rank) => {
      offsets[origIdx] = rank * each
    })
    return offsets
  }
  return Array.from({ length: count }, (_, i) => i * each)
}

/**
 * React Bits FoldText component (zero external dependency version).
 * Reproduces exact paper / blinds / flip 3D folding, crease shading,
 * staggered cascades, and cursor hoverRefold physics at 60fps.
 */
export function FoldText({
  text = 'Design unfolds',
  splitBy = 'char',
  hinge = 'top',
  foldStyle = 'paper',
  duration = 0.65,
  stagger = 0.045,
  staggerFrom = 'start',
  foldAngle = 92,
  ease = 'power3.out',
  perspective = 700,
  creaseShading = 0.55,
  trigger = 'mount',
  loopDelay = 1.4,
  hoverRefold = false,
  refoldRadius = 140,
  refoldAngle = 45,
  fontSize = 80,
  fontWeight = 800,
  color = 'currentColor',
  className = '',
  style = {},
}: FoldTextProps) {
  const rootRef = useRef<HTMLSpanElement>(null)
  const safeHinge: Hinge = HINGES[hinge] ? hinge : 'top'
  const hingeConfig = HINGES[safeHinge]
  const safeStyle: FoldStyle = FOLD_STYLES.includes(foldStyle) ? foldStyle : 'paper'
  const safeCrease = clamp(creaseShading, 0, 1)
  const safeAngle = clamp(foldAngle, 0, 180)
  const safeStagger = Math.max(0, stagger)
  const safeDelay = Math.max(0, loopDelay)
  const safeRadius = Math.max(1, refoldRadius)
  const safeRefold = clamp(refoldAngle, 0, 180)
  const startsFolded = trigger !== 'hover'

  const segments = useMemo<ReactNode[]>(() => {
    const renderPiece = (content: string, key: string, isLine = false) => (
      <span className="fold-text-segment" data-fold-split={isLine ? 'line' : undefined} key={key}>
        {safeStyle === 'blinds' ? (
          <span
            className="fold-text-piece"
            data-fold-hinge={safeHinge}
            data-fold-style="blinds"
            style={startsFolded ? { opacity: 0 } : undefined}
          >
            <span className="fold-text-slat" data-fold-text={content}>
              {content}
            </span>
            <span className="fold-text-slat" data-fold-slat="b" data-fold-text={content}>
              {content}
            </span>
          </span>
        ) : (
          <span
            className="fold-text-piece"
            data-fold-hinge={safeHinge}
            data-fold-style={safeStyle}
            data-fold-text={content}
            style={startsFolded ? { opacity: 0 } : undefined}
          >
            {content}
          </span>
        )}
      </span>
    )

    if (splitBy === 'line') {
      return text.split('\n').map((line, index) => renderPiece(line || '\u00A0', `line-${index}`, true))
    }

    return text.split(/(\s+)/).flatMap((part, partIndex): ReactNode[] => {
      if (!part) return []

      if (/^\s+$/.test(part)) {
        return part
          .split('\n')
          .flatMap((spaces, lineIndex) => [lineIndex > 0 ? <br key={`br-${partIndex}-${lineIndex}`} /> : null, spaces])
          .filter(Boolean)
      }

      if (splitBy === 'word') return [renderPiece(part, `word-${partIndex}`)]

      return [
        <span className="fold-text-word" key={`word-${partIndex}`}>
          {Array.from(part).map((char, charIndex) => renderPiece(char, `char-${partIndex}-${charIndex}`))}
        </span>,
      ]
    })
  }, [text, splitBy, safeHinge, safeStyle, startsFolded])

  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return undefined

    const elements = Array.from(root.querySelectorAll<HTMLElement>('.fold-text-piece'))
    if (!elements.length) return undefined

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const { axis, sign, origin } = hingeConfig
    const slats = SLATS[axis]
    const unfoldEase = getEaseFn(reduceMotion ? 'power1.out' : ease)
    const foldEase = getEaseFn(reduceMotion ? 'power1.in' : 'power2.in')
    const angle = reduceMotion ? 0 : safeStyle === 'flip' ? 180 : safeAngle
    const crease = reduceMotion ? 0 : safeCrease
    const refold = hoverRefold && !reduceMotion ? safeRefold : 0
    const lift = safeStyle === 'flip' && !reduceMotion ? 0.45 : 0
    const unfoldDuration = (reduceMotion ? Math.min(duration, 0.22) : duration) * 1000
    const eachStagger = (reduceMotion ? Math.min(safeStagger, 0.02) : safeStagger) * 1000
    const offsets = getStaggerOffsets(elements.length, eachStagger, staggerFrom)

    const pieces = elements.map((element) => {
      const parts = safeStyle === 'blinds' ? (Array.from(element.children) as HTMLElement[]) : [element]
      if (safeStyle === 'blinds') {
        element.style.opacity = '1'
        parts.forEach((part, index) => {
          part.style.transformOrigin = slats.origins[index]!
          if (index > 0) part.style.clipPath = slats.clips[index]!
        })
      } else {
        element.style.transformOrigin = safeStyle === 'flip' ? '50% 50%' : origin
        element.style.backfaceVisibility = safeStyle === 'flip' ? 'visible' : ''
      }
      return { element, parts, t: startsFolded ? 0 : 1, f: 0, r: 0, aim: 0 }
    })

    const shade = (progress: number, tilt: number) => String(crease * clamp(1 - progress + tilt / 90, 0, 1))

    const render = () => {
      pieces.forEach((piece) => {
        const tilt = piece.r * refold

        if (safeStyle === 'blinds') {
          let resting = tilt < 0.05
          piece.parts.forEach((part, index) => {
            const offset = index * SLAT_DELAY
            const open = unfoldEase(clamp((piece.t - offset) / (1 - SLAT_DELAY), 0, 1))
            const close = foldEase(clamp((piece.f - offset) / (1 - SLAT_DELAY), 0, 1))
            const progress = open * (1 - close)
            if (Math.abs(1 - progress) > 0.002) resting = false
            part.style.transform = `${axis}(${sign * ((1 - progress) * angle + tilt)}deg)`
            part.style.opacity = String(clamp(progress, 0, 1))
            part.style.setProperty('--fold-crease', shade(progress, tilt))
          })
          piece.parts[0]!.style.clipPath = resting ? 'none' : slats.clips[0]
          piece.parts[1]!.style.visibility = resting ? 'hidden' : 'visible'
          return
        }

        const progress = unfoldEase(piece.t) * (1 - foldEase(piece.f))
        const rise = lift * Math.sin(Math.PI * clamp(progress, 0, 1))
        const turn = `${axis}(${sign * ((1 - progress) * angle + tilt)}deg)`
        piece.element.style.transform = rise > 0.001 ? `translateZ(${rise}em) ${turn}` : turn
        piece.element.style.opacity = String(clamp(progress, 0, 1))
        piece.element.style.setProperty('--fold-crease', shade(progress, tilt))
      })
    }

    let animRaf = 0
    let relaxRaf = 0
    let observer: IntersectionObserver | null = null
    let disposed = false

    const maxOffset = Math.max(0, ...offsets)
    const foldDuration = unfoldDuration * 0.75
    const holdMs = safeDelay * 1000

    const play = (loop: boolean) => {
      window.cancelAnimationFrame(animRaf)
      const startTime = performance.now()
      const totalOpen = maxOffset + unfoldDuration
      const totalClose = maxOffset + foldDuration
      const totalCycle = totalOpen + holdMs + totalClose + 350

      const step = (now: number) => {
        if (disposed) return
        const elapsed = now - startTime
        const cycleTime = loop ? elapsed % totalCycle : elapsed

        let done = !loop && elapsed >= totalOpen

        pieces.forEach((piece, i) => {
          const off = offsets[i]!
          piece.t = clamp((cycleTime - off) / unfoldDuration, 0, 1)
          if (loop && cycleTime >= totalOpen + holdMs) {
            piece.f = clamp((cycleTime - (totalOpen + holdMs) - off) / foldDuration, 0, 1)
          } else {
            piece.f = 0
          }
          if (piece.t < 1) done = false
        })

        render()
        if (!done) {
          animRaf = window.requestAnimationFrame(step)
        }
      }

      animRaf = window.requestAnimationFrame(step)
    }

    const handleEnter = () => play(false)

    if (trigger === 'hover') {
      render()
      root.addEventListener('mouseenter', handleEnter)
    } else if (trigger === 'scroll') {
      render()
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            play(false)
            observer?.disconnect()
          }
        },
        { threshold: 0.15 },
      )
      observer.observe(root)
    } else {
      play(trigger === 'loop')
    }

    let pointer: { x: number; y: number } | null = null
    let centers: { x: number; y: number }[] | null = null
    let measured = { width: 0, height: 0 }
    let relaxing = false
    let lastRelax = 0

    const measure = (box: DOMRect) => {
      centers = pieces.map((piece) => {
        const rect = piece.element.parentElement!.getBoundingClientRect()
        return { x: rect.left - box.left + rect.width / 2, y: rect.top - box.top + rect.height / 2 }
      })
      measured = { width: box.width, height: box.height }
    }

    const relax = (now: number) => {
      if (disposed) return
      const dt = Math.min(now - lastRelax, 64) / 1000
      lastRelax = now
      let moving = false
      pieces.forEach((piece) => {
        const rate = piece.aim > piece.r ? 14 : 6
        piece.r += (piece.aim - piece.r) * (1 - Math.exp(-rate * dt))
        if (Math.abs(piece.aim - piece.r) > 0.001) moving = true
        else piece.r = piece.aim
      })
      render()
      if (moving) {
        relaxRaf = window.requestAnimationFrame(relax)
      } else {
        relaxing = false
      }
    }

    const aim = () => {
      const box = root.getBoundingClientRect()
      const near =
        pointer &&
        pointer.x > box.left - safeRadius &&
        pointer.x < box.right + safeRadius &&
        pointer.y > box.top - safeRadius &&
        pointer.y < box.bottom + safeRadius
      if (near && (!centers || Math.abs(box.width - measured.width) + Math.abs(box.height - measured.height) > 1)) {
        measure(box)
      }
      let changed = false
      pieces.forEach((piece, index) => {
        let value = 0
        if (near && pointer && centers) {
          const center = centers[index]!
          const distance = Math.hypot(box.left + center.x - pointer.x, box.top + center.y - pointer.y) / safeRadius
          if (distance < 1) value = 1 - distance * distance * (3 - 2 * distance)
        }
        if (value !== piece.aim) changed = true
        piece.aim = value
      })
      if (changed && !relaxing) {
        relaxing = true
        lastRelax = performance.now()
        relaxRaf = window.requestAnimationFrame(relax)
      }
    }

    const handleMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      aim()
    }

    const handleLeave = () => {
      pointer = null
      aim()
    }

    const handleScroll = () => {
      if (pointer) aim()
    }

    if (refold) {
      window.addEventListener('pointermove', handleMove, { passive: true })
      window.addEventListener('scroll', handleScroll, { passive: true, capture: true })
      document.documentElement.addEventListener('pointerleave', handleLeave)
    }

    return () => {
      disposed = true
      root.removeEventListener('mouseenter', handleEnter)
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('scroll', handleScroll, { capture: true })
      document.documentElement.removeEventListener('pointerleave', handleLeave)
      window.cancelAnimationFrame(animRaf)
      window.cancelAnimationFrame(relaxRaf)
      observer?.disconnect()
    }
  }, [
    segments,
    hingeConfig,
    safeStyle,
    duration,
    safeStagger,
    staggerFrom,
    safeAngle,
    ease,
    safeCrease,
    trigger,
    safeDelay,
    hoverRefold,
    safeRadius,
    safeRefold,
    startsFolded,
  ])

  const rootStyle = {
    '--fold-text-font-size': typeof fontSize === 'number' ? `${fontSize}px` : fontSize,
    '--fold-text-font-weight': fontWeight,
    '--fold-text-color': color,
    '--fold-perspective': `${Math.max(120, perspective)}px`,
    ...style,
  } as CSSProperties

  return (
    <span ref={rootRef} className={`fold-text ${className}`.trim()} style={rootStyle}>
      <span className="fold-text-sr-only">{text}</span>
      <span className="fold-text-visual" aria-hidden="true">
        {segments}
      </span>
    </span>
  )
}

export default FoldText
