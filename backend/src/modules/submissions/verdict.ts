import type { Verdict } from "../../generated/prisma/enums.js";

/**
 * Output normalization per decision D29:
 *  - \r\n and \r -> \n
 *  - trailing spaces/tabs stripped from each line
 *  - trailing blank lines stripped
 *  - case-sensitive, no float tolerance
 */
export function normalizeOutput(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const trimmed = lines.map((line) => line.replace(/[ \t]+$/, ""));
  while (trimmed.length > 0 && trimmed[trimmed.length - 1] === "") {
    trimmed.pop();
  }
  return trimmed.join("\n");
}

export function outputsMatch(actual: string | null, expected: string): boolean {
  if (actual === null) return false;
  return normalizeOutput(actual) === normalizeOutput(expected);
}

/**
 * Judge0 CE status IDs (v1.13.1).
 * 1 and 2 mean "still running". There is NO dedicated MLE status ID in Judge0,
 * so we infer MEMORY_LIMIT_EXCEEDED when a runtime error occurs at/above the memory limit.
 */
export const JUDGE0_STATUS = {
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

export function isJudge0Finished(statusId: number): boolean {
  return statusId > JUDGE0_STATUS.PROCESSING;
}

export function mapJudge0ResultToVerdict(input: {
  statusId: number;
  stdout: string | null;
  expectedOutput: string;
  memoryKb: number | null;
  memoryLimitKb: number;
}): Verdict | "INFRA_ERROR" {
  const { statusId, stdout, expectedOutput, memoryKb, memoryLimitKb } = input;

  if (statusId === JUDGE0_STATUS.INTERNAL_ERROR || statusId === JUDGE0_STATUS.EXEC_FORMAT_ERROR) {
    return "INFRA_ERROR";
  }
  if (statusId === JUDGE0_STATUS.COMPILATION_ERROR) {
    return "COMPILATION_ERROR";
  }
  if (statusId === JUDGE0_STATUS.TIME_LIMIT_EXCEEDED) {
    return "TIME_LIMIT_EXCEEDED";
  }
  if (statusId >= JUDGE0_STATUS.RUNTIME_SIGSEGV && statusId <= JUDGE0_STATUS.RUNTIME_OTHER) {
    // Infer MLE when the sandbox killed the process at or above the configured limit.
    if (memoryKb !== null && memoryLimitKb > 0 && memoryKb >= memoryLimitKb * 0.98) {
      return "MEMORY_LIMIT_EXCEEDED";
    }
    return "RUNTIME_ERROR";
  }
  if (statusId === JUDGE0_STATUS.WRONG_ANSWER) {
    return "WRONG_ANSWER";
  }
  if (statusId === JUDGE0_STATUS.ACCEPTED) {
    return outputsMatch(stdout, expectedOutput) ? "ACCEPTED" : "WRONG_ANSWER";
  }
  return "INFRA_ERROR";
}

/**
 * Verdict precedence ("worst test wins") when aggregating all test-case results.
 */
const VERDICT_PRIORITY: readonly Verdict[] = [
  "COMPILATION_ERROR",
  "RUNTIME_ERROR",
  "MEMORY_LIMIT_EXCEEDED",
  "TIME_LIMIT_EXCEEDED",
  "WRONG_ANSWER",
  "ACCEPTED",
];

export interface TestOutcomeSummary {
  verdict: Verdict;
  weight: number;
  timeMs: number | null;
  memoryKb: number | null;
}

export interface AggregatedVerdict {
  verdict: Verdict;
  passedTests: number;
  totalTests: number;
  score: number;
  maxScore: number;
  executionTimeMs: number | null;
  memoryUsedKb: number | null;
}

export function aggregateTestResults(
  results: TestOutcomeSummary[],
  maxPoints: number,
  partialScoring: boolean,
): AggregatedVerdict {
  const totalTests = results.length;
  if (totalTests === 0) {
    return {
      verdict: "WRONG_ANSWER",
      passedTests: 0,
      totalTests: 0,
      score: 0,
      maxScore: maxPoints,
      executionTimeMs: null,
      memoryUsedKb: null,
    };
  }

  let passedTests = 0;
  let passedWeight = 0;
  let totalWeight = 0;
  let worstVerdict: Verdict = "ACCEPTED";
  let worstRank = VERDICT_PRIORITY.indexOf("ACCEPTED");
  let maxTimeMs: number | null = null;
  let maxMemoryKb: number | null = null;

  for (const r of results) {
    totalWeight += r.weight;
    if (r.verdict === "ACCEPTED") {
      passedTests += 1;
      passedWeight += r.weight;
    }
    const rank = VERDICT_PRIORITY.indexOf(r.verdict);
    if (rank !== -1 && rank < worstRank) {
      worstRank = rank;
      worstVerdict = r.verdict;
    }
    if (r.timeMs !== null && (maxTimeMs === null || r.timeMs > maxTimeMs)) {
      maxTimeMs = r.timeMs;
    }
    if (r.memoryKb !== null && (maxMemoryKb === null || r.memoryKb > maxMemoryKb)) {
      maxMemoryKb = r.memoryKb;
    }
  }

  let score = 0;
  if (worstVerdict === "ACCEPTED") {
    score = maxPoints;
  } else if (partialScoring && totalWeight > 0) {
    score = Math.floor((maxPoints * passedWeight) / totalWeight);
  }

  return {
    verdict: worstVerdict,
    passedTests,
    totalTests,
    score,
    maxScore: maxPoints,
    executionTimeMs: maxTimeMs,
    memoryUsedKb: maxMemoryKb,
  };
}
