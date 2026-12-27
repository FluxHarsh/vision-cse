import { Router } from "express";
import { parseBody, parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import {
  autosaveAnswerBody,
  createAssessmentBody,
  createQuestionBody,
  listAssessmentsQuery,
  questionParams,
  updateAssessmentBody,
  updateQuestionBody,
} from "./assessment.schemas.js";
import {
  addQuestion,
  archiveAssessment,
  autosaveAnswer,
  createAssessment,
  deleteQuestion,
  getAdminAssessment,
  getAttemptResult,
  listAdminAssessments,
  listStudentAssessments,
  publishAssessment,
  startOrResumeAttempt,
  submitAttempt,
  updateAssessment,
  updateQuestion,
} from "./assessment.service.js";

/** Mounted under /api/v1/arena/admin/assessments (admin role check applied on parent /admin router). */
export const assessmentAdminRouter = Router();

assessmentAdminRouter.post("/", async (req, res) => {
  const body = parseBody(createAssessmentBody, req.body);
  const admin = getAuthUser(req);
  const assessment = await createAssessment(body, admin.id);
  req.log.info({ action: "assessment.create", assessmentId: assessment.id, adminId: admin.id }, "admin action");
  res.status(201).json({ assessment });
});

assessmentAdminRouter.get("/", async (req, res) => {
  const { limit, offset } = parseQuery(listAssessmentsQuery, req.query);
  res.json(await listAdminAssessments(limit, offset));
});

assessmentAdminRouter.get("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ assessment: await getAdminAssessment(id) });
});

assessmentAdminRouter.patch("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const patch = parseBody(updateAssessmentBody, req.body);
  const assessment = await updateAssessment(id, patch);
  req.log.info({ action: "assessment.update", assessmentId: id, adminId: getAuthUser(req).id }, "admin action");
  res.json({ assessment });
});

assessmentAdminRouter.post("/:id/questions", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const body = parseBody(createQuestionBody, req.body);
  const question = await addQuestion(id, body);
  res.status(201).json({ question });
});

assessmentAdminRouter.patch("/:id/questions/:questionId", async (req, res) => {
  const { id, questionId } = parseParams(questionParams, req.params);
  const patch = parseBody(updateQuestionBody, req.body);
  const question = await updateQuestion(id, questionId, patch);
  res.json({ question });
});

assessmentAdminRouter.delete("/:id/questions/:questionId", async (req, res) => {
  const { id, questionId } = parseParams(questionParams, req.params);
  await deleteQuestion(id, questionId);
  res.status(204).end();
});

assessmentAdminRouter.post("/:id/publish", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const assessment = await publishAssessment(id, new Date());
  req.log.info({ action: "assessment.publish", assessmentId: id, adminId: getAuthUser(req).id }, "admin action");
  res.json({ assessment });
});

assessmentAdminRouter.post("/:id/archive", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const assessment = await archiveAssessment(id);
  req.log.info({ action: "assessment.archive", assessmentId: id, adminId: getAuthUser(req).id }, "admin action");
  res.json({ assessment });
});

/** Mounted under /api/v1/arena/assessments (requireAuth applied in routes.ts). */
export const assessmentStudentRouter = Router();

assessmentStudentRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

assessmentStudentRouter.get("/", async (req, res) => {
  const { limit, offset } = parseQuery(listAssessmentsQuery, req.query);
  res.json(await listStudentAssessments(getAuthUser(req).id, limit, offset, new Date()));
});

assessmentStudentRouter.post("/:id/attempt", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json(await startOrResumeAttempt(getAuthUser(req).id, id, new Date()));
});

assessmentStudentRouter.put("/:id/attempt/answers", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const body = parseBody(autosaveAnswerBody, req.body);
  const saved = await autosaveAnswer(getAuthUser(req).id, id, body.questionId, body.selectedOptionIds, new Date());
  res.json({ saved: true, updatedAt: saved.updatedAt });
});

assessmentStudentRouter.post("/:id/attempt/submit", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ result: await submitAttempt(getAuthUser(req).id, id, new Date()) });
});

assessmentStudentRouter.get("/:id/result", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  res.json({ result: await getAttemptResult(getAuthUser(req).id, id, new Date()) });
});
