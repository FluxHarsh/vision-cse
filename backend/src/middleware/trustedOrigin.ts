import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-based login. Browsers ALWAYS attach an Origin header to cross-site
 * POST/PUT/PATCH/DELETE requests and page scripts cannot forge it. So for state-changing
 * requests we require an Origin that is on our allow-list (the same list as CORS).
 * Non-browser clients (curl, Postman) must send the header explicitly.
 * Server-to-server routes (e.g. the Judge0 webhook, Task 8) are mounted OUTSIDE this check
 * and protect themselves with a secret instead.
 */
export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }
  const origin = req.get("origin");
  if (!origin || !env.CORS_ORIGINS.includes(origin)) {
    next(new AppError(403, "FORBIDDEN_ORIGIN", "Request origin is not allowed."));
    return;
  }
  next();
}
