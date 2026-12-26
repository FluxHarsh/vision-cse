import { Router } from "express";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { parseParams, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { contestPhase } from "../contests/contest.rules.js";

/**
 * Task 14: Virtual contests.
 * Allows replaying an ENDED contest with virtualEnabled=true under a personal timer.
 * Virtual submissions carry `virtualSessionId` and never touch the official leaderboard.
 * Mounted under /api/v1/arena/contests (requireAuth applied in routes.ts).
 */
export const virtualContestRouter = Router();

virtualContestRouter.post("/:id/virtual/start", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const user = getAuthUser(req);
  const now = new Date();

  const contest = await prisma.contest.findUnique({ where: { id } });
  if (!contest || contest.status !== "PUBLISHED") {
    throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");
  }
  if (contestPhase(contest, now) !== "ended") {
    throw new AppError(409, "CONTEST_NOT_ENDED", "Virtual sessions are only available after a contest has ended.");
  }
  if (!contest.virtualEnabled) {
    throw new AppError(403, "VIRTUAL_DISABLED", "Virtual participation is not enabled for this contest.");
  }

  const durationMs = contest.endsAt.getTime() - contest.startsAt.getTime();
  const endsAt = new Date(now.getTime() + durationMs);

  const session = await prisma.virtualSession.create({
    data: {
      contestId: id,
      userId: user.id,
      startedAt: now,
      endsAt,
    },
  });

  req.log.info({ action: "virtual.start", contestId: id, sessionId: session.id, userId: user.id }, "student action");
  res.status(201).json({
    session: {
      id: session.id,
      contestId: session.contestId,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      remainingSeconds: Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / 1000)),
    },
  });
});

virtualContestRouter.get("/:id/virtual/sessions", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const user = getAuthUser(req);
  const now = new Date();

  const sessions = await prisma.virtualSession.findMany({
    where: { contestId: id, userId: user.id },
    orderBy: { startedAt: "desc" },
  });

  res.json({
    items: sessions.map((s) => ({
      id: s.id,
      contestId: s.contestId,
      startedAt: s.startedAt,
      endsAt: s.endsAt,
      active: now < s.endsAt,
      remainingSeconds: Math.max(0, Math.ceil((s.endsAt.getTime() - now.getTime()) / 1000)),
    })),
  });
});
