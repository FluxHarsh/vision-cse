import { timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import type { Language, Verdict } from "../../generated/prisma/enums.js";
import { AppError } from "../../lib/errors.js";
import { createImmutableCache } from "../../lib/immutableCache.js";
import { logger } from "../../lib/logger.js";
import { incCounter } from "../../lib/metrics.js";
import { prisma } from "../../lib/prisma.js";
import { getObjectText } from "../../lib/storage.js";
import { contestPhase } from "../contests/contest.rules.js";
import { recordOfficialSubmissionResult } from "../leaderboard/leaderboard.service.js";
import {
  extractMarkedResult,
  type FunctionSignature,
  wrapFunctionSubmission,
} from "../problems/functionWrapper.js";
import {
  createJudge0Batch,
  decodeJudge0Payload,
  getJudge0Batch,
  type Judge0DecodedResult,
  Judge0HttpError,
  type Judge0SubmissionPayload,
} from "./judge0.client.js";
import { runOnlineCompiler } from "./onlinecompiler.client.js";
import {
  aggregateTestResults,
  isJudge0Finished,
  mapJudge0ResultToVerdict,
  outputsMatch,
} from "./verdict.js";

// Cache test inputs/outputs in process memory (safe because keys are immutable UUIDs per D36).
const testDataCache = createImmutableCache<string>(2000);

async function loadTestBytes(key: string): Promise<string> {
  return testDataCache.get(key, () => getObjectText(key, env.TESTCASE_MAX_FILE_BYTES));
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyWebhookSecret(provided: string): boolean {
  const expected = env.JUDGE0_WEBHOOK_SECRET;
  if (!expected) return false;
  return constantTimeEquals(provided, expected);
}

function buildCallbackUrl(): string | undefined {
  if (!env.JUDGE0_CALLBACK_BASE_URL || !env.JUDGE0_WEBHOOK_SECRET) return undefined;
  const base = env.JUDGE0_CALLBACK_BASE_URL.replace(/\/+$/, "");
  return `${base}/api/v1/arena/internal/judge0/callback/${encodeURIComponent(env.JUDGE0_WEBHOOK_SECRET)}`;
}

// Optional enqueue hook registered by submission.queue.ts (avoids circular imports).
let enqueueFn: ((submissionId: string) => Promise<void>) | undefined;
export function registerSubmissionEnqueuer(fn: (submissionId: string) => Promise<void>): void {
  enqueueFn = fn;
}

/**
 * Creates a submission row (status = QUEUED) and enqueues it for async judging.
 * Returns immediately with HTTP 202 semantics; never blocks waiting for Judge0.
 */
export async function createSubmission(input: {
  userId: string;
  contestId: string;
  label: string;
  language: Language;
  sourceCode: string;
  virtualSessionId?: string;
  now: Date;
}) {
  const { userId, contestId, label, language, sourceCode, virtualSessionId, now } = input;

  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest || contest.status !== "PUBLISHED") {
    throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");
  }

  const phase = contestPhase(contest, now);

  if (virtualSessionId) {
    const session = await prisma.virtualSession.findUnique({ where: { id: virtualSessionId } });
    if (!session || session.userId !== userId || session.contestId !== contestId) {
      throw new AppError(404, "VIRTUAL_SESSION_NOT_FOUND", "Virtual session not found.");
    }
    if (now >= session.endsAt) {
      throw new AppError(403, "VIRTUAL_SESSION_ENDED", "Your virtual contest session has ended.");
    }
  } else if (phase === "upcoming") {
    throw new AppError(403, "CONTEST_NOT_STARTED", "The contest has not started yet.");
  } else if (phase === "running") {
    const registration = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId, userId } },
    });
    if (!registration) {
      throw new AppError(403, "NOT_REGISTERED", "You must be registered for this contest to submit.");
    }
  } else {
    throw new AppError(403, "CONTEST_ENDED", "This contest has ended. Start a virtual session to practice under a timer.");
  }

  const link = await prisma.contestProblem.findUnique({
    where: { contestId_label: { contestId, label } },
    include: { problem: true },
  });
  if (!link) throw new AppError(404, "PROBLEM_NOT_FOUND", "Problem not found in this contest.");

  if (!link.problem.allowedLanguages.includes(language)) {
    throw new AppError(400, "LANGUAGE_NOT_ALLOWED", `${language} is not allowed for this problem.`);
  }

  const readyCases = await prisma.problemTestCase.findMany({
    where: { problemId: link.problemId, status: "READY" },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, position: true, kind: true, weight: true },
  });
  if (readyCases.length === 0) {
    throw new AppError(409, "PROBLEM_NO_TEST_CASES", "This problem has no ready test cases.");
  }

  const submission = await prisma.$transaction(async (tx) => {
    const created = await tx.submission.create({
      data: {
        userId,
        contestId,
        problemId: link.problemId,
        virtualSessionId: virtualSessionId ?? null,
        language,
        sourceCode,
        status: "QUEUED",
        maxScore: link.points,
        totalTests: readyCases.length,
        submittedAt: now,
      },
    });
    await tx.submissionTestResult.createMany({
      data: readyCases.map((tc) => ({
        submissionId: created.id,
        testCaseId: tc.id,
        position: tc.position,
        kind: tc.kind,
        weight: tc.weight,
      })),
    });
    return created;
  });

  incCounter("arena_submissions_created_total");

  if (enqueueFn) {
    await enqueueFn(submission.id);
  } else {
    // Fallback direct async dispatch (v1 mode when Redis queue worker is not enabled).
    void dispatchSubmission(submission.id).catch((err: unknown) => {
      logger.error({ err, submissionId: submission.id }, "direct submission dispatch failed");
    });
  }

  return toSubmissionSummary(submission);
}

