import type { z } from "zod";
import { AppError } from "./errors.js";

/**
 * Validates untrusted input (a request body) against a Zod schema.
 * On failure throws a 400 AppError listing which fields are wrong.
 * Never trust req.body without passing it through here.
 */
export function parseBody<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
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
