import type { Contest } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { getRedisClient, isRedisConfigured } from "../../lib/redis.js";

/**
 * Task 10: Scoring & Redis Leaderboard.
 *
 * Source of truth: Postgres table `contest_best_results`.
 * Redis sorted set (`arena:lb:<contestId>`) is a fast materialized view that can be
 * rebuilt at any time with `rebuildLeaderboard(contestId)`.
 *
 * Score encoding into IEEE-754 double (53 bits of exact integer precision):
 *   score = totalPoints * 1_000_000_000 + (999_999 - min(totalPenalty, 999_999)) * 1_000 + (999 - tie)
 * Max points supported safely: ~9,000,000 (far above 26 * 10,000 = 260,000).
 */
const PENALTY_BASE = 1_000_000;
const SCORE_SCALE = 1_000_000_000;

export function encodeLeaderboardScore(totalPoints: number, totalPenaltyMinutes: number): number {
  const clampedPoints = Math.max(0, Math.min(totalPoints, 9_000_000));
  const clampedPenalty = Math.max(0, Math.min(Math.floor(totalPenaltyMinutes), PENALTY_BASE - 1));
  return clampedPoints * SCORE_SCALE + (PENALTY_BASE - 1 - clampedPenalty);
}

export function officialLeaderboardKey(contestId: string): string {
  return `arena:lb:${contestId}`;
}

export function virtualLeaderboardKey(contestId: string): string {
  return `arena:lb:virtual:${contestId}`;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string | null;
  scholarNumber: string | null;
  totalPoints: number;
  totalPenaltyMinutes: number;
  solvedCount: number;
  problems: Record<
    string,
    {
      score: number;
      solved: boolean;
      wrongAttempts: number;
      solveTimeMinutes: number | null;
      penaltyMinutes: number;
    }
  >;
}

export function isLeaderboardFrozen(contest: Pick<Contest, "endsAt" | "freezeMinutesBeforeEnd">, now: Date): boolean {
  if (contest.freezeMinutesBeforeEnd <= 0) return false;
  if (now >= contest.endsAt) return false; // unfreeze after contest ends
  const freezeAt = contest.endsAt.getTime() - contest.freezeMinutesBeforeEnd * 60_000;
  return now.getTime() >= freezeAt;
}

/**
 * Recomputes a single user's aggregate official standing from `contest_best_results`
 * and updates the Redis sorted set. Safe to call repeatedly (idempotent).
 */
export async function syncUserLeaderboardScore(contestId: string, userId: string): Promise<void> {
  if (!isRedisConfigured()) return;
  try {
    const rows = await prisma.contestBestResult.findMany({
      where: { contestId, userId },
      select: { bestScore: true, penaltyMinutes: true },
    });
    const totalPoints = rows.reduce((sum, r) => sum + r.bestScore, 0);
    const totalPenalty = rows.reduce((sum, r) => sum + r.penaltyMinutes, 0);
    const encoded = encodeLeaderboardScore(totalPoints, totalPenalty);
    const redis = getRedisClient();
    await redis.zadd(officialLeaderboardKey(contestId), encoded, userId);
  } catch (err) {
    logger.warn({ err, contestId, userId }, "failed to update redis leaderboard; postgres remains authoritative");
  }
}

/**
 * Updates `contest_best_results` in Postgres after an official submission is judged.
 * Virtual submissions (`submission.virtualSessionId !== null`) MUST never call this.
 */
export async function recordOfficialSubmissionResult(input: {
  contestId: string;
  userId: string;
  problemId: string;
  verdict: string;
  score: number;
  submittedAt: Date;
  contestStartsAt: Date;
  penaltyPerWrongMinutes: number;
}): Promise<void> {
  const { contestId, userId, problemId, verdict, score, submittedAt, contestStartsAt, penaltyPerWrongMinutes } = input;
  const isAccepted = verdict === "ACCEPTED";
  const isCountedWrong = verdict !== "ACCEPTED" && verdict !== "COMPILATION_ERROR";

  await prisma.$transaction(async (tx) => {
    const existing = await tx.contestBestResult.findUnique({
      where: { contestId_userId_problemId: { contestId, userId, problemId } },
    });

    const elapsedMinutes = Math.max(0, Math.floor((submittedAt.getTime() - contestStartsAt.getTime()) / 60_000));

    if (!existing) {
      const wrongAttempts = isCountedWrong ? 1 : 0;
      const solveTimeMinutes = isAccepted ? elapsedMinutes : null;
      const penaltyMinutes = isAccepted ? elapsedMinutes : 0;

      await tx.contestBestResult.create({
        data: {
          contestId,
          userId,
          problemId,
          bestScore: score,
          solved: isAccepted,
          wrongAttempts,
          solveTimeMinutes,
          penaltyMinutes,
          firstAcceptedAt: isAccepted ? submittedAt : null,
        },
      });
      return;
    }

    const bestScore = Math.max(existing.bestScore, score);
    if (existing.solved) {
      // Once solved, keep the first accepted time & penalty; only raise score if somehow higher.
      if (bestScore !== existing.bestScore) {
        await tx.contestBestResult.update({
          where: { contestId_userId_problemId: { contestId, userId, problemId } },
          data: { bestScore },
        });
      }
      return;
    }

    if (isAccepted) {
      const penaltyMinutes = elapsedMinutes + existing.wrongAttempts * penaltyPerWrongMinutes;
      await tx.contestBestResult.update({
        where: { contestId_userId_problemId: { contestId, userId, problemId } },
        data: {
          bestScore,
          solved: true,
          solveTimeMinutes: elapsedMinutes,
          penaltyMinutes,
          firstAcceptedAt: submittedAt,
        },
      });
    } else {
      await tx.contestBestResult.update({
        where: { contestId_userId_problemId: { contestId, userId, problemId } },
        data: {
          bestScore,
          wrongAttempts: existing.wrongAttempts + (isCountedWrong ? 1 : 0),
        },
      });
    }
  });

  await syncUserLeaderboardScore(contestId, userId);
}

