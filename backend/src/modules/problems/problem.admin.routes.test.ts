import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app.js";
import type { Role } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { headObject } from "../../lib/storage.js";
import { resetDatabase } from "../../test/db.js";
import { attachProblem, loginCookie, makeContest, makeProblem, makePublishedProblem, uploadToUrl } from "../../test/factories.js";

const ORIGIN = "http://localhost:5173";
const BASE = "/api/v1/arena/admin/problems";
const ZERO_ID = "00000000-0000-4000-8000-000000000000";

let admin: { cookie: string; userId: string };

function as(cookie: string | undefined) {
  const withAuth = (req: request.Test) => {
    req.set("Origin", ORIGIN);
    return cookie ? req.set("Cookie", cookie) : req;
  };
  return {
    get: (url: string) => withAuth(request(app).get(url)),
    post: (url: string, body?: object) => withAuth(request(app).post(url)).send(body),
    patch: (url: string, body: object) => withAuth(request(app).patch(url)).send(body),
    delete: (url: string) => withAuth(request(app).delete(url)),
  };
}
const api = () => as(admin.cookie);

const validProblem = () => ({ title: "Sum of Two Numbers", statement: "Read two integers and print their sum." });

async function createProblem(overrides: object = {}): Promise<string> {
  const res = await api().post(BASE, { ...validProblem(), ...overrides });
  expect(res.status).toBe(201);
  return res.body.problem.id as string;
}

type UploadedCase = { id: string; position: number };

/** Does the full real flow: ask for URLs, upload the files like a browser would, confirm. */
async function addTestCase(problemId: string, kind: "SAMPLE" | "HIDDEN", input = "1 2\n", output = "3\n", weight = 1): Promise<UploadedCase> {
  const urls = await api().post(`${BASE}/${problemId}/test-cases/upload-urls`, {
    cases: [{ kind, weight, inputSizeBytes: Buffer.byteLength(input), outputSizeBytes: Buffer.byteLength(output) }],
  });
  expect(urls.status).toBe(201);
  const testCase = urls.body.cases[0];
  expect(await uploadToUrl(testCase.input.url, input)).toBe(200);
  expect(await uploadToUrl(testCase.output.url, output)).toBe(200);
  const confirm = await api().post(`${BASE}/${problemId}/test-cases/confirm`, { testCaseIds: [testCase.id] });
  expect(confirm.body.results[0].result).toBe("CONFIRMED");
  return { id: testCase.id, position: testCase.position };
}

async function makePublishable(problemId: string): Promise<void> {
  await addTestCase(problemId, "SAMPLE");
  await addTestCase(problemId, "HIDDEN");
}

beforeEach(async () => {
  await resetDatabase();
  admin = await loginCookie("ADMIN");
});

describe("access control", () => {
  const routes: [string, string][] = [
    ["post", BASE],
    ["get", BASE],
    ["get", `${BASE}/${ZERO_ID}`],
    ["patch", `${BASE}/${ZERO_ID}`],
    ["post", `${BASE}/${ZERO_ID}/publish`],
    ["post", `${BASE}/${ZERO_ID}/unpublish`],
    ["post", `${BASE}/${ZERO_ID}/clone`],
    ["delete", `${BASE}/${ZERO_ID}`],
    ["post", `${BASE}/${ZERO_ID}/test-cases/upload-urls`],
    ["post", `${BASE}/${ZERO_ID}/test-cases/confirm`],
    ["get", `${BASE}/${ZERO_ID}/test-cases`],
    ["patch", `${BASE}/${ZERO_ID}/test-cases/${ZERO_ID}`],
    ["delete", `${BASE}/${ZERO_ID}/test-cases/${ZERO_ID}`],
  ];
  async function call(client: ReturnType<typeof as>, method: string, url: string) {
    if (method === "get" || method === "delete") return client[method](url);
    return client[method as "post" | "patch"](url, {});
  }

  it.each(routes)("%s %s -> 401 without login", async (method, url) => {
    expect((await call(as(undefined), method, url)).status).toBe(401);
  });

  it.each(["STUDENT", "DEVELOPER"] as Role[])("every problem route -> 403 for %s", async (role) => {
    const { cookie } = await loginCookie(role);
    for (const [method, url] of routes) {
      expect((await call(as(cookie), method, url)).status, `${method} ${url}`).toBe(403);
    }
  });
});

