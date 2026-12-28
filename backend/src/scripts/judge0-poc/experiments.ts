import { allCases, CPU_BURN_CPP, helloSource, LANGUAGE_KEYS, LANGUAGE_PATTERNS, READ_ALL_STDIN_PYTHON, writeBytesPython, type Case, type LanguageKey, type Verdict } from "./cases.js";
import { Judge0Error, STATUS, type Judge0Client, type JudgeResult, type SubmissionInput } from "./client.js";

export type Languages = Record<LanguageKey, { id: number; name: string } | undefined>;
export const MB = 1024 * 1024;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? NaN : (sorted[Math.floor((sorted.length - 1) / 2)] ?? NaN) / 2 + (sorted[Math.ceil((sorted.length - 1) / 2)] ?? NaN) / 2;
};
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? NaN : (sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN);
};
const round = (n: number, digits = 3) => (Number.isFinite(n) ? Number(n.toFixed(digits)) : n);
const errText = (error: unknown) => (error instanceof Judge0Error ? `HTTP ${error.httpStatus} ${JSON.stringify(error.body).slice(0, 200)}` : error instanceof Error ? error.message : String(error));

/** "C++ (GCC 9.2.0)" -> [9,2,0] so that the newest installed version is chosen when a release ships several. */
const versionOf = (name: string) => (/(\d+(?:\.\d+)*)/.exec(name)?.[1] ?? "0").split(".").map(Number);
const compareVersions = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

export async function pickLanguages(client: Judge0Client): Promise<{ chosen: Languages; all: { id: number; name: string }[] }> {
  const all = await client.languages();
  const chosen = {} as Languages;
  for (const key of LANGUAGE_KEYS) {
    const matches = all.filter((language) => LANGUAGE_PATTERNS[key].test(language.name));
    chosen[key] = matches.sort((a, b) => compareVersions(versionOf(a.name), versionOf(b.name))).at(-1);
  }
  return { chosen, all };
}

// ---- 1. The test cases (correctness, limits, sandbox) -----------------------------------------------

export interface CaseOutcome {
  caseId: string;
  title: string;
  group: Case["group"];
  language: string;
  verdict: Verdict;
  httpMs: number;
}

export async function runCases(client: Judge0Client, languages: Languages, options: { skipStress?: boolean; only?: string[]; onProgress?: (line: string) => void } = {}): Promise<CaseOutcome[]> {
  const outcomes: CaseOutcome[] = [];
  for (const testCase of allCases()) {
    if (options.only && !options.only.some((part) => testCase.id.includes(part))) continue;
    const language = languages[testCase.language];
    if (!language) {
      outcomes.push({ caseId: testCase.id, title: testCase.title, group: testCase.group, language: testCase.language, verdict: { verdict: "FAIL", note: "no matching language installed on this Judge0" }, httpMs: 0 });
      continue;
    }
    if (testCase.stress && options.skipStress) {
      outcomes.push({ caseId: testCase.id, title: testCase.title, group: testCase.group, language: language.name, verdict: { verdict: "INFO", note: "skipped (--skip-stress)" }, httpMs: 0 });
      continue;
    }
    const started = performance.now();
    let verdict: Verdict;
    try {
      const result = await client.run({ sourceCode: testCase.source, languageId: language.id, ...(testCase.stdin !== undefined ? { stdin: testCase.stdin } : {}), ...testCase.limits });
      verdict = testCase.judge(result);
    } catch (error) {
      verdict = { verdict: "FAIL", note: `request failed: ${errText(error)}` };
    }
    options.onProgress?.(`${verdict.verdict.padEnd(4)} ${testCase.id}`);
    outcomes.push({ caseId: testCase.id, title: testCase.title, group: testCase.group, language: language.name, verdict, httpMs: Math.round(performance.now() - started) });
  }
  return outcomes;
}

// ---- 2. API-level checks (configuration) --------------------------------------------------------------

export interface ApiCheck {
  name: string;
  verdict: Verdict;
}

/** Looks a setting up by trying several plausible key names (the exact spelling in /config_info is not guaranteed). */
const lookup = (config: unknown, names: string[]): unknown => {
  if (typeof config !== "object" || config === null) return undefined;
  const record = config as Record<string, unknown>;
  for (const name of names) if (name in record) return record[name];
  return undefined;
};