/**
 * Rebuilds the entire Redis sorted set for a contest from Postgres (`contest_best_results`).
 * Recoverable in one call after Redis FLUSHALL / restart.
 */
export async function rebuildLeaderboard(contestId: string): Promise<{ userCount: number }> {
  const rows = await prisma.contestBestResult.findMany({
    where: { contestId },
    select: { userId: true, bestScore: true, penaltyMinutes: true },
  });

  const totals = new Map<string, { points: number; penalty: number }>();
  for (const row of rows) {
    const cur = totals.get(row.userId) ?? { points: 0, penalty: 0 };
    cur.points += row.bestScore;
    cur.penalty += row.penaltyMinutes;
    totals.set(row.userId, cur);
  }

  if (isRedisConfigured()) {
    const redis = getRedisClient();
    const key = officialLeaderboardKey(contestId);
    const tempKey = `${key}:rebuild:${Date.now()}`;
    const pipeline = redis.pipeline();
    pipeline.del(tempKey);
    for (const [userId, total] of totals) {
      pipeline.zadd(tempKey, encodeLeaderboardScore(total.points, total.penalty), userId);
    }
    if (totals.size > 0) {
      pipeline.rename(tempKey, key);
    } else {
      pipeline.del(key);
    }
    await pipeline.exec();
  }

  return { userCount: totals.size };
}

/**
 * Computes leaderboard directly from Postgres (used as fallback when Redis is unavailable
 * and to hydrate problem-by-problem breakdown for the top N users).
 */
export async function getLeaderboard(
  contestId: string,
  options: { limit: number; offset: number; requesterUserId?: string; now?: Date },
): Promise<{
  contestId: string;
  frozen: boolean;
  total: number;
  items: LeaderboardEntry[];
  myEntry: LeaderboardEntry | null;
}> {
  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: { id: true, endsAt: true, freezeMinutesBeforeEnd: true },
  });
  const now = options.now ?? new Date();
  const frozen = contest ? isLeaderboardFrozen(contest, now) : false;

  const [contestProblems, allResults] = await Promise.all([
    prisma.contestProblem.findMany({
      where: { contestId },
      select: { problemId: true, label: true },
    }),
    prisma.contestBestResult.findMany({
      where: { contestId },
      include: { user: { select: { id: true, name: true, scholarNumber: true } } },
    }),
  ]);

  const labelByProblem = new Map(contestProblems.map((p) => [p.problemId, p.label]));
  const byUser = new Map<
    string,
    {
      userId: string;
      name: string | null;
      scholarNumber: string | null;
      totalPoints: number;
      totalPenaltyMinutes: number;
      solvedCount: number;
      problems: LeaderboardEntry["problems"];
    }
  >();

  for (const row of allResults) {
    let entry = byUser.get(row.userId);
    if (!entry) {
      entry = {
        userId: row.userId,
        name: row.user.name,
        scholarNumber: row.user.scholarNumber,
        totalPoints: 0,
        totalPenaltyMinutes: 0,
        solvedCount: 0,
        problems: {},
      };
      byUser.set(row.userId, entry);
    }
    entry.totalPoints += row.bestScore;
    entry.totalPenaltyMinutes += row.penaltyMinutes;
    if (row.solved) entry.solvedCount += 1;
    const label = labelByProblem.get(row.problemId) ?? row.problemId;
    entry.problems[label] = {
      score: row.bestScore,
      solved: row.solved,
      wrongAttempts: row.wrongAttempts,
      solveTimeMinutes: row.solveTimeMinutes,
      penaltyMinutes: row.penaltyMinutes,
    };
  }

  const ranked = [...byUser.values()]
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (a.totalPenaltyMinutes !== b.totalPenaltyMinutes) return a.totalPenaltyMinutes - b.totalPenaltyMinutes;
      return a.userId.localeCompare(b.userId);
    })
    .map((entry, idx) => ({ rank: idx + 1, ...entry }));

  const items = ranked.slice(options.offset, options.offset + options.limit);
  const myEntry = options.requesterUserId ? (ranked.find((e) => e.userId === options.requesterUserId) ?? null) : null;

  return {
    contestId,
    frozen,
    total: ranked.length,
    items,
    myEntry,
  };
}