describe("create / read / list problems", () => {
  it("creates a DRAFT with sensible defaults", async () => {
    const res = await api().post(BASE, validProblem());
    expect(res.status).toBe(201);
    expect(res.body.problem).toMatchObject({
      status: "DRAFT",
      difficulty: "MEDIUM",
      timeLimitMs: 1000,
      memoryLimitMb: 256,
      allowedLanguages: ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      createdById: admin.userId,
    });
  });

  it.each([
    ["a too-short title", { title: "ab" }],
    ["a NUL character in the statement", { statement: "bad\u0000text" }],
    ["a time limit below 100 ms", { timeLimitMs: 50 }],
    ["a time limit above 15 s", { timeLimitMs: 15_001 }],
    ["a memory limit below 16 MB", { memoryLimitMb: 8 }],
    ["a memory limit above 1024 MB", { memoryLimitMb: 2048 }],
    ["no languages", { allowedLanguages: [] }],
    ["an unknown language", { allowedLanguages: ["COBOL"] }],
    ["duplicate languages", { allowedLanguages: ["CPP", "CPP"] }],
    ["an unknown difficulty", { difficulty: "IMPOSSIBLE" }],
    ["an unknown field such as status", { status: "PUBLISHED" }],
  ])("rejects %s with 400", async (_label, override) => {
    const res = await api().post(BASE, { ...validProblem(), ...override });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(await prisma.problem.count()).toBe(0);
  });

  it("GET one returns metadata and a test-case summary, and never storage keys", async () => {
    const id = await createProblem();
    await addTestCase(id, "SAMPLE");
    await addTestCase(id, "HIDDEN", "10 20\n", "30\n");
    const res = await api().get(`${BASE}/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.testCaseSummary).toMatchObject({ samples: 1, hidden: 1, pending: 0 });
    expect(res.body.testCases).toHaveLength(2);
    expect(JSON.stringify(res.body)).not.toContain("problems/");
    expect(JSON.stringify(res.body)).not.toMatch(/inputKey|outputKey/);
  });

  it("lists with filters, search and pagination; rejects malformed ids and bad queries", async () => {
    await createProblem({ title: "Binary Search" });
    await createProblem({ title: "Graph Coloring" });
    await makePublishedProblem(admin.userId, { title: "Published One" });

    expect((await api().get(BASE)).body.total).toBe(3);
    expect((await api().get(`${BASE}?status=PUBLISHED`)).body.total).toBe(1);
    expect((await api().get(`${BASE}?q=graph`)).body.items[0].title).toBe("Graph Coloring"); // case-insensitive
    expect((await api().get(`${BASE}?limit=2`)).body.items).toHaveLength(2);

    expect((await api().get(`${BASE}/not-a-uuid`)).status).toBe(400);
    expect((await api().get(`${BASE}/${ZERO_ID}`)).status).toBe(404);
    for (const q of ["limit=0", "limit=101", "status=ARCHIVED"]) expect((await api().get(`${BASE}?${q}`)).status, q).toBe(400);
  });
});

describe("update rules", () => {
  it("a draft is fully editable", async () => {
    const id = await createProblem();
    const res = await api().patch(`${BASE}/${id}`, { title: "Renamed", timeLimitMs: 2000, allowedLanguages: ["PYTHON"] });
    expect(res.status).toBe(200);
    expect(res.body.problem).toMatchObject({ title: "Renamed", timeLimitMs: 2000, allowedLanguages: ["PYTHON"] });
  });

  it("a published problem accepts wording fixes but not limits or languages", async () => {
    const problem = await makePublishedProblem(admin.userId);
    expect((await api().patch(`${BASE}/${problem.id}`, { statement: "A clearer statement of the task." })).status).toBe(200);
    for (const forbidden of [{ timeLimitMs: 500 }, { memoryLimitMb: 64 }, { allowedLanguages: ["CPP"] }]) {
      const res = await api().patch(`${BASE}/${problem.id}`, forbidden);
      expect(res.status, JSON.stringify(forbidden)).toBe(409);
      expect(res.body.error.code).toBe("FIELD_NOT_EDITABLE");
    }
  });

  it("a problem used by a STARTED contest is locked completely (decision D30)", async () => {
    const problem = await makePublishedProblem(admin.userId);
    await attachProblem((await makeContest("running", admin.userId)).id, problem.id);
    for (const body of [{ title: "Sneaky rename" }, { statement: "Changed mid-contest" }]) {
      const res = await api().patch(`${BASE}/${problem.id}`, body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("PROBLEM_LOCKED");
    }
  });

  it("an upcoming contest does NOT lock the problem yet", async () => {
    const problem = await makePublishedProblem(admin.userId);
    await attachProblem((await makeContest("upcoming", admin.userId)).id, problem.id);
    expect((await api().patch(`${BASE}/${problem.id}`, { statement: "Fixing a typo before the contest." })).status).toBe(200);
  });

  it.each([
    ["an empty body", {}],
    ["an unknown field", { title: "Valid title", createdById: ZERO_ID }],
    ["a status change through PATCH", { status: "PUBLISHED" }],
  ])("rejects %s with 400", async (_label, body) => {
    const id = await createProblem();
    expect((await api().patch(`${BASE}/${id}`, body)).status).toBe(400);
  });
});

describe("test-case upload flow (presigned URLs, then confirm)", () => {
  it("uploads straight to storage, and confirm verifies the files", async () => {
    const id = await createProblem();
    const res = await api().post(`${BASE}/${id}/test-cases/upload-urls`, {
      cases: [{ kind: "SAMPLE", inputSizeBytes: 4, outputSizeBytes: 2 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.expiresInSeconds).toBe(900);
    const testCase = res.body.cases[0];
    expect(testCase).toMatchObject({ kind: "SAMPLE", weight: 1, position: 0 });
    expect(testCase.input.url).toMatch(/^http/);
    expect(testCase.input.url).toContain("X-Amz-Signature");

    const row = await prisma.problemTestCase.findUniqueOrThrow({ where: { id: testCase.id } });
    expect(row.status).toBe("PENDING");

    expect(await uploadToUrl(testCase.input.url, "1 2\n")).toBe(200);
    expect(await uploadToUrl(testCase.output.url, "3\n")).toBe(200);
    const confirm = await api().post(`${BASE}/${id}/test-cases/confirm`, { testCaseIds: [testCase.id] });
    expect(confirm.body.results).toEqual([{ id: testCase.id, result: "CONFIRMED" }]);
    expect((await prisma.problemTestCase.findUniqueOrThrow({ where: { id: testCase.id } })).status).toBe("READY");
  });

  it("confirm reports files that were never uploaded, and stays PENDING", async () => {
    const id = await createProblem();
    const urls = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 3, outputSizeBytes: 3 }] });
    const testCase = urls.body.cases[0];

    let confirm = await api().post(`${BASE}/${id}/test-cases/confirm`, { testCaseIds: [testCase.id] });
    expect(confirm.body.results[0]).toMatchObject({ result: "FAILED", reason: expect.stringContaining("input file has not been uploaded") });

    await uploadToUrl(testCase.input.url, "abc");
    confirm = await api().post(`${BASE}/${id}/test-cases/confirm`, { testCaseIds: [testCase.id] });
    expect(confirm.body.results[0].reason).toContain("output file has not been uploaded");
    expect((await prisma.problemTestCase.findUniqueOrThrow({ where: { id: testCase.id } })).status).toBe("PENDING");
  });

  it("confirm catches a file whose size differs from the declared size", async () => {
    const id = await createProblem();
    const urls = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 3, outputSizeBytes: 3 }] });
    const testCase = urls.body.cases[0];
    // Real MinIO/Oracle Object Storage enforces the signed Content-Length on presigned PUT,
    // so uploading 6 bytes via the 3-byte URL is rejected. Here we upload 6 bytes directly
    // with the admin S3 client to prove `confirm` is a second, independent line of defence.
    const row = await prisma.problemTestCase.findUniqueOrThrow({ where: { id: testCase.id } });
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const { TEST_S3, testS3Client } = await import("../../test/testStorage.js");
    await testS3Client().send(new PutObjectCommand({ Bucket: TEST_S3.bucket, Key: row.inputKey, Body: "abcdef" }));
    await uploadToUrl(testCase.output.url, "xyz");
    const confirm = await api().post(`${BASE}/${id}/test-cases/confirm`, { testCaseIds: [testCase.id] });
    expect(confirm.body.results[0]).toMatchObject({ result: "FAILED", reason: expect.stringContaining("6 bytes but 3 were declared") });
  });

  it("confirm is idempotent, and ids from another problem are NOT_FOUND", async () => {
    const id = await createProblem();
    const other = await createProblem({ title: "Another problem" });
    const { id: caseId } = await addTestCase(id, "SAMPLE");

    const again = await api().post(`${BASE}/${id}/test-cases/confirm`, { testCaseIds: [caseId] });
    expect(again.body.results[0].result).toBe("ALREADY_CONFIRMED");

    const wrongProblem = await api().post(`${BASE}/${other}/test-cases/confirm`, { testCaseIds: [caseId, ZERO_ID] });
    expect(wrongProblem.body.results.map((r: { result: string }) => r.result)).toEqual(["NOT_FOUND", "NOT_FOUND"]);
  });

  it("supports many cases in one call and assigns consecutive positions", async () => {
    const id = await createProblem();
    const res = await api().post(`${BASE}/${id}/test-cases/upload-urls`, {
      cases: Array.from({ length: 5 }, () => ({ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 })),
    });
    expect(res.body.cases.map((c: UploadedCase) => c.position)).toEqual([0, 1, 2, 3, 4]);
    const more = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }] });
    expect(more.body.cases[0].position).toBe(5);
  });

  it("list returns metadata; includeUrls adds short-lived download links for READY cases only", async () => {
    const id = await createProblem();
    await addTestCase(id, "SAMPLE", "5 6\n", "11\n");
    await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }] }); // stays PENDING

    const plain = await api().get(`${BASE}/${id}/test-cases`);
    expect(plain.body.testCases).toHaveLength(2);
    expect(plain.body.testCases[0].inputUrl).toBeUndefined();

    const withUrls = await api().get(`${BASE}/${id}/test-cases?includeUrls=true`);
    const [ready, pending] = withUrls.body.testCases;
    expect(await (await fetch(ready.inputUrl)).text()).toBe("5 6\n");
    expect(await (await fetch(ready.outputUrl)).text()).toBe("11\n");
    expect(pending.inputUrl).toBeUndefined();
  });

  it("only works on an unlocked DRAFT problem", async () => {
    const published = await makePublishedProblem(admin.userId);
    const res = await api().post(`${BASE}/${published.id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROBLEM_NOT_DRAFT");

    const locked = await makeProblem(admin.userId);
    await prisma.problem.update({ where: { id: locked.id }, data: { status: "DRAFT" } });
    await attachProblem((await makeContest("running", admin.userId)).id, locked.id);
    const res2 = await api().post(`${BASE}/${locked.id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }] });
    expect(res2.body.error.code).toBe("PROBLEM_LOCKED");
  });
});

describe("test-data limits", () => {
  const hidden = (n: number) => Array.from({ length: n }, () => ({ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }));

  it("rejects a file above the per-file limit (10 MB) and a negative size", async () => {
    const id = await createProblem();
    const big = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 10 * 1024 * 1024 + 1, outputSizeBytes: 1 }] });
    expect(big.status).toBe(400);
    const negative = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: -1, outputSizeBytes: 1 }] });
    expect(negative.status).toBe(400);
    expect(await prisma.problemTestCase.count()).toBe(0);
  });

  it("rejects a SAMPLE file above 64 KB but allows the same size as a HIDDEN case", async () => {
    const id = await createProblem();
    const sample = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "SAMPLE", inputSizeBytes: 64 * 1024 + 1, outputSizeBytes: 1 }] });
    expect(sample.status).toBe(400);
    expect(sample.body.error.code).toBe("LIMIT_EXCEEDED");
    const asHidden = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 64 * 1024 + 1, outputSizeBytes: 1 }] });
    expect(asHidden.status).toBe(201);
  });

  it("allows at most 100 test cases per problem", async () => {
    const id = await createProblem();
    expect((await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(100) })).status).toBe(201);
    const over = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(1) });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe("PROBLEM_LIMIT_EXCEEDED");
    expect((await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(101) })).status).toBe(400); // more than 100 in one call
  });

  it("allows at most 200 MB of test data per problem in total", async () => {
    const id = await createProblem();
    const tenMb = 10 * 1024 * 1024;
    const ok = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: Array.from({ length: 10 }, () => ({ kind: "HIDDEN", inputSizeBytes: tenMb, outputSizeBytes: tenMb })) });
    expect(ok.status).toBe(201); // exactly 200 MB
    const over = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(1) });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe("PROBLEM_LIMIT_EXCEEDED");
  });

  it("two simultaneous requests cannot both pass the count check (advisory lock)", async () => {
    const id = await createProblem();
    const results = await Promise.all([
      api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(60) }),
      api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: hidden(60) }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.problemTestCase.count()).toBe(60);
  });
});

describe("edit and delete test cases", () => {
  it("changes kind, weight and position (never the content)", async () => {
    const id = await createProblem();
    const { id: caseId } = await addTestCase(id, "HIDDEN");
    const res = await api().patch(`${BASE}/${id}/test-cases/${caseId}`, { kind: "SAMPLE", weight: 5, position: 3 });
    expect(res.status).toBe(200);
    expect(res.body.testCase).toMatchObject({ kind: "SAMPLE", weight: 5, position: 3 });
    expect((await api().patch(`${BASE}/${id}/test-cases/${caseId}`, { inputSizeBytes: 1 })).status).toBe(400);
    expect((await api().patch(`${BASE}/${id}/test-cases/${caseId}`, { weight: 0 })).status).toBe(400);
  });

  it("refuses to turn a large file into a SAMPLE", async () => {
    const id = await createProblem();
    const urls = await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 100_000, outputSizeBytes: 1 }] });
    const res = await api().patch(`${BASE}/${id}/test-cases/${urls.body.cases[0].id}`, { kind: "SAMPLE" });
    expect(res.status).toBe(409);
  });

  it("delete removes the row AND the files from storage", async () => {
    const id = await createProblem();
    const { id: caseId } = await addTestCase(id, "HIDDEN");
    const row = await prisma.problemTestCase.findUniqueOrThrow({ where: { id: caseId } });
    expect(await headObject(row.inputKey)).not.toBeNull();

    expect((await api().delete(`${BASE}/${id}/test-cases/${caseId}`)).status).toBe(204);
    expect(await prisma.problemTestCase.count()).toBe(0);
    expect(await headObject(row.inputKey)).toBeNull();
    expect(await headObject(row.outputKey)).toBeNull();
    expect((await api().delete(`${BASE}/${id}/test-cases/${caseId}`)).status).toBe(404);
  });
});

describe("publish / unpublish / delete", () => {
  it("refuses to publish an incomplete problem and lists everything that is missing", async () => {
    const id = await createProblem({ statement: "" });
    const res = await api().post(`${BASE}/${id}/publish`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROBLEM_NOT_PUBLISHABLE");
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it("publishes once it has a statement, a sample and a hidden test; cannot publish twice", async () => {
    const id = await createProblem();
    await makePublishable(id);
    const res = await api().post(`${BASE}/${id}/publish`);
    expect(res.status).toBe(200);
    expect(res.body.problem).toMatchObject({ status: "PUBLISHED" });
    expect(res.body.problem.publishedAt).not.toBeNull();
    expect((await api().post(`${BASE}/${id}/publish`)).status).toBe(409);
  });

  it("refuses to publish while a test case is still unconfirmed", async () => {
    const id = await createProblem();
    await makePublishable(id);
    await api().post(`${BASE}/${id}/test-cases/upload-urls`, { cases: [{ kind: "HIDDEN", inputSizeBytes: 1, outputSizeBytes: 1 }] });
    const res = await api().post(`${BASE}/${id}/publish`);
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body.error.details)).toContain("not confirmed");
  });

  it("unpublish returns it to DRAFT, unless a non-draft contest uses it", async () => {
    const free = await makePublishedProblem(admin.userId);
    const ok = await api().post(`${BASE}/${free.id}/unpublish`);
    expect(ok.status).toBe(200);
    expect(ok.body.problem.status).toBe("DRAFT");

    const used = await makePublishedProblem(admin.userId);
    await attachProblem((await makeContest("upcoming", admin.userId)).id, used.id);
    const res = await api().post(`${BASE}/${used.id}/unpublish`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROBLEM_IN_USE");

    expect((await api().post(`${BASE}/${(await makeProblem(admin.userId)).id}/unpublish`)).status).toBe(409); // not published
  });

  it("deletes only an unused draft, and removes its files", async () => {
    const id = await createProblem();
    const { id: caseId } = await addTestCase(id, "SAMPLE");
    const row = await prisma.problemTestCase.findUniqueOrThrow({ where: { id: caseId } });

    expect((await api().delete(`${BASE}/${id}`)).status).toBe(204);
    expect(await prisma.problem.count()).toBe(0);
    expect(await prisma.problemTestCase.count()).toBe(0); // rows cascade
    expect(await headObject(row.inputKey)).toBeNull();

    const published = await makePublishedProblem(admin.userId);
    expect((await api().delete(`${BASE}/${published.id}`)).status).toBe(409);

    const attached = await makeProblem(admin.userId);
    await attachProblem((await makeContest("draft", admin.userId)).id, attached.id);
    const res = await api().delete(`${BASE}/${attached.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROBLEM_IN_USE");
    expect((await api().delete(`${BASE}/${ZERO_ID}`)).status).toBe(404);
  });
});

describe("clone", () => {
  it("copies the problem and its test data into an independent editable DRAFT", async () => {
    const id = await createProblem({ title: "Original", difficulty: "HARD", timeLimitMs: 3000 });
    await addTestCase(id, "SAMPLE", "1 2\n", "3\n");
    await addTestCase(id, "HIDDEN", "9 9\n", "18\n", 4);
    await api().post(`${BASE}/${id}/publish`);

    const res = await api().post(`${BASE}/${id}/clone`);
    expect(res.status).toBe(201);
    const copy = res.body.problem;
    expect(copy).toMatchObject({ title: "Copy of Original", status: "DRAFT", difficulty: "HARD", timeLimitMs: 3000 });
    expect(copy.id).not.toBe(id);

    const originalRows = await prisma.problemTestCase.findMany({ where: { problemId: id }, orderBy: { position: "asc" } });
    const copiedRows = await prisma.problemTestCase.findMany({ where: { problemId: copy.id }, orderBy: { position: "asc" } });
    expect(copiedRows).toHaveLength(2);
    expect(copiedRows.map((r) => [r.kind, r.weight, r.status])).toEqual(originalRows.map((r) => [r.kind, r.weight, "READY"]));
    for (const [index, row] of copiedRows.entries()) {
      expect(row.inputKey).not.toBe(originalRows[index]?.inputKey); // new objects, not shared
      expect(await headObject(row.inputKey)).toEqual({ sizeBytes: row.inputSizeBytes });
      expect(await headObject(row.outputKey)).toEqual({ sizeBytes: row.outputSizeBytes });
    }

    // Independent: deleting the copy's test case does not touch the original's files.
    const firstCopy = copiedRows[0];
    if (!firstCopy) throw new Error("no copied row");
    await api().delete(`${BASE}/${copy.id}/test-cases/${firstCopy.id}`);
    expect(await headObject(originalRows[0]?.inputKey ?? "")).not.toBeNull();
    expect((await prisma.problem.findUniqueOrThrow({ where: { id } })).status).toBe("PUBLISHED");
  });

  it("works on a LOCKED problem (this is how you 'change' one)", async () => {
    const problem = await makePublishedProblem(admin.userId);
    await attachProblem((await makeContest("running", admin.userId)).id, problem.id);
    expect((await api().post(`${BASE}/${problem.id}/clone`)).status).toBe(201);
  });

  it("a failed copy leaves nothing behind", async () => {
    const id = await createProblem();
    const { id: caseId } = await addTestCase(id, "HIDDEN");
    const row = await prisma.problemTestCase.findUniqueOrThrow({ where: { id: caseId } });
    const { deleteObject } = await import("../../lib/storage.js");
    await deleteObject(row.outputKey); // simulate a missing source file

    const problemsBefore = await prisma.problem.count();
    const res = await api().post(`${BASE}/${id}/clone`);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("STORAGE_ERROR");
    expect(await prisma.problem.count()).toBe(problemsBefore);
    expect(await prisma.problemTestCase.count()).toBe(1);
  });

  it("returns 404 for an unknown problem", async () => {
    expect((await api().post(`${BASE}/${ZERO_ID}/clone`)).status).toBe(404);
  });
});
