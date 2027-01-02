import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { IconDownload, IconQr, IconRefresh } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type {
  AttendanceActionResponse,
  AttendanceEntry,
  AttendanceSummaryResponse,
  EventRecord,
  PublicEventsResponse,
} from '../lib/eventsTypes'

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>
}

type EventOption = {
  id: string
  title: string
  is_active: boolean
  event_date?: string
}

type StatusFilter = 'all' | 'present' | 'absent' | 'all_days' | 'partial'
type TypeFilter = 'all' | 'manit' | 'outside'

export default function EventsAttendancePage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'

  const [eventOptions, setEventOptions] = useState<EventOption[]>([])
  const [selectedEventId, setSelectedEventId] = useState<string>('')
  const [selectedDate, setSelectedDate] = useState<string>('') // '' = let backend auto-pick today / latest
  const [summary, setSummary] = useState<AttendanceSummaryResponse>({
    total_confirmed: 0,
    present_count: 0,
    absent_count: 0,
    attendance_rate_pct: 0,
    records: [],
  })
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [search, setSearch] = useState('')
  const [fetching, setFetching] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [qrInput, setQrInput] = useState('')
  const [scanResult, setScanResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const intervalRef = useRef<number | null>(null)
  const lastScannedRef = useRef<string>('')

  // Load event options for dropdown (admins get all; moderators get published events)
  useEffect(() => {
    let active = true
    const loadList = async () => {
      try {
        if (activeRealm === 'admin') {
          const list = await eventsRequest<EventRecord[]>('/api/v1/admin/events', {}, 'admin')
          if (!active) return
          setEventOptions(list.map((e) => ({ id: e.id, title: e.title, is_active: e.is_active, event_date: e.event_date })))
        } else {
          const pub = await eventsRequest<PublicEventsResponse>('/api/v1/public/events')
          if (!active) return
          const merged = [...(pub.upcoming || []), ...(pub.past || [])]
          setEventOptions(merged.map((e) => ({ id: e.id, title: e.title, is_active: e.is_active, event_date: e.event_date })))
        }
      } catch {
        // non-fatal; backend picks default event automatically
      }
    }
    void loadList()
    return () => { active = false }
  }, [activeRealm])

  const loadAttendance = useCallback(async (opts?: { showSpinner?: boolean; eventId?: string; date?: string }) => {
    if (opts?.showSpinner) setRefreshing(true)
    const evId = opts?.eventId !== undefined ? opts.eventId : selectedEventId
    const dt = opts?.date !== undefined ? opts.date : selectedDate
    const params = new URLSearchParams({ filter: 'all' })
    if (evId) params.set('event_id', evId)
    if (dt) params.set('date', dt)
    try {
      const res = await eventsRequest<AttendanceSummaryResponse>(
        `/api/v1/staff/attendance?${params.toString()}`,
        {},
        activeRealm,
      )
      setSummary(res)
      if (!selectedEventId && res.event_id) {
        setSelectedEventId(res.event_id)
      }
      if (!dt && res.selected_date) {
        setSelectedDate(res.selected_date)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load attendance', 'err')
    } finally {
      setFetching(false)
      setRefreshing(false)
    }
  }, [activeRealm, notify, selectedDate, selectedEventId])

  const stopCamera = useCallback(() => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCameraActive(false)
    lastScannedRef.current = ''
  }, [])

  useEffect(() => {
    void loadAttendance({ showSpinner: false })
    return () => stopCamera()
  }, [activeRealm]) // eslint-disable-line react-hooks/exhaustive-deps

  const eventDays = summary.event_days ?? []
  const isMultiDay = eventDays.length > 1
  const activeDayView = selectedDate || summary.selected_date || 'all'
  const isViewingToday = Boolean(summary.today_date && activeDayView === summary.today_date)
  const canMarkNow = Boolean(summary.gate_open && isViewingToday)

  useEffect(() => {
    if (!canMarkNow && cameraActive) {
      stopCamera()
    }
  }, [canMarkNow, cameraActive, stopCamera])

  // Scoped metrics matching selected participant type
  const scopedRecords = useMemo(() => {
    if (typeFilter === 'manit') return summary.records.filter((r) => r.participant_type === 'manit')
    if (typeFilter === 'outside') return summary.records.filter((r) => r.participant_type !== 'manit')
    return summary.records
  }, [summary.records, typeFilter])

  const stats = useMemo(() => {
    const total = scopedRecords.length
    const present = scopedRecords.filter((r) => r.is_present).length
    const absent = total - present
    const rate = total > 0 ? Math.round((present / total) * 100) : 0
    const allDaysCount = scopedRecords.filter((r) => r.attended_all_days).length
    const partialCount = scopedRecords.filter((r) => (r.days_present_count ?? 0) > 0 && !r.attended_all_days).length
    return { total, present, absent, rate, allDaysCount, partialCount }
  }, [scopedRecords])

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scopedRecords.filter((r) => {
      if (filter === 'present' && !r.is_present) return false
      if (filter === 'absent' && r.is_present) return false
      if (filter === 'all_days' && !r.attended_all_days) return false
      if (filter === 'partial' && !((r.days_present_count ?? 0) > 0 && !r.attended_all_days)) return false
      if (q) {
        const hit =
          r.full_name.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.registration_code.toLowerCase().includes(q) ||
          r.qr_token.toLowerCase().includes(q) ||
          (r.scholar_number && r.scholar_number.toLowerCase().includes(q))
        if (!hit) return false
      }
      return true
    })
  }, [filter, scopedRecords, search])

  const handleSelectEvent = (nextEventId: string) => {
    stopCamera()
    setSelectedEventId(nextEventId)
    setSelectedDate('')
    setScanResult(null)
    setFetching(true)
    void loadAttendance({ eventId: nextEventId, date: '' })
  }

  const handleSelectDate = (nextDate: string) => {
    setSelectedDate(nextDate)
    if (filter === 'all_days' || filter === 'partial') {
      if (nextDate !== 'all') setFilter('all')
    }
    setFetching(true)
    void loadAttendance({ eventId: selectedEventId, date: nextDate })
  }

  const buildExportUrl = (overrides: { date?: string; filter?: StatusFilter; participantType?: TypeFilter }) => {
    const params = new URLSearchParams()
    const evId = selectedEventId || summary.event_id
    if (evId) params.set('event_id', evId)
    params.set('date', overrides.date ?? activeDayView)
    params.set('filter', overrides.filter ?? filter)
    params.set('participant_type', overrides.participantType ?? typeFilter)
    return eventsApiUrl(`/api/v1/staff/attendance/export?${params.toString()}`)
  }

  const submitQr = async (rawToken: string) => {
    const token = rawToken.trim()
    if (!token) return
    if (!canMarkNow) {
      notify(summary.gate_message || 'Attendance scanner is closed right now.', 'warn')
      return
    }
    try {
      const res = await eventsRequest<{ message: string; entry: AttendanceEntry }>(
        '/api/v1/staff/attendance/scan',
        {
          method: 'POST',
          body: JSON.stringify({
            qr_token: token,
            event_id: selectedEventId || summary.event_id || undefined,
            date: summary.today_date || undefined,
          }),
        },
        activeRealm,
      )
      setScanResult({ ok: true, text: res.message })
      notify(res.message, 'ok')
      setQrInput('')
      await loadAttendance({ showSpinner: false })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan failed.'
      setScanResult({ ok: false, text: msg })
      notify(msg, 'err')
    }
  }

  const handleScanSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submitQr(qrInput)
  }

  const startCamera = async () => {
    if (!canMarkNow) {
      notify(summary.gate_message || 'Camera scanning is only available on live event days.', 'warn')
      return
    }
    const BD = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector
    if (!BD) {
      notify('Camera QR detection requires Chrome/Edge. Paste the QR token manually below.', 'warn')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      setCameraActive(true)
      const detector = new BD({ formats: ['qr_code'] })
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
      }, 50)
      intervalRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return
        try {
          const codes = await detector.detect(videoRef.current)
          if (codes.length > 0 && codes[0].rawValue && codes[0].rawValue !== lastScannedRef.current) {
            lastScannedRef.current = codes[0].rawValue
            await submitQr(codes[0].rawValue)
            window.setTimeout(() => { lastScannedRef.current = '' }, 2500)
          }
        } catch {
          // ignore frame errors
        }
      }, 450)
    } catch {
      notify('Could not access camera. Enter the QR token manually.', 'err')
    }
  }

  const markManual = async (entry: AttendanceEntry) => {
    if (!canMarkNow) {
      notify(summary.gate_message || 'Attendance can only be marked on live event days.', 'warn')
      return
    }
    try {
      const res = await eventsRequest<AttendanceActionResponse>(
        '/api/v1/staff/attendance/manual',
        {
          method: 'POST',
          body: JSON.stringify({
            registration_id: entry.registration_id,
            date: summary.today_date || undefined,
          }),
        },
        activeRealm,
      )
      setScanResult({ ok: true, text: res.message })
      notify(res.message, 'ok')
      await loadAttendance({ showSpinner: false })
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Manual mark failed', 'err')
    }
  }

  const unmark = async (entry: AttendanceEntry, targetDate?: string) => {
    const dt = targetDate || (activeDayView !== 'all' ? activeDayView : entry.attendance_date || summary.today_date || '')
    if (!dt) {
      notify('Select a specific day tab to unmark attendance.', 'warn')
      return
    }
    try {
      await eventsRequest(
        `/api/v1/staff/attendance/${entry.registration_id}?date=${encodeURIComponent(dt)}`,
        { method: 'DELETE' },
        activeRealm,
      )
      notify(`Unmarked ${entry.full_name} for ${dt}.`, 'warn')
      await loadAttendance({ showSpinner: false })
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unmark failed', 'err')
    }
  }

  const gateBannerClass = summary.gate_open
    ? 'is-ok'
    : summary.gate_state === 'ended'
      ? 'is-warn'
      : 'is-err'

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Attendance (QR Scan)</h1>
          <p className="vc-ea-sub">
            Daily check-ins automatically reset for each event day. Browse past days or export MANIT / Non-MANIT sheets anytime.
          </p>
        </div>
        <div className="vc-ea-row" style={{ flexWrap: 'wrap' }}>
          {eventOptions.length > 0 && (
            <select
              className="vc-ea-select"
              style={{ maxWidth: 260 }}
              aria-label="Select event"
              value={selectedEventId}
              onChange={(e) => handleSelectEvent(e.target.value)}
            >
              {eventOptions.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}{ev.is_active ? ' (Active)' : ''}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="vc-ea-btn vc-ea-btn-sm"
            disabled={refreshing}
            onClick={() => void loadAttendance({ showSpinner: true })}
          >
            <IconRefresh size={13} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Event-day gate banner */}
      {summary.gate_message && (
        <div className={`vc-ea-banner ${gateBannerClass}`}>
          <strong>
            {summary.gate_open
              ? 'LIVE CHECK-IN: '
              : summary.gate_state === 'ended'
                ? 'READ-ONLY HISTORY: '
                : 'CHECK-IN LOCKED: '}
          </strong>
          {summary.gate_message}
          {summary.gate_open && !isViewingToday && (
            <>
              {' '}
              <button
                type="button"
                className="vc-ea-btn vc-ea-btn-sm vc-ea-btn-primary"
                style={{ marginLeft: 8 }}
                onClick={() => handleSelectDate(summary.today_date || '')}
              >
                Jump to Today ({summary.today_date})
              </button>
            </>
          )}
        </div>
      )}

      {/* Day Tabs */}
      {eventDays.length > 0 && (
        <div className="vc-ea-card" style={{ padding: '10px 14px' }}>
          <div className="vc-ea-tabs" style={{ border: 0, padding: 0, flexWrap: 'wrap' }}>
            {eventDays.map((d) => {
              const isToday = d.date === summary.today_date
              return (
                <button
                  key={d.date}
                  type="button"
                  className={`vc-ea-tab ${activeDayView === d.date ? 'is-active' : ''}`}
                  onClick={() => handleSelectDate(d.date)}
                >
                  {d.label}{isToday ? ' · Live' : ''}
                </button>
              )
            })}
            {isMultiDay && (
              <button
                type="button"
                className={`vc-ea-tab ${activeDayView === 'all' ? 'is-active' : ''}`}
                onClick={() => handleSelectDate('all')}
              >
                All Days Summary
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dedicated separate CSV export toolbar */}
      <div className="vc-ea-card" style={{ padding: '12px 16px' }}>
        <div className="vc-ea-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span className="vc-ea-small vc-ea-muted">Download attendance spreadsheets (CSV):</span>
          <div className="vc-ea-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <a href={buildExportUrl({})} className="vc-ea-btn vc-ea-btn-sm">
              <IconDownload size={13} /> Export View
            </a>
            <a href={buildExportUrl({ participantType: 'manit', date: 'all', filter: 'all' })} className="vc-ea-btn vc-ea-btn-sm">
              <IconDownload size={13} /> MANIT CSV ({summary.manit_count ?? 0})
            </a>
            <a href={buildExportUrl({ participantType: 'outside', date: 'all', filter: 'all' })} className="vc-ea-btn vc-ea-btn-sm">
              <IconDownload size={13} /> Non-MANIT CSV ({summary.outside_count ?? 0})
            </a>
            {isMultiDay && (
              <a href={buildExportUrl({ date: 'all', filter: 'all_days', participantType: typeFilter })} className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm">
                <IconDownload size={13} /> All-Days Present CSV ({summary.all_days_present_count ?? 0})
              </a>
            )}
          </div>
        </div>
      </div>

      {scanResult && (
        <div className={`vc-ea-banner ${scanResult.ok ? 'is-ok' : 'is-err'}`}>
          <strong>{scanResult.ok ? 'CHECKED IN: ' : 'BLOCKED: '}</strong>{scanResult.text}
        </div>
      )}

      <div className="vc-ea-grid-4">
        <div className="vc-ea-kpi">
          <div className="vc-ea-kpi-label">Confirmed</div>
          <div className="vc-ea-kpi-val">{stats.total}</div>
        </div>
        <div className="vc-ea-kpi">
          <div className="vc-ea-kpi-label">{activeDayView === 'all' ? 'Attended ≥ 1 Day' : 'Present (Day)'}</div>
          <div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>{stats.present}</div>
        </div>
        <div className="vc-ea-kpi">
          <div className="vc-ea-kpi-label">{isMultiDay ? 'All Days Present' : 'Absent'}</div>
          <div className="vc-ea-kpi-val">{isMultiDay ? stats.allDaysCount : stats.absent}</div>
        </div>
        <div className="vc-ea-kpi">
          <div className="vc-ea-kpi-label">Attendance Rate</div>
          <div className="vc-ea-kpi-val">{stats.rate}%</div>
          <div className="vc-ea-bar-bg"><div className="vc-ea-bar-fill" style={{ width: `${stats.rate}%` }} /></div>
        </div>
      </div>

      {/* Scanner — strictly open ONLY on live event day */}
      {canMarkNow ? (
        <div className="vc-ea-card">
          <div className="vc-ea-card-head">
            <div>
              <h2 className="vc-ea-card-title"><IconQr size={16} /> QR Entry Scanner ({summary.today_date})</h2>
              <p className="vc-ea-card-sub">Duplicate scans for today are blocked automatically. Participants can check in again on the next event day.</p>
            </div>
            {cameraActive ? (
              <button type="button" className="vc-ea-btn vc-ea-btn-danger vc-ea-btn-sm" onClick={stopCamera}>Stop Camera</button>
            ) : (
              <button type="button" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" onClick={startCamera}>Start Camera</button>
            )}
          </div>

          {cameraActive && (
            <div style={{ textAlign: 'center' }}>
              <video ref={videoRef} playsInline muted style={{ width: '100%', maxWidth: 420, borderRadius: 10, border: '2px solid var(--ea-accent)', background: '#000' }} />
            </div>
          )}

          <form onSubmit={handleScanSubmit} className="vc-ea-row">
            <input className="vc-ea-input" style={{ maxWidth: 360 }} placeholder="Scan or paste QR token..." value={qrInput} onChange={(e) => setQrInput(e.target.value)} />
            <button type="submit" className="vc-ea-btn vc-ea-btn-primary">Mark Present</button>
          </form>
        </div>
      ) : (
        <div className="vc-ea-card" style={{ padding: '14px 16px', opacity: 0.9 }}>
          <div className="vc-ea-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <strong style={{ fontSize: 'var(--fs-body)' }}>
                <IconQr size={15} /> QR Scanner Disabled
              </strong>
              <p className="vc-ea-small vc-ea-muted" style={{ margin: '4px 0 0' }}>
                {summary.gate_open
                  ? `Switch to Today's live tab (${summary.today_date}) to scan passes. Past/future days are read-only.`
                  : summary.gate_message || 'Scanning opens only on the scheduled event dates.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Attendance table + filters */}
      <div className="vc-ea-card">
        <div className="vc-ea-card-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="vc-ea-tabs" style={{ border: 0, padding: 0, flexWrap: 'wrap' }}>
            <button type="button" className={`vc-ea-tab ${filter === 'all' ? 'is-active' : ''}`} onClick={() => setFilter('all')}>All ({stats.total})</button>
            <button type="button" className={`vc-ea-tab ${filter === 'present' ? 'is-active' : ''}`} onClick={() => setFilter('present')}>Present ({stats.present})</button>
            <button type="button" className={`vc-ea-tab ${filter === 'absent' ? 'is-active' : ''}`} onClick={() => setFilter('absent')}>Absent ({stats.absent})</button>
            {isMultiDay && (
              <>
                <button type="button" className={`vc-ea-tab ${filter === 'all_days' ? 'is-active' : ''}`} onClick={() => setFilter('all_days')}>All Days ({stats.allDaysCount})</button>
                <button type="button" className={`vc-ea-tab ${filter === 'partial' ? 'is-active' : ''}`} onClick={() => setFilter('partial')}>Partial ({stats.partialCount})</button>
              </>
            )}
          </div>
          <div className="vc-ea-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <select
              className="vc-ea-select"
              style={{ width: 150 }}
              aria-label="Participant type filter"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            >
              <option value="all">All Types</option>
              <option value="manit">MANIT ({summary.manit_count ?? 0})</option>
              <option value="outside">Non-MANIT ({summary.outside_count ?? 0})</option>
            </select>
            <input
              className="vc-ea-input"
              style={{ maxWidth: 220 }}
              placeholder="Search name, scholar no, QR..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading attendance...</div>
        ) : filteredRecords.length === 0 ? (
          <div className="vc-ea-empty">No confirmed participants match this view.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Reg ID</th>
                  <th>Participant</th>
                  <th>Type</th>
                  {isMultiDay && <th>Day Breakdown</th>}
                  <th>Status</th>
                  <th>Marked</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((r) => {
                  const attendedSet = new Set(r.days_attended ?? [])
                  const isManit = r.participant_type === 'manit'
                  return (
                    <tr key={r.registration_id}>
                      <td><code>{r.registration_code}</code></td>
                      <td>
                        <strong>{r.full_name}</strong>
                        <div className="vc-ea-small vc-ea-muted">
                          {r.email}{r.scholar_number ? ` · ${r.scholar_number}` : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`vc-ea-pill ${isManit ? 'is-green' : ''}`}>
                          {isManit ? 'MANIT' : 'Non-MANIT'}
                        </span>
                      </td>
                      {isMultiDay && (
                        <td>
                          <div className="vc-ea-row" style={{ gap: 4, flexWrap: 'wrap' }}>
                            {eventDays.map((d) => {
                              const hit = attendedSet.has(d.date)
                              return (
                                <span
                                  key={d.date}
                                  className={`vc-ea-pill ${hit ? 'is-green' : ''}`}
                                  title={`${d.label}: ${hit ? 'Present' : 'Absent'}`}
                                >
                                  D{d.day_number} {hit ? '✓' : '—'}
                                </span>
                              )
                            })}
                          </div>
                        </td>
                      )}
                      <td>
                        {activeDayView === 'all' ? (
                          r.attended_all_days ? (
                            <span className="vc-ea-pill is-green">All Days ({r.days_present_count}/{r.total_event_days})</span>
                          ) : (r.days_present_count ?? 0) > 0 ? (
                            <span className="vc-ea-pill is-amber">Partial ({r.days_present_count}/{r.total_event_days})</span>
                          ) : (
                            <span className="vc-ea-pill">Absent</span>
                          )
                        ) : r.is_present ? (
                          <span className="vc-ea-pill is-green">Present ({r.method})</span>
                        ) : (
                          <span className="vc-ea-pill">Absent</span>
                        )}
                      </td>
                      <td className="vc-ea-small vc-ea-muted">
                        {r.marked_at ? `${new Date(r.marked_at).toLocaleString()} · ${r.marked_by_name}` : '—'}
                      </td>
                      <td className="vc-ea-nowrap">
                        {activeDayView === 'all' ? (
                          summary.gate_open && summary.today_date ? (
                            attendedSet.has(summary.today_date) ? (
                              <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => void unmark(r, summary.today_date)}>
                                Unmark Today
                              </button>
                            ) : (
                              <span className="vc-ea-small vc-ea-muted">View Today tab</span>
                            )
                          ) : (
                            <span className="vc-ea-small vc-ea-muted">Read-only</span>
                          )
                        ) : r.is_present ? (
                          <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => void unmark(r, activeDayView)}>
                            Unmark
                          </button>
                        ) : canMarkNow ? (
                          <button type="button" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" onClick={() => void markManual(r)}>
                            Mark Present
                          </button>
                        ) : (
                          <span className="vc-ea-small vc-ea-muted">Locked</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
