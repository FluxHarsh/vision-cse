import { Router } from "express";
import { parseBody, parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { registrationsQuery } from "./contest.student.schemas.js";
import { listRegistrations } from "./contest.student.service.js";
import { createContestBody, listContestsQuery, setContestProblemsBody, updateContestBody } from "./contest.schemas.js";
import { listContestProblems, setContestProblems } from "./contestProblem.service.js";
import {
  archiveContest,
  createContest,
  deleteContest,
  getContest,
  listContests,
  publishContest,
  toAdminContest,
  unpublishContest,
  updateContest,
} from "./contest.service.js";

/** Mounted under /api/v1/arena/admin/contests. The admin role check is applied once, on the parent /admin router. */
export const contestAdminRouter = Router();

contestAdminRouter.post("/", async (req, res) => {
  const body = parseBody(createContestBody, req.body);
  const admin = getAuthUser(req);
  const contest = await createContest(body, admin.id);
  req.log.info({ action: "contest.create", contestId: contest.id, adminId: admin.id }, "admin action");
  res.status(201).json({ contest: toAdminContest(contest, new Date()) });
});

contestAdminRouter.get("/", async (req, res) => {
  const query = parseQuery(listContestsQuery, req.query);
  const now = new Date();
  const result = await listContests(query, now);
  res.json({ ...result, items: result.items.map((contest) => toAdminContest(contest, now)) });
});

contestAdminRouter.get("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ contest: toAdminContest(await getContest(id), new Date()) });
});

contestAdminRouter.patch("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const patch = parseBody(updateContestBody, req.body);
  const now = new Date();
  const contest = await updateContest(id, patch, now);
  req.log.info(
    { action: "contest.update", contestId: id, adminId: getAuthUser(req).id, fields: Object.keys(patch) },
    "admin action",
  );
  res.json({ contest: toAdminContest(contest, now) });
});

contestAdminRouter.get("/:id/registrations", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const { limit, offset } = parseQuery(registrationsQuery, req.query);
  res.json(await listRegistrations(id, limit, offset));
});

contestAdminRouter.get("/:id/problems", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ problems: await listContestProblems(id) });
});

// Replaces the whole ordered list (labels A, B, C... follow the order). Only before the contest starts.
contestAdminRouter.put("/:id/problems", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const body = parseBody(setContestProblemsBody, req.body);
  const problems = await setContestProblems(id, body.problems, new Date());
  req.log.info({ action: "contest.set-problems", contestId: id, count: problems.length, adminId: getAuthUser(req).id }, "admin action");
  res.json({ problems });
});

// Lifecycle actions are separate POST endpoints (not a `status` field in PATCH), so each one
// has its own rules and its own audit line.
const lifecycle = [
  ["publish", publishContest],
  ["unpublish", unpublishContest],
  ["archive", archiveContest],
] as const;

for (const [action, handler] of lifecycle) {
  contestAdminRouter.post(`/:id/${action}`, async (req, res) => {
    const { id } = parseParams(uuidParam, req.params);
    const now = new Date();
    const contest = await handler(id, now);
    req.log.info({ action: `contest.${action}`, contestId: id, adminId: getAuthUser(req).id }, "admin action");
    res.json({ contest: toAdminContest(contest, now) });
  });
}

contestAdminRouter.delete("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  await deleteContest(id);
  req.log.info({ action: "contest.delete", contestId: id, adminId: getAuthUser(req).id }, "admin action");
  res.status(204).end();
});

