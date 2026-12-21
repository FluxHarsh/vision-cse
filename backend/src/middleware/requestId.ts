import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../lib/logger.js";

/**
 * Gives every request a server-generated ID.
 * We deliberately IGNORE any X-Request-Id sent by the client: a client could
 * send a huge or malicious value, or reuse another request's ID to confuse our logs.
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  req.id = randomUUID();
  req.log = logger.child({ requestId: req.id });
  res.setHeader("X-Request-Id", req.id);
  next();
}
