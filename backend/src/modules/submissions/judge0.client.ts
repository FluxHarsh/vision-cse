import { env } from "../../config/env.js";
import type { Language } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";

/**
 * Production Judge0 CE HTTP client (v1.13.1).
 * - Resolves language IDs dynamically from /languages (never hardcoded).
 * - Supports batch submission creation with callback_url and polling for reconciliation.
 * - Throws retryable Judge0QueueFullError on HTTP 503.
 */

const LANGUAGE_PATTERNS: Record<Language, RegExp> = {
  CPP: /^C\+\+ \(GCC/i,
  JAVA: /^Java \(OpenJDK/i,
  PYTHON: /^Python \(3/i,
  JAVASCRIPT: /^JavaScript \(Node/i,
};

export interface Judge0SubmissionPayload {
  sourceCode: string;
  language: Language;
  stdin: string;
  cpuTimeLimitSec: number;
  wallTimeLimitSec: number;
  memoryLimitKb: number;
  stackLimitKb?: number;
  maxFileSizeKb?: number;
  callbackUrl?: string;
}

export interface Judge0DecodedResult {
  token: string;
  statusId: number;
  statusDescription: string;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  message: string | null;
  timeSeconds: number | null;
  wallTimeSeconds: number | null;
  memoryKb: number | null;
}

export class Judge0HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly retryable: boolean;

  constructor(status: number, body: unknown, message?: string) {
    super(message ?? `Judge0 returned HTTP ${status}`);
    this.name = "Judge0HttpError";
    this.status = status;
    this.body = body;
    this.retryable = status === 503 || status === 502 || status === 504 || status === 429;
  }
}

const toB64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");
const fromB64 = (value: unknown): string | null =>
  typeof value === "string" ? Buffer.from(value, "base64").toString("utf8") : null;
const toNum = (value: unknown): number | null => {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

export function decodeJudge0Payload(raw: Record<string, unknown>): Judge0DecodedResult {
  const status = (raw["status"] ?? {}) as { id?: number; description?: string };
  return {
    token: String(raw["token"] ?? ""),
    statusId: status.id ?? 0,
    statusDescription: String(status.description ?? ""),
    stdout: fromB64(raw["stdout"]),
    stderr: fromB64(raw["stderr"]),
    compileOutput: fromB64(raw["compile_output"]),
    message: fromB64(raw["message"]),
    timeSeconds: toNum(raw["time"]),
    wallTimeSeconds: toNum(raw["wall_time"]),
    memoryKb: toNum(raw["memory"]),
  };
}

let cachedLanguageIds: Record<Language, number> | undefined;

export function resetJudge0LanguageCache(): void {
  cachedLanguageIds = undefined;
}

function assertConfigured(): string {
  if (!env.JUDGE0_URL) {
    throw new AppError(503, "JUDGE0_NOT_CONFIGURED", "Code execution engine is not configured.");
  }
  return env.JUDGE0_URL.replace(/\/+$/, "");
}

async function judge0Request(method: string, path: string, body?: unknown): Promise<unknown> {
  const baseUrl = assertConfigured();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (env.JUDGE0_AUTH_TOKEN) {
    headers[env.JUDGE0_AUTH_HEADER] = env.JUDGE0_AUTH_TOKEN;
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(env.JUDGE0_TIMEOUT_MS),
  });

  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    /* keep raw text */
  }

  if (!response.ok) {
    throw new Judge0HttpError(response.status, parsed);
  }
  return parsed;
}

export async function getJudge0LanguageIds(): Promise<Record<Language, number>> {
  if (cachedLanguageIds) return cachedLanguageIds;

  const list = (await judge0Request("GET", "/languages")) as { id: number; name: string }[];
  const resolved = {} as Record<Language, number>;

  for (const lang of Object.keys(LANGUAGE_PATTERNS) as Language[]) {
    const pattern = LANGUAGE_PATTERNS[lang];
    const matches = list.filter((entry) => pattern.test(entry.name));
    if (matches.length === 0) {
      throw new AppError(503, "JUDGE0_LANGUAGE_MISSING", `Judge0 does not provide language ${lang}.`);
    }
    // Choose the latest version (highest id among matching entries).
    const latest = matches.reduce((best, cur) => (cur.id > best.id ? cur : best));
    resolved[lang] = latest.id;
  }

  cachedLanguageIds = resolved;
  return resolved;
}

function encodeSubmission(payload: Judge0SubmissionPayload, languageId: number): Record<string, unknown> {
  return {
    source_code: toB64(payload.sourceCode),
    language_id: languageId,
    stdin: toB64(payload.stdin),
    cpu_time_limit: payload.cpuTimeLimitSec,
    wall_time_limit: payload.wallTimeLimitSec,
    memory_limit: payload.memoryLimitKb,
    ...(payload.stackLimitKb !== undefined ? { stack_limit: payload.stackLimitKb } : {}),
    ...(payload.maxFileSizeKb !== undefined ? { max_file_size: payload.maxFileSizeKb } : {}),
    ...(payload.callbackUrl ? { callback_url: payload.callbackUrl } : {}),
    enable_network: false,
  };
}

export async function createJudge0Batch(
  payloads: Judge0SubmissionPayload[],
): Promise<{ token?: string; error?: unknown }[]> {
  if (payloads.length === 0) return [];
  const languageIds = await getJudge0LanguageIds();
  const submissions = payloads.map((p) => encodeSubmission(p, languageIds[p.language]));
  const result = (await judge0Request("POST", "/submissions/batch?base64_encoded=true", {
    submissions,
  })) as Record<string, unknown>[];

  return result.map((item) => (typeof item["token"] === "string" ? { token: item["token"] } : { error: item }));
}

export async function getJudge0Batch(tokens: string[]): Promise<Judge0DecodedResult[]> {
  if (tokens.length === 0) return [];
  const result = (await judge0Request(
    "GET",
    `/submissions/batch?tokens=${encodeURIComponent(tokens.join(","))}&base64_encoded=true&fields=*`,
  )) as { submissions: Record<string, unknown>[] };

  return (result.submissions ?? [])
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    .map(decodeJudge0Payload);
}

export async function getJudge0Submission(token: string): Promise<Judge0DecodedResult> {
  const result = (await judge0Request(
    "GET",
    `/submissions/${encodeURIComponent(token)}?base64_encoded=true&fields=*`,
  )) as Record<string, unknown>;
  return decodeJudge0Payload(result);
}

export async function checkJudge0Health(): Promise<{ ok: boolean; version?: string; error?: string }> {
  try {
    const about = (await judge0Request("GET", "/about")) as { version?: string };
    return { ok: true, version: about.version ?? "unknown" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
