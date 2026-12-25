/**
 * A minimal Judge0 HTTP client, written for the proof-of-concept measurements.
 * (Task 8 writes the real application client, informed by what these measurements show.)
 *
 * Judge0 API facts used here (v1.13.1):
 *  - create:  POST /submissions?base64_encoded=true  -> 201 { token }
 *  - read:    GET  /submissions/:token?base64_encoded=true&fields=*
 *  - batch:   POST /submissions/batch  { submissions: [...] }  and  GET /submissions/batch?tokens=a,b
 *  - memory_limit and stack_limit are in KILOBYTES; cpu_time_limit and wall_time_limit are in SECONDS.
 */

export interface Judge0Options {
  baseUrl: string;
  authHeader: string; // the header name configured as AUTHN_HEADER (default X-Auth-Token)
  authToken?: string | undefined;
  timeoutMs?: number;
}

export interface SubmissionInput {
  sourceCode: string;
  languageId: number;
  stdin?: string;
  cpuTimeLimit?: number;
  wallTimeLimit?: number;
  memoryLimitKb?: number;
  stackLimitKb?: number;
  maxFileSizeKb?: number;
  maxProcesses?: number;
  enableNetwork?: boolean;
}

export interface JudgeResult {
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
  exitCode: number | null;
  exitSignal: number | null;
}

/** Judge0 status ids. 1 and 2 mean "not finished yet". Note there is NO dedicated memory-limit status. */
export const STATUS = {
  IN_QUEUE: 1,
  PROCESSING: 2,
  ACCEPTED: 3,
  WRONG_ANSWER: 4,
  TIME_LIMIT_EXCEEDED: 5,
  COMPILATION_ERROR: 6,
  RUNTIME_SIGSEGV: 7,
  RUNTIME_SIGXFSZ: 8,
  RUNTIME_SIGFPE: 9,
  RUNTIME_SIGABRT: 10,
  RUNTIME_NZEC: 11,
  RUNTIME_OTHER: 12,
  INTERNAL_ERROR: 13,
  EXEC_FORMAT_ERROR: 14,
} as const;

export const isFinished = (statusId: number) => statusId > STATUS.PROCESSING;
export const isRuntimeError = (statusId: number) => statusId >= STATUS.RUNTIME_SIGSEGV && statusId <= STATUS.RUNTIME_OTHER;

export class Judge0Error extends Error {
  readonly httpStatus: number;
  readonly body: unknown;
  constructor(httpStatus: number, body: unknown, message?: string) {
    super(message ?? `Judge0 answered HTTP ${httpStatus}: ${JSON.stringify(body).slice(0, 300)}`);
    this.name = "Judge0Error";
    this.httpStatus = httpStatus;
    this.body = body;
  }
}

const toB64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const fromB64 = (value: unknown): string | null =>
  typeof value === "string" ? Buffer.from(value, "base64").toString("utf8") : null; // Buffer ignores the line breaks Judge0 inserts
const num = (value: unknown): number | null => {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
};

function toBody(input: SubmissionInput): Record<string, unknown> {
  return {
    source_code: toB64(input.sourceCode),
    language_id: input.languageId,
    ...(input.stdin !== undefined ? { stdin: toB64(input.stdin) } : {}),
    ...(input.cpuTimeLimit !== undefined ? { cpu_time_limit: input.cpuTimeLimit } : {}),
    ...(input.wallTimeLimit !== undefined ? { wall_time_limit: input.wallTimeLimit } : {}),
    ...(input.memoryLimitKb !== undefined ? { memory_limit: input.memoryLimitKb } : {}),
    ...(input.stackLimitKb !== undefined ? { stack_limit: input.stackLimitKb } : {}),
    ...(input.maxFileSizeKb !== undefined ? { max_file_size: input.maxFileSizeKb } : {}),
    ...(input.maxProcesses !== undefined ? { max_processes_and_or_threads: input.maxProcesses } : {}),
    ...(input.enableNetwork !== undefined ? { enable_network: input.enableNetwork } : {}),
  };
}

