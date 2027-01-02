import { Router } from "express";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { renderPrometheusMetrics } from "../../lib/metrics.js";
import { prisma } from "../../lib/prisma.js";
import { parseParams, uuidParam } from "../../lib/validate.js";
import { checkJudge0Health } from "../submissions/judge0.client.js";
import { checkOnlineCompilerHealth } from "../submissions/onlinecompiler.client.js";
import { getQueueStats } from "../submissions/submission.queue.js";

/**
 * Task 16: Admin dashboard statistics & private Prometheus metrics endpoint.
 */
export const dashboardAdminRouter = Router();

dashboardAdminRouter.get("/stats", async (_req, res) => {
  const [
    totalUsers,
    totalContests,
    totalProblems,
    totalAssessments,
    queuedSubmissions,
    runningSubmissions,
    infraFailureSubmissions,
    queue,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.contest.count(),
    prisma.problem.count(),
    prisma.assessment.count(),
    prisma.submission.count({ where: { status: "QUEUED" } }),
    prisma.submission.count({ where: { status: "RUNNING" } }),
    prisma.submission.count({ where: { status: "INFRA_FAILURE" } }),
    getQueueStats(),
  ]);

  const judge0 =
    env.EXECUTION_PROVIDER === "onlinecompiler"
      ? await checkOnlineCompilerHealth()
      : env.JUDGE0_URL
        ? await checkJudge0Health()
        : { ok: false, error: "not configured" };

  res.json({
    counts: {
      users: totalUsers,
      contests: totalContests,
      problems: totalProblems,
      assessments: totalAssessments,
    },
    submissions: {
      queued: queuedSubmissions,
      running: runningSubmissions,
      infraFailure: infraFailureSubmissions,
    },
    queue,
    judge0,
    serverTime: new Date().toISOString(),
  });
});

dashboardAdminRouter.get("/contests/:id/stats", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const contest = await prisma.contest.findUnique({ where: { id }, select: { id: true, title: true } });
  if (!contest) throw new AppError(404, "CONTEST_NOT_FOUND", "Contest not found.");

  const [registrations, byStatus, byVerdict, integrityEvents] = await Promise.all([
    prisma.contestRegistration.count({ where: { contestId: id } }),
    prisma.submission.groupBy({
      by: ["status"],
      where: { contestId: id },
      _count: { _all: true },
    }),
    prisma.submission.groupBy({
      by: ["verdict"],
      where: { contestId: id, verdict: { not: null } },
      _count: { _all: true },
    }),
    prisma.integrityEvent.count({ where: { contestId: id } }),
  ]);

  res.json({
    contestId: id,
    registrations,
    submissionsByStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
    submissionsByVerdict: Object.fromEntries(byVerdict.map((r) => [r.verdict ?? "UNKNOWN", r._count._all])),
    integrityEvents,
  });
});

/** Mounted under /api/v1/arena/metrics — protected by METRICS_TOKEN bearer token (never public). */
export const metricsRouter = Router();

metricsRouter.get("/", async (req, res) => {
  if (!env.METRICS_TOKEN) {
    throw new AppError(404, "NOT_FOUND", "Metrics endpoint is not enabled.");
  }
  const auth = req.get("authorization") ?? "";
  if (auth !== `Bearer ${env.METRICS_TOKEN}`) {
    throw new AppError(403, "FORBIDDEN", "Invalid metrics token.");
  }

  const [queued, running, infraFailure, queue] = await Promise.all([
    prisma.submission.count({ where: { status: "QUEUED" } }),
    prisma.submission.count({ where: { status: "RUNNING" } }),
    prisma.submission.count({ where: { status: "INFRA_FAILURE" } }),
    getQueueStats(),
  ]);

  res.set("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(
    renderPrometheusMetrics({
      arena_submissions_queued: queued,
      arena_submissions_running: running,
      arena_submissions_infra_failure: infraFailure,
      arena_queue_waiting: queue.waiting,
      arena_queue_active: queue.active,
      arena_queue_delayed: queue.delayed,
      arena_queue_failed: queue.failed,
    }),
  );
});
