import { pino, type DestinationStream, type Logger } from "pino";
import { env } from "../config/env.js";

// Anything matching these paths is replaced with "[Redacted]" before it is written.
// Defence in depth: we do not log headers or bodies on purpose, but a future mistake
// like `log.info({ req })` must not leak a session cookie.
const REDACT_PATHS = [
  "authorization",
  "cookie",
  "password",
  "token",
  "*.authorization",
  "*.cookie",
  "*.password",
  "*.token",
  // Wildcards match exactly ONE level, so nested header objects need their own entries.
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
];

export function buildLogger(
  options: { level: string; pretty: boolean },
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level: options.level,
      redact: { paths: REDACT_PATHS, censor: "[Redacted]" },
      ...(options.pretty && !destination
        ? {
            transport: {
              target: "pino-pretty",
              options: { colorize: true, translateTime: "HH:MM:ss.l", ignore: "pid,hostname" },
            },
          }
        : {}),
    },
    destination,
  );
}

export const logger: Logger = buildLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === "development",
});
