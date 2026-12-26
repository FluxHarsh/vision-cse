import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { parseBody, parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";

/**
 * Task 15: Integrity events (anti-cheat records).
 * Events are untrusted client hints recorded strictly for human review.
 * Ownership is enforced: students can only record events for themselves / their own attempt.
 */

const recordIntegrityBody = z
  .object({
    contestId: z.uuid().optional(),
    assessmentId: z.uuid().optional(),
    attemptId: z.uuid().optional(),
    type: z.enum([
      "TAB_SWITCH",
      "WINDOW_BLUR",
      "FULLSCREEN_EXIT",
      "COPY_ATTEMPT",
      "PASTE_ATTEMPT",
      "RIGHT_CLICK",
      "DEVTOOLS_OPEN",
      "OTHER",
    ]),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((v) => Boolean(v.contestId || v.assessmentId || v.attemptId), {
    message: "provide at least one of contestId, assessmentId, or attemptId",
  });

const listIntegrityQuery = z.object({
  userId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const integrityLimiter = createRateLimiter({
  limit: env.INTEGRITY_EVENT_RATE_LIMIT_PER_MINUTE,
  windowMs: 60_000,
  message: "Too many integrity events reported.",
});

/** Mounted under /api/v1/arena/integrity-events (requireAuth applied in routes.ts). */
export const integrityRouter = Router();

integrityRouter.post("/", integrityLimiter, async (req, res) => {
  const user = getAuthUser(req);
  const body = parseBody(recordIntegrityBody, req.body);

  if (body.attemptId) {
    const attempt = await prisma.assessmentAttempt.findUnique({
      where: { id: body.attemptId },
      select: { userId: true },
    });
    if (!attempt || attempt.userId !== user.id) {
      throw new AppError(403, "FORBIDDEN", "You can only record integrity events for your own attempt.");
    }
  }

  const event = await prisma.integrityEvent.create({
    data: {
      userId: user.id,
      contestId: body.contestId ?? null,
      assessmentId: body.assessmentId ?? null,
      attemptId: body.attemptId ?? null,
      type: body.type,
      ...(body.metadata ? { metadata: body.metadata as object } : {}),
    },
    select: { id: true, type: true, recordedAt: true },
  });

  res.status(201).json({ event });
});

/** Mounted under /api/v1/arena/admin/integrity-events. */
export const integrityAdminRouter = Router();

integrityAdminRouter.get("/contests/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const { userId, limit, offset } = parseQuery(listIntegrityQuery, req.query);
  const where = { contestId: id, ...(userId ? { userId } : {}) };
  const [items, total] = await Promise.all([
    prisma.integrityEvent.findMany({
      where,
      orderBy: { recordedAt: "desc" },
      take: limit,
      skip: offset,
      include: { user: { select: { id: true, name: true, email: true, scholarNumber: true } } },
    }),
    prisma.integrityEvent.count({ where }),
  ]);
  res.json({ total, limit, offset, items });
});

integrityAdminRouter.get("/assessments/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const { userId, limit, offset } = parseQuery(listIntegrityQuery, req.query);
  const where = { assessmentId: id, ...(userId ? { userId } : {}) };
  const [items, total] = await Promise.all([
    prisma.integrityEvent.findMany({
      where,
      orderBy: { recordedAt: "desc" },
      take: limit,
      skip: offset,
      include: { user: { select: { id: true, name: true, email: true, scholarNumber: true } } },
    }),
    prisma.integrityEvent.count({ where }),
  ]);
  res.json({ total, limit, offset, items });
});
