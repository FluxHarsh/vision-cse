import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { parseBody } from "../../lib/validate.js";
import { getAuthUser, requireAuth } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import type { AuthUser } from "./auth.types.js";
import { loginWithGoogle } from "./auth.service.js";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./cookie.js";
import { verifyGoogleCredential } from "./google.js";
import { createSession, revokeSession } from "./session.service.js";

export const authRouter = Router();

const googleLoginBody = z.object({
  // A Google ID token is a JWT of roughly 1 to 2 KB. The cap rejects absurd input early.
  credential: z.string().min(20).max(4096),
});

const loginLimiter = createRateLimiter({
  limit: env.LOGIN_RATE_LIMIT_PER_MINUTE,
  windowMs: 60_000,
  message: "Too many login attempts. Please wait a minute and try again.",
});

authRouter.post("/auth/google", loginLimiter, async (req, res) => {
  const { credential } = parseBody(googleLoginBody, req.body);

  let identity;
  try {
    identity = await verifyGoogleCredential(credential);
  } catch (error) {
    // The client only sees a generic message; we keep the real reason in OUR logs.
    if (error instanceof AppError) req.log.warn({ code: error.code, cause: error.cause }, "google credential rejected");
    throw error;
  }

  const user = await loginWithGoogle(identity, env.STUDENT_EMAIL_DOMAIN);
  const session = await createSession(user.id, req.get("user-agent"));
  setSessionCookie(res, session.token, session.maxAgeMs);

  req.log.info({ userId: user.id, role: user.role }, "login success");
  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      scholarNumber: user.scholarNumber,
      role: user.role,
    } satisfies AuthUser,
  });
});

// Logout never fails: no cookie, an unknown cookie or an expired session all end the same way.
authRouter.post("/auth/logout", async (req, res) => {
  const token = readSessionToken(req);
  if (token) await revokeSession(token);
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: getAuthUser(req) });
});
