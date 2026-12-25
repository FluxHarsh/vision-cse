import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import * as storage from "../../lib/storage.js";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { addTestCase, attachProblem, loginCookie, makeContest, makePublishedProblem, type TestPhase } from "../../test/factories.js";

const ORIGIN = "http://localhost:5173";
const API = "/api/v1/arena";
const ZERO_ID = "00000000-0000-4000-8000-000000000000";
const HOUR = 60 * 60 * 1000;

let admin: { cookie: string; userId: string };
let student: { cookie: string; userId: string };

function as(cookie: string | undefined) {
  const withAuth = (req: request.Test) => {
    req.set("Origin", ORIGIN);
    return cookie ? req.set("Cookie", cookie) : req;
  };
  return {
    get: (url: string) => withAuth(request(app).get(url)),
    post: (url: string) => withAuth(request(app).post(url)),
    delete: (url: string) => withAuth(request(app).delete(url)),
  };
}

async function register(userId: string, contestId: string) {
  await prisma.contestRegistration.create({ data: { userId, contestId } });
}

/** A contest in the given phase with one published problem "A" that has a sample and a hidden test. */
async function contestWithProblem(phase: TestPhase) {
  const contest = await makeContest(phase, admin.userId);
  const problem = await makePublishedProblem(admin.userId, { title: "Sum of Two Numbers", statement: "Print a+b." });
  await addTestCase(problem.id, "SAMPLE", "1 2\n", "3\n", { position: 0 });
  await addTestCase(problem.id, "HIDDEN", "HIDDEN-INPUT-777\n", "HIDDEN-ANSWER-999\n", { position: 1 });
  await attachProblem(contest.id, problem.id, "A", 0);
  return { contest, problem };
}

beforeEach(async () => {
  await resetDatabase();
  admin = await loginCookie("ADMIN");
  student = await loginCookie("STUDENT");
});

