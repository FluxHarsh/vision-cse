import type { NextFunction, Request, Response } from "express";

/**
 * Logs one line per request when it ends: method, path, status, duration.
 * We log req.path (no query string) because query strings can carry tokens.
 * We never log headers or bodies (cookies, passwords, source code).
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = performance.now();
  const { method, path } = req;

  res.on("close", () => {
    const durationMs = Math.round((performance.now() - startedAt) * 10) / 10;
    const completed = res.writableFinished;
    const status = res.statusCode;
    const fields = { method, path, status, durationMs };

    if (!completed) {
      req.log.warn(fields, "request aborted by client");
    } else if (status >= 500) {
      req.log.error(fields, "request completed");
    } else if (status >= 400) {
      req.log.warn(fields, "request completed");
    } else {
      req.log.info(fields, "request completed");
    }
  });

  next();
}