function parseResult(raw: Record<string, unknown>): JudgeResult {
  const status = (raw["status"] ?? {}) as { id?: number; description?: string };
  return {
    token: String(raw["token"] ?? ""),
    statusId: status.id ?? 0,
    statusDescription: status.description ?? "",
    stdout: fromB64(raw["stdout"]),
    stderr: fromB64(raw["stderr"]),
    compileOutput: fromB64(raw["compile_output"]),
    message: fromB64(raw["message"]),
    timeSeconds: num(raw["time"]),
    wallTimeSeconds: num(raw["wall_time"]),
    memoryKb: num(raw["memory"]),
    exitCode: num(raw["exit_code"]),
    exitSignal: num(raw["exit_signal"]),
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createJudge0Client(options: Judge0Options) {
  const base = options.baseUrl.replace(/\/+$/, "");

  async function request(method: string, path: string, body?: unknown, withAuth = true): Promise<unknown> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (withAuth && options.authToken) headers[options.authHeader] = options.authToken;
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      /* keep the raw text */
    }
    if (!response.ok) throw new Judge0Error(response.status, parsed);
    return parsed;
  }

  const create = async (input: SubmissionInput): Promise<string> => {
    const result = (await request("POST", "/submissions?base64_encoded=true&wait=false", toBody(input))) as { token: string };
    return result.token;
  };

  const get = async (token: string): Promise<JudgeResult> =>
    parseResult((await request("GET", `/submissions/${token}?base64_encoded=true&fields=*`)) as Record<string, unknown>);

  return {
    baseUrl: base,
    about: () => request("GET", "/about"),
    configInfo: () => request("GET", "/config_info"),
    languages: async () => (await request("GET", "/languages")) as { id: number; name: string }[],
    /** Same request as `about` but WITHOUT the auth token: proves the API refuses anonymous callers. */
    aboutAnonymous: () => request("GET", "/about", undefined, false),
    create,
    get,

    /** Creates up to MAX_SUBMISSION_BATCH_SIZE (default 20) submissions in one request. */
    async createBatch(inputs: SubmissionInput[]): Promise<{ token?: string; error?: unknown }[]> {
      const result = (await request("POST", "/submissions/batch?base64_encoded=true", { submissions: inputs.map(toBody) })) as Record<string, unknown>[];
      return result.map((item) => (typeof item["token"] === "string" ? { token: item["token"] } : { error: item }));
    },

    async getBatch(tokens: string[]): Promise<JudgeResult[]> {
      const result = (await request("GET", `/submissions/batch?tokens=${tokens.join(",")}&base64_encoded=true&fields=*`)) as { submissions: Record<string, unknown>[] };
      return result.submissions.map(parseResult);
    },

    /** Polls until the submission leaves the queue and finishes. */
    async waitFor(token: string, opts: { pollMs?: number; timeoutMs?: number } = {}): Promise<JudgeResult> {
      const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
      for (;;) {
        const result = await get(token);
        if (isFinished(result.statusId)) return result;
        if (Date.now() > deadline) throw new Error(`timed out waiting for submission ${token} (still status ${result.statusId})`);
        await sleep(opts.pollMs ?? 150);
      }
    },

    async run(input: SubmissionInput, opts: { pollMs?: number; timeoutMs?: number } = {}): Promise<JudgeResult> {
      const token = await create(input);
      return this.waitFor(token, opts);
    },

    /** For API-level checks (illegal options etc.): returns the HTTP status instead of throwing. */
    async tryCreate(input: SubmissionInput): Promise<{ httpStatus: number; token?: string; body: unknown }> {
      try {
        const token = await create(input);
        return { httpStatus: 201, token, body: { token } };
      } catch (error) {
        if (error instanceof Judge0Error) return { httpStatus: error.httpStatus, body: error.body };
        throw error;
      }
    },
  };
}

export type Judge0Client = ReturnType<typeof createJudge0Client>;
