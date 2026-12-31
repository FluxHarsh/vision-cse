export type Student = {
  id: string; application_code: string; full_name: string; email: string; contact: string
  scholar_number: string; branch: string; section: string; vertical: string
  resume: string | null; leetcode: string | null; codechef: string | null; codeforces: string | null
  selection_status?: 'pending' | 'selected' | 'rejected'
  round_2_status?: 'pending' | 'selected' | 'rejected'
  round_3_status?: 'pending' | 'selected' | 'rejected'
  round_2_marks?: number | null; round_3_marks?: number | null
  round_2_admin_email?: string | null; round_3_admin_email?: string | null
  created_at: string
}
export const branches = ['CSE', 'MDS']
export const sections = 'ABCDEFGHIJ'.split('')
export const verticals = ['Technical', 'Technical + Sponsorship', 'Technical + Graphic Designer']
export const profiles = ['resume', 'leetcode', 'codechef', 'codeforces'] as const
export type Profile = typeof profiles[number]
export const labels: Record<Profile, string> = { resume: 'Resume', leetcode: 'LeetCode', codechef: 'CodeChef', codeforces: 'Codeforces' }
export type Details = Pick<Student, 'full_name' | 'email' | 'contact' | 'scholar_number' | 'branch' | 'section' | 'vertical' | Profile>
export const blank: Details = { full_name:'', email:'', contact:'', scholar_number:'', branch:'CSE', section:'A', vertical:'Technical', resume:'', leetcode:'', codechef:'', codeforces:'' }
export function completeness(s: Details) { return profiles.filter(k => Boolean(s[k]?.trim())).length }
export function urlFor(key: Profile, value: string | null) {
  if (!value?.trim()) return null
  const v = value.trim()
  const bases = { leetcode:'https://leetcode.com/u/', codechef:'https://www.codechef.com/users/', codeforces:'https://codeforces.com/profile/' }
  if (key !== 'resume' && /^[a-zA-Z0-9_.-]+$/.test(v)) return bases[key] + encodeURIComponent(v)
  try {
    const u = new URL(v)
    return ['https:', 'http:'].includes(u.protocol) ? u.href : null
  } catch { return null }
}
export function validate(d: Details, students: Student[], id?: string) {
  const errors: Partial<Record<keyof Details, string>> = {}
  if (d.full_name.trim().length < 2 || d.full_name.trim().length >= 100) errors.full_name = 'Enter 2–99 characters.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) errors.email = 'Enter a valid email.'
  if (!/^\d{10}$/.test(d.contact.trim())) errors.contact = 'Enter exactly 10 digits.'
  if (!d.scholar_number.trim()) errors.scholar_number = 'Scholar number is required.'
  else if (students.some(s => s.id !== id && s.scholar_number.trim().toLowerCase() === d.scholar_number.trim().toLowerCase())) errors.scholar_number = 'Scholar number already exists.'
  if (!branches.includes(d.branch)) errors.branch = 'Choose a branch.'
  if (!sections.includes(d.section)) errors.section = 'Choose a section.'
  if (!verticals.includes(d.vertical)) errors.vertical = 'Choose a vertical.'
  for (const k of profiles) {
    const v = d[k]?.trim()
    if (v && !urlFor(k, v) && !(k !== 'resume' && /^[a-zA-Z0-9_.-]+$/.test(v))) errors[k] = 'Enter a valid ' + (k === 'resume' ? 'URL.' : 'profile ID or URL.')
  }
  return errors
}
export function clean(d: Details): Details {
  return { full_name:d.full_name.trim(), email:d.email.trim(), contact:d.contact.trim(), scholar_number:d.scholar_number.trim(),
    branch:d.branch, section:d.section, vertical:d.vertical, resume:d.resume?.trim() || null,
    leetcode:d.leetcode?.trim() || null, codechef:d.codechef?.trim() || null, codeforces:d.codeforces?.trim() || null }
}
export function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function csv(rows: Student[]) {
  const keys = ['full_name','email','contact','scholar_number','branch','section','vertical',...profiles] as const
  const cell = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  return [keys.join(','), ...rows.map(r => keys.map(k => cell(r[k])).join(','))].join('\n')
}