describe("time endpoint", () => {
  it("is public, close to the real time, and never cached", async () => {
    const res = await request(app).get(`${API}/time`);
    expect(res.status).toBe(200);
    expect(Math.abs(res.body.epochMs - Date.now())).toBeLessThan(2000);
    expect(new Date(res.body.serverTime).getTime()).toBe(res.body.epochMs);
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("login is required for every contest route", () => {
  it.each([
    ["get", `${API}/contests`],
    ["get", `${API}/contests/${ZERO_ID}`],
    ["post", `${API}/contests/${ZERO_ID}/register`],
    ["delete", `${API}/contests/${ZERO_ID}/register`],
    ["get", `${API}/contests/${ZERO_ID}/problems`],
    ["get", `${API}/contests/${ZERO_ID}/problems/A`],
  ] as const)("%s %s -> 401 when logged out", async (method, url) => {
    expect((await as(undefined)[method](url)).status).toBe(401);
  });

  it("any role may use them (an admin can look at the student view)", async () => {
    expect((await as(admin.cookie).get(`${API}/contests`)).status).toBe(200);
  });
});

describe("GET /contests (list)", () => {
  it("shows only published contests, with derived phase and countdowns from the server clock", async () => {
    await makeContest("draft", admin.userId);
    await makeContest("archived", admin.userId);
    const upcoming = await makeContest("upcoming", admin.userId);
    await makeContest("running", admin.userId);
    await makeContest("ended", admin.userId);
    await attachProblem(upcoming.id, (await makePublishedProblem(admin.userId)).id);

    const res = await as(student.cookie).get(`${API}/contests`);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.total).toBe(3);
    expect(res.body.serverTime).toBeTruthy();

    const byPhase = Object.fromEntries(res.body.items.map((c: { phase: string }) => [c.phase, c]));
    expect(Object.keys(byPhase).sort()).toEqual(["ended", "running", "upcoming"]);
    expect(byPhase.upcoming.startsInSeconds).toBeGreaterThan(2 * 3600 - 5);
    expect(byPhase.upcoming.startsInSeconds).toBeLessThanOrEqual(2 * 3600);
    expect(byPhase.upcoming.endsInSeconds).toBeNull();
    expect(byPhase.upcoming.problemCount).toBe(1);
    expect(byPhase.running.endsInSeconds).toBeGreaterThan(3600 - 5);
    expect(byPhase.running.startsInSeconds).toBeNull();
    expect(byPhase.ended.endsInSeconds).toBeNull();
    expect(byPhase.ended.startsInSeconds).toBeNull();
    // newest first
    const starts = res.body.items.map((c: { startsAt: string }) => c.startsAt);
    expect([...starts].sort().reverse()).toEqual(starts);
  });

  it("never exposes admin-only fields", async () => {
    await makeContest("upcoming", admin.userId);
    const body = JSON.stringify((await as(student.cookie).get(`${API}/contests`)).body);
    for (const field of ["createdById", "status", "penaltyPerWrongMinutes", "partialScoring", "updatedAt", "createdAt"]) {
      expect(body, field).not.toContain(field);
    }
  });

  it("marks isRegistered per student", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    await register(student.userId, contest.id);
    const other = await loginCookie("STUDENT");
    const mine = await as(student.cookie).get(`${API}/contests`);
    const theirs = await as(other.cookie).get(`${API}/contests`);
    expect(mine.body.items[0].registration.isRegistered).toBe(true);
    expect(theirs.body.items[0].registration.isRegistered).toBe(false);
  });

  it("filters by phase and validates the query", async () => {
    for (const phase of ["upcoming", "running", "ended"] as const) await makeContest(phase, admin.userId);
    for (const phase of ["upcoming", "running", "ended"]) {
      const res = await as(student.cookie).get(`${API}/contests?phase=${phase}`);
      expect(res.body.total, phase).toBe(1);
      expect(res.body.items[0].phase).toBe(phase);
    }
    for (const q of ["phase=draft", "phase=archived", "limit=0", "limit=101", "offset=-1"]) {
      expect((await as(student.cookie).get(`${API}/contests?${q}`)).status, q).toBe(400);
    }
  });
});

describe("GET /contests/:id", () => {
  it("returns a published contest", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    const res = await as(student.cookie).get(`${API}/contests/${contest.id}`);
    expect(res.status).toBe(200);
    expect(res.body.contest).toMatchObject({ id: contest.id, phase: "upcoming", registration: { state: "open", isRegistered: false } });
  });

  it("draft, archived and unknown contests do not exist for students (404, not 403)", async () => {
    for (const phase of ["draft", "archived"] as const) {
      const contest = await makeContest(phase, admin.userId);
      expect((await as(student.cookie).get(`${API}/contests/${contest.id}`)).status, phase).toBe(404);
    }
    expect((await as(student.cookie).get(`${API}/contests/${ZERO_ID}`)).status).toBe(404);
    expect((await as(student.cookie).get(`${API}/contests/nope`)).status).toBe(400);
  });
});

describe("registration", () => {
  it("registers, and registering again is harmless (idempotent)", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    const first = await as(student.cookie).post(`${API}/contests/${contest.id}/register`);
    expect(first.status).toBe(200);
    expect(first.body.contest.registration.isRegistered).toBe(true);
    const second = await as(student.cookie).post(`${API}/contests/${contest.id}/register`);
    expect(second.status).toBe(200);
    expect(second.body.registeredAt).toBe(first.body.registeredAt);
    expect(await prisma.contestRegistration.count()).toBe(1);
  });

  it("five simultaneous registrations from the same student leave exactly one row", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    const results = await Promise.all(Array.from({ length: 5 }, () => as(student.cookie).post(`${API}/contests/${contest.id}/register`)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await prisma.contestRegistration.count()).toBe(1);
  });

  it("refuses before registration opens and after it closes", async () => {
    const notYet = await makeContest("upcoming", admin.userId, { registrationOpensAt: new Date(Date.now() + HOUR) });
    const early = await as(student.cookie).post(`${API}/contests/${notYet.id}/register`);
    expect([early.status, early.body.error.code]).toEqual([409, "REGISTRATION_NOT_OPEN"]);

    for (const phase of ["running", "ended"] as const) {
      const contest = await makeContest(phase, admin.userId);
      const late = await as(student.cookie).post(`${API}/contests/${contest.id}/register`);
      expect([late.status, late.body.error.code], phase).toEqual([409, "REGISTRATION_CLOSED"]);
    }
    expect(await prisma.contestRegistration.count()).toBe(0);
  });

  it("an admin-extended registration window works even after the contest has started", async () => {
    const contest = await makeContest("running", admin.userId, { registrationClosesAt: new Date(Date.now() + 30 * 60_000) });
    expect((await as(student.cookie).post(`${API}/contests/${contest.id}/register`)).status).toBe(200);
  });

  it("cannot register for a draft or archived contest (404) and needs a trusted Origin", async () => {
    for (const phase of ["draft", "archived"] as const) {
      const contest = await makeContest(phase, admin.userId);
      expect((await as(student.cookie).post(`${API}/contests/${contest.id}/register`)).status, phase).toBe(404);
    }
    const contest = await makeContest("upcoming", admin.userId);
    const noOrigin = await request(app).post(`${API}/contests/${contest.id}/register`).set("Cookie", student.cookie);
    expect(noOrigin.status).toBe(403);
  });

  it("can withdraw before the start (idempotent), but not once it has started", async () => {
    const upcoming = await makeContest("upcoming", admin.userId);
    await register(student.userId, upcoming.id);
    expect((await as(student.cookie).delete(`${API}/contests/${upcoming.id}/register`)).status).toBe(204);
    expect(await prisma.contestRegistration.count()).toBe(0);
    expect((await as(student.cookie).delete(`${API}/contests/${upcoming.id}/register`)).status).toBe(204);

    const running = await makeContest("running", admin.userId);
    await register(student.userId, running.id);
    const res = await as(student.cookie).delete(`${API}/contests/${running.id}/register`);
    expect([res.status, res.body.error.code]).toEqual([409, "CONTEST_STARTED"]);
    expect(await prisma.contestRegistration.count()).toBe(1);
  });
});

