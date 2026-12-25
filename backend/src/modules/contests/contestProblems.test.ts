import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { loginCookie, makeContest, makeProblem, makePublishedProblem } from "../../test/factories.js";

const ORIGIN = "http://localhost:5173";
const CONTESTS = "/api/v1/arena/admin/contests";
const PROBLEMS = "/api/v1/arena/admin/problems";

let admin: { cookie: string; userId: string };

const send = (method: "get" | "put" | "post" | "delete", url: string, body?: object) => {
  const req = request(app)[method](url).set("Origin", ORIGIN).set("Cookie", admin.cookie);
  return body ? req.send(body) : req;
};

beforeEach(async () => {
  await resetDatabase();
  admin = await loginCookie("ADMIN");
});

describe("PUT /admin/contests/:id/problems", () => {
  it("attaches published problems in order; labels A, B, C follow the order; points are per contest", async () => {
    const contest = await makeContest("draft", admin.userId);
    const [p1, p2, p3] = [await makePublishedProblem(admin.userId), await makePublishedProblem(admin.userId), await makePublishedProblem(admin.userId)];

    const res = await send("put", `${CONTESTS}/${contest.id}/problems`, {
      problems: [{ problemId: p3.id, points: 300 }, { problemId: p1.id }, { problemId: p2.id, points: 50 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.problems.map((p: { label: string; points: number; problem: { id: string } }) => [p.label, p.points, p.problem.id])).toEqual([
      ["A", 300, p3.id],
      ["B", 100, p1.id], // default points
      ["C", 50, p2.id],
    ]);
    expect((await send("get", `${CONTESTS}/${contest.id}/problems`)).body.problems).toHaveLength(3);
  });

  it("the same problem can be used in several contests with different points (decision D31)", async () => {
    const problem = await makePublishedProblem(admin.userId);
    const [c1, c2] = [await makeContest("draft", admin.userId), await makeContest("upcoming", admin.userId)];
    await send("put", `${CONTESTS}/${c1.id}/problems`, { problems: [{ problemId: problem.id, points: 100 }] });
    await send("put", `${CONTESTS}/${c2.id}/problems`, { problems: [{ problemId: problem.id, points: 500 }] });
    const rows = await prisma.contestProblem.findMany({ where: { problemId: problem.id }, orderBy: { points: "asc" } });
    expect(rows.map((r) => r.points)).toEqual([100, 500]);
  });

  it("replaces the whole list each time, and an empty list clears it", async () => {
    const contest = await makeContest("draft", admin.userId);
    const [p1, p2] = [await makePublishedProblem(admin.userId), await makePublishedProblem(admin.userId)];
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: p1.id }, { problemId: p2.id }] });
    const replaced = await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: p2.id }] });
    expect(replaced.body.problems).toHaveLength(1);
    expect(replaced.body.problems[0]).toMatchObject({ label: "A" }); // labels are renumbered
    expect((await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [] })).body.problems).toEqual([]);
  });

  it("works on an upcoming published contest, but not once it is running or over", async () => {
    const problem = await makePublishedProblem(admin.userId);
    const upcoming = await makeContest("upcoming", admin.userId);
    expect((await send("put", `${CONTESTS}/${upcoming.id}/problems`, { problems: [{ problemId: problem.id }] })).status).toBe(200);

    for (const phase of ["running", "ended", "archived"] as const) {
      const contest = await makeContest(phase, admin.userId);
      const res = await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: problem.id }] });
      expect(res.status, phase).toBe(409);
      expect(res.body.error.code).toBe("CONTEST_PROBLEMS_LOCKED");
    }
  });

  it("rejects unknown problems, unpublished problems, duplicates, bad points and more than 26 problems", async () => {
    const contest = await makeContest("draft", admin.userId);
    const published = await makePublishedProblem(admin.userId);
    const draft = await makeProblem(admin.userId);
    const put = (problems: object[]) => send("put", `${CONTESTS}/${contest.id}/problems`, { problems });

    const unknown = await put([{ problemId: "00000000-0000-4000-8000-000000000000" }]);
    expect([unknown.status, unknown.body.error.code]).toEqual([400, "UNKNOWN_PROBLEM"]);

    const unpublished = await put([{ problemId: published.id }, { problemId: draft.id }]);
    expect([unpublished.status, unpublished.body.error.code]).toEqual([409, "PROBLEM_NOT_PUBLISHED"]);
    expect(unpublished.body.error.details.problemIds).toEqual([draft.id]);

    expect((await put([{ problemId: published.id }, { problemId: published.id }])).status).toBe(400);
    expect((await put([{ problemId: published.id, points: 0 }])).status).toBe(400);
    expect((await put([{ problemId: published.id, points: 10_001 }])).status).toBe(400);
    expect((await put(Array.from({ length: 27 }, () => ({ problemId: published.id })))).status).toBe(400);
    expect((await put([{ problemId: published.id, label: "Z" }])).status).toBe(400); // labels cannot be chosen

    expect(await prisma.contestProblem.count()).toBe(0); // every failure left the contest unchanged
  });

  it("a failed replacement keeps the previous list (all-or-nothing)", async () => {
    const contest = await makeContest("draft", admin.userId);
    const good = await makePublishedProblem(admin.userId);
    const draft = await makeProblem(admin.userId);
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: good.id }] });
    expect((await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: draft.id }] })).status).toBe(409);
    expect(await prisma.contestProblem.count({ where: { contestId: contest.id } })).toBe(1);
  });

  it("404 for an unknown contest, 400 for a malformed id", async () => {
    const body = { problems: [] };
    expect((await send("put", `${CONTESTS}/00000000-0000-4000-8000-000000000000/problems`, body)).status).toBe(404);
    expect((await send("put", `${CONTESTS}/nope/problems`, body)).status).toBe(400);
    expect((await send("get", `${CONTESTS}/00000000-0000-4000-8000-000000000000/problems`)).status).toBe(404);
  });
});

