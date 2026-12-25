import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../../app.js";
import type { Role } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { attachProblem, loginCookie, makeContest, makePublishedProblem } from "../../test/factories.js";

const ORIGIN = "http://localhost:5173";
const BASE = "/api/v1/arena/admin/contests";
const HOUR = 60 * 60 * 1000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

let admin: { cookie: string; userId: string };

/** Sends a request as the given cookie, with the Origin header browsers would add. */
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

const validBody = () => ({
  title: "Weekly Contest #1",
  description: "## Rules\nBe nice.",
  startsAt: iso(2 * HOUR),
  endsAt: iso(4 * HOUR),
});

beforeEach(async () => {
  await resetDatabase();
  admin = await loginCookie("ADMIN");
});

describe("access control for /admin/*", () => {
  const someId = "00000000-0000-4000-8000-000000000000";
  const routes: [string, string][] = [
    ["post", BASE],
    ["get", BASE],
    ["get", `${BASE}/${someId}`],
    ["patch", `${BASE}/${someId}`],
    ["post", `${BASE}/${someId}/publish`],
    ["post", `${BASE}/${someId}/unpublish`],
    ["post", `${BASE}/${someId}/archive`],
    ["delete", `${BASE}/${someId}`],
    ["get", "/api/v1/arena/admin/route-that-does-not-exist-yet"],
  ];

  async function call(client: ReturnType<typeof as>, method: string, url: string) {
    if (method === "get" || method === "delete") return client[method](url);
    return client[method as "post" | "patch"](url, method === "patch" ? { title: "Valid title" } : {});
  }

  it.each(routes)("%s %s -> 401 without login", async (method, url) => {
    expect((await call(as(undefined), method, url)).status).toBe(401);
  });

  it.each(["STUDENT", "DEVELOPER"] as Role[])("every admin route -> 403 for %s", async (role) => {
    const { cookie } = await loginCookie(role);
    for (const [method, url] of routes) {
      expect((await call(as(cookie), method, url)).status, `${method} ${url}`).toBe(403);
    }
  });
});

