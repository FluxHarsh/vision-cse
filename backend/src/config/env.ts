import { z } from "zod";

const DEV_DEFAULT_CORS_ORIGIN = "http://localhost:5173";

/** An origin is scheme + host (+ port) with no path and no trailing slash. */
function isValidOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    // Comma-separated list of browser origins allowed to call this API.
    CORS_ORIGINS: z
      .string()
      .optional()
      .transform((value) =>
        (value ?? "")
          .split(",")
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0),
      )
      .refine((origins) => origins.every(isValidOrigin), {
        message:
          "must be a comma-separated list of origins like https://example.com (no path, no trailing slash, no '*')",
      }),
  })
  .superRefine((value, ctx) => {
    // In production we refuse to guess which websites may call the API.
    if (value.NODE_ENV === "production" && value.CORS_ORIGINS.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["CORS_ORIGINS"],
        message: "is required when NODE_ENV=production",
      });
    }
  })
  .transform((value) => ({
    ...value,
    CORS_ORIGINS: value.CORS_ORIGINS.length > 0 ? value.CORS_ORIGINS : [DEV_DEFAULT_CORS_ORIGIN],
  }));

export type Env = z.infer<typeof envSchema>;

/**
 * Pure function: validates a set of variables and returns typed config.
 * Throws one Error that lists EVERY problem (not just the first), so you fix them in one go.
 */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}

function loadOrExit(): Env {
  try {
    return loadEnv(process.env);
  } catch (error) {
    // Fail fast with a readable message instead of booting in a half-broken state.
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

export const env: Env = loadOrExit();
