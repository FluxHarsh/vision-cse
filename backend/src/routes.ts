import { Router } from "express";
import { requireTrustedOrigin } from "./middleware/trustedOrigin.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";

/** Every Arena route hangs off this router, mounted at /api/v1/arena in app.ts. */
export const apiRouter = Router();

apiRouter.use(requireTrustedOrigin); // CSRF defence for every state-changing request below

apiRouter.use(healthRouter);
apiRouter.use(authRouter);
