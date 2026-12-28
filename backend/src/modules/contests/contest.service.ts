import type { Contest, Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import type { CreateContestInput, ListContestsQuery, UpdateContestInput } from "./contest.schemas.js";
import {
  contestPhase,
  editableFields,
  effectiveRegistrationCloses,
  registrationState,
  validateTimeline,
  type ContestPhase,
  type EditableField,
} from "./contest.rules.js";

const NOT_FOUND = () => new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");

/** Prisma reports "record to update/delete not found" (our WHERE no longer matched) as P2025. */
function isNoMatch(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
}

/** What the admin API returns. Dates are ISO-8601 UTC strings (JSON.stringify does that for Date). */
export function toAdminContest(contest: Contest, now: Date) {
  return {
    id: contest.id,
    title: contest.title,
    description: contest.description,
    status: contest.status,
    phase: contestPhase(contest, now), // derived from the clock, never stored
    startsAt: contest.startsAt,
    endsAt: contest.endsAt,
    durationMinutes: Math.round((contest.endsAt.getTime() - contest.startsAt.getTime()) / 60_000),
    registration: {
      state: registrationState(contest, now),
      opensAt: contest.registrationOpensAt,
      closesAt: effectiveRegistrationCloses(contest), // what is actually enforced
      closesAtIsDefault: contest.registrationClosesAt === null,
    },
    scoring: {
      penaltyPerWrongMinutes: contest.penaltyPerWrongMinutes,
      partialScoring: contest.partialScoring,
    },
    virtualEnabled: contest.virtualEnabled,
    createdById: contest.createdById,
    publishedAt: contest.publishedAt,
    createdAt: contest.createdAt,
    updatedAt: contest.updatedAt,
  };
}

async function loadContest(id: string): Promise<Contest> {
  const contest = await prisma.contest.findUnique({ where: { id } });
  if (!contest) throw NOT_FOUND();
  return contest;
}

function timelineOrThrow(times: Parameters<typeof validateTimeline>[0]): void {
  const issues = validateTimeline(times);
  if (issues.length > 0) {
    throw new AppError(400, "INVALID_TIMELINE", "The contest times are not valid.", issues);
  }
}

export async function createContest(input: CreateContestInput, adminId: string): Promise<Contest> {
  timelineOrThrow(input);
  // A draft may carry any times (an admin may prepare it early); publishing enforces "in the future".
  return prisma.contest.create({ data: { ...input, createdById: adminId } });
}

function phaseWhere(phase: ContestPhase, now: Date): Prisma.ContestWhereInput {
  switch (phase) {
    case "draft":
      return { status: "DRAFT" };
    case "archived":
      return { status: "ARCHIVED" };
    case "upcoming":
      return { status: "PUBLISHED", startsAt: { gt: now } };
    case "running":
      return { status: "PUBLISHED", startsAt: { lte: now }, endsAt: { gt: now } };
    case "ended":
      return { status: "PUBLISHED", endsAt: { lte: now } };
  }
}

export async function listContests(query: ListContestsQuery, now: Date) {
  const where = query.phase ? phaseWhere(query.phase, now) : {};
  const [items, total] = await Promise.all([
    prisma.contest.findMany({
      where,
      orderBy: [{ startsAt: "desc" }, { id: "asc" }], // id breaks ties so paging is stable
      take: query.limit,
      skip: query.offset,
    }),
    prisma.contest.count({ where }),
  ]);
  return { items, total, limit: query.limit, offset: query.offset };
}

export async function getContest(id: string): Promise<Contest> {
  return loadContest(id);
}

export async function updateContest(id: string, patch: UpdateContestInput, now: Date): Promise<Contest> {
  const current = await loadContest(id);
  const phase = contestPhase(current, now);

  // 1. Only fields that are still safe to change in this phase (decision D25).
  const allowed = new Set<EditableField>(editableFields(phase));
  const forbidden = (Object.keys(patch) as EditableField[]).filter((field) => !allowed.has(field));
  if (forbidden.length > 0) {
    throw new AppError(
      409,
      "FIELD_NOT_EDITABLE",
      `These fields cannot be changed while the contest is ${phase}.`,
      { fields: forbidden, phase, editable: [...allowed] },
    );
  }

  // 2. Merge the edit into the current values and validate the COMPLETE set of times.
  const merged = {
    startsAt: patch.startsAt ?? current.startsAt,
    endsAt: patch.endsAt ?? current.endsAt,
    registrationOpensAt: patch.registrationOpensAt === undefined ? current.registrationOpensAt : patch.registrationOpensAt,
    registrationClosesAt:
      patch.registrationClosesAt === undefined ? current.registrationClosesAt : patch.registrationClosesAt,
  };
  timelineOrThrow(merged);

  // 3. Phase-specific time rules.
  if (phase === "upcoming" && patch.startsAt && patch.startsAt <= now) {
    throw new AppError(400, "INVALID_TIMELINE", "The contest times are not valid.", [
      { path: "startsAt", message: "must be in the future for a published contest" },
    ]);
  }
  if (phase === "running") {
    const issues: { path: string; message: string }[] = [];
    if (patch.endsAt && patch.endsAt <= current.endsAt) {
      issues.push({ path: "endsAt", message: "a running contest can only be extended, not shortened" });
    }
    if (patch.registrationClosesAt !== undefined) {
      const newCloses = patch.registrationClosesAt ?? current.startsAt;
      if (newCloses < effectiveRegistrationCloses(current)) {
        issues.push({ path: "registrationClosesAt", message: "registration can only be extended, not shortened" });
      }
    }
    if (issues.length > 0) throw new AppError(400, "INVALID_TIMELINE", "The contest times are not valid.", issues);
  }

  // 4. Write. `status` in the WHERE makes this fail (instead of silently editing) if the contest
  //    was archived or unpublished by someone else in the meantime.
  try {
    return await prisma.contest.update({ where: { id, status: current.status }, data: patch });
  } catch (error) {
    if (isNoMatch(error)) {
      throw new AppError(409, "CONTEST_CHANGED", "The contest was changed by someone else. Reload and try again.");
    }
    throw error;
  }
}

/** Moves a contest between states. The WHERE clause makes the transition atomic and race-safe. */
async function transition(id: string, from: Contest["status"], data: Prisma.ContestUpdateInput): Promise<Contest> {
  try {
    return await prisma.contest.update({ where: { id, status: from }, data });
  } catch (error) {
    if (isNoMatch(error)) {
      throw new AppError(409, "CONTEST_INVALID_STATE", "The contest is not in a state that allows this action.");
    }
    throw error;
  }
}

export async function publishContest(id: string, now: Date): Promise<Contest> {
  const contest = await loadContest(id);
  if (contest.status !== "DRAFT") {
    throw new AppError(409, "CONTEST_INVALID_STATE", "Only a draft contest can be published.");
  }
  if (contest.startsAt <= now) {
    throw new AppError(409, "CONTEST_START_IN_PAST", "The start time is in the past. Edit the contest times first.");
  }

  // A contest needs problems, and every one of them must be published.
  const problems = await prisma.contestProblem.findMany({
    where: { contestId: id },
    select: { label: true, problem: { select: { title: true, status: true } } },
  });
  const issues = [
    ...(problems.length === 0 ? [{ path: "problems", message: "add at least one problem" }] : []),
    ...problems
      .filter((row) => row.problem.status !== "PUBLISHED")
      .map((row) => ({ path: `problems.${row.label}`, message: `"${row.problem.title}" is not published` })),
  ];
  if (issues.length > 0) throw new AppError(409, "CONTEST_NOT_PUBLISHABLE", "The contest is not ready to be published.", issues);

  return transition(id, "DRAFT", { status: "PUBLISHED", publishedAt: now });
}

export async function unpublishContest(id: string, now: Date): Promise<Contest> {
  return prisma.$transaction(async (tx) => {
    // FOR UPDATE waits for any student who is registering right now (they hold FOR SHARE), and makes
    // later registrations wait for us. So "no registrations" below stays true until we commit.
    await tx.$queryRaw`SELECT id FROM contests WHERE id = ${id}::uuid FOR UPDATE`;
    const contest = await tx.contest.findUnique({ where: { id } });
    if (!contest) throw NOT_FOUND();
    if (contestPhase(contest, now) !== "upcoming") {
      throw new AppError(409, "CONTEST_INVALID_STATE", "Only a published contest that has not started can be unpublished.");
    }
    if ((await tx.contestRegistration.count({ where: { contestId: id } })) > 0) {
      throw new AppError(409, "CONTEST_HAS_REGISTRATIONS", "Students have already registered. Archive the contest instead of unpublishing it.");
    }
    return tx.contest.update({ where: { id }, data: { status: "DRAFT", publishedAt: null } });
  });
}

export async function archiveContest(id: string, now: Date): Promise<Contest> {
  const contest = await loadContest(id);
  const phase = contestPhase(contest, now);
  if (phase !== "upcoming" && phase !== "ended") {
    // Never yank a live contest out from under the people competing in it.
    throw new AppError(409, "CONTEST_INVALID_STATE", "Only an upcoming (cancelled) or ended contest can be archived.");
  }
  return transition(id, "PUBLISHED", { status: "ARCHIVED" });
}

export async function deleteContest(id: string): Promise<void> {
  const contest = await loadContest(id);
  if (contest.status !== "DRAFT") {
    throw new AppError(409, "CONTEST_INVALID_STATE", "Only a draft contest can be deleted. Archive it instead.");
  }
  try {
    await prisma.contest.delete({ where: { id, status: "DRAFT" } });
  } catch (error) {
    if (isNoMatch(error)) throw new AppError(409, "CONTEST_INVALID_STATE", "Only a draft contest can be deleted.");
    throw error;
  }
}
