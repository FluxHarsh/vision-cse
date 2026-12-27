import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { closeRedis } from "./lib/redis.js";
import { startBackgroundWorkers, stopBackgroundWorkers } from "./modules/submissions/submission.queue.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

// No callback on purpose: Express 5 also calls an app.listen callback when startup FAILS
// (e.g. port in use), which would print a false "listening" message. The 'listening' event
// fires only on success.
const server = app.listen(env.PORT);

server.on("listening", () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "Arena API listening");
  startBackgroundWorkers();
});

server.on("error", (error) => {
  // Most common cause: the port is already in use.
  logger.fatal({ err: error }, "server failed to start");
  process.exit(1);
});

let shuttingDown = false;

/**
 * Graceful shutdown: stop accepting new connections, let in-flight requests finish,
 * close workers, Redis, and the DB pool, then exit.
 */
function shutdown(reason: string, exitCode: number): void {
  if (shuttingDown) return; // ignore repeated signals (e.g. pressing Ctrl+C twice)
  shuttingDown = true;
  logger.info({ reason }, "shutting down");

  const forceExit = setTimeout(() => {
    logger.error("shutdown timed out, forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref(); // this timer alone must not keep the process alive

  server.close(() => {
    void stopBackgroundWorkers()
      .then(() => closeRedis())
      .then(() => prisma.$disconnect())
      .catch((err: unknown) => logger.error({ err }, "error during shutdown cleanup"))
      .finally(() => {
        logger.info("shutdown complete");
        process.exit(exitCode);
      });
  });
  server.closeIdleConnections(); // drop idle keep-alive sockets so close() can finish
}

process.on("SIGTERM", () => shutdown("SIGTERM", 0)); // sent by Docker / systemd on deploy
process.on("SIGINT", () => shutdown("SIGINT", 0)); // Ctrl+C in the terminal

// After one of these, the process state is unknown. Log it, stop cleanly, and exit non-zero
// so the process manager restarts a fresh process. Never keep running "as if nothing happened".
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled promise rejection");
  shutdown("unhandledRejection", 1);
});
process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "uncaught exception");
  shutdown("uncaughtException", 1);
});
