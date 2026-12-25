import { Router } from "express";

export const healthRouter = Router();

// Liveness only: "the process is up and can answer HTTP".
// Task 2 adds a separate readiness check that also verifies the database.
healthRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
