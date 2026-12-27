import { randomUUID } from "node:crypto";
import type { Contest } from "../generated/prisma/client.js";
import type { ContestStatus, Role } from "../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { createSession } from "../modules/auth/session.service.js";
import type { Problem } from "../generated/prisma/client.js";
import type { TestCaseKind, TestCaseStatus } from "../generated/prisma/enums.js";
import { createUploadUrl, newTestFileKeys } from "../lib/storage.js";

export async function createUser(role: Role = "STUDENT") {
  return prisma.user.create({ data: { email: `${role.toLowerCase()}-${randomUUID()}@example.com`, role } });
}

/** A ready-to-send Cookie header for a fresh user with the given role. */
export async function loginCookie(role: Role): Promise<{ cookie: string; userId: string }> {
  const user = await createUser(role);
  const { token } = await createSession(user.id, undefined);
  return { cookie: `arena_session=${token}`, userId: user.id };
}

const HOUR = 60 * 60 * 1000;

export type TestPhase = "draft" | "upcoming" | "running" | "ended" | "archived";

/** Inserts a contest directly in the database, positioned in the requested phase relative to NOW. */
export async function makeContest(
  phase: TestPhase,
  createdById: string,
  overrides: Partial<Omit<Contest, "id">> = {},
): Promise<Contest> {
  const now = Date.now();
  const times: Record<TestPhase, { starts: number; ends: number; status: ContestStatus }> = {
    draft: { starts: now + 2 * HOUR, ends: now + 4 * HOUR, status: "DRAFT" },
    upcoming: { starts: now + 2 * HOUR, ends: now + 4 * HOUR, status: "PUBLISHED" },
    running: { starts: now - HOUR, ends: now + HOUR, status: "PUBLISHED" },
    ended: { starts: now - 4 * HOUR, ends: now - 2 * HOUR, status: "PUBLISHED" },
    archived: { starts: now - 4 * HOUR, ends: now - 2 * HOUR, status: "ARCHIVED" },
  };
  const t = times[phase];
  return prisma.contest.create({
    data: {
      title: `Test contest (${phase})`,
      startsAt: new Date(t.starts),
      endsAt: new Date(t.ends),
      status: t.status,
      publishedAt: t.status === "DRAFT" ? null : new Date(now - 5 * HOUR),
      createdById,
      ...overrides,
    },
  });
}

export async function makeProblem(
  createdById: string,
  overrides: Partial<Omit<Problem, "id" | "signature">> = {},
): Promise<Problem> {
  return prisma.problem.create({
    data: {
      title: `Test problem ${randomUUID().slice(0, 8)}`,
      statement: "Given two integers, print their sum.",
      allowedLanguages: ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      createdById,
      ...overrides,
    },
  });
}

/** A PUBLISHED problem inserted directly (no test data), enough for tests about contests. */
export async function makePublishedProblem(
  createdById: string,
  overrides: Partial<Omit<Problem, "id" | "signature">> = {},
): Promise<Problem> {
  return makeProblem(createdById, { status: "PUBLISHED", publishedAt: new Date(), ...overrides });
}

export async function attachProblem(contestId: string, problemId: string, label = "A", position = 0) {
  return prisma.contestProblem.create({ data: { contestId, problemId, label, position, points: 100 } });
}

/** Uploads bytes to a presigned URL exactly like the admin's browser would. */
export async function uploadToUrl(url: string, content: string): Promise<number> {
  const response = await fetch(url, { method: "PUT", body: content });
  return response.status;
}

/** Uploads a test case to storage and inserts its row (READY by default), like a finished admin upload. */
export async function addTestCase(
  problemId: string,
  kind: TestCaseKind,
  input: string,
  output: string,
  options: { position?: number; status?: TestCaseStatus } = {},
) {
  const id = randomUUID();
  const keys = newTestFileKeys(problemId, id);
  for (const [key, content] of [[keys.inputKey, input], [keys.outputKey, output]] as const) {
    const response = await fetch(await createUploadUrl(key, Buffer.byteLength(content)), { method: "PUT", body: content });
    if (!response.ok) throw new Error(`test upload failed: ${response.status}`);
  }
  return prisma.problemTestCase.create({
    data: {
      id,
      problemId,
      position: options.position ?? 0,
      kind,
      weight: 1,
      ...keys,
      inputSizeBytes: Buffer.byteLength(input),
      outputSizeBytes: Buffer.byteLength(output),
      status: options.status ?? "READY",
    },
  });
}
