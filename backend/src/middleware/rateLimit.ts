import { rateLimit } from "express-rate-limit";
import { AppError } from "../lib/errors.js";

/**
 * Per-IP limiter. The counters live in this process's memory, which is correct while we run ONE
 * API instance. With several instances each would count separately, so Task 9/17 moves the
 * counters into Redis. NOTE: behind a reverse proxy Express must be told to trust it
 * ("trust proxy", Task 18); otherwise every user shares the proxy's IP and gets limited together.
 */
export function createRateLimiter(options: { limit: number; windowMs: number; message: string }) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, "RATE_LIMITED", options.message)),
  });
}
