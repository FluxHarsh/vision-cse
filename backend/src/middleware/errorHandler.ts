import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";

// Errors thrown by Express's JSON body parser carry a `status` and a `type`.
const KNOWN_PARSER_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  "entity.parse.failed": { status: 400, code: "INVALID_JSON", message: "Request body is not valid JSON." },
  "entity.too.large": { status: 413, code: "PAYLOAD_TOO_LARGE", message: "Request body is too large." },
};

function readClientHttpError(err: unknown): { status: number; type: string | undefined } | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  if (!("status" in err) || typeof err.status !== "number") return undefined;
  if (err.status < 400 || err.status >= 500) return undefined;
  const type = "type" in err && typeof err.type === "string" ? err.type : undefined;
  return { status: err.status, type };
}

function send(
  req: Request,
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  res.status(status).json({
    error: { code, message, requestId: req.id, ...(details !== undefined ? { details } : {}) },
  });
}

/**
 * The ONLY place errors become HTTP responses. Must have exactly 4 parameters:
 * that is how Express recognises an error handler.
 */
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  // If a response is already partly sent we cannot send JSON. Let Express close the connection.
  if (res.headersSent) {
    req.log.error({ err }, "error after response had started");
    next(err);
    return;
  }

  if (err instanceof AppError) {
    if (err.status >= 500) req.log.error({ err }, "application error");
    send(req, res, err.status, err.code, err.message, err.details);
    return;
  }

  const clientError = readClientHttpError(err);
  if (clientError) {
    const known = clientError.type ? KNOWN_PARSER_ERRORS[clientError.type] : undefined;
    if (known) {
      send(req, res, known.status, known.code, known.message);
    } else {
      send(req, res, clientError.status, "BAD_REQUEST", "Bad request.");
    }
    return;
  }

  // Anything else is a BUG. Log everything (with stack) for us, tell the client nothing.
  req.log.error({ err }, "unhandled error");
  send(req, res, 500, "INTERNAL_ERROR", "Something went wrong.");
}
