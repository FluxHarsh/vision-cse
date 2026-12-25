import { randomUUID } from "node:crypto";
import type { Problem, ProblemTestCase } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { mapLimit } from "../../lib/concurrency.js";
import { prisma } from "../../lib/prisma.js";
import { copyObject, deleteObject, newTestFileKeys } from "../../lib/storage.js";
import type { CreateProblemInput, ListProblemsQuery, UpdateProblemInput } from "./problem.schemas.js";
import { editableProblemFields, validateForPublish, type ProblemField } from "./problem.rules.js";

const NOT_FOUND = () => new AppError(404, "PROBLEM_NOT_FOUND", "Problem not found.");

export function isNoMatch(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
}

export function toAdminProblem(problem: Problem) {
  return {
    id: problem.id,
    title: problem.title,
    statement: problem.statement,
    inputFormat: problem.inputFormat,
    outputFormat: problem.outputFormat,
    constraints: problem.constraints,
    difficulty: problem.difficulty,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitMb: problem.memoryLimitMb,
    allowedLanguages: problem.allowedLanguages,
    status: problem.status,
    publishedAt: problem.publishedAt,
    createdById: problem.createdById,
    createdAt: problem.createdAt,
    updatedAt: problem.updatedAt,
  };
}

/** Test-case metadata for admins. Storage keys are internal and never returned. */
export function toAdminTestCase(testCase: ProblemTestCase) {
  return {
    id: testCase.id,
    position: testCase.position,
    kind: testCase.kind,
    weight: testCase.weight,
    status: testCase.status,
    inputSizeBytes: testCase.inputSizeBytes,
    outputSizeBytes: testCase.outputSizeBytes,
  };
}

export async function loadProblem(id: string): Promise<Problem> {
  const problem = await prisma.problem.findUnique({ where: { id } });
  if (!problem) throw NOT_FOUND();
  return problem;
}

/**
 * Decision D30: a problem is read-only once ANY contest that uses it has started
 * (contest not a draft and its start time has passed). To change it, clone it.
 */
export async function assertNotLocked(problemId: string, now: Date): Promise<void> {
  const startedUse = await prisma.contestProblem.findFirst({
    where: { problemId, contest: { status: { not: "DRAFT" }, startsAt: { lte: now } } },
    select: { contestId: true },
  });
  if (startedUse) {
    throw new AppError(
      409,
      "PROBLEM_LOCKED",
      "This problem is used by a contest that has started, so it can no longer be changed. Clone it to make a new version.",
    );
  }
}

/** Deletes files best-effort. A failure only leaves an orphan file (a cleanup job removes those later). */
export async function deleteObjectsBestEffort(keys: string[]): Promise<void> {
  const results = await Promise.allSettled(keys.map((key) => deleteObject(key)));
  results.forEach((result, index) => {
    if (result.status === "rejected") logger.warn({ key: keys[index], err: result.reason }, "could not delete object (orphaned)");
  });
}

export async function createProblem(input: CreateProblemInput, adminId: string): Promise<Problem> {
  return prisma.problem.create({ data: { ...input, createdById: adminId } });
}

export async function listProblems(query: ListProblemsQuery) {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.q ? { title: { contains: query.q, mode: "insensitive" as const } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.problem.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: query.limit, skip: query.offset }),
    prisma.problem.count({ where }),
  ]);
  return { items, total, limit: query.limit, offset: query.offset };
}