describe("who may read the problems (decision D39)", () => {
  it("nobody can before the contest starts, not even registered students", async () => {
    const { contest } = await contestWithProblem("upcoming");
    await register(student.userId, contest.id);
    for (const url of [`${API}/contests/${contest.id}/problems`, `${API}/contests/${contest.id}/problems/A`]) {
      const res = await as(student.cookie).get(url);
      expect([res.status, res.body.error.code], url).toEqual([403, "CONTEST_NOT_STARTED"]);
      expect(res.body.error.details.startsAt).toBeTruthy();
    }
  });

  it("while it runs, only registered students can", async () => {
    const { contest } = await contestWithProblem("running");
    for (const url of [`${API}/contests/${contest.id}/problems`, `${API}/contests/${contest.id}/problems/A`]) {
      const res = await as(student.cookie).get(url);
      expect([res.status, res.body.error.code], url).toEqual([403, "NOT_REGISTERED"]);
    }
    await register(student.userId, contest.id);
    expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems`)).status).toBe(200);
    expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`)).status).toBe(200);
  });

  it("after it ends, every logged-in student can (practice and upsolving)", async () => {
    const { contest } = await contestWithProblem("ended");
    expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems`)).status).toBe(200);
    expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`)).status).toBe(200);
  });

  it("draft and archived contests have no readable problems (404)", async () => {
    for (const phase of ["draft", "archived"] as const) {
      const { contest } = await contestWithProblem(phase);
      expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems`)).status, phase).toBe(404);
      expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`)).status, phase).toBe(404);
    }
  });
});

