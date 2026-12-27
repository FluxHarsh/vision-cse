import { describe, expect, it } from "vitest";
import {
  aggregateTestResults,
  JUDGE0_STATUS,
  mapJudge0ResultToVerdict,
  normalizeOutput,
  outputsMatch,
} from "./verdict.js";

describe("normalizeOutput / outputsMatch", () => {
  it("normalizes CRLF, trailing spaces, and trailing blank lines", () => {
    expect(normalizeOutput("1 2   \r\n3 4\t\r\n\r\n")).toBe("1 2\n3 4");
    expect(outputsMatch("hello  \n\n", "hello\r\n")).toBe(true);
  });

  it("stays case-sensitive and preserves leading indentation", () => {
    expect(outputsMatch("Yes", "yes")).toBe(false);
    expect(outputsMatch(" 1", "1")).toBe(false);
    expect(outputsMatch(null, "")).toBe(false);
  });
});

describe("mapJudge0ResultToVerdict", () => {
  it("maps CE, TLE, WA, AC, RE, and INFRA_ERROR correctly", () => {
    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.COMPILATION_ERROR,
        stdout: null,
        expectedOutput: "",
        memoryKb: null,
        memoryLimitKb: 256_000,
      }),
    ).toBe("COMPILATION_ERROR");

    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.TIME_LIMIT_EXCEEDED,
        stdout: null,
        expectedOutput: "",
        memoryKb: 10_000,
        memoryLimitKb: 256_000,
      }),
    ).toBe("TIME_LIMIT_EXCEEDED");

    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.ACCEPTED,
        stdout: "42\n",
        expectedOutput: "42",
        memoryKb: 10_000,
        memoryLimitKb: 256_000,
      }),
    ).toBe("ACCEPTED");

    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.ACCEPTED,
        stdout: "41\n",
        expectedOutput: "42",
        memoryKb: 10_000,
        memoryLimitKb: 256_000,
      }),
    ).toBe("WRONG_ANSWER");

    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.INTERNAL_ERROR,
        stdout: null,
        expectedOutput: "",
        memoryKb: null,
        memoryLimitKb: 256_000,
      }),
    ).toBe("INFRA_ERROR");
  });

  it("infers MLE when runtime error occurs near or above the memory limit", () => {
    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.RUNTIME_SIGSEGV,
        stdout: null,
        expectedOutput: "",
        memoryKb: 128_000,
        memoryLimitKb: 128_000,
      }),
    ).toBe("MEMORY_LIMIT_EXCEEDED");

    expect(
      mapJudge0ResultToVerdict({
        statusId: JUDGE0_STATUS.RUNTIME_SIGSEGV,
        stdout: null,
        expectedOutput: "",
        memoryKb: 4_000,
        memoryLimitKb: 128_000,
      }),
    ).toBe("RUNTIME_ERROR");
  });
});

describe("aggregateTestResults", () => {
  it("picks ACCEPTED and full points when all tests pass", () => {
    const agg = aggregateTestResults(
      [
        { verdict: "ACCEPTED", weight: 1, timeMs: 12, memoryKb: 2048 },
        { verdict: "ACCEPTED", weight: 3, timeMs: 45, memoryKb: 4096 },
      ],
      100,
      false,
    );
    expect(agg).toEqual({
      verdict: "ACCEPTED",
      passedTests: 2,
      totalTests: 2,
      score: 100,
      maxScore: 100,
      executionTimeMs: 45,
      memoryUsedKb: 4096,
    });
  });

  it("awards partial score only when partialScoring is enabled", () => {
    const tests = [
      { verdict: "ACCEPTED" as const, weight: 1, timeMs: 10, memoryKb: 1000 },
      { verdict: "WRONG_ANSWER" as const, weight: 3, timeMs: 10, memoryKb: 1000 },
    ];
    expect(aggregateTestResults(tests, 100, false).score).toBe(0);
    expect(aggregateTestResults(tests, 100, true).score).toBe(25);
  });

  it("uses worst-test-wins precedence", () => {
    const agg = aggregateTestResults(
      [
        { verdict: "WRONG_ANSWER", weight: 1, timeMs: 10, memoryKb: 1000 },
        { verdict: "TIME_LIMIT_EXCEEDED", weight: 1, timeMs: 1000, memoryKb: 1000 },
        { verdict: "RUNTIME_ERROR", weight: 1, timeMs: 5, memoryKb: 1000 },
      ],
      100,
      false,
    );
    expect(agg.verdict).toBe("RUNTIME_ERROR");
  });
});