export async function apiChecks(client: Judge0Client, languages: Languages, expectsAuth: boolean): Promise<{ checks: ApiCheck[]; config: unknown; about: unknown }> {
  const checks: ApiCheck[] = [];
  const python = languages.PYTHON;
  const about = await client.about().catch((error: unknown) => `unavailable: ${errText(error)}`);
  const config = await client.configInfo().catch((error: unknown) => `unavailable: ${errText(error)}`);

  // 1. Anonymous callers must be refused.
  if (expectsAuth) {
    const anonymous = await client.aboutAnonymous().then(() => "answered" as const, (error: unknown) => (error instanceof Judge0Error ? error.httpStatus : errText(error)));
    checks.push({
      name: "API refuses requests without the auth token",
      verdict: anonymous === 401 || anonymous === 403 ? { verdict: "PASS", note: `anonymous request got HTTP ${anonymous}` } : { verdict: "FAIL", note: `anonymous request result: ${String(anonymous)}. ANYONE who can reach the port can run code on your server` },
    });
  } else {
    checks.push({ name: "API refuses requests without the auth token", verdict: { verdict: "FAIL", note: "no JUDGE0_AUTH_TOKEN was given to this script, so authentication could not be verified. Set AUTHN_TOKEN on Judge0 and pass it here" } });
  }

  if (python) {
    // 2. Programs must not be able to switch the network on.
    const network = await client.tryCreate({ sourceCode: "print(1)", languageId: python.id, enableNetwork: true });
    checks.push({
      name: "a submission cannot enable network access (ALLOW_ENABLE_NETWORK=false)",
      verdict: network.httpStatus >= 400 && network.httpStatus < 500 ? { verdict: "PASS", note: `rejected with HTTP ${network.httpStatus}` } : { verdict: "FAIL", note: `accepted with HTTP ${network.httpStatus}: a leaked token could give programs internet access` },
    });

    // 3. Our largest allowed problem limits (15 s CPU, 1024 MB) must be accepted, or the problem editor would allow limits Judge0 refuses.
    const maxLimits = await client.tryCreate({ sourceCode: "print(1)", languageId: python.id, cpuTimeLimit: 15, wallTimeLimit: 20, memoryLimitKb: 1_048_576 });
    checks.push({
      name: "our maximum problem limits (15 s CPU, 20 s wall, 1024 MB) are accepted",
      verdict: maxLimits.httpStatus === 201 ? { verdict: "PASS", note: "accepted" } : { verdict: "FAIL", note: `HTTP ${maxLimits.httpStatus} ${JSON.stringify(maxLimits.body).slice(0, 200)}. Raise MAX_MEMORY_LIMIT (KB) / MAX_CPU_TIME_LIMIT / MAX_WALL_TIME_LIMIT in judge0.conf, or lower the limits our problem editor allows` },
    });
    if (maxLimits.token) await client.waitFor(maxLimits.token).catch(() => undefined);
  }

  // 4. Settings reported by /config_info (informational: spelling of the keys is not guaranteed).
  const reported = (label: string, names: string[], good: (value: unknown) => boolean, why: string) => {
    const value = lookup(config, names);
    checks.push({ name: `config: ${label}`, verdict: value === undefined ? { verdict: "INFO", note: "not reported by /config_info" } : good(value) ? { verdict: "PASS", note: `${JSON.stringify(value)}` } : { verdict: "FAIL", note: `${JSON.stringify(value)}. ${why}` } });
  };
  reported("network flag cannot be set by clients", ["allow_enable_network"], (v) => v === false, "set ALLOW_ENABLE_NETWORK=false");
  reported("programs have no network by default", ["enable_network"], (v) => v === false, "set ENABLE_NETWORK=false");
  reported("telemetry disabled", ["judge0_telemetry_enable"], (v) => v === false, "set JUDGE0_TELEMETRY_ENABLE=false");

  return { checks, config, about };
}

// ---- 3. Performance and limit measurements ------------------------------------------------------------

export interface LatencyRow {
  language: string;
  runs: number;
  medianMs: number;
  p95Ms: number;
  minMs: number;
  medianJudgeTimeS: number;
  failures: number;
}

/** End-to-end time (create, queue, compile, run, finish) for a trivial program, one at a time. The gap between C++/Java and Python is mostly compile time. */
export async function latencyExperiment(client: Judge0Client, languages: Languages, runs: number): Promise<LatencyRow[]> {
  const rows: LatencyRow[] = [];
  for (const key of LANGUAGE_KEYS) {
    const language = languages[key];
    if (!language) continue;
    const times: number[] = [];
    const judgeTimes: number[] = [];
    let failures = 0;
    for (let i = 0; i < runs; i++) {
      const started = performance.now();
      try {
        const result = await client.run({ sourceCode: helloSource(key, `latency-${key}`), languageId: language.id, stdin: "40 2\n", cpuTimeLimit: 5, wallTimeLimit: 10, memoryLimitKb: 256_000 }, { pollMs: 50 });
        if (result.statusId !== STATUS.ACCEPTED) failures++;
        else {
          times.push(performance.now() - started);
          if (result.timeSeconds !== null) judgeTimes.push(result.timeSeconds);
        }
      } catch {
        failures++;
      }
    }
    rows.push({ language: language.name, runs, medianMs: round(median(times), 0), p95Ms: round(percentile(times, 95), 0), minMs: round(Math.min(...times), 0), medianJudgeTimeS: round(median(judgeTimes), 3), failures });
  }
  return rows;
}

