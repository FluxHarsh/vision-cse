import { randomUUID } from "node:crypto";
import type { ProblemTestCase } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { mapLimit } from "../../lib/concurrency.js";
import { prisma } from "../../lib/prisma.js";
import { createDownloadUrl, createUploadUrl, headObject, newTestFileKeys } from "../../lib/storage.js";
import type { UpdateTestCaseInput, UploadUrlsInput } from "./problem.schemas.js";
import { SAMPLE_MAX_BYTES } from "./problem.rules.js";
import { assertNotLocked, deleteObjectsBestEffort, isNoMatch, loadProblem } from "./problem.service.js";

/** Test data may only change while the problem is an unlocked DRAFT. */
async function assertTestDataEditable(problemId: string, now: Date) {
  const problem = await loadProblem(problemId);
  if (problem.status !== "DRAFT") {
    throw new AppError(409, "PROBLEM_NOT_DRAFT", "Test data can only change on a draft problem. Unpublish it first, or clone it.");
  }
  await assertNotLocked(problemId, now);
  return problem;
}

export async function createUploadUrls(problemId: string, input: UploadUrlsInput, now: Date) {
  await assertTestDataEditable(problemId, now);

  // Per-file rules that depend on the kind of test case.
  const tooBigSamples = input.cases.flatMap((testCase, index) =>
    testCase.kind === "SAMPLE"
      ? (["inputSizeBytes", "outputSizeBytes"] as const)
          .filter((field) => testCase[field] > SAMPLE_MAX_BYTES)
          .map((field) => ({ path: `cases.${index}.${field}`, message: `sample files must be at most ${SAMPLE_MAX_BYTES} bytes` }))
      : [],
  );
  if (tooBigSamples.length > 0) throw new AppError(400, "LIMIT_EXCEEDED", "A sample test case is too large.", tooBigSamples);

  // Plan the new rows (ids and keys are generated here, before anything is stored).
  const planned = input.cases.map((testCase) => {
    const id = randomUUID();
    return { ...testCase, id, ...newTestFileKeys(problemId, id) };
  });
  const newBytes = planned.reduce((sum, item) => sum + item.inputSizeBytes + item.outputSizeBytes, 0);

  const rows = await prisma.$transaction(async (tx) => {
    // Two admins uploading at once must not both pass the limit checks below. This lock serialises
    // them per problem and is released automatically when the transaction ends.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${problemId}))`;

    const existing = await tx.problemTestCase.aggregate({
      where: { problemId },
      _count: true,
      _max: { position: true },
      _sum: { inputSizeBytes: true, outputSizeBytes: true },
    });
    const existingBytes = (existing._sum.inputSizeBytes ?? 0) + (existing._sum.outputSizeBytes ?? 0);

    if (existing._count + planned.length > env.TESTCASE_MAX_PER_PROBLEM) {
      throw new AppError(409, "PROBLEM_LIMIT_EXCEEDED", `A problem can have at most ${env.TESTCASE_MAX_PER_PROBLEM} test cases.`);
    }
    if (existingBytes + newBytes > env.TESTCASE_MAX_TOTAL_BYTES) {
      throw new AppError(409, "PROBLEM_LIMIT_EXCEEDED", `A problem's test data can be at most ${env.TESTCASE_MAX_TOTAL_BYTES} bytes in total.`);
    }

    const firstPosition = (existing._max.position ?? -1) + 1;
    await tx.problemTestCase.createMany({
      data: planned.map((item, index) => ({
        id: item.id,
        problemId,
        position: firstPosition + index,
        kind: item.kind,
        weight: item.weight,
        inputKey: item.inputKey,
        outputKey: item.outputKey,
        inputSizeBytes: item.inputSizeBytes,
        outputSizeBytes: item.outputSizeBytes,
      })),
    });
    return planned.map((item, index) => ({ ...item, position: firstPosition + index }));
  });

  return {
    expiresInSeconds: env.UPLOAD_URL_TTL_SECONDS,
    cases: await Promise.all(
      rows.map(async (item) => ({
        id: item.id,
        position: item.position,
        kind: item.kind,
        weight: item.weight,
        input: { method: "PUT" as const, url: await createUploadUrl(item.inputKey, item.inputSizeBytes), sizeBytes: item.inputSizeBytes },
        output: { method: "PUT" as const, url: await createUploadUrl(item.outputKey, item.outputSizeBytes), sizeBytes: item.outputSizeBytes },
      })),
    ),
  };
}

