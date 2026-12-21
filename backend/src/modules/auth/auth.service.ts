import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import type { User } from "../../generated/prisma/client.js";
import { isStudentEmail, normalizeEmail, scholarNumberFromEmail } from "./emailPolicy.js";
import type { GoogleIdentity } from "./googleVerifier.js";

const NOT_ALLOWED = () =>
  new AppError(403, "ACCOUNT_NOT_ALLOWED", "This Google account is not allowed to use Arena.");

/** Prisma reports a violated UNIQUE constraint with error code P2002. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

/**
 * Decides who may log in, and returns their user row (creating or linking it if needed).
 * `identity` has ALREADY been cryptographically verified; this function applies OUR policy:
 *
 *  1. Known Google account (matched by `sub`)            -> log in.
 *  2. Pre-created row with the same email, not yet linked -> link it (how admins are onboarded).
 *  3. Row with that email already linked to ANOTHER Google account -> refuse (never auto-relink).
 *  4. No row, and the email belongs to the student domain -> create a STUDENT.
 *  5. Anything else                                        -> refuse.
 */
export async function loginWithGoogle(identity: GoogleIdentity, studentDomain: string): Promise<User> {
  const email = normalizeEmail(identity.email);
  let user = await prisma.user.findUnique({ where: { googleSub: identity.sub } });

  if (!user) {
    const existing = await prisma.user.findUnique({ where: { email } });

    if (existing) {
      if (existing.googleSub !== null) throw NOT_ALLOWED(); // rule 3
      // Rule 2. `googleSub: null` in the WHERE makes this safe if two logins race.
      const linked = await prisma.user.updateMany({
        where: { id: existing.id, googleSub: null },
        data: { googleSub: identity.sub },
      });
      if (linked.count === 0) throw NOT_ALLOWED();
      user = await prisma.user.findUniqueOrThrow({ where: { id: existing.id } });
    } else if (isStudentEmail(email, studentDomain) && identity.hd?.toLowerCase() === studentDomain.toLowerCase()) {
      // Rule 4. Both the email domain AND Google's `hd` claim must match.
      try {
        user = await prisma.user.create({
          data: {
            googleSub: identity.sub,
            email,
            name: identity.name,
            scholarNumber: scholarNumberFromEmail(email, studentDomain),
          },
        });
      } catch (error) {
        // Two first-time logins at once: the unique constraint stopped the second insert.
        if (!isUniqueViolation(error)) throw error;
        user = await prisma.user.findUnique({ where: { googleSub: identity.sub } });
        if (!user) throw error;
      }
    } else {
      throw NOT_ALLOWED(); // rule 5
    }
  }

  if (!user.isActive) {
    throw new AppError(403, "ACCOUNT_DISABLED", "This account has been disabled.");
  }

  return prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date(), ...(identity.name && identity.name !== user.name ? { name: identity.name } : {}) },
  });
}
