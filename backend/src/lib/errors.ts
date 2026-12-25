/**
 * An EXPECTED error: something a client can cause (bad input, not found, forbidden).
 * The message is written for the client, so it must never contain secrets or internals.
 * Anything that is NOT an AppError is treated as a bug and answered with a generic 500.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
