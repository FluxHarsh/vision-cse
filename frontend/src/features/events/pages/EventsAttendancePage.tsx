import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { IconDownload, IconQr, IconRefresh } from '../components/Icons'
import { useEventsToast } from '../components/EventAdminLayout'
import { useEventsStaffAuth } from '../context/EventsAuthContext'
import { eventsApiUrl, eventsRequest } from '../lib/eventsApi'
import type { AttendanceActionResponse, AttendanceEntry, AttendanceSummaryResponse } from '../lib/eventsTypes'

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>
}

export default function EventsAttendancePage() {
  const { realm } = useEventsStaffAuth()
  const { notify } = useEventsToast()
  const activeRealm = realm ?? 'admin'

  const [summary, setSummary] = useState<AttendanceSummaryResponse>({
    total_confirmed: 0,
    present_count: 0,
    absent_count: 0,
    attendance_rate_pct: 0,
    records: [],
  })
  const [filter, setFilter] = useState<'all' | 'present' | 'absent'>('all')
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

  const loadAttendance = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true)
    try {
      const res = await eventsRequest<AttendanceSummaryResponse>('/api/v1/staff/attendance?filter=all', {}, activeRealm)
      setSummary(res)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load attendance', 'err')
    } finally {
      setFetching(false)
      setRefreshing(false)
    }
  }, [activeRealm, notify])

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase()
    return summary.records.filter((r) => {
      if (filter === 'present' && !r.is_present) return false
      if (filter === 'absent' && r.is_present) return false
      if (q) {
        const hit =
          r.full_name.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.registration_code.toLowerCase().includes(q) ||
          r.qr_token.toLowerCase().includes(q)
        if (!hit) return false
      }
      return true
    })
  }, [filter, search, summary.records])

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
    void loadAttendance(false)
    return () => stopCamera()
  }, [loadAttendance, stopCamera])

  const submitQr = async (rawToken: string) => {
    const token = rawToken.trim()
    if (!token) return
    try {
      const res = await eventsRequest<{ message: string; entry: AttendanceEntry }>(
        '/api/v1/staff/attendance/scan',
        { method: 'POST', body: JSON.stringify({ qr_token: token }) },
        activeRealm,
      )
      setScanResult({ ok: true, text: res.message })
      notify(res.message, 'ok')
      setQrInput('')
      await loadAttendance(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan failed.'
      setScanResult({ ok: false, text: msg })
      notify(msg, 'err')
    }
  }

  const handleScanSubmit = (e: FormEvent) => {
    e.preventDefault()
    submitQr(qrInput)
  }

  const startCamera = async () => {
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
    try {
      const res = await eventsRequest<AttendanceActionResponse>(
        '/api/v1/staff/attendance/manual',
        { method: 'POST', body: JSON.stringify({ registration_id: entry.registration_id }) },
        activeRealm,
      )
      setScanResult({ ok: true, text: res.message })
      notify(res.message, 'ok')
      await loadAttendance(false)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Manual mark failed', 'err')
    }
  }

  const unmark = async (entry: AttendanceEntry) => {
    try {
      await eventsRequest(`/api/v1/staff/attendance/${entry.registration_id}`, { method: 'DELETE' }, activeRealm)
      notify(`Unmarked ${entry.full_name}.`, 'warn')
      await loadAttendance(false)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unmark failed', 'err')
    }
  }

  return (
    <>
      <div className="vc-ea-head">
        <div>
          <h1 className="vc-ea-title">Attendance (QR Scan)</h1>
          <p className="vc-ea-sub">Scan participant QR passes. Duplicate check-ins are blocked automatically.</p>
        </div>
        <div className="vc-ea-row">
          <button type="button" className="vc-ea-btn vc-ea-btn-sm" disabled={refreshing} onClick={() => void loadAttendance(true)}>
            <IconRefresh size={13} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <a href={eventsApiUrl('/api/v1/staff/attendance/export')} className="vc-ea-btn vc-ea-btn-sm">
            <IconDownload size={13} /> Export CSV
          </a>
        </div>
      </div>

      {scanResult && (
        <div className={`vc-ea-banner ${scanResult.ok ? 'is-ok' : 'is-err'}`}>
          <strong>{scanResult.ok ? 'CHECKED IN: ' : 'BLOCKED: '}</strong>{scanResult.text}
        </div>
      )}

      <div className="vc-ea-grid-4">
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Confirmed</div><div className="vc-ea-kpi-val">{summary.total_confirmed}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Present</div><div className="vc-ea-kpi-val" style={{ color: 'var(--ea-accent-bright)' }}>{summary.present_count}</div></div>
        <div className="vc-ea-kpi"><div className="vc-ea-kpi-label">Absent</div><div className="vc-ea-kpi-val">{summary.absent_count}</div></div>
        <div className="vc-ea-kpi">
          <div className="vc-ea-kpi-label">Attendance Rate</div>
          <div className="vc-ea-kpi-val">{summary.attendance_rate_pct}%</div>
          <div className="vc-ea-bar-bg"><div className="vc-ea-bar-fill" style={{ width: `${summary.attendance_rate_pct}%` }} /></div>
        </div>
      </div>

      <div className="vc-ea-card">
        <div className="vc-ea-card-head">
          <div>
            <h2 className="vc-ea-card-title"><IconQr size={16} /> QR Entry Scanner</h2>
            <p className="vc-ea-card-sub">Use your camera or paste a QR token directly.</p>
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

      <div className="vc-ea-card">
        <div className="vc-ea-card-head">
          <div className="vc-ea-tabs" style={{ border: 0, padding: 0 }}>
            <button type="button" className={`vc-ea-tab ${filter === 'all' ? 'is-active' : ''}`} onClick={() => setFilter('all')}>All ({summary.total_confirmed})</button>
            <button type="button" className={`vc-ea-tab ${filter === 'present' ? 'is-active' : ''}`} onClick={() => setFilter('present')}>Present ({summary.present_count})</button>
            <button type="button" className={`vc-ea-tab ${filter === 'absent' ? 'is-active' : ''}`} onClick={() => setFilter('absent')}>Absent ({summary.absent_count})</button>
          </div>
          <input className="vc-ea-input" style={{ maxWidth: 240 }} placeholder="Search name, email, QR..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {fetching ? (
          <div className="vc-ea-loading-row"><span className="vc-ea-spin" /> Loading attendance...</div>
        ) : filteredRecords.length === 0 ? (
          <div className="vc-ea-empty">No confirmed participants match this view.</div>
        ) : (
          <div className="vc-ea-table-wrap">
            <table>
              <thead><tr><th>Reg ID</th><th>Participant</th><th>QR Token</th><th>Status</th><th>Marked</th><th>Action</th></tr></thead>
              <tbody>
                {filteredRecords.map((r) => (
                  <tr key={r.registration_id}>
                    <td><code>{r.registration_code}</code></td>
                    <td><strong>{r.full_name}</strong><div className="vc-ea-small vc-ea-muted">{r.email}</div></td>
                    <td><code>{r.qr_token}</code></td>
                    <td>{r.is_present ? <span className="vc-ea-pill is-green">Present ({r.method})</span> : <span className="vc-ea-pill">Absent</span>}</td>
                    <td className="vc-ea-small vc-ea-muted">{r.marked_at ? `${new Date(r.marked_at).toLocaleString()} · ${r.marked_by_name}` : '—'}</td>
                    <td className="vc-ea-nowrap">
                      {r.is_present ? (
                        <button type="button" className="vc-ea-btn vc-ea-btn-sm" onClick={() => unmark(r)}>Unmark</button>
                      ) : (
                        <button type="button" className="vc-ea-btn vc-ea-btn-primary vc-ea-btn-sm" onClick={() => markManual(r)}>Mark Present</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
