import { Router } from "express";
import { z } from "zod";
import { parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { getLeaderboard, rebuildLeaderboard } from "./leaderboard.service.js";

const leaderboardQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Mounted under /api/v1/arena/contests (requireAuth applied in routes.ts). */
export const contestLeaderboardRouter = Router();

contestLeaderboardRouter.get("/:id/leaderboard", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const query = parseQuery(leaderboardQuery, req.query);
  res.json(
    await getLeaderboard(id, {
      limit: query.limit,
      offset: query.offset,
      requesterUserId: getAuthUser(req).id,
      now: new Date(),
    }),
  );
});

/** Mounted under /api/v1/arena/admin/contests. */
export const contestLeaderboardAdminRouter = Router();

contestLeaderboardAdminRouter.post("/:id/leaderboard/rebuild", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const result = await rebuildLeaderboard(id);
  req.log.info({ action: "leaderboard.rebuild", contestId: id, ...result }, "admin action");
  res.json({ ok: true, ...result });
});