/**
 * Dispatches a QUEUED submission's test cases to Judge0 in batches of JUDGE0_BATCH_SIZE.
 * Safe to retry on transient Judge0 503/network errors; marks INFRA_FAILURE if unrecoverable.
 */
export async function dispatchSubmission(submissionId: string): Promise<void> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      problem: true,
      testResults: {
        orderBy: { position: "asc" },
        include: { testCase: true },
      },
    },
  });

  if (!submission) return;
  if (submission.status === "JUDGED" || submission.status === "INFRA_FAILURE") return;

  const pendingTests = submission.testResults.filter((tr) => tr.judge0Token === null && tr.finishedAt === null);
  if (pendingTests.length === 0) return;

  await prisma.submission.update({
    where: { id: submission.id },
    data: {
      status: "RUNNING",
      dispatchedAt: submission.dispatchedAt ?? new Date(),
      attemptCount: { increment: 1 },
    },
  });

  const callbackUrl = buildCallbackUrl();
  const cpuTimeLimitSec = Math.max(0.5, submission.problem.timeLimitMs / 1000);
  const wallTimeLimitSec = Math.max(2, cpuTimeLimitSec * 3);
  const memoryLimitKb = submission.problem.memoryLimitMb * 1024;

  // Wrap user code if this is a FUNCTION problem (Task 11).
  const codeToRun =
    submission.problem.problemType === "FUNCTION" && submission.problem.signature
      ? wrapFunctionSubmission(
          submission.problem.signature as unknown as FunctionSignature,
          submission.language,
          submission.sourceCode,
        )
      : submission.sourceCode;

  // Branch cleanly to OnlineCompiler.io when EXECUTION_PROVIDER=onlinecompiler.
  // Existing Judge0 dispatch code below stays completely intact for future migration.
  if (env.EXECUTION_PROVIDER === "onlinecompiler") {
    for (const tr of pendingTests) {
      const stdin = await loadTestBytes(tr.testCase.inputKey);
      const expectedOutput = await loadTestBytes(tr.testCase.outputKey);
      const result = await runOnlineCompiler({
        sourceCode: codeToRun,
        language: submission.language,
        stdin,
        cpuTimeLimitSec,
        memoryLimitKb,
      });

      const actualStdout =
        submission.problem.problemType === "FUNCTION"
          ? extractMarkedResult(result.stdout)
          : result.stdout;

      const verdict = mapJudge0ResultToVerdict({
        statusId: result.statusId,
        stdout: actualStdout,
        expectedOutput,
        memoryKb: result.memoryKb,
        memoryLimitKb,
      });

      if (verdict === "INFRA_ERROR") {
        await markSubmissionInfraFailure(
          submission.id,
          result.message ?? `OnlineCompiler returned internal error status ${result.statusId}`,
        );
        return;
      }

      const timeMs = result.timeSeconds !== null ? Math.round(result.timeSeconds * 1000) : null;
      const memoryKb = result.memoryKb !== null ? Math.round(result.memoryKb) : null;

      await prisma.submissionTestResult.updateMany({
        where: { id: tr.id, finishedAt: null },
        data: {
          verdict,
          timeMs,
          memoryKb,
          stderr: tr.kind === "SAMPLE" ? (result.stderr?.slice(0, 4000) ?? null) : null,
          compileOutput: result.compileOutput?.slice(0, 8000) ?? null,
          judge0StatusId: result.statusId,
          finishedAt: new Date(),
        },
      });
    }

    incCounter("arena_submissions_dispatched_total");
    await finalizeSubmissionIfReady(submission.id);
    return;
  }

  const batchSize = env.JUDGE0_BATCH_SIZE;
  for (let i = 0; i < pendingTests.length; i += batchSize) {
    const chunk = pendingTests.slice(i, i + batchSize);
    const payloads: Judge0SubmissionPayload[] = await Promise.all(
      chunk.map(async (tr) => {
        const stdin = await loadTestBytes(tr.testCase.inputKey);
        return {
          sourceCode: codeToRun,
          language: submission.language,
          stdin,
          cpuTimeLimitSec,
          wallTimeLimitSec,
          memoryLimitKb,
          ...(callbackUrl ? { callbackUrl } : {}),
        };
      }),
    );

    const created = await createJudge0Batch(payloads);
    const tokenUpdates: Promise<unknown>[] = [];

    for (let j = 0; j < chunk.length; j += 1) {
      const tr = chunk[j]!;
      const item = created[j];
      if (!item?.token) {
        throw new Judge0HttpError(503, item?.error ?? "missing token", "Judge0 batch item did not return a token");
      }
      tokenUpdates.push(
        prisma.submissionTestResult.update({
          where: { id: tr.id },
          data: { judge0Token: item.token },
        }),
      );
    }
    await Promise.all(tokenUpdates);
  }

  incCounter("arena_submissions_dispatched_total");
}