export interface BatchResult {
  maxAccepted: number;
  overLimitOutcome: string;
  note: string;
}

export async function batchLimitExperiment(client: Judge0Client, languages: Languages): Promise<BatchResult> {
  const python = languages.PYTHON;
  if (!python) return { maxAccepted: 0, overLimitOutcome: "n/a", note: "no Python installed" };
  const make = (n: number): SubmissionInput[] => Array.from({ length: n }, () => ({ sourceCode: helloSource("PYTHON", "batch"), languageId: python.id, stdin: "1 2\n", cpuTimeLimit: 2, wallTimeLimit: 5, memoryLimitKb: 128_000 }));
  const ok = await client.createBatch(make(20)).then((r) => r, (error: unknown) => errText(error));
  const maxAccepted = Array.isArray(ok) ? ok.filter((item) => item.token).length : 0;
  if (Array.isArray(ok)) await Promise.all(ok.flatMap((item) => (item.token ? [client.waitFor(item.token).catch(() => undefined)] : [])));
  const over = await client.createBatch(make(21)).then((r) => `accepted ${r.filter((i) => i.token).length} of 21 (limit NOT enforced)`, (error: unknown) => errText(error));
  return { maxAccepted, overLimitOutcome: over, note: Array.isArray(ok) ? "batch of 20 created" : `batch of 20 failed: ${String(ok)}` };
}

export interface BurstResult {
  sent: number;
  accepted: number;
  rejected: number;
  rejectedStatuses: Record<string, number>;
  sampleRejection: string;
  finished: number;
  stuckOrFailed: number;
  seconds: number;
  throughputPerSecond: number;
}

