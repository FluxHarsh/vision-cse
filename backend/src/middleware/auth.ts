import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../lib/errors.js";
import type { Role } from "../generated/prisma/enums.js";
import { clearSessionCookie, readSessionToken } from "../modules/auth/cookie.js";
import { findValidSession } from "../modules/auth/session.service.js";
import type { AuthUser } from "../modules/auth/auth.types.js";

const UNAUTHENTICATED = () => new AppError(401, "UNAUTHENTICATED", "You must be logged in.");

/** Requires a valid session cookie. Sets req.user. Answers 401 otherwise. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = readSessionToken(req);
  if (!token) throw UNAUTHENTICATED();

  const found = await findValidSession(token);
  if (!found) {
    clearSessionCookie(res); // drop the stale cookie so the browser stops sending it
    throw UNAUTHENTICATED();
  }

  req.user = found.user;
  req.sessionId = found.sessionId;
  next();
}

/**
 * Requires login AND one of the given roles. Login is included on purpose, so a route
 * can never be "role-protected but forgot to require login".
 *   router.get("/x", ...requireRole("ADMIN"), handler)
 */
export function requireRole(...allowed: Role[]): RequestHandler[] {
  const checkRole: RequestHandler = (req, _res, next) => {
    if (!req.user || !allowed.includes(req.user.role)) {
      next(new AppError(403, "FORBIDDEN", "You do not have access to this resource."));
      return;
    }
    next();
  };
  return [requireAuth, checkRole];
}

/** For handlers behind requireAuth: returns the user, or throws if the middleware was forgotten. */
export function getAuthUser(req: Request): AuthUser {
  if (!req.user) throw UNAUTHENTICATED();
  return req.user;
}