export async function markSubmissionInfraFailure(submissionId: string, reason: string): Promise<void> {
  await prisma.submission.updateMany({
    where: { id: submissionId, status: { in: ["QUEUED", "RUNNING"] } },
    data: {
      status: "INFRA_FAILURE",
      errorMessage: reason.slice(0, 500),
      judgedAt: new Date(),
    },
  });
  incCounter("arena_submissions_infra_failure_total");
}

/**
 * Applies a single decoded Judge0 result to its `submission_test_results` row idempotently.
 * If this completes all tests for the submission, finalizes the submission verdict & score.
 */
export async function applyJudge0TestResult(result: Judge0DecodedResult): Promise<{ updated: boolean; finalized: boolean }> {
  if (!result.token || !isJudge0Finished(result.statusId)) {
    return { updated: false, finalized: false };
  }

  const testRow = await prisma.submissionTestResult.findUnique({
    where: { judge0Token: result.token },
    include: {
      testCase: true,
      submission: {
        include: { problem: true },
      },
    },
  });

  if (!testRow) {
    logger.warn({ token: result.token }, "received Judge0 result for unknown token");
    return { updated: false, finalized: false };
  }
  if (testRow.finishedAt !== null) {
    // Idempotency: duplicate or out-of-order webhook must never overwrite a final test result.
    return { updated: false, finalized: false };
  }

  const expectedOutput = await loadTestBytes(testRow.testCase.outputKey);
  const actualStdout =
    testRow.submission.problem.problemType === "FUNCTION"
      ? extractMarkedResult(result.stdout)
      : result.stdout;

  const verdict = mapJudge0ResultToVerdict({
    statusId: result.statusId,
    stdout: actualStdout,
    expectedOutput,
    memoryKb: result.memoryKb,
    memoryLimitKb: testRow.submission.problem.memoryLimitMb * 1024,
  });

  if (verdict === "INFRA_ERROR") {
    await markSubmissionInfraFailure(
      testRow.submissionId,
      result.message ?? `Judge0 returned internal error status ${result.statusId}`,
    );
    return { updated: true, finalized: true };
  }

  const timeMs = result.timeSeconds !== null ? Math.round(result.timeSeconds * 1000) : null;
  const memoryKb = result.memoryKb !== null ? Math.round(result.memoryKb) : null;

  // Forward-only update: WHERE finished_at IS NULL prevents concurrent duplicate overwrites.
  const updatedCount = await prisma.submissionTestResult.updateMany({
    where: { id: testRow.id, finishedAt: null },
    data: {
      verdict,
      timeMs,
      memoryKb,
      stderr: testRow.kind === "SAMPLE" ? (result.stderr?.slice(0, 4000) ?? null) : null,
      compileOutput: result.compileOutput?.slice(0, 8000) ?? null,
      judge0StatusId: result.statusId,
      finishedAt: new Date(),
    },
  });

  if (updatedCount.count === 0) {
    return { updated: false, finalized: false };
  }

  incCounter("arena_webhook_results_applied_total");
  const finalized = await finalizeSubmissionIfReady(testRow.submissionId);
  return { updated: true, finalized };
}

