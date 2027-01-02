import { Queue, Worker } from "bullmq";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { getRedisConnectionOptions, isRedisConfigured } from "../../lib/redis.js";
import { Judge0HttpError } from "./judge0.client.js";
import { OnlineCompilerHttpError } from "./onlinecompiler.client.js";
import {
  dispatchSubmission,
  markSubmissionInfraFailure,
  reconcileStuckSubmissions,
  registerSubmissionEnqueuer,
} from "./submission.service.js";

/**
 * Task 9: Reliability layer — BullMQ submission queue, worker dispatcher,
 * exponential backoff retries, reconciler for stuck submissions, and expired session cleanup.
 */

export const SUBMISSION_QUEUE_NAME = "arena-submissions";

export interface SubmissionJobData {
  submissionId: string;
}

let submissionQueue: Queue<SubmissionJobData> | undefined;
let submissionWorker: Worker<SubmissionJobData> | undefined;
let reconcilerTimer: NodeJS.Timeout | undefined;
let cleanupTimer: NodeJS.Timeout | undefined;

export function getSubmissionQueue(): Queue<SubmissionJobData> | undefined {
  if (!isRedisConfigured()) return undefined;
  if (!submissionQueue) {
    submissionQueue = new Queue<SubmissionJobData>(SUBMISSION_QUEUE_NAME, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: { age: 3600, count: 5000 },
        removeOnFail: { age: 86_400, count: 5000 },
      },
    });
  }
  return submissionQueue;
}

export async function enqueueSubmission(submissionId: string): Promise<void> {
  const queue = getSubmissionQueue();
  if (!queue) {
    await dispatchSubmission(submissionId);
    return;
  }
  await queue.add("dispatch", { submissionId }, { jobId: `sub-${submissionId}` });
}

export async function getQueueStats(): Promise<{
  enabled: boolean;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}> {
  const queue = getSubmissionQueue();
  if (!queue) {
    return { enabled: false, waiting: 0, active: 0, delayed: 0, failed: 0 };
  }
  const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
  return {
    enabled: true,
    waiting: counts["waiting"] ?? 0,
    active: counts["active"] ?? 0,
    delayed: counts["delayed"] ?? 0,
    failed: counts["failed"] ?? 0,
  };
}

/** Removes expired/revoked sessions so the sessions table stays lean. */
export async function purgeExpiredSessions(): Promise<number> {
  const result = await prisma.session.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { not: null, lt: new Date(Date.now() - 86_400_000) } }],
    },
  });
  return result.count;
}

/** Starts BullMQ worker + reconciler + session cleanup timers. */
export function startBackgroundWorkers(): void {
  if (!isRedisConfigured() || !env.WORKERS_ENABLED) {
    logger.info("background workers disabled (set REDIS_URL and WORKERS_ENABLED=true to enable)");
    return;
  }

  registerSubmissionEnqueuer(enqueueSubmission);

  if (!submissionWorker) {
    submissionWorker = new Worker<SubmissionJobData>(
      SUBMISSION_QUEUE_NAME,
      async (job) => {
        await dispatchSubmission(job.data.submissionId);
      },
      {
        connection: getRedisConnectionOptions(),
        concurrency: env.QUEUE_CONCURRENCY,
      },
    );

    submissionWorker.on("failed", (job, err) => {
      const isFinalAttempt = job && job.attemptsMade >= (job.opts.attempts ?? 1);
      const isNonRetryable =
        (err instanceof Judge0HttpError && !err.retryable) ||
        (err instanceof OnlineCompilerHttpError && !err.retryable);
      logger.error(
        { err, jobId: job?.id, submissionId: job?.data.submissionId, attemptsMade: job?.attemptsMade },
        "submission dispatch job failed",
      );
      if (job && (isFinalAttempt || isNonRetryable)) {
        void markSubmissionInfraFailure(job.data.submissionId, err.message);
      }
    });
  }

  if (!reconcilerTimer) {
    reconcilerTimer = setInterval(() => {
      void reconcileStuckSubmissions().catch((err: unknown) => {
        logger.error({ err }, "reconciler tick failed");
      });
    }, env.RECONCILER_INTERVAL_MS);
    reconcilerTimer.unref();
  }

  if (!cleanupTimer) {
    cleanupTimer = setInterval(() => {
      void purgeExpiredSessions()
        .then((count) => {
          if (count > 0) logger.info({ deletedSessions: count }, "purged expired sessions");
        })
        .catch((err: unknown) => {
          logger.error({ err }, "session cleanup tick failed");
        });
    }, 3_600_000);
    cleanupTimer.unref();
  }

  logger.info({ concurrency: env.QUEUE_CONCURRENCY }, "Arena background workers started");
}

export async function stopBackgroundWorkers(): Promise<void> {
  if (reconcilerTimer) {
    clearInterval(reconcilerTimer);
    reconcilerTimer = undefined;
  }
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = undefined;
  }
  if (submissionWorker) {
    await submissionWorker.close();
    submissionWorker = undefined;
  }
  if (submissionQueue) {
    await submissionQueue.close();
    submissionQueue = undefined;
  }
}