/** Sends `burst` submissions at the same moment, like a contest deadline, and records how many the queue accepts and how fast they finish. */
export async function queueBurstExperiment(client: Judge0Client, languages: Languages, burst: number): Promise<BurstResult> {
  const python = languages.PYTHON;
  if (!python) throw new Error("no Python installed");
  const started = performance.now();
  const settled = await Promise.allSettled(
    Array.from({ length: burst }, () => client.create({ sourceCode: helloSource("PYTHON", "burst"), languageId: python.id, stdin: "1 2\n", cpuTimeLimit: 2, wallTimeLimit: 5, memoryLimitKb: 128_000 })),
  );
  const tokens = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  const rejectedStatuses: Record<string, number> = {};
  let sampleRejection = "";
  for (const s of settled) {
    if (s.status === "rejected") {
      const key = s.reason instanceof Judge0Error ? String(s.reason.httpStatus) : "network/other";
      rejectedStatuses[key] = (rejectedStatuses[key] ?? 0) + 1;
      sampleRejection ||= errText(s.reason);
    }
  }

  // Wait for everything that was accepted, polling in batches of 20 (the API's batch limit).
  const deadline = Date.now() + 5 * 60_000;
  const done = new Set<string>();
  let failed = 0;
  while (done.size < tokens.length && Date.now() < deadline) {
    const pending = tokens.filter((t) => !done.has(t));
    for (let i = 0; i < pending.length; i += 20) {
      const results = await client.getBatch(pending.slice(i, i + 20)).catch(() => [] as JudgeResult[]);
      for (const r of results) {
        if (r.statusId > STATUS.PROCESSING) {
          done.add(r.token);
          if (r.statusId !== STATUS.ACCEPTED) failed++;
        }
      }
    }
    if (done.size < tokens.length) await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const seconds = (performance.now() - started) / 1000;
  return {
    sent: burst,
    accepted: tokens.length,
    rejected: burst - tokens.length,
    rejectedStatuses,
    sampleRejection,
    finished: done.size,
    stuckOrFailed: tokens.length - done.size + failed,
    seconds: round(seconds, 1),
    throughputPerSecond: round(done.size / seconds, 1),
  };
}

export interface SizeRow {
  sizeMb: number;
  outcome: string;
  httpMs: number;
  totalMs: number;
  detail: string;
}

/** Sends a stdin of the given size. This is the real cost of "large test cases": the bytes travel to Judge0 on EVERY run. */
export async function largeInputExperiment(client: Judge0Client, languages: Languages, sizesMb: number[]): Promise<SizeRow[]> {
  const python = languages.PYTHON;
  if (!python) return [];
  const rows: SizeRow[] = [];
  for (const sizeMb of sizesMb) {
    const bytes = Math.round(sizeMb * MB);
    const stdin = "1234567 ".repeat(Math.ceil(bytes / 8)).slice(0, bytes);
    const started = performance.now();
    try {
      const token = await client.create({ sourceCode: READ_ALL_STDIN_PYTHON, languageId: python.id, stdin, cpuTimeLimit: 5, wallTimeLimit: 20, memoryLimitKb: 512_000 });
      const httpMs = Math.round(performance.now() - started);
      const result = await client.waitFor(token, { timeoutMs: 180_000 });
      const matches = (result.stdout ?? "").trim() === String(bytes);
      rows.push({ sizeMb, outcome: result.statusId === STATUS.ACCEPTED && matches ? "OK" : `status ${result.statusId} ${result.statusDescription}`, httpMs, totalMs: Math.round(performance.now() - started), detail: matches ? "all bytes arrived" : `stdout "${(result.stdout ?? "").trim().slice(0, 40)}"` });
    } catch (error) {
      rows.push({ sizeMb, outcome: "REJECTED", httpMs: Math.round(performance.now() - started), totalMs: Math.round(performance.now() - started), detail: errText(error) });
    }
  }
  return rows;
}

/** A program that PRINTS the given number of megabytes, with max_file_size raised to allow it. Shows the real output-size ceiling. */
export async function largeOutputExperiment(client: Judge0Client, languages: Languages, sizesMb: number[]): Promise<SizeRow[]> {
  const python = languages.PYTHON;
  if (!python) return [];
  const rows: SizeRow[] = [];
  for (const sizeMb of sizesMb) {
    const bytes = Math.round(sizeMb * MB);
    const started = performance.now();
    try {
      const result = await client.run(
        { sourceCode: writeBytesPython(bytes), languageId: python.id, cpuTimeLimit: 5, wallTimeLimit: 20, memoryLimitKb: 512_000, maxFileSizeKb: Math.ceil((bytes * 1.1) / 1024) + 64 },
        { timeoutMs: 180_000 },
      );
      const received = (result.stdout ?? "").length;
      rows.push({ sizeMb, outcome: result.statusId === STATUS.ACCEPTED && received === bytes ? "OK" : `status ${result.statusId} ${result.statusDescription}`, httpMs: 0, totalMs: Math.round(performance.now() - started), detail: `API returned ${received} of ${bytes} bytes` });
    } catch (error) {
      rows.push({ sizeMb, outcome: "REJECTED", httpMs: 0, totalMs: Math.round(performance.now() - started), detail: errText(error) });
    }
  }
  return rows;
}

export interface ContentionResult {
  baselineWallS: number;
  baselineCpuS: number;
  burstWallMedianS: number;
  burstWallP95S: number;
  burstCpuMedianS: number;
  wallInflation: number;
  parallel: number;
  advice: string;
}

/**
 * Runs a ~0.4 s CPU-bound program alone, then `parallel` copies at once. If the workers outnumber the CPU cores the
 * copies fight for the processors, their measured times inflate, and honest solutions start getting Time Limit Exceeded.
 */
export async function contentionExperiment(client: Judge0Client, languages: Languages, parallel: number): Promise<ContentionResult> {
  const cpp = languages.CPP;
  if (!cpp) throw new Error("no C++ installed");
  const input: SubmissionInput = { sourceCode: `// case:burn\n${CPU_BURN_CPP}`, languageId: cpp.id, cpuTimeLimit: 10, wallTimeLimit: 20, memoryLimitKb: 128_000 };
  const baseline: JudgeResult[] = [];
  for (let i = 0; i < 3; i++) baseline.push(await client.run(input));
  const tokens = await Promise.all(Array.from({ length: parallel }, () => client.create(input)));
  const burst = await Promise.all(tokens.map((t) => client.waitFor(t, { timeoutMs: 240_000 })));
  const wall = (rs: JudgeResult[]) => rs.map((r) => r.wallTimeSeconds ?? NaN);
  const cpu = (rs: JudgeResult[]) => rs.map((r) => r.timeSeconds ?? NaN);
  const baselineWall = median(wall(baseline));
  const burstWall = median(wall(burst));
  const inflation = burstWall / baselineWall;
  return {
    baselineWallS: round(baselineWall),
    baselineCpuS: round(median(cpu(baseline))),
    burstWallMedianS: round(burstWall),
    burstWallP95S: round(percentile(wall(burst), 95)),
    burstCpuMedianS: round(median(cpu(burst))),
    wallInflation: round(inflation, 2),
    parallel,
    advice: inflation > 1.3 ? "Programs run slower when many run at once: Judge0 has more workers than the machine has free CPU cores. Lower COUNT in judge0.conf (rule of thumb: cores minus 1), otherwise correct solutions will get false Time Limit Exceeded verdicts." : "Timings stayed stable under parallel load. The worker count looks safe for this machine.",
  };
}
