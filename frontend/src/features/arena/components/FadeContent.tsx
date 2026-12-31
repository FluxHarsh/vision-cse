import { useEffect, useRef, type ReactNode } from 'react'

export interface FadeContentProps {
  children: ReactNode
  effect?: 'mist' | 'fade' | 'rise'
  duration?: number
  ease?: string
  stagger?: number
  threshold?: number
  delay?: number
  className?: string
  style?: React.CSSProperties
}

/**
 * Scroll-triggered staggered reveal inspired by React Bits FadeContent.
 * Uses Web Animations API directly (works cleanly with Lenis smooth scroll
 * and without blocking if gsap is still installing).
 */
export function FadeContent({
  children,
  effect = 'mist',
  duration = 1.8,
  ease = 'power2.out',
  stagger = 0.1,
  threshold = 0.1,
  delay = 0,
  className = '',
  style,
}: FadeContentProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const kids = Array.from(el.children) as HTMLElement[]
    if (!kids.length) return

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    if (reducedMotion) return

    const bezier =
      ease === 'power2.out'
        ? 'cubic-bezier(0.22, 1, 0.36, 1)'
        : ease === 'power3.out'
          ? 'cubic-bezier(0.16, 1, 0.3, 1)'
          : 'cubic-bezier(0.25, 0.46, 0.45, 0.94)'

    const durationMs = Math.max(200, duration * 1000)

    const setHidden = (node: HTMLElement) => {
      node.style.opacity = '0'
      if (effect === 'mist') {
        node.style.filter = 'blur(12px)'
        node.style.transform = 'translate3d(0, 18px, 0)'
      } else if (effect === 'rise') {
        node.style.transform = 'translate3d(0, 26px, 0)'
      }
      node.style.willChange = 'opacity, transform, filter'
    }

    const reveal = () => {
      kids.forEach((node, index) => {
        const d = (delay + index * stagger) * 1000
        node.style.transition = `opacity ${durationMs}ms ${bezier} ${d}ms, transform ${durationMs}ms ${bezier} ${d}ms, filter ${durationMs}ms ${bezier} ${d}ms`
        node.style.opacity = '1'
        node.style.filter = 'blur(0px)'
        node.style.transform = 'translate3d(0, 0, 0)'
      })
    }

    kids.forEach(setHidden)

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          reveal()
          observer.disconnect()
        }
      },
      { threshold },
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [effect, duration, ease, stagger, threshold, delay])

  return (
    <div ref={ref} className={className} style={style}>
      {children}
    </div>
  )
}

export default FadeContent
