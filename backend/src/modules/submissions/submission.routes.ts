import { Router } from "express";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { parseBody, parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import {
  createSubmissionBody,
  judge0CallbackParams,
  listSubmissionsQuery,
  runSamplesBody,
  submitParams,
} from "./submission.schemas.js";
import {
  createSubmission,
  getOwnSubmission,
  handleJudge0Webhook,
  listOwnSubmissions,
  runOnSamples,
  verifyWebhookSecret,
} from "./submission.service.js";

const submitLimiter = createRateLimiter({
  limit: env.SUBMISSION_RATE_LIMIT_PER_MINUTE,
  windowMs: 60_000,
  message: "Too many submissions. Please wait a moment before submitting again.",
});

/** Mounted under /api/v1/arena/submissions (requireAuth applied in routes.ts). */
export const submissionRouter = Router();

submissionRouter.get("/", async (req, res) => {
  const query = parseQuery(listSubmissionsQuery, req.query);
  res.json(await listOwnSubmissions(getAuthUser(req).id, query));
});

submissionRouter.get("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ submission: await getOwnSubmission(getAuthUser(req).id, id) });
});

/** Mounted under /api/v1/arena/contests so contest submission routes match the plan URLs. */
export const contestSubmissionRouter = Router();

contestSubmissionRouter.post("/:id/problems/:label/submissions", submitLimiter, async (req, res) => {
  const { id, label } = parseParams(submitParams, req.params);
  const body = parseBody(createSubmissionBody, req.body);
  const user = getAuthUser(req);
  const submission = await createSubmission({
    userId: user.id,
    contestId: id,
    label,
    language: body.language,
    sourceCode: body.sourceCode,
    ...(body.virtualSessionId ? { virtualSessionId: body.virtualSessionId } : {}),
    now: new Date(),
  });
  req.log.info({ action: "submission.create", submissionId: submission.id, contestId: id, label, userId: user.id }, "student action");
  res.status(202).json({ submissionId: submission.id, submission });
});

contestSubmissionRouter.post("/:id/problems/:label/run", submitLimiter, async (req, res) => {
  const { id, label } = parseParams(submitParams, req.params);
  const body = parseBody(runSamplesBody, req.body);
  const user = getAuthUser(req);
  const results = await runOnSamples({
    userId: user.id,
    contestId: id,
    label,
    language: body.language,
    sourceCode: body.sourceCode,
    ...(body.customStdin !== undefined ? { customStdin: body.customStdin } : {}),
    now: new Date(),
  });
  res.json({ results });
});

/**
 * Judge0 webhook receiver.
 * Mounted OUTSIDE requireTrustedOrigin (Judge0 PUTs JSON directly with no Origin header).
 * Protected by an unguessable secret embedded in the URL (constant-time comparison).
 */
export const judge0WebhookRouter = Router();

judge0WebhookRouter.put("/judge0/callback/:secret", async (req, res) => {
  const { secret } = parseParams(judge0CallbackParams, req.params);
  if (!verifyWebhookSecret(secret)) {
    throw new AppError(403, "INVALID_WEBHOOK_SECRET", "Forbidden.");
  }
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
  const result = await handleJudge0Webhook(body);
  res.status(200).json({ ok: true, ...result });
});