describe("publishing a contest now requires problems (the rule Task 4 left open)", () => {
  it("refuses a contest with no problems", async () => {
    const contest = await makeContest("draft", admin.userId);
    const res = await send("post", `${CONTESTS}/${contest.id}/publish`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONTEST_NOT_PUBLISHABLE");
    expect(res.body.error.details[0]).toMatchObject({ path: "problems", message: "add at least one problem" });
  });

  it("refuses when an attached problem was unpublished afterwards, naming it", async () => {
    const contest = await makeContest("draft", admin.userId);
    const problem = await makePublishedProblem(admin.userId, { title: "Tricky Graph" });
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: problem.id }] });
    await send("post", `${PROBLEMS}/${problem.id}/unpublish`); // allowed: the contest is still a draft
    const res = await send("post", `${CONTESTS}/${contest.id}/publish`);
    expect(res.status).toBe(409);
    expect(res.body.error.details[0].message).toContain("Tricky Graph");
  });

  it("publishes when every problem is published", async () => {
    const contest = await makeContest("draft", admin.userId);
    const problem = await makePublishedProblem(admin.userId);
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: problem.id }] });
    expect((await send("post", `${CONTESTS}/${contest.id}/publish`)).status).toBe(200);
  });

  it("once a contest is published, its problems can no longer be unpublished", async () => {
    const contest = await makeContest("draft", admin.userId);
    const problem = await makePublishedProblem(admin.userId);
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: problem.id }] });
    await send("post", `${CONTESTS}/${contest.id}/publish`);
    const res = await send("post", `${PROBLEMS}/${problem.id}/unpublish`);
    expect(res.body.error.code).toBe("PROBLEM_IN_USE");
  });

  it("deleting a draft contest releases its problems (links cascade)", async () => {
    const contest = await makeContest("draft", admin.userId);
    const problem = await makePublishedProblem(admin.userId);
    await send("put", `${CONTESTS}/${contest.id}/problems`, { problems: [{ problemId: problem.id }] });
    expect((await send("delete", `${CONTESTS}/${contest.id}`)).status).toBe(204);
    expect(await prisma.contestProblem.count()).toBe(0);
    expect(await prisma.problem.count()).toBe(1);
  });
});
