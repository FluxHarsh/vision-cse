import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../lib/prisma.js";
import { createSession } from "../modules/auth/session.service.js";
import { resetDatabase } from "../test/db.js";
import { errorHandler } from "./errorHandler.js";
import { requireAuth, requireRole } from "./auth.js";
import { requestId } from "./requestId.js";
import type { Role } from "../generated/prisma/enums.js";

// A tiny app that uses the REAL middleware, standing in for future /arena/admin/* routes.
const probe = express();
probe.use(requestId);
probe.get("/any-user", requireAuth, (_req, res) => void res.json({ ok: true }));
probe.get("/admin-only", ...requireRole("ADMIN"), (_req, res) => void res.json({ ok: true }));
probe.get("/ops", ...requireRole("ADMIN", "DEVELOPER"), (_req, res) => void res.json({ ok: true }));
probe.use(errorHandler);

async function cookieFor(role: Role): Promise<string> {
  const user = await prisma.user.create({ data: { email: `${role.toLowerCase()}@example.com`, role } });
  const { token } = await createSession(user.id, undefined);
  return `arena_session=${token}`;
}

beforeEach(resetDatabase);

describe("route protection matrix", () => {
  it.each([
    ["/any-user", "STUDENT", 200],
    ["/any-user", "ADMIN", 200],
    ["/admin-only", "STUDENT", 403],
    ["/admin-only", "ADMIN", 200],
    ["/admin-only", "DEVELOPER", 403],
    ["/ops", "STUDENT", 403],
    ["/ops", "ADMIN", 200],
    ["/ops", "DEVELOPER", 200],
  ] as const)("%s as %s -> %i", async (path, role, expected) => {
    const res = await request(probe).get(path).set("Cookie", await cookieFor(role));
    expect(res.status).toBe(expected);
  });

  it.each(["/any-user", "/admin-only", "/ops"])("%s without a cookie -> 401 (never 403, never 200)", async (path) => {
    const res = await request(probe).get(path);
    expect(res.status).toBe(401);
  });

  it("a demoted admin loses access on the very next request, with the SAME cookie", async () => {
    const cookie = await cookieFor("ADMIN");
    expect((await request(probe).get("/admin-only").set("Cookie", cookie)).status).toBe(200);
    await prisma.user.updateMany({ data: { role: "STUDENT" } });
    expect((await request(probe).get("/admin-only").set("Cookie", cookie)).status).toBe(403);
  });

  it("a deactivated user is locked out immediately", async () => {
    const cookie = await cookieFor("STUDENT");
    await prisma.user.updateMany({ data: { isActive: false } });
    const res = await request(probe).get("/any-user").set("Cookie", cookie);
    expect(res.status).toBe(401);
  });

  it("clears the stale cookie when the session is invalid", async () => {
    const res = await request(probe).get("/any-user").set("Cookie", "arena_session=stale");
    expect(res.status).toBe(401);
    expect(String(res.headers["set-cookie"])).toMatch(/arena_session=;/);
  });
});
