import { Router } from "express";
import { requireRole } from "../../middleware/auth.js";
import { assessmentAdminRouter } from "../assessments/assessment.routes.js";
import { contestAdminRouter } from "../contests/contest.admin.routes.js";
import { dashboardAdminRouter } from "../dashboard/dashboard.routes.js";
import { integrityAdminRouter } from "../integrity/integrity.routes.js";
import { contestLeaderboardAdminRouter } from "../leaderboard/leaderboard.routes.js";
import { problemAdminRouter } from "../problems/problem.admin.routes.js";

/**
 * Everything under /api/v1/arena/admin. The role check is applied HERE, once, so any route
 * added to this router later is protected automatically: nobody can forget it on a single route.
 * (Decision D26: any ADMIN may manage any contest; DEVELOPER does not manage contests.)
 */
export const adminRouter = Router();

adminRouter.use(...requireRole("ADMIN"));

adminRouter.use("/contests", contestAdminRouter);
adminRouter.use("/contests", contestLeaderboardAdminRouter);
adminRouter.use("/problems", problemAdminRouter);
adminRouter.use("/assessments", assessmentAdminRouter);
adminRouter.use("/integrity-events", integrityAdminRouter);
adminRouter.use("/dashboard", dashboardAdminRouter);
