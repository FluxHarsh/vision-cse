import { VERDICT_META } from '../lib/format'
import type { SubmissionSummary, Verdict } from '../lib/types'

export function VerdictPill({
  verdict,
  status,
  compact = false,
}: {
  verdict: Verdict | null
  status?: SubmissionSummary['status']
  compact?: boolean
}) {
  if (status === 'QUEUED') {
    return <span className="a-pill a-pill-zinc">QUEUED</span>
  }
  if (status === 'RUNNING') {
    return <span className="a-pill a-pill-amber">JUDGING</span>
  }
  if (status === 'INFRA_FAILURE') {
    return <span className="a-pill a-pill-zinc">RETRY</span>
  }
  if (!verdict) {
    return <span className="a-pill a-pill-zinc">—</span>
  }
  const meta = VERDICT_META[verdict]
  return <span className={`a-pill ${meta.tone}`}>{compact ? meta.short : meta.label}</span>
}
