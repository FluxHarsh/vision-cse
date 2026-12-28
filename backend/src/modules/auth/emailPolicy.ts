/** Pure helpers for deciding which email addresses may become students. No I/O here. */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Returns the part after the single "@", or null if the address is not shaped like local@domain. */
export function emailDomain(email: string): string | null {
  const parts = normalizeEmail(email).split("@");
  const [local, domain] = parts;
  if (parts.length !== 2 || !local || !domain) return null;
  return domain;
}

/**
 * Exact match on the domain after the "@". Deliberately NOT `endsWith`, which would accept
 * "evilstu.manit.ac.in" or "stu.manit.ac.in.evil.com"-style tricks.
 */
export function isStudentEmail(email: string, studentDomain: string): boolean {
  return emailDomain(email) === studentDomain.toLowerCase();
}

/** "25112011260@stu.manit.ac.in" -> "25112011260". Null if the local part is not all digits. */
export function scholarNumberFromEmail(email: string, studentDomain: string): string | null {
  if (!isStudentEmail(email, studentDomain)) return null;
  const local = normalizeEmail(email).split("@")[0];
  return local && /^\d+$/.test(local) ? local : null;
}
