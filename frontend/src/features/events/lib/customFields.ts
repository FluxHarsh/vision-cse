import type { CustomField } from './eventsTypes'

const BUILTIN_FIELD_KEYS = new Set([
  'name',
  'full_name',
  'fullname',
  'your_name',
  'student_name',
  'participant_name',
  'email',
  'email_id',
  'email_address',
  'mail',
  'mail_id',
  'phone',
  'phone_no',
  'phone_number',
  'mobile',
  'mobile_no',
  'mobile_number',
  'contact',
  'contact_no',
  'contact_number',
])

const MANIT_BUILTIN_KEYS = new Set(['scholar_no', 'scholar_number', 'scholar_id'])

export function normalizeFieldKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

export function isDuplicateBuiltInField(
  field: Pick<CustomField, 'key' | 'label'>,
  opts?: { isManit?: boolean },
): boolean {
  const k = normalizeFieldKey(field.key || '')
  const lbl = normalizeFieldKey(field.label || '')
  if (BUILTIN_FIELD_KEYS.has(k) || BUILTIN_FIELD_KEYS.has(lbl)) return true
  if (opts?.isManit && (MANIT_BUILTIN_KEYS.has(k) || MANIT_BUILTIN_KEYS.has(lbl))) return true
  return false
}