describe("POST /admin/contests (create)", () => {
  it("creates a DRAFT with defaults and derived fields", async () => {
    const res = await as(admin.cookie).post(BASE, validBody());
    expect(res.status).toBe(201);
    expect(res.body.contest).toMatchObject({
      title: "Weekly Contest #1",
      status: "DRAFT",
      phase: "draft",
      durationMinutes: 120,
      virtualEnabled: false,
      createdById: admin.userId,
      publishedAt: null,
      scoring: { penaltyPerWrongMinutes: 10, partialScoring: false },
      registration: { state: "not_open", closesAtIsDefault: true },
    });
    expect(res.body.contest.registration.closesAt).toBe(res.body.contest.startsAt); // defaults to the start
  });

  it("stores times with an offset as the correct UTC instant", async () => {
    const res = await as(admin.cookie).post(BASE, { ...validBody(), startsAt: "2030-01-01T18:00:00+05:30", endsAt: "2030-01-01T20:00:00+05:30" });
    expect(res.status).toBe(201);
    expect(res.body.contest.startsAt).toBe("2030-01-01T12:30:00.000Z");
  });

  it.each([
    ["a time with no timezone offset", { startsAt: "2030-01-01T18:00:00" }],
    ["a date-only value", { startsAt: "2030-01-01" }],
    ["end before start", { endsAt: iso(HOUR) }],
    ["a contest shorter than 5 minutes", { endsAt: iso(2 * HOUR + 60_000) }],
    ["a contest longer than 7 days", { endsAt: iso(2 * HOUR + 8 * 24 * HOUR) }],
    ["a too-short title", { title: "ab" }],
    ["a NUL character in the title", { title: "bad\u0000title" }],
    ["a penalty above 120", { penaltyPerWrongMinutes: 121 }],
    ["a fractional penalty", { penaltyPerWrongMinutes: 1.5 }],
    ["registration closing after the contest ends", { registrationClosesAt: iso(5 * HOUR) }],
    ["registration opening after it closes", { registrationOpensAt: iso(3 * HOUR), registrationClosesAt: iso(HOUR) }],
  ])("rejects %s with 400", async (_label, override) => {
    const res = await as(admin.cookie).post(BASE, { ...validBody(), ...override });
    expect(res.status).toBe(400);
    expect(["VALIDATION_ERROR", "INVALID_TIMELINE"]).toContain(res.body.error.code);
    expect(await prisma.contest.count()).toBe(0);
  });

  it("rejects unknown fields (mass assignment) such as status or createdById", async () => {
    for (const extra of [{ status: "PUBLISHED" }, { createdById: "00000000-0000-4000-8000-000000000000" }, { id: "x" }]) {
      const res = await as(admin.cookie).post(BASE, { ...validBody(), ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.contest.count()).toBe(0);
  });

  it("the database itself refuses an impossible time order (CHECK constraint)", async () => {
    await expect(
      prisma.contest.create({ data: { title: "x y z", startsAt: new Date(), endsAt: new Date(Date.now() - 1000), createdById: admin.userId } }),
    ).rejects.toThrow();
  });
});

describe("GET /admin/contests (list, read)", () => {
  it("lists with total, and filters by derived phase", async () => {
    for (const phase of ["draft", "upcoming", "running", "ended", "archived"] as const) {
      await makeContest(phase, admin.userId);
    }
    const all = await as(admin.cookie).get(BASE);
    expect(all.body.total).toBe(5);

    for (const phase of ["draft", "upcoming", "running", "ended", "archived"]) {
      const res = await as(admin.cookie).get(`${BASE}?phase=${phase}`);
      expect(res.body.total, phase).toBe(1);
      expect(res.body.items[0].phase, phase).toBe(phase);
    }
  });

  it("paginates in a stable order", async () => {
    for (let i = 0; i < 5; i++) await makeContest("upcoming", admin.userId, { startsAt: new Date(Date.now() + (i + 2) * HOUR), endsAt: new Date(Date.now() + (i + 3) * HOUR) });
    const page1 = await as(admin.cookie).get(`${BASE}?limit=2&offset=0`);
    const page2 = await as(admin.cookie).get(`${BASE}?limit=2&offset=2`);
    const ids = [...page1.body.items, ...page2.body.items].map((c: { id: string }) => c.id);
    expect(new Set(ids).size).toBe(4); // no overlap between pages
    expect(page1.body.total).toBe(5);
  });

  it.each(["limit=0", "limit=101", "offset=-1", "phase=bogus", "limit=abc"])("rejects bad query %s", async (q) => {
    expect((await as(admin.cookie).get(`${BASE}?${q}`)).status).toBe(400);
  });

  it("returns 404 for an unknown id and 400 for a malformed id", async () => {
    expect((await as(admin.cookie).get(`${BASE}/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
    expect((await as(admin.cookie).get(`${BASE}/not-a-uuid`)).status).toBe(400);
  });
});

describe("PATCH /admin/contests/:id (edit rules by phase)", () => {
  it("a draft: everything is editable, including a start time in the past", async () => {
    const c = await makeContest("draft", admin.userId);
    const res = await as(admin.cookie).patch(`${BASE}/${c.id}`, { title: "New title", partialScoring: true, penaltyPerWrongMinutes: 20 });
    expect(res.status).toBe(200);
    expect(res.body.contest).toMatchObject({ title: "New title", scoring: { partialScoring: true, penaltyPerWrongMinutes: 20 } });
  });

  it("an upcoming published contest: times are editable but must stay in the future", async () => {
    const c = await makeContest("upcoming", admin.userId);
    const ok = await as(admin.cookie).patch(`${BASE}/${c.id}`, { startsAt: iso(3 * HOUR), endsAt: iso(5 * HOUR) });
    expect(ok.status).toBe(200);
    const past = await as(admin.cookie).patch(`${BASE}/${c.id}`, { startsAt: iso(-HOUR), endsAt: iso(5 * HOUR) });
    expect(past.status).toBe(400);
    expect(past.body.error.details[0].path).toBe("startsAt");
  });

  it("a running contest: only title, description, end time, registration close, virtual flag", async () => {
    const c = await makeContest("running", admin.userId);
    const ok = await as(admin.cookie).patch(`${BASE}/${c.id}`, { title: "Renamed live", virtualEnabled: true });
    expect(ok.status).toBe(200);

    for (const forbidden of [{ startsAt: iso(-2 * HOUR) }, { penaltyPerWrongMinutes: 0 }, { partialScoring: true }, { registrationOpensAt: iso(-HOUR) }]) {
      const res = await as(admin.cookie).patch(`${BASE}/${c.id}`, forbidden);
      expect(res.status, JSON.stringify(forbidden)).toBe(409);
      expect(res.body.error.code).toBe("FIELD_NOT_EDITABLE");
      expect(res.body.error.details.phase).toBe("running");
    }
  });

  it("a running contest can be extended but never shortened", async () => {
    const c = await makeContest("running", admin.userId);
    const extend = await as(admin.cookie).patch(`${BASE}/${c.id}`, { endsAt: new Date(c.endsAt.getTime() + HOUR).toISOString() });
    expect(extend.status).toBe(200);
    const shorten = await as(admin.cookie).patch(`${BASE}/${c.id}`, { endsAt: new Date(c.endsAt.getTime() - 1000).toISOString() });
    expect(shorten.status).toBe(400);
    expect(shorten.body.error.code).toBe("INVALID_TIMELINE");
  });

  it("registration can be extended during the contest (up to its end), never shortened", async () => {
    const c = await makeContest("running", admin.userId);
    // The contest started 1h ago and registration (by default) closed then. Reopen it for 30 more minutes.
    const extend = await as(admin.cookie).patch(`${BASE}/${c.id}`, { registrationClosesAt: iso(30 * 60_000) });
    expect(extend.status).toBe(200);
    expect(extend.body.contest.registration).toMatchObject({ closesAtIsDefault: false, state: "open" });
    const beyondEnd = await as(admin.cookie).patch(`${BASE}/${c.id}`, { registrationClosesAt: new Date(c.endsAt.getTime() + 1000).toISOString() });
    expect(beyondEnd.status).toBe(400);
    const shorten = await as(admin.cookie).patch(`${BASE}/${c.id}`, { registrationClosesAt: new Date(c.startsAt.getTime() - HOUR).toISOString() });
    expect(shorten.status).toBe(400);
  });

  it("an ended contest: only title, description and the virtual flag", async () => {
    const c = await makeContest("ended", admin.userId);
    expect((await as(admin.cookie).patch(`${BASE}/${c.id}`, { description: "Editorial added", virtualEnabled: true })).status).toBe(200);
    const res = await as(admin.cookie).patch(`${BASE}/${c.id}`, { endsAt: iso(HOUR) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("FIELD_NOT_EDITABLE");
  });

  it("an archived contest is frozen", async () => {
    const c = await makeContest("archived", admin.userId);
    const res = await as(admin.cookie).patch(`${BASE}/${c.id}`, { title: "Try to rename" });
    expect(res.status).toBe(409);
    expect(res.body.error.details.editable).toEqual([]);
  });

  it.each([
    ["an empty body", {}],
    ["an unknown field", { title: "Valid title", status: "PUBLISHED" }],
    ["publishing through PATCH", { status: "PUBLISHED" }],
    ["a bad value", { title: "x" }],
  ])("rejects %s with 400", async (_label, body) => {
    const c = await makeContest("draft", admin.userId);
    const res = await as(admin.cookie).patch(`${BASE}/${c.id}`, body);
    expect(res.status).toBe(400);
    expect((await prisma.contest.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("DRAFT");
  });

  it("returns 404 for an unknown contest", async () => {
    const res = await as(admin.cookie).patch(`${BASE}/00000000-0000-4000-8000-000000000000`, { title: "Valid title" });
    expect(res.status).toBe(404);
  });
});

describe("lifecycle: publish / unpublish / archive / delete", () => {
  it("publishes a draft with a future start and records publishedAt", async () => {
    const c = await makeContest("draft", admin.userId);
    await attachProblem(c.id, (await makePublishedProblem(admin.userId)).id);
    const res = await as(admin.cookie).post(`${BASE}/${c.id}/publish`);
    expect(res.status).toBe(200);
    expect(res.body.contest).toMatchObject({ status: "PUBLISHED", phase: "upcoming", registration: { state: "open" } });
    expect(res.body.contest.publishedAt).not.toBeNull();
  });

  it("refuses to publish a draft whose start time has passed", async () => {
    const c = await makeContest("draft", admin.userId, { startsAt: new Date(Date.now() - HOUR), endsAt: new Date(Date.now() + HOUR) });
    const res = await as(admin.cookie).post(`${BASE}/${c.id}/publish`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CONTEST_START_IN_PAST");
  });

  it("refuses to publish twice, or to publish a non-draft", async () => {
    for (const phase of ["upcoming", "running", "ended", "archived"] as const) {
      const c = await makeContest(phase, admin.userId);
      expect((await as(admin.cookie).post(`${BASE}/${c.id}/publish`)).status, phase).toBe(409);
    }
  });

  it("unpublishes only an upcoming contest", async () => {
    const upcoming = await makeContest("upcoming", admin.userId);
    const res = await as(admin.cookie).post(`${BASE}/${upcoming.id}/unpublish`);
    expect(res.status).toBe(200);
    expect(res.body.contest).toMatchObject({ status: "DRAFT", publishedAt: null });

    for (const phase of ["draft", "running", "ended", "archived"] as const) {
      const c = await makeContest(phase, admin.userId);
      expect((await as(admin.cookie).post(`${BASE}/${c.id}/unpublish`)).status, phase).toBe(409);
    }
  });

  it("archives an upcoming (cancelled) or ended contest, but never a running or draft one", async () => {
    for (const phase of ["upcoming", "ended"] as const) {
      const c = await makeContest(phase, admin.userId);
      const res = await as(admin.cookie).post(`${BASE}/${c.id}/archive`);
      expect(res.status, phase).toBe(200);
      expect(res.body.contest.status).toBe("ARCHIVED");
    }
    for (const phase of ["running", "draft", "archived"] as const) {
      const c = await makeContest(phase, admin.userId);
      expect((await as(admin.cookie).post(`${BASE}/${c.id}/archive`)).status, phase).toBe(409);
    }
  });

  it("deletes only drafts", async () => {
    const draft = await makeContest("draft", admin.userId);
    expect((await as(admin.cookie).delete(`${BASE}/${draft.id}`)).status).toBe(204);
    expect(await prisma.contest.count()).toBe(0);

    for (const phase of ["upcoming", "running", "ended", "archived"] as const) {
      const c = await makeContest(phase, admin.userId);
      expect((await as(admin.cookie).delete(`${BASE}/${c.id}`)).status, phase).toBe(409);
    }
    expect(await prisma.contest.count()).toBe(4);
  });

  it("returns 404 when the contest does not exist", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    for (const action of ["publish", "unpublish", "archive"]) {
      expect((await as(admin.cookie).post(`${BASE}/${id}/${action}`)).status, action).toBe(404);
    }
    expect((await as(admin.cookie).delete(`${BASE}/${id}`)).status).toBe(404);
  });

  it("two simultaneous publishes: exactly one succeeds (atomic transition)", async () => {
    const c = await makeContest("draft", admin.userId);
    await attachProblem(c.id, (await makePublishedProblem(admin.userId)).id);
    const results = await Promise.all([as(admin.cookie).post(`${BASE}/${c.id}/publish`), as(admin.cookie).post(`${BASE}/${c.id}/publish`)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe("CSRF protection applies to admin writes", () => {
  it("rejects a POST with no Origin header", async () => {
    const res = await request(app).post(BASE).set("Cookie", admin.cookie).send(validBody());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN_ORIGIN");
    expect(await prisma.contest.count()).toBe(0);
  });
});
