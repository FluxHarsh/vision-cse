import { Router } from "express";
import { requireAuth } from "./middleware/auth.js";
import { requireTrustedOrigin } from "./middleware/trustedOrigin.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { assessmentStudentRouter } from "./modules/assessments/assessment.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { contestStudentRouter } from "./modules/contests/contest.student.routes.js";
import { metricsRouter } from "./modules/dashboard/dashboard.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { integrityRouter } from "./modules/integrity/integrity.routes.js";
import { contestLeaderboardRouter } from "./modules/leaderboard/leaderboard.routes.js";
import { contestSubmissionRouter, submissionRouter } from "./modules/submissions/submission.routes.js";
import { timeRouter } from "./modules/time/time.routes.js";
import { virtualContestRouter } from "./modules/virtual/virtual.routes.js";

/** Every Arena route hangs off this router, mounted at /api/v1/arena in app.ts. */
export const apiRouter = Router();

apiRouter.use(requireTrustedOrigin); // CSRF defence for every state-changing request below

apiRouter.use(healthRouter);
apiRouter.use("/metrics", metricsRouter); // protected by METRICS_TOKEN
apiRouter.use(authRouter);
apiRouter.use(timeRouter);
apiRouter.use("/contests", requireAuth, contestStudentRouter); // any logged-in user
apiRouter.use("/contests", requireAuth, contestSubmissionRouter);
apiRouter.use("/contests", requireAuth, contestLeaderboardRouter);
apiRouter.use("/contests", requireAuth, virtualContestRouter);
apiRouter.use("/submissions", requireAuth, submissionRouter);
apiRouter.use("/assessments", requireAuth, assessmentStudentRouter);
apiRouter.use("/integrity-events", requireAuth, integrityRouter);
apiRouter.use("/admin", adminRouter);
