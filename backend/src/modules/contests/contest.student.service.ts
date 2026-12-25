import type { Contest, Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { createImmutableCache } from "../../lib/immutableCache.js";
import { prisma } from "../../lib/prisma.js";
import { getObjectText } from "../../lib/storage.js";
import { SAMPLE_MAX_BYTES } from "../problems/problem.rules.js";
import { toStudentProblem, type StudentSample } from "../problems/problem.student.js";
import { contestPhase, effectiveRegistrationCloses, registrationState } from "./contest.rules.js";
import type { StudentListQuery } from "./contest.student.schemas.js";

const NOT_FOUND = () => new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");

/** Students never see drafts or archived contests. For them those contests do not exist (404, not 403). */
async function loadVisibleContest(id: string): Promise<Contest> {
  const contest = await prisma.contest.findUnique({ where: { id } });
  if (!contest || contest.status !== "PUBLISHED") throw NOT_FOUND();
  return contest;
}

const seconds = (from: Date, to: Date) => Math.max(0, Math.ceil((to.getTime() - from.getTime()) / 1000));

export function toStudentContest(
  contest: Contest,
  context: { now: Date; isRegistered: boolean; problemCount: number },
) {
  const { now } = context;
  const phase = contestPhase(contest, now);
  return {
    id: contest.id,
    title: contest.title,
    description: contest.description,
    phase, // "upcoming" | "running" | "ended"
    startsAt: contest.startsAt,
    endsAt: contest.endsAt,
    durationMinutes: Math.round((contest.endsAt.getTime() - contest.startsAt.getTime()) / 60_000),
    // Countdown helpers, computed from the SERVER clock. null when not applicable.
    startsInSeconds: phase === "upcoming" ? seconds(now, contest.startsAt) : null,
    endsInSeconds: phase === "running" ? seconds(now, contest.endsAt) : null,
    registration: {
      state: registrationState(contest, now), // "not_open" | "open" | "closed"
      opensAt: contest.registrationOpensAt ?? contest.publishedAt,
      closesAt: effectiveRegistrationCloses(contest),
      isRegistered: context.isRegistered,
    },
    problemCount: context.problemCount,
    virtualEnabled: contest.virtualEnabled,
    serverTime: now.toISOString(),
  };
}

function phaseWhere(phase: StudentListQuery["phase"], now: Date): Prisma.ContestWhereInput {
  switch (phase) {
    case "upcoming":
      return { startsAt: { gt: now } };
    case "running":
      return { startsAt: { lte: now }, endsAt: { gt: now } };
    case "ended":
      return { endsAt: { lte: now } };
    default:
      return {};
  }
}

export async function listStudentContests(userId: string, query: StudentListQuery, now: Date) {
  const where: Prisma.ContestWhereInput = { status: "PUBLISHED", ...phaseWhere(query.phase, now) };
  const [rows, total] = await Promise.all([
    prisma.contest.findMany({
      where,
      orderBy: [{ startsAt: "desc" }, { id: "asc" }],
      take: query.limit,
      skip: query.offset,
      include: { _count: { select: { problems: true } } },
    }),
    prisma.contest.count({ where }),
  ]);
  // One query for "which of these has this student registered for", not one per contest.
  const registrations = await prisma.contestRegistration.findMany({
    where: { userId, contestId: { in: rows.map((row) => row.id) } },
    select: { contestId: true },
  });
  const registered = new Set(registrations.map((registration) => registration.contestId));

  return {
    items: rows.map((row) => toStudentContest(row, { now, isRegistered: registered.has(row.id), problemCount: row._count.problems })),
    total,
    limit: query.limit,
    offset: query.offset,
    serverTime: now.toISOString(),
  };
}

async function contestContext(userId: string, contest: Contest, now: Date) {
  const [registration, problemCount] = await Promise.all([
    prisma.contestRegistration.findUnique({ where: { contestId_userId: { contestId: contest.id, userId } } }),
    prisma.contestProblem.count({ where: { contestId: contest.id } }),
  ]);
  return { now, isRegistered: registration !== null, problemCount };
}

export async function getStudentContest(userId: string, id: string, now: Date) {
  const contest = await loadVisibleContest(id);
  return toStudentContest(contest, await contestContext(userId, contest, now));
}

export async function registerForContest(userId: string, id: string, now: Date) {
  const registration = await prisma.$transaction(async (tx) => {
    // Lock the contest row so an admin cannot unpublish it between our check and our insert.
    // FOR SHARE lets many students register at once; it only blocks someone changing the row.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM contests WHERE id = ${id}::uuid AND status = 'PUBLISHED' FOR SHARE`;
    if (locked.length === 0) throw NOT_FOUND();

    const contest = await tx.contest.findUniqueOrThrow({ where: { id } });
    const state = registrationState(contest, now);
    if (state === "not_open") throw new AppError(409, "REGISTRATION_NOT_OPEN", "Registration for this contest has not opened yet.");
    if (state === "closed") throw new AppError(409, "REGISTRATION_CLOSED", "Registration for this contest is closed.");

    // skipDuplicates = INSERT ... ON CONFLICT DO NOTHING: registering twice (double click, two tabs,
    // a retry) is harmless and never an error.
    await tx.contestRegistration.createMany({ data: [{ contestId: id, userId }], skipDuplicates: true });
    return tx.contestRegistration.findUniqueOrThrow({ where: { contestId_userId: { contestId: id, userId } } });
  });
  return { registeredAt: registration.registeredAt, contest: await getStudentContest(userId, id, now) };
}

/** Allowed only before the contest starts. Idempotent: not being registered is not an error. */
export async function unregisterFromContest(userId: string, id: string, now: Date): Promise<void> {
  const contest = await loadVisibleContest(id);
  if (contestPhase(contest, now) !== "upcoming") {
    throw new AppError(409, "CONTEST_STARTED", "You cannot withdraw once the contest has started.");
  }
  await prisma.contestRegistration.deleteMany({ where: { contestId: id, userId } });
}

// ---- Problems -------------------------------------------------------------------------------------

/**
 * Who may read a contest's problems (decision D39):
 *  - before the start: nobody (not even registered students);
 *  - while it runs: registered students only;
 *  - after it ends: every logged-in student (practice and upsolving).
 */
async function assertCanReadProblems(userId: string, contest: Contest, now: Date): Promise<void> {
  const phase = contestPhase(contest, now);
  if (phase === "upcoming") {
    throw new AppError(403, "CONTEST_NOT_STARTED", "The problems will be visible when the contest starts.", {
      startsAt: contest.startsAt,
    });
  }
  if (phase === "running") {
    const registration = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId: contest.id, userId } },
    });
    if (!registration) {
      throw new AppError(403, "NOT_REGISTERED", "You must be registered for this contest to see its problems.");
    }
  }
}

