import { Router } from "express";
import { healthRouter } from "./modules/health/health.routes.js";

/** Every Arena route hangs off this router, mounted at /api/v1/arena in app.ts. */
export const apiRouter = Router();

apiRouter.use(healthRouter);
