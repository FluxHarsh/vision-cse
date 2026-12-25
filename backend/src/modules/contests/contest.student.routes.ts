import { Router } from "express";
import { parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import { problemLabelParams, studentListQuery } from "./contest.student.schemas.js";
import {
  getStudentContest,
  getStudentProblem,
  listStudentContests,
  listStudentProblems,
  registerForContest,
  unregisterFromContest,
} from "./contest.student.service.js";

/**
 * Student-facing contest routes, mounted at /api/v1/arena/contests. Login (any role) is required;
 * routes.ts applies requireAuth once for the whole router.
 */
export const contestStudentRouter = Router();

// Everything here depends on the clock (phase, countdowns, access). Never let a browser or proxy reuse an old answer.
contestStudentRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

contestStudentRouter.get("/", async (req, res) => {
  const query = parseQuery(studentListQuery, req.query);
  res.json(await listStudentContests(getAuthUser(req).id, query, new Date()));
});

contestStudentRouter.get("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ contest: await getStudentContest(getAuthUser(req).id, id, new Date()) });
});

contestStudentRouter.post("/:id/register", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const user = getAuthUser(req);
  const result = await registerForContest(user.id, id, new Date());
  req.log.info({ action: "contest.register", contestId: id, userId: user.id }, "student action");
  res.json(result);
});

contestStudentRouter.delete("/:id/register", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const user = getAuthUser(req);
  await unregisterFromContest(user.id, id, new Date());
  req.log.info({ action: "contest.unregister", contestId: id, userId: user.id }, "student action");
  res.status(204).end();
});

contestStudentRouter.get("/:id/problems", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ problems: await listStudentProblems(getAuthUser(req).id, id, new Date()) });
});

contestStudentRouter.get("/:id/problems/:label", async (req, res) => {
  const { id, label } = parseParams(problemLabelParams, req.params);
  res.json({ problem: await getStudentProblem(getAuthUser(req).id, id, label, new Date()) });
});