export type ConfirmResult = { id: string; result: "CONFIRMED" | "ALREADY_CONFIRMED" | "FAILED" | "NOT_FOUND"; reason?: string };

/** Checks that both files really exist in storage with the declared sizes, then marks the case READY. */
export async function confirmTestCases(problemId: string, ids: string[], now: Date): Promise<ConfirmResult[]> {
  await assertTestDataEditable(problemId, now);
  const cases = await prisma.problemTestCase.findMany({ where: { problemId, id: { in: ids } } });
  const byId = new Map(cases.map((testCase) => [testCase.id, testCase]));

  return mapLimit(ids, 8, async (id): Promise<ConfirmResult> => {
    const testCase = byId.get(id);
    if (!testCase) return { id, result: "NOT_FOUND" };
    if (testCase.status === "READY") return { id, result: "ALREADY_CONFIRMED" };

    const [input, output] = await Promise.all([headObject(testCase.inputKey), headObject(testCase.outputKey)]);
    if (!input) return { id, result: "FAILED", reason: "the input file has not been uploaded" };
    if (!output) return { id, result: "FAILED", reason: "the output file has not been uploaded" };
    if (input.sizeBytes !== testCase.inputSizeBytes) {
      return { id, result: "FAILED", reason: `the input file is ${input.sizeBytes} bytes but ${testCase.inputSizeBytes} were declared` };
    }
    if (output.sizeBytes !== testCase.outputSizeBytes) {
      return { id, result: "FAILED", reason: `the output file is ${output.sizeBytes} bytes but ${testCase.outputSizeBytes} were declared` };
    }
    // `status: PENDING` in the WHERE keeps a double confirm harmless.
    await prisma.problemTestCase.updateMany({ where: { id, status: "PENDING" }, data: { status: "READY" } });
    return { id, result: "CONFIRMED" };
  });
}

export async function listTestCases(problemId: string, includeUrls: boolean) {
  await loadProblem(problemId);
  const cases = await prisma.problemTestCase.findMany({
    where: { problemId },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return mapLimit(cases, 8, async (testCase) => ({
    testCase,
    urls: includeUrls && testCase.status === "READY"
      ? { inputUrl: await createDownloadUrl(testCase.inputKey), outputUrl: await createDownloadUrl(testCase.outputKey) }
      : null,
  }));
}

export async function updateTestCase(problemId: string, caseId: string, patch: UpdateTestCaseInput, now: Date): Promise<ProblemTestCase> {
  await assertTestDataEditable(problemId, now);
  const testCase = await prisma.problemTestCase.findFirst({ where: { id: caseId, problemId } });
  if (!testCase) throw new AppError(404, "TEST_CASE_NOT_FOUND", "Test case not found.");

  if (patch.kind === "SAMPLE" && Math.max(testCase.inputSizeBytes, testCase.outputSizeBytes) > SAMPLE_MAX_BYTES) {
    throw new AppError(409, "LIMIT_EXCEEDED", `Files larger than ${SAMPLE_MAX_BYTES} bytes cannot be sample test cases.`);
  }
  try {
    return await prisma.problemTestCase.update({ where: { id: caseId }, data: patch });
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(404, "TEST_CASE_NOT_FOUND", "Test case not found.");
    throw error;
  }
}

export async function deleteTestCase(problemId: string, caseId: string, now: Date): Promise<void> {
  await assertTestDataEditable(problemId, now);
  const testCase = await prisma.problemTestCase.findFirst({ where: { id: caseId, problemId } });
  if (!testCase) throw new AppError(404, "TEST_CASE_NOT_FOUND", "Test case not found.");
  await prisma.problemTestCase.deleteMany({ where: { id: caseId, problemId } });
  await deleteObjectsBestEffort([testCase.inputKey, testCase.outputKey]);
}
