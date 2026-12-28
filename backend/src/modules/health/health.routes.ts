import { Router } from "express";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { withTimeout } from "../../lib/timeout.js";

export const healthRouter = Router();

// Liveness: "the process is up and can answer HTTP". Never touches the database,
// so a database outage does not make an orchestrator restart a perfectly healthy process.
healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Readiness: "this instance can actually serve traffic", i.e. the database answers.
healthRouter.get("/ready", async (req, res) => {
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, 2_000, "database readiness check");
  } catch (error) {
    req.log.error({ err: error }, "readiness check failed");
    throw new AppError(503, "NOT_READY", "Database is not reachable.");
  }
  res.json({ status: "ready" });
});