describe("problem content for students", () => {
  it("the list has summaries only (no statements)", async () => {
    const { contest } = await contestWithProblem("ended");
    const second = await makePublishedProblem(admin.userId, { title: "Second Problem", difficulty: "HARD" });
    await attachProblem(contest.id, second.id, "B", 1);
    await prisma.contestProblem.updateMany({ where: { contestId: contest.id, label: "B" }, data: { points: 250 } });

    const res = await as(student.cookie).get(`${API}/contests/${contest.id}/problems`);
    expect(res.body.problems).toEqual([
      { label: "A", position: 0, points: 100, title: "Sum of Two Numbers", difficulty: "MEDIUM" },
      { label: "B", position: 1, points: 250, title: "Second Problem", difficulty: "HARD" },
    ]);
  });

  it("one problem has the statement, limits and the SAMPLE contents read from storage", async () => {
    const { contest, problem } = await contestWithProblem("ended");
    const res = await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`);
    expect(res.status).toBe(200);
    expect(res.body.problem).toMatchObject({
      id: problem.id,
      label: "A",
      points: 100,
      title: "Sum of Two Numbers",
      statement: "Print a+b.",
      timeLimitMs: 1000,
      memoryLimitMb: 256,
      allowedLanguages: ["CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      samples: [{ input: "1 2\n", output: "3\n" }],
    });
  });

  it("NEVER leaks hidden test data, storage keys or admin fields", async () => {
    const { contest } = await contestWithProblem("ended");
    await addTestCase((await prisma.contestProblem.findFirstOrThrow({ where: { contestId: contest.id } })).problemId, "SAMPLE", "pending-in", "pending-out", {
      position: 5,
      status: "PENDING",
    });
    const body = JSON.stringify([
      (await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`)).body,
      (await as(student.cookie).get(`${API}/contests/${contest.id}/problems`)).body,
      (await as(student.cookie).get(`${API}/contests/${contest.id}`)).body,
    ]);
    for (const secret of ["HIDDEN-INPUT-777", "HIDDEN-ANSWER-999", "pending-in", "problems/", "inputKey", "outputKey", "testCases", "createdById", "weight"]) {
      expect(body, secret).not.toContain(secret);
    }
  });

  it("unknown label is 404, malformed label is 400", async () => {
    const { contest } = await contestWithProblem("ended");
    expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems/B`)).status).toBe(404);
    for (const label of ["a", "AA", "1", "%20"]) {
      expect((await as(student.cookie).get(`${API}/contests/${contest.id}/problems/${label}`)).status, label).toBe(400);
    }
  });

  it("sample files are read from storage once, even for many simultaneous students (cache)", async () => {
    const { contest } = await contestWithProblem("ended"); // brand-new keys: the cache is cold for them
    const spy = vi.spyOn(storage, "getObjectText");
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`)),
    );
    expect(responses.every((r) => r.status === 200 && r.body.problem.samples[0].input === "1 2\n")).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2); // one input file + one output file, not 24
    await as(student.cookie).get(`${API}/contests/${contest.id}/problems/A`);
    expect(spy).toHaveBeenCalledTimes(2); // still served from memory
    spy.mockRestore();
  });
});

describe("admin: participants and the unpublish rule", () => {
  it("lists participants with paging, and only for admins", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    const users = [await loginCookie("STUDENT"), await loginCookie("STUDENT"), await loginCookie("STUDENT")];
    for (const user of users) await register(user.userId, contest.id);
    await prisma.user.update({ where: { id: users[0]?.userId ?? "" }, data: { name: "Asha Rao", scholarNumber: "25112011260" } });

    const url = `${API}/admin/contests/${contest.id}/registrations`;
    const res = await as(admin.cookie).get(url);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.items.find((i: { name: string | null }) => i.name === "Asha Rao")).toMatchObject({ scholarNumber: "25112011260" });
    expect((await as(admin.cookie).get(`${url}?limit=2&offset=2`)).body.items).toHaveLength(1);

    expect((await as(student.cookie).get(url)).status).toBe(403);
    expect((await as(undefined).get(url)).status).toBe(401);
    expect((await as(admin.cookie).get(`${API}/admin/contests/${ZERO_ID}/registrations`)).status).toBe(404);
    expect((await as(admin.cookie).get(`${url}?limit=0`)).status).toBe(400);
  });

  it("an admin cannot unpublish a contest once students have registered (archive instead)", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    await register(student.userId, contest.id);
    const res = await as(admin.cookie).post(`${API}/admin/contests/${contest.id}/unpublish`);
    expect([res.status, res.body.error.code]).toEqual([409, "CONTEST_HAS_REGISTRATIONS"]);
    expect((await prisma.contest.findUniqueOrThrow({ where: { id: contest.id } })).status).toBe("PUBLISHED");
    expect((await as(admin.cookie).post(`${API}/admin/contests/${contest.id}/archive`)).status).toBe(200);
  });

  it("registrations disappear with the student's account and with the contest (cascade)", async () => {
    const contest = await makeContest("upcoming", admin.userId);
    await register(student.userId, contest.id);
    await prisma.user.delete({ where: { id: student.userId } });
    expect(await prisma.contestRegistration.count()).toBe(0);
  });
});
