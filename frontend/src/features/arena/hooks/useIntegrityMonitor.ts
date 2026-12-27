import { useEffect, useRef, useState } from 'react'
import { arenaApi } from '../lib/api'
import type { IntegrityEventType } from '../lib/types'

/** Configurable threshold before escalating warnings for admin review (never auto-disqualifies). */
export const DEFAULT_VIOLATION_THRESHOLD = 3

interface UseIntegrityOptions {
  enabled: boolean
  contestId?: string
  assessmentId?: string
  attemptId?: string
  violationThreshold?: number
}

/**
 * HackerRank-style Secure Mode monitor:
 * - Tracks fullscreen requirement & exits
 * - Detects tab switching & window blur
 * - Logs copy/paste/cut/right-click attempts with timestamps to backend
 * - Escalates warnings after `violationThreshold` violations (flags for admin review only)
 * Throttled per event type (4s) to avoid flooding the API.
 */
export function useIntegrityMonitor({
  enabled,
  contestId,
  assessmentId,
  attemptId,
  violationThreshold = DEFAULT_VIOLATION_THRESHOLD,
}: UseIntegrityOptions) {
  const [warningCount, setWarningCount] = useState(0)
  const [lastWarning, setLastWarning] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [hasEnteredOnce, setHasEnteredOnce] = useState(false)
  const [eventLog, setEventLog] = useState<{ type: IntegrityEventType; at: string; message: string }[]>([])
  const lastSentRef = useRef<Record<string, number>>({})

  const reportEvent = (type: IntegrityEventType, label: string, countAsViolation = true) => {
    if (!enabled) return
    if (!contestId && !assessmentId && !attemptId) return

    const now = Date.now()
    const last = lastSentRef.current[type] ?? 0
    if (now - last < 4_000) return
    lastSentRef.current[type] = now

    const at = new Date(now).toISOString()
    setEventLog((prev) => [{ type, at, message: label }, ...prev.slice(0, 29)])

    let nextCount = warningCount
    if (countAsViolation) {
      nextCount = warningCount + 1
      setWarningCount(nextCount)
      const escalated =
        nextCount >= violationThreshold
          ? ` — Flagged for coordinator review (${nextCount}/${violationThreshold} warnings).`
          : ` (${nextCount}/${violationThreshold} warnings).`
      setLastWarning(`${label}${escalated}`)
    }

    void arenaApi
      .recordIntegrityEvent({
        ...(contestId ? { contestId } : {}),
        ...(assessmentId ? { assessmentId } : {}),
        ...(attemptId ? { attemptId } : {}),
        type,
        metadata: {
          timestamp: at,
          violationCount: nextCount,
          threshold: violationThreshold,
          flagged: nextCount >= violationThreshold,
        },
      })
      .catch(() => undefined)
  }

  useEffect(() => {
    const syncFs = () => {
      const fs = Boolean(document.fullscreenElement)
      setIsFullscreen(fs)
      if (fs) setHasEnteredOnce(true)
    }
    syncFs()
    document.addEventListener('fullscreenchange', syncFs)
    return () => document.removeEventListener('fullscreenchange', syncFs)
  }, [])

  useEffect(() => {
    if (!enabled) return
    if (!contestId && !assessmentId && !attemptId) return

    const logWithThrottle = (type: IntegrityEventType, label: string, countAsViolation = true) => {
      const now = Date.now()
      const last = lastSentRef.current[type] ?? 0
      if (now - last < 4_000) return
      lastSentRef.current[type] = now

      const at = new Date(now).toISOString()
      setEventLog((prev) => [{ type, at, message: label }, ...prev.slice(0, 29)])

      if (countAsViolation) {
        setWarningCount((prev) => {
          const next = prev + 1
          const suffix =
            next >= violationThreshold
              ? ` — Flagged for coordinator review (${next} violations).`
              : ` (Warning ${next}/${violationThreshold}).`
          setLastWarning(`${label}${suffix}`)
          void arenaApi
            .recordIntegrityEvent({
              ...(contestId ? { contestId } : {}),
              ...(assessmentId ? { assessmentId } : {}),
              ...(attemptId ? { attemptId } : {}),
              type,
              metadata: {
                timestamp: at,
                violationCount: next,
                threshold: violationThreshold,
                flagged: next >= violationThreshold,
              },
            })
            .catch(() => undefined)
          return next
        })
      } else {
        void arenaApi
          .recordIntegrityEvent({
            ...(contestId ? { contestId } : {}),
            ...(assessmentId ? { assessmentId } : {}),
            ...(attemptId ? { attemptId } : {}),
            type,
            metadata: { timestamp: at },
          })
          .catch(() => undefined)
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        logWithThrottle('TAB_SWITCH', 'Do not switch tabs during the contest')
      }
    }

    const onBlur = () => {
      if (!document.hidden) {
        logWithThrottle('WINDOW_BLUR', 'Window focus left the contest screen')
      }
    }

    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        logWithThrottle('FULLSCREEN_EXIT', 'You exited fullscreen mode')
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    document.addEventListener('fullscreenchange', onFullscreenChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
    }
  }, [enabled, contestId, assessmentId, attemptId, violationThreshold])

  const enterFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      }
      setHasEnteredOnce(true)
    } catch {
      // Allow fallback if browser denies fullscreen programmatically
      setHasEnteredOnce(true)
    }
  }

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      /* ignore browser rejection */
    }
  }

  return {
    warningCount,
    violationThreshold,
    isFlagged: warningCount >= violationThreshold,
    lastWarning,
    clearWarning: () => setLastWarning(null),
    isFullscreen,
    needsFullscreenGate: enabled && !isFullscreen,
    hasEnteredOnce,
    eventLog,
    reportEvent,
    enterFullscreen,
    toggleFullscreen,
  }
}