export async function handleJudge0Webhook(rawBody: Record<string, unknown>): Promise<{ updated: boolean; finalized: boolean }> {
  incCounter("arena_webhooks_received_total");
  const decoded = decodeJudge0Payload(rawBody);
  return applyJudge0TestResult(decoded);
}

/**
 * Checks whether all test results for a submission have finished.
 * If so, computes the final verdict & score atomically (WHERE status IN ('QUEUED','RUNNING')),
 * and updates official leaderboard if this is NOT a virtual session submission.
 */
export async function finalizeSubmissionIfReady(submissionId: string): Promise<boolean> {
  const allTests = await prisma.submissionTestResult.findMany({
    where: { submissionId },
    orderBy: { position: "asc" },
  });

  if (allTests.length === 0 || allTests.some((t) => t.finishedAt === null || t.verdict === null)) {
    return false;
  }

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { contest: true },
  });
  if (!submission || submission.status === "JUDGED" || submission.status === "INFRA_FAILURE") {
    return false;
  }

  const contestProblem = await prisma.contestProblem.findUnique({
    where: { contestId_problemId: { contestId: submission.contestId, problemId: submission.problemId } },
    select: { points: true },
  });
  const maxPoints = contestProblem?.points ?? submission.maxScore;

  const agg = aggregateTestResults(
    allTests.map((t) => ({
      verdict: t.verdict as Verdict,
      weight: t.weight,
      timeMs: t.timeMs,
      memoryKb: t.memoryKb,
    })),
    maxPoints,
    submission.contest.partialScoring,
  );

  const compileOutput = allTests.find((t) => t.compileOutput)?.compileOutput ?? null;

  const transition = await prisma.submission.updateMany({
    where: { id: submissionId, status: { in: ["QUEUED", "RUNNING"] } },
    data: {
      status: "JUDGED",
      verdict: agg.verdict,
      score: agg.score,
      maxScore: agg.maxScore,
      passedTests: agg.passedTests,
      totalTests: agg.totalTests,
      executionTimeMs: agg.executionTimeMs,
      memoryUsedKb: agg.memoryUsedKb,
      compileOutput,
      judgedAt: new Date(),
    },
  });

  if (transition.count === 0) return false;

  incCounter("arena_submissions_judged_total");

  // Official submissions update Postgres best-results + Redis leaderboard.
  // Virtual session submissions NEVER touch the official leaderboard (Task 14).
  if (submission.virtualSessionId === null) {
    await recordOfficialSubmissionResult({
      contestId: submission.contestId,
      userId: submission.userId,
      problemId: submission.problemId,
      verdict: agg.verdict,
      score: agg.score,
      submittedAt: submission.submittedAt,
      contestStartsAt: submission.contest.startsAt,
      penaltyPerWrongMinutes: submission.contest.penaltyPerWrongMinutes,
    });
  }

  return true;
}

/**
 * Reconciler (Task 9): finds submissions stuck in RUNNING past `stuckAfterMs`
 * and polls Judge0 for any test cases that never sent a webhook.
 */
