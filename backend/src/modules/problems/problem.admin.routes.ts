import { Router } from "express";
import { parseBody, parseParams, parseQuery, uuidParam } from "../../lib/validate.js";
import { getAuthUser } from "../../middleware/auth.js";
import {
  confirmBody,
  createProblemBody,
  listProblemsQuery,
  listTestCasesQuery,
  testCaseParams,
  updateProblemBody,
  updateTestCaseBody,
  uploadUrlsBody,
} from "./problem.schemas.js";
import {
  cloneProblem,
  createProblem,
  deleteProblem,
  getProblemWithTestCases,
  listProblems,
  publishProblem,
  toAdminProblem,
  toAdminTestCase,
  unpublishProblem,
  updateProblem,
} from "./problem.service.js";
import { confirmTestCases, createUploadUrls, deleteTestCase, listTestCases, updateTestCase } from "./testcase.service.js";

/** Mounted under /api/v1/arena/admin/problems. Admin-only (the role check is on the parent /admin router). */
export const problemAdminRouter = Router();

problemAdminRouter.post("/", async (req, res) => {
  const body = parseBody(createProblemBody, req.body);
  const admin = getAuthUser(req);
  const problem = await createProblem(body, admin.id);
  req.log.info({ action: "problem.create", problemId: problem.id, adminId: admin.id }, "admin action");
  res.status(201).json({ problem: toAdminProblem(problem) });
});

problemAdminRouter.get("/", async (req, res) => {
  const query = parseQuery(listProblemsQuery, req.query);
  const result = await listProblems(query);
  res.json({ ...result, items: result.items.map(toAdminProblem) });
});

problemAdminRouter.get("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const { problem, testCases } = await getProblemWithTestCases(id);
  const ready = testCases.filter((testCase) => testCase.status === "READY");
  res.json({
    problem: toAdminProblem(problem),
    testCases: testCases.map(toAdminTestCase),
    testCaseSummary: {
      samples: ready.filter((testCase) => testCase.kind === "SAMPLE").length,
      hidden: ready.filter((testCase) => testCase.kind === "HIDDEN").length,
      pending: testCases.length - ready.length,
      totalBytes: testCases.reduce((sum, testCase) => sum + testCase.inputSizeBytes + testCase.outputSizeBytes, 0),
    },
  });
});

problemAdminRouter.patch("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const patch = parseBody(updateProblemBody, req.body);
  const problem = await updateProblem(id, patch, new Date());
  req.log.info({ action: "problem.update", problemId: id, adminId: getAuthUser(req).id, fields: Object.keys(patch) }, "admin action");
  res.json({ problem: toAdminProblem(problem) });
});

problemAdminRouter.post("/:id/publish", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const problem = await publishProblem(id, new Date());
  req.log.info({ action: "problem.publish", problemId: id, adminId: getAuthUser(req).id }, "admin action");
  res.json({ problem: toAdminProblem(problem) });
});

problemAdminRouter.post("/:id/unpublish", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const problem = await unpublishProblem(id);
  req.log.info({ action: "problem.unpublish", problemId: id, adminId: getAuthUser(req).id }, "admin action");
  res.json({ problem: toAdminProblem(problem) });
});

problemAdminRouter.post("/:id/clone", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const admin = getAuthUser(req);
  const copy = await cloneProblem(id, admin.id);
  req.log.info({ action: "problem.clone", problemId: id, newProblemId: copy.id, adminId: admin.id }, "admin action");
  res.status(201).json({ problem: toAdminProblem(copy) });
});

problemAdminRouter.delete("/:id", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  await deleteProblem(id);
  req.log.info({ action: "problem.delete", problemId: id, adminId: getAuthUser(req).id }, "admin action");
  res.status(204).end();
});

// ---- Test cases -------------------------------------------------------------------------------

// Step 1 of an upload: declare the files, receive one short-lived upload URL per file.
problemAdminRouter.post("/:id/test-cases/upload-urls", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const body = parseBody(uploadUrlsBody, req.body);
  const result = await createUploadUrls(id, body, new Date());
  req.log.info({ action: "testcase.upload-urls", problemId: id, count: body.cases.length, adminId: getAuthUser(req).id }, "admin action");
  res.status(201).json(result);
});

// Step 2: after the browser has uploaded the files, confirm them.
problemAdminRouter.post("/:id/test-cases/confirm", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const body = parseBody(confirmBody, req.body);
  const results = await confirmTestCases(id, body.testCaseIds, new Date());
  req.log.info({ action: "testcase.confirm", problemId: id, count: body.testCaseIds.length, adminId: getAuthUser(req).id }, "admin action");
  res.json({ results });
});

problemAdminRouter.get("/:id/test-cases", async (req, res) => {
  const { id } = parseParams(uuidParam, req.params);
  const { includeUrls } = parseQuery(listTestCasesQuery, req.query);
  const entries = await listTestCases(id, includeUrls === "true");
  res.json({ testCases: entries.map(({ testCase, urls }) => ({ ...toAdminTestCase(testCase), ...(urls ?? {}) })) });
});

problemAdminRouter.patch("/:id/test-cases/:caseId", async (req, res) => {
  const { id, caseId } = parseParams(testCaseParams, req.params);
  const patch = parseBody(updateTestCaseBody, req.body);
  const testCase = await updateTestCase(id, caseId, patch, new Date());
  req.log.info({ action: "testcase.update", problemId: id, testCaseId: caseId, adminId: getAuthUser(req).id }, "admin action");
  res.json({ testCase: toAdminTestCase(testCase) });
});

problemAdminRouter.delete("/:id/test-cases/:caseId", async (req, res) => {
  const { id, caseId } = parseParams(testCaseParams, req.params);
  await deleteTestCase(id, caseId, new Date());
  req.log.info({ action: "testcase.delete", problemId: id, testCaseId: caseId, adminId: getAuthUser(req).id }, "admin action");
  res.status(204).end();
});
