import { createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthUser } from "./auth.types.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 10 * 60 * 1000; // extend a session at most once per 10 minutes
const ABSOLUTE_MAX_MS = 30 * DAY_MS; // no session lives longer than this, however active

/** The session lifetime, in milliseconds. */
export function sessionTtlMs(): number {
  return env.SESSION_TTL_DAYS * DAY_MS;
}

/** We store only the hash. If the database leaks, the leaked values cannot be used as cookies. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string, userAgent: string | undefined) {
  // 32 random bytes = 256 bits: impossible to guess. base64url keeps it cookie-safe.
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionTtlMs());
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      userAgent: userAgent?.slice(0, 255) ?? null,
      expiresAt,
    },
  });
  return { token, maxAgeMs: sessionTtlMs() };
}

/**
 * Looks up the session AND its user fresh from the database on every call, so a demoted
 * role or a deactivated account takes effect on the very next request.
 * Returns null for anything invalid: unknown, revoked, expired, too old, or disabled user.
 */
export async function findValidSession(
  token: string,
): Promise<{ sessionId: string; user: AuthUser } | null> {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session) return null;

  const now = Date.now();
  if (session.revokedAt !== null) return null;
  if (session.expiresAt.getTime() <= now) return null;
  if (now - session.createdAt.getTime() > ABSOLUTE_MAX_MS) return null;
  if (!session.user.isActive) return null;

  // Sliding expiry: active users are not logged out mid-contest. Throttled so that
  // polling clients do not cause a database WRITE on every request.
  if (now - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    const newExpiry = Math.min(now + sessionTtlMs(), session.createdAt.getTime() + ABSOLUTE_MAX_MS);
    await prisma.session.update({
      where: { id: session.id },
      data: { lastUsedAt: new Date(now), expiresAt: new Date(newExpiry) },
    });
  }

  const { user } = session;
  return {
    sessionId: session.id,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      scholarNumber: user.scholarNumber,
      role: user.role,
    },
  };
}

/** Idempotent: revoking an unknown or already-revoked token does nothing. */
export async function revokeSession(token: string): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
