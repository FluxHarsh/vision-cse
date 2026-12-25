import { Router } from "express";
import { requireAuth } from "./middleware/auth.js";
import { requireTrustedOrigin } from "./middleware/trustedOrigin.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { contestStudentRouter } from "./modules/contests/contest.student.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { timeRouter } from "./modules/time/time.routes.js";

/** Every Arena route hangs off this router, mounted at /api/v1/arena in app.ts. */
export const apiRouter = Router();

apiRouter.use(requireTrustedOrigin); // CSRF defence for every state-changing request below

apiRouter.use(healthRouter);
apiRouter.use(authRouter);
apiRouter.use(timeRouter);
apiRouter.use("/contests", requireAuth, contestStudentRouter); // any logged-in user
apiRouter.use("/admin", adminRouter);
