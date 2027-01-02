import type { Language } from "../../generated/prisma/enums.js";
import { env } from "../../config/env.js";
import { withTimeout } from "../../lib/timeout.js";
import { JUDGE0_STATUS } from "./verdict.js";

/**
 * OnlineCompiler.io REST client (https://onlinecompiler.io/docs).
 *
 * Used when EXECUTION_PROVIDER=onlinecompiler. Existing Judge0 files are kept
 * completely untouched so you can switch back with a single env var change.
 */

export const ONLINECOMPILER_LANGUAGE_IDS: Record<Language, string> = {
  CPP: "g++-15",
  JAVA: "openjdk-25",
  PYTHON: "python-3.14",
  JAVASCRIPT: "nodejs",
};

export interface OnlineCompilerRawResponse {
  output?: string;
  error?: string;
  status?: string;
  exit_code?: number;
  signal?: string | null;
  // OnlineCompiler returns time (seconds) and memory (KB) as numeric strings (e.g. "0.0330", "14308").
  time?: number | string;
  memory?: number | string;
  detail?: string;
  message?: string;
}

function toFiniteNumber(value: number | string | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export interface NormalizedExecutionResult {
  statusId: number;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  message: string | null;
  timeSeconds: number | null;
  memoryKb: number | null;
}

export class OnlineCompilerHttpError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(status: number, body: string, message?: string) {
    super(message ?? `OnlineCompiler API request failed with HTTP ${status}: ${body.slice(0, 200)}`);
    this.name = "OnlineCompilerHttpError";
    this.status = status;
    // Retry on rate-limit (429), timeout (408), or transient server errors (5xx).
    this.retryable = status === 429 || status === 408 || status >= 500;
  }
}

function getBaseUrl(): string {
  return (env.ONLINECOMPILER_URL ?? "https://api.onlinecompiler.io").replace(/\/+$/, "");
}

function getAuthHeaders(): Record<string, string> {
  if (!env.ONLINECOMPILER_API_KEY) {
    throw new OnlineCompilerHttpError(503, "", "ONLINECOMPILER_API_KEY is not configured");
  }
  return {
    Authorization: env.ONLINECOMPILER_API_KEY,
    "Content-Type": "application/json",
  };
}

function getCompilerSlug(language: Language): string {
  switch (language) {
    case "CPP":
      return env.ONLINECOMPILER_CPP_COMPILER ?? ONLINECOMPILER_LANGUAGE_IDS.CPP;
    case "JAVA":
      return env.ONLINECOMPILER_JAVA_COMPILER ?? ONLINECOMPILER_LANGUAGE_IDS.JAVA;
    case "PYTHON":
      return env.ONLINECOMPILER_PYTHON_COMPILER ?? ONLINECOMPILER_LANGUAGE_IDS.PYTHON;
    case "JAVASCRIPT":
      return env.ONLINECOMPILER_JS_COMPILER ?? ONLINECOMPILER_LANGUAGE_IDS.JAVASCRIPT;
  }
}

function mapResponseToStatusId(
  data: OnlineCompilerRawResponse,
  timeLimitSec: number,
  memoryLimitKb: number,
): { statusId: number; isCompileError: boolean } {
  const statusText = (data.status ?? "").toLowerCase();
  const errText = (data.error ?? "").toLowerCase();

  // Compile error detection
  if (
    statusText.includes("compil") ||
    errText.includes("compilation failed") ||
    errText.includes("syntaxerror:") ||
    (data.exit_code !== 0 &&
      (errText.includes("error:") || errText.includes("undefined reference")) &&
      !data.output)
  ) {
    return { statusId: JUDGE0_STATUS.COMPILATION_ERROR, isCompileError: true };
  }

  // Time limit exceeded
  const timeSec = toFiniteNumber(data.time);
  if (
    statusText.includes("timeout") ||
    statusText.includes("time limit") ||
    errText.includes("time limit") ||
    errText.includes("timed out") ||
    (timeSec !== null && timeSec > timeLimitSec)
  ) {
    return { statusId: JUDGE0_STATUS.TIME_LIMIT_EXCEEDED, isCompileError: false };
  }

  // Memory limit exceeded (OnlineCompiler returns memory in KB)
  const memKb = toFiniteNumber(data.memory);
  if (
    statusText.includes("memory") ||
    errText.includes("memoryerror") ||
    errText.includes("out of memory") ||
    (memKb !== null && memKb > memoryLimitKb)
  ) {
    return { statusId: JUDGE0_STATUS.RUNTIME_OTHER, isCompileError: false };
  }

  // Clean run
  if (data.exit_code === 0 && (statusText === "" || statusText === "success" || statusText === "ok")) {
    return { statusId: JUDGE0_STATUS.ACCEPTED, isCompileError: false };
  }

  // Non-zero exit -> runtime error
  if (typeof data.exit_code === "number" && data.exit_code !== 0) {
    return { statusId: JUDGE0_STATUS.RUNTIME_NZEC, isCompileError: false };
  }

  // Unknown non-success status
  if (statusText.includes("error") || statusText.includes("fail")) {
    return { statusId: JUDGE0_STATUS.RUNTIME_OTHER, isCompileError: false };
  }

  return { statusId: JUDGE0_STATUS.ACCEPTED, isCompileError: false };
}

/**
 * Executes a single program synchronously via OnlineCompiler.io.
 * Normalized into the same status/output structure our verdict engine uses.
 */
export async function runOnlineCompiler(params: {
  sourceCode: string;
  language: Language;
  stdin: string;
  cpuTimeLimitSec: number;
  memoryLimitKb: number;
}): Promise<NormalizedExecutionResult> {
  const url = `${getBaseUrl()}/api/run-code-sync/`;
  const response = await withTimeout(
    fetch(url, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        compiler: getCompilerSlug(params.language),
        code: params.sourceCode,
        input: params.stdin,
      }),
    }),
    env.ONLINECOMPILER_TIMEOUT_MS,
    "OnlineCompiler execution",
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new OnlineCompilerHttpError(response.status, text);
  }

  const data = (await response.json()) as OnlineCompilerRawResponse;
  const { statusId, isCompileError } = mapResponseToStatusId(
    data,
    params.cpuTimeLimitSec,
    params.memoryLimitKb,
  );

  const memoryKb = toFiniteNumber(data.memory);
  const timeSeconds = toFiniteNumber(data.time);
  const rawError = data.error?.trim() ? data.error : null;

  return {
    statusId,
    stdout: data.output ?? null,
    stderr: isCompileError ? null : rawError,
    compileOutput: isCompileError ? rawError : null,
    message: data.message ?? data.detail ?? null,
    timeSeconds,
    memoryKb,
  };
}

export async function checkOnlineCompilerHealth(): Promise<{ ok: boolean; error?: string }> {
  if (!env.ONLINECOMPILER_API_KEY) {
    return { ok: false, error: "ONLINECOMPILER_API_KEY not configured" };
  }
  try {
    const response = await withTimeout(
      fetch(`${getBaseUrl()}/api/run-code-sync/`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          compiler: getCompilerSlug("PYTHON"),
          code: "print('ok')",
          input: "",
        }),
      }),
      10_000,
      "OnlineCompiler health check",
    );
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "unreachable" };
  }
}
