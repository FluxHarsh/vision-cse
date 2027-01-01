import { parseCookie } from "cookie";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";

export const SESSION_COOKIE_NAME = "arena_session"; // does not clash with events-backend's vcse_* cookies

// The cookie is sent only to Arena routes, never to /api/v1/events or the rest of the site.
const COOKIE_PATH = "/api/v1/arena";

const baseOptions = {
  httpOnly: true, // JavaScript on the page cannot read it, so XSS cannot steal it
  secure: env.NODE_ENV === "production", // only over HTTPS in production
  sameSite: env.COOKIE_SAME_SITE, // "lax" for same-site (*.visioncse.in), "none" for cross-site (*.onrender.com)
  path: COOKIE_PATH,
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
};

export function readSessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const value = parseCookie(header)[SESSION_COOKIE_NAME];
  // Our tokens are 43 characters. Reject absurd values before doing any work with them.
  return value && value.length <= 128 ? value : undefined;
}

export function setSessionCookie(res: Response, token: string, maxAgeMs: number): void {
  res.cookie(SESSION_COOKIE_NAME, token, { ...baseOptions, maxAge: maxAgeMs });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, baseOptions);
}
