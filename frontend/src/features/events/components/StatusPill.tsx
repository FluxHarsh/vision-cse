const TONE_MAP: Record<string, string> = {
  open: 'is-green',
  confirmed: 'is-green',
  approved: 'is-green',
  active: 'is-green',
  resend: 'is-green',
  smtp: 'is-green',
  present: 'is-green',
  upcoming: 'is-blue',
  admin: 'is-blue',
  moderator: 'is-blue',
  manit: 'is-green',
  outside: 'is-blue',
  closing_soon: 'is-amber',
  submitted: 'is-amber',
  under_review: 'is-amber',
  pending: 'is-amber',
  console_dev: 'is-amber',
  rejected: 'is-red',
  cancelled: 'is-red',
  failed: 'is-red',
  closed: '',
  archived: '',
  user: '',
}

export default function StatusPill({ status }: { status: string }) {
  const key = status.toLowerCase()
  const tone = TONE_MAP[key] ?? ''
  return <span className={`vc-ea-pill ${tone}`}>{status.replace(/_/g, ' ')}</span>
}