export async function listStudentProblems(userId: string, contestId: string, now: Date) {
  const contest = await loadVisibleContest(contestId);
  await assertCanReadProblems(userId, contest, now);
  const rows = await prisma.contestProblem.findMany({
    where: { contestId },
    orderBy: { position: "asc" },
    include: { problem: { select: { title: true, difficulty: true } } },
  });
  return rows.map((row) => ({
    label: row.label,
    position: row.position,
    points: row.points,
    title: row.problem.title,
    difficulty: row.problem.difficulty,
  }));
}

// Sample files are tiny and their keys are never overwritten, so they can be cached for the life of the process.
const sampleCache = createImmutableCache<string>(500);

async function loadSamples(problemId: string): Promise<StudentSample[]> {
  const cases = await prisma.problemTestCase.findMany({
    where: { problemId, kind: "SAMPLE", status: "READY" }, // HIDDEN cases are never even queried
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { inputKey: true, outputKey: true },
  });
  return Promise.all(
    cases.map(async (testCase) => ({
      input: await sampleCache.get(testCase.inputKey, () => getObjectText(testCase.inputKey, SAMPLE_MAX_BYTES)),
      output: await sampleCache.get(testCase.outputKey, () => getObjectText(testCase.outputKey, SAMPLE_MAX_BYTES)),
    })),
  );
}

export async function getStudentProblem(userId: string, contestId: string, label: string, now: Date) {
  const contest = await loadVisibleContest(contestId);
  await assertCanReadProblems(userId, contest, now);

  const link = await prisma.contestProblem.findUnique({
    where: { contestId_label: { contestId, label } },
    include: { problem: true },
  });
  if (!link) throw new AppError(404, "PROBLEM_NOT_FOUND", "Problem not found in this contest.");

  const samples = await loadSamples(link.problemId);
  return { label: link.label, points: link.points, ...toStudentProblem(link.problem, samples) };
}

// ---- Admin: who registered ------------------------------------------------------------------------

export async function listRegistrations(contestId: string, limit: number, offset: number) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId }, select: { id: true } });
  if (!contest) throw NOT_FOUND();
  const [rows, total] = await Promise.all([
    prisma.contestRegistration.findMany({
      where: { contestId },
      orderBy: [{ registeredAt: "asc" }, { userId: "asc" }],
      take: limit,
      skip: offset,
      include: { user: { select: { email: true, name: true, scholarNumber: true } } },
    }),
    prisma.contestRegistration.count({ where: { contestId } }),
  ]);
  return {
    total,
    limit,
    offset,
    items: rows.map((row) => ({
      userId: row.userId,
      email: row.user.email,
      name: row.user.name,
      scholarNumber: row.user.scholarNumber,
      registeredAt: row.registeredAt,
    })),
  };
}
