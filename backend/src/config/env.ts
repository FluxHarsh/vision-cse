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

    // --- Database (Task 2) ---
    DATABASE_URL: z
      .string()
      .refine((value) => /^postgres(ql)?:\/\//.test(value), {
        message: "must be a PostgreSQL connection string starting with postgresql://",
      }),
    // Max connections in THIS process's pool. All API instances together must stay
    // below Postgres's max_connections (default 100, shared with the events database).
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    // --- Authentication (Task 3) ---
    // The OAuth client ID is PUBLIC (it is visible in the browser), not a secret.
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    STUDENT_EMAIL_DOMAIN: z
      .string()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, { message: "must be a domain like stu.manit.ac.in" })
      .default("stu.manit.ac.in"),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(10),
    // Use "none" only when frontend (e.g. arena.visioncse.in) and backend (e.g. *.onrender.com)
    // are on different root domains. Keep "lax" when using a custom domain like api.arena.visioncse.in.
    COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
    COOKIE_DOMAIN: z.string().min(1).optional(),

    // --- Object storage for test data (Task 5). Any S3-compatible service: Cloudflare R2 in
    // production, MinIO on your laptop. Optional in development (test-case routes answer 503
    // until set); required in production.
    S3_ENDPOINT: z.url().optional(), // R2: https://<account-id>.r2.cloudflarestorage.com
    S3_REGION: z.string().min(1).default("auto"), // R2 uses "auto"; real AWS S3 needs the bucket's region
    S3_BUCKET: z.string().min(3).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"), // MinIO needs true
    UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

    // Test-data limits (decision D35, provisional: tune after the Judge0 measurements in Task 7).
    TESTCASE_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(1_073_741_824).default(10 * 1024 * 1024),
    TESTCASE_MAX_PER_PROBLEM: z.coerce.number().int().min(1).max(1000).default(100),
    TESTCASE_MAX_TOTAL_BYTES: z.coerce.number().int().min(1024).max(2_000_000_000).default(200 * 1024 * 1024),

    // --- Redis (Tasks 9 & 10: BullMQ queue, leaderboard, cache) ---
    REDIS_URL: z
      .string()
      .refine((value) => /^rediss?:\/\//.test(value), {
        message: "must be a Redis connection string starting with redis:// or rediss://",
      })
      .optional(),

    // --- Code execution provider switch ("judge0" | "onlinecompiler") ---
    EXECUTION_PROVIDER: z.enum(["judge0", "onlinecompiler"]).default("judge0"),

    // --- Judge0 (Tasks 8 & 9, kept intact for future migration) ---
    JUDGE0_URL: z.url().optional(),
    JUDGE0_AUTH_TOKEN: z.string().min(1).optional(),
    JUDGE0_AUTH_HEADER: z.string().min(1).default("X-Auth-Token"),
    JUDGE0_BATCH_SIZE: z.coerce.number().int().min(1).max(20).default(20),
    JUDGE0_CALLBACK_BASE_URL: z.url().optional(),
    JUDGE0_WEBHOOK_SECRET: z.string().min(16).optional(),
    JUDGE0_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),

    // --- OnlineCompiler.io (https://onlinecompiler.io/docs) ---
    ONLINECOMPILER_URL: z.url().default("https://api.onlinecompiler.io"),
    ONLINECOMPILER_API_KEY: z.string().min(1).optional(),
    ONLINECOMPILER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(20_000),
    ONLINECOMPILER_CPP_COMPILER: z.string().min(1).optional(),
    ONLINECOMPILER_JAVA_COMPILER: z.string().min(1).optional(),
    ONLINECOMPILER_PYTHON_COMPILER: z.string().min(1).optional(),
    ONLINECOMPILER_JS_COMPILER: z.string().min(1).optional(),

    // --- Submission pipeline & reliability (Tasks 8 & 9) ---
    SUBMISSION_MAX_SOURCE_BYTES: z.coerce.number().int().min(1024).max(512 * 1024).default(64 * 1024),
    SUBMISSION_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(10),
    QUEUE_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(4),
    RECONCILER_INTERVAL_MS: z.coerce.number().int().min(5000).max(600_000).default(60_000),
    RECONCILER_STUCK_AFTER_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(120_000),
    WORKERS_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),

    // --- Anti-cheat & monitoring (Tasks 15 & 16) ---
    INTEGRITY_EVENT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(30),
    METRICS_TOKEN: z.string().min(16).optional(),
  })
  .superRefine((value, ctx) => {
    // In production we refuse to guess.
    if (value.NODE_ENV === "production") {
      if (value.CORS_ORIGINS.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["CORS_ORIGINS"],
          message: "is required when NODE_ENV=production",
        });
      }
      for (const name of [
        "GOOGLE_CLIENT_ID",
        "S3_BUCKET",
        "S3_ACCESS_KEY_ID",
        "S3_SECRET_ACCESS_KEY",
        "REDIS_URL",
      ] as const) {
        if (!value[name]) {
          ctx.addIssue({ code: "custom", path: [name], message: "is required when NODE_ENV=production" });
        }
      }
      if (value.EXECUTION_PROVIDER === "judge0") {
        for (const name of ["JUDGE0_URL", "JUDGE0_WEBHOOK_SECRET"] as const) {
          if (!value[name]) {
            ctx.addIssue({ code: "custom", path: [name], message: "is required when NODE_ENV=production" });
          }
        }
      } else if (!value.ONLINECOMPILER_API_KEY) {
        ctx.addIssue({
          code: "custom",
          path: ["ONLINECOMPILER_API_KEY"],
          message: "is required when EXECUTION_PROVIDER=onlinecompiler in production",
        });
      }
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