export async function reconcileStuckSubmissions(stuckAfterMs = env.RECONCILER_STUCK_AFTER_MS): Promise<{
  checkedSubmissions: number;
  updatedTests: number;
  finalizedSubmissions: number;
}> {
  const cutoff = new Date(Date.now() - stuckAfterMs);
  const stuck = await prisma.submission.findMany({
    where: {
      status: "RUNNING",
      dispatchedAt: { lt: cutoff },
    },
    take: 50,
    include: {
      testResults: {
        where: { finishedAt: null, judge0Token: { not: null } },
        select: { judge0Token: true },
      },
    },
  });

  let updatedTests = 0;
  let finalizedSubmissions = 0;

  for (const sub of stuck) {
    const tokens = sub.testResults.map((t) => t.judge0Token).filter((t): t is string => t !== null);
    if (tokens.length === 0) {
      await markSubmissionInfraFailure(sub.id, "Timed out with no Judge0 tokens recorded.");
      finalizedSubmissions += 1;
      continue;
    }

    try {
      const results = await getJudge0Batch(tokens);
      for (const r of results) {
        const applied = await applyJudge0TestResult(r);
        if (applied.updated) updatedTests += 1;
        if (applied.finalized) finalizedSubmissions += 1;
      }
    } catch (err) {
      logger.warn({ err, submissionId: sub.id }, "reconciler failed to poll Judge0 batch");
    }
  }

  return {
    checkedSubmissions: stuck.length,
    updatedTests,
    finalizedSubmissions,
  };
}

/**
 * "Run on samples" — synchronous convenience run that does NOT create a submission
 * and never counts toward penalty or leaderboard.
 */
export async function runOnSamples(input: {
  userId: string;
  contestId: string;
  label: string;
  language: Language;
  sourceCode: string;
  customStdin?: string;
  now: Date;
}) {
  const contest = await prisma.contest.findUnique({ where: { id: input.contestId } });
  if (!contest || contest.status !== "PUBLISHED") {
    throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");
  }
  const link = await prisma.contestProblem.findUnique({
    where: { contestId_label: { contestId: input.contestId, label: input.label } },
    include: { problem: true },
  });
  if (!link) throw new AppError(404, "PROBLEM_NOT_FOUND", "Problem not found in this contest.");
  if (!link.problem.allowedLanguages.includes(input.language)) {
    throw new AppError(400, "LANGUAGE_NOT_ALLOWED", `${input.language} is not allowed for this problem.`);
  }

  const samples = await prisma.problemTestCase.findMany({
    where: { problemId: link.problemId, kind: "SAMPLE", status: "READY" },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, position: true, inputKey: true, outputKey: true },
  });

  const codeToRun =
    link.problem.problemType === "FUNCTION" && link.problem.signature
      ? wrapFunctionSubmission(
          link.problem.signature as unknown as FunctionSignature,
          input.language,
          input.sourceCode,
        )
      : input.sourceCode;

  const cpuTimeLimitSec = Math.max(0.5, link.problem.timeLimitMs / 1000);
  const wallTimeLimitSec = Math.max(2, cpuTimeLimitSec * 3);
  const memoryLimitKb = link.problem.memoryLimitMb * 1024;

  const cases =
    input.customStdin !== undefined
      ? [{ label: "Custom Input", stdin: input.customStdin, expectedOutput: null as string | null }]
      : await Promise.all(
          samples.map(async (s, idx) => ({
            label: `Sample ${idx + 1}`,
            stdin: await loadTestBytes(s.inputKey),
            expectedOutput: await loadTestBytes(s.outputKey),
          })),
        );

  // Branch cleanly to OnlineCompiler.io when EXECUTION_PROVIDER=onlinecompiler.
  // Existing Judge0 batch run below stays intact for future migration.
  if (env.EXECUTION_PROVIDER === "onlinecompiler") {
    return Promise.all(
      cases.map(async (c) => {
        const r = await runOnlineCompiler({
          sourceCode: codeToRun,
          language: input.language,
          stdin: c.stdin,
          cpuTimeLimitSec,
          memoryLimitKb,
        });
        const actualOut =
          link.problem.problemType === "FUNCTION" ? extractMarkedResult(r.stdout) : r.stdout;
        const passed =
          c.expectedOutput !== null
            ? r.statusId === 3 && outputsMatch(actualOut, c.expectedOutput)
            : null;
        const status =
          r.statusId === 3
            ? "Accepted"
            : r.statusId === 5
              ? "Time Limit Exceeded"
              : r.statusId === 6
                ? "Compilation Error"
                : "Runtime Error";
        return {
          label: c.label,
          status,
          stdout: actualOut,
          stderr: r.stderr,
          compileOutput: r.compileOutput,
          timeMs: r.timeSeconds !== null ? Math.round(r.timeSeconds * 1000) : null,
          memoryKb: r.memoryKb !== null ? Math.round(r.memoryKb) : null,
          passed,
        };
      }),
    );
  }

  const created = await createJudge0Batch(
    cases.map((c) => ({
      sourceCode: codeToRun,
      language: input.language,
      stdin: c.stdin,
      cpuTimeLimitSec,
      wallTimeLimitSec,
      memoryLimitKb,
    })),
  );

  const tokens = created.map((item) => item.token).filter((t): t is string => Boolean(t));
  const deadline = Date.now() + 20_000;
  let results: Judge0DecodedResult[] = [];

  while (Date.now() < deadline) {
    results = await getJudge0Batch(tokens);
    if (results.length === tokens.length && results.every((r) => isJudge0Finished(r.statusId))) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return cases.map((c, idx) => {
    const r = results[idx];
    if (!r || !isJudge0Finished(r.statusId)) {
      return { label: c.label, status: "TIMEOUT", stdout: null, stderr: null, compileOutput: null, timeMs: null, memoryKb: null, passed: false };
    }
    const actualOut =
      link.problem.problemType === "FUNCTION" ? extractMarkedResult(r.stdout) : r.stdout;
    const passed = c.expectedOutput !== null ? r.statusId === 3 && outputsMatch(actualOut, c.expectedOutput) : null;
    return {
      label: c.label,
      status: r.statusDescription,
      stdout: actualOut,
      stderr: r.stderr,
      compileOutput: r.compileOutput,
      timeMs: r.timeSeconds !== null ? Math.round(r.timeSeconds * 1000) : null,
      memoryKb: r.memoryKb !== null ? Math.round(r.memoryKb) : null,
      passed,
    };
  });
}

