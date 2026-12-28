import { z } from "zod";
import { AppError } from "./errors.js";

/**
 * Validates untrusted input against a Zod schema. On failure throws a 400 AppError that lists
 * which fields are wrong. Never trust req.body, req.params or req.query without passing them
 * through one of these.
 */
function parseInput<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Request validation failed.",
      result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
  return result.data;
}

export const parseBody = parseInput;
export const parseParams = parseInput;
export const parseQuery = parseInput;

// ---- Reusable field types -------------------------------------------------------------------

/** Trimmed text with length limits. Rejects NUL characters: Postgres TEXT cannot store them (it would be a 500). */
export const boundedText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !value.includes("\u0000"), { message: "must not contain NUL characters" });

/**
 * A moment in time as ISO 8601 WITH an explicit offset ("2026-12-28T18:00:00+05:30" or "...Z").
 * A time without an offset is rejected, so the server's own timezone can never change the result.
 */
export const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const uuidParam = z.object({ id: z.uuid() });
