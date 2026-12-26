import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { AppError } from "./errors.js";
import { logger } from "./logger.js";

/**
 * Lazy singleton Redis client (our own Redis — NOT Judge0's internal Redis).
 * Used for BullMQ queues (Task 9), leaderboards & caching (Task 10), and health checks.
 */
let client: Redis | undefined;

export function isRedisConfigured(): boolean {
  return Boolean(env.REDIS_URL);
}

export function getRedisClient(): Redis {
  if (client) return client;
  if (!env.REDIS_URL) {
    throw new AppError(503, "REDIS_NOT_CONFIGURED", "Redis is not configured on this server.");
  }
  client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null, // required by BullMQ
    enableReadyCheck: true,
    lazyConnect: false,
  });
  client.on("error", (err) => {
    logger.error({ err }, "redis connection error");
  });
  return client;
}

/** Creates a dedicated connection options object for BullMQ workers (BullMQ wants separate blocking connections). */
export function getRedisConnectionOptions(): { url: string; maxRetriesPerRequest: null } {
  if (!env.REDIS_URL) {
    throw new AppError(503, "REDIS_NOT_CONFIGURED", "Redis is not configured on this server.");
  }
  return { url: env.REDIS_URL, maxRetriesPerRequest: null };
}

export async function closeRedis(): Promise<void> {
  if (!client) return;
  const toClose = client;
  client = undefined;
  await toClose.quit().catch((err: unknown) => {
    logger.error({ err }, "error closing redis client");
    toClose.disconnect();
  });
}