// ---- Reads (IDOR protected: students may only read their own submissions) ----------------------

export function toSubmissionSummary(sub: {
  id: string;
  contestId: string;
  problemId: string;
  virtualSessionId: string | null;
  language: Language;
  status: string;
  verdict: Verdict | null;
  score: number;
  maxScore: number;
  passedTests: number;
  totalTests: number;
  executionTimeMs: number | null;
  memoryUsedKb: number | null;
  submittedAt: Date;
  judgedAt: Date | null;
}) {
  return {
    id: sub.id,
    contestId: sub.contestId,
    problemId: sub.problemId,
    virtualSessionId: sub.virtualSessionId,
    language: sub.language,
    status: sub.status,
    verdict: sub.verdict,
    score: sub.score,
    maxScore: sub.maxScore,
    passedTests: sub.passedTests,
    totalTests: sub.totalTests,
    executionTimeMs: sub.executionTimeMs,
    memoryUsedKb: sub.memoryUsedKb,
    submittedAt: sub.submittedAt,
    judgedAt: sub.judgedAt,
  };
}

export async function getOwnSubmission(userId: string, submissionId: string) {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      testResults: {
        orderBy: { position: "asc" },
        select: {
          position: true,
          kind: true,
          verdict: true,
          timeMs: true,
          memoryKb: true,
          // Never expose hidden test inputs, expected outputs, or hidden stderr.
        },
      },
    },
  });
  if (!sub || sub.userId !== userId) {
    throw new AppError(404, "SUBMISSION_NOT_FOUND", "Submission not found.");
  }
  return {
    ...toSubmissionSummary(sub),
    sourceCode: sub.sourceCode,
    compileOutput: sub.compileOutput,
    errorMessage: sub.errorMessage,
    tests: sub.testResults,
  };
}

export async function listOwnSubmissions(
  userId: string,
  filter: { contestId?: string | undefined; problemId?: string | undefined; virtualSessionId?: string | undefined; limit: number; offset: number },
) {
  const where = {
    userId,
    ...(filter.contestId ? { contestId: filter.contestId } : {}),
    ...(filter.problemId ? { problemId: filter.problemId } : {}),
    ...(filter.virtualSessionId ? { virtualSessionId: filter.virtualSessionId } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      orderBy: { submittedAt: "desc" },
      take: filter.limit,
      skip: filter.offset,
    }),
    prisma.submission.count({ where }),
  ]);
  return {
    total,
    limit: filter.limit,
    offset: filter.offset,
    items: items.map(toSubmissionSummary),
  };
}