export async function getProblemWithTestCases(id: string) {
  const problem = await loadProblem(id);
  const testCases = await prisma.problemTestCase.findMany({
    where: { problemId: id },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return { problem, testCases };
}

export async function updateProblem(id: string, patch: UpdateProblemInput, now: Date): Promise<Problem> {
  const current = await loadProblem(id);
  await assertNotLocked(id, now);

  const allowed = new Set<ProblemField>(editableProblemFields(current.status));
  const forbidden = (Object.keys(patch) as ProblemField[]).filter((field) => !allowed.has(field));
  if (forbidden.length > 0) {
    throw new AppError(409, "FIELD_NOT_EDITABLE", "These fields cannot be changed on a published problem. Unpublish it first.", {
      fields: forbidden,
      status: current.status,
      editable: [...allowed],
    });
  }

  try {
    // `status` in the WHERE: fail instead of editing if the problem was published/unpublished meanwhile.
    return await prisma.problem.update({ where: { id, status: current.status }, data: patch });
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(409, "PROBLEM_CHANGED", "The problem was changed by someone else. Reload and try again.");
    throw error;
  }
}

export async function publishProblem(id: string, now: Date): Promise<Problem> {
  const problem = await loadProblem(id);
  if (problem.status !== "DRAFT") throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a draft problem can be published.");

  const testCases = await prisma.problemTestCase.findMany({ where: { problemId: id }, select: { kind: true, status: true } });
  const issues = validateForPublish(problem, testCases);
  if (issues.length > 0) {
    throw new AppError(409, "PROBLEM_NOT_PUBLISHABLE", "The problem is not ready to be published.", issues);
  }
  try {
    return await prisma.problem.update({ where: { id, status: "DRAFT" }, data: { status: "PUBLISHED", publishedAt: now } });
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a draft problem can be published.");
    throw error;
  }
}

export async function unpublishProblem(id: string): Promise<Problem> {
  const problem = await loadProblem(id);
  if (problem.status !== "PUBLISHED") throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a published problem can be unpublished.");

  const inUse = await prisma.contestProblem.findFirst({
    where: { problemId: id, contest: { status: { not: "DRAFT" } } },
    select: { contestId: true },
  });
  if (inUse) {
    throw new AppError(409, "PROBLEM_IN_USE", "A published contest uses this problem. Clone it to make changes.");
  }
  try {
    return await prisma.problem.update({ where: { id, status: "PUBLISHED" }, data: { status: "DRAFT", publishedAt: null } });
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a published problem can be unpublished.");
    throw error;
  }
}

export async function deleteProblem(id: string): Promise<void> {
  const problem = await loadProblem(id);
  if (problem.status !== "DRAFT") throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a draft problem can be deleted.");

  const used = await prisma.contestProblem.findFirst({ where: { problemId: id }, select: { contestId: true } });
  if (used) throw new AppError(409, "PROBLEM_IN_USE", "A contest uses this problem. Remove it from the contest first.");

  const testCases = await prisma.problemTestCase.findMany({ where: { problemId: id }, select: { inputKey: true, outputKey: true } });
  try {
    await prisma.problem.delete({ where: { id, status: "DRAFT" } }); // test-case rows cascade
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(409, "PROBLEM_INVALID_STATE", "Only a draft problem can be deleted.");
    throw error;
  }
  await deleteObjectsBestEffort(testCases.flatMap((testCase) => [testCase.inputKey, testCase.outputKey]));
}

/**
 * Makes an editable DRAFT copy (the way to "change" a locked or published problem).
 * Order matters: copy the FILES first, then write all rows in one transaction. If a copy fails
 * we delete the copies already made, so a failed clone leaves nothing behind.
 */
export async function cloneProblem(id: string, adminId: string): Promise<Problem> {
  const source = await loadProblem(id);
  const cases = await prisma.problemTestCase.findMany({
    where: { problemId: id, status: "READY" },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });

  const newProblemId = randomUUID();
  const plan = cases.map((testCase) => {
    const newId = randomUUID();
    return { testCase, newId, ...newTestFileKeys(newProblemId, newId) };
  });

  const copied: string[] = [];
  try {
    await mapLimit(plan, 8, async (item) => {
      await copyObject(item.testCase.inputKey, item.inputKey);
      copied.push(item.inputKey);
      await copyObject(item.testCase.outputKey, item.outputKey);
      copied.push(item.outputKey);
    });
  } catch (error) {
    await deleteObjectsBestEffort(copied);
    throw error instanceof AppError ? error : new AppError(502, "STORAGE_ERROR", "Could not copy the test data. Nothing was changed.", undefined, error);
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.problem.create({
        data: {
          id: newProblemId,
          title: `Copy of ${source.title}`.slice(0, 120),
          statement: source.statement,
          inputFormat: source.inputFormat,
          outputFormat: source.outputFormat,
          constraints: source.constraints,
          difficulty: source.difficulty,
          timeLimitMs: source.timeLimitMs,
          memoryLimitMb: source.memoryLimitMb,
          allowedLanguages: source.allowedLanguages,
          createdById: adminId,
        },
      });
      await tx.problemTestCase.createMany({
        data: plan.map((item) => ({
          id: item.newId,
          problemId: newProblemId,
          position: item.testCase.position,
          kind: item.testCase.kind,
          weight: item.testCase.weight,
          inputKey: item.inputKey,
          outputKey: item.outputKey,
          inputSizeBytes: item.testCase.inputSizeBytes,
          outputSizeBytes: item.testCase.outputSizeBytes,
          status: "READY" as const,
        })),
      });
      return created;
    });
  } catch (error) {
    await deleteObjectsBestEffort(copied);
    throw error;
  }
}
