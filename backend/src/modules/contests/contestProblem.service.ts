import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { contestPhase } from "./contest.rules.js";

export const MAX_PROBLEMS_PER_CONTEST = 26; // labels A to Z

const labelFor = (index: number) => String.fromCharCode(65 + index);

export async function listContestProblems(contestId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId }, select: { id: true } });
  if (!contest) throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");
  const rows = await prisma.contestProblem.findMany({
    where: { contestId },
    orderBy: { position: "asc" },
    include: { problem: { select: { id: true, title: true, difficulty: true, status: true } } },
  });
  return rows.map((row) => ({
    label: row.label,
    position: row.position,
    points: row.points,
    problem: row.problem,
  }));
}

/**
 * Replaces the contest's whole problem list in one transaction. Labels (A, B, C...) come from the
 * order, so they are always consecutive and unique.
 * Only before the contest starts (decision D25: everything is editable until then).
 */
export async function setContestProblems(
  contestId: string,
  items: { problemId: string; points: number }[],
  now: Date,
) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");
  const phase = contestPhase(contest, now);
  if (phase !== "draft" && phase !== "upcoming") {
    throw new AppError(409, "CONTEST_PROBLEMS_LOCKED", "The problems of a contest can only change before it starts.");
  }

  const problems = await prisma.problem.findMany({
    where: { id: { in: items.map((item) => item.problemId) } },
    select: { id: true, status: true },
  });
  const byId = new Map(problems.map((problem) => [problem.id, problem]));

  const unknown = items.filter((item) => !byId.has(item.problemId)).map((item) => item.problemId);
  if (unknown.length > 0) throw new AppError(400, "UNKNOWN_PROBLEM", "Some problems do not exist.", { problemIds: unknown });

  const unpublished = items.filter((item) => byId.get(item.problemId)?.status !== "PUBLISHED").map((item) => item.problemId);
  if (unpublished.length > 0) {
    throw new AppError(409, "PROBLEM_NOT_PUBLISHED", "Only published problems can be added to a contest.", { problemIds: unpublished });
  }

  await prisma.$transaction([
    prisma.contestProblem.deleteMany({ where: { contestId } }),
    prisma.contestProblem.createMany({
      data: items.map((item, index) => ({
        contestId,
        problemId: item.problemId,
        label: labelFor(index),
        position: index,
        points: item.points,
      })),
    }),
  ]);
  return listContestProblems(contestId);
}
