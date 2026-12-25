import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { verifyGoogleCredential } from "./google.js";
import type { GoogleIdentity } from "./googleVerifier.js";

// Replace the real Google check with a fake we control. (The real check is tested in googleVerifier.test.ts.)
vi.mock("./google.js", () => ({ verifyGoogleCredential: vi.fn() }));
const fakeGoogle = vi.mocked(verifyGoogleCredential);

const ORIGIN = "http://localhost:5173";
const CREDENTIAL = "x".repeat(40); // passes the length check; the fake ignores its value
const student: GoogleIdentity = {
  sub: "student-sub",
  email: "25112011260@stu.manit.ac.in",
  name: "Student One",
  hd: "stu.manit.ac.in",
};

function loginAs(identity: GoogleIdentity) {
  fakeGoogle.mockResolvedValueOnce(identity);
  return request(app).post("/api/v1/arena/auth/google").set("Origin", ORIGIN).send({ credential: CREDENTIAL });
}

function cookieOf(res: request.Response): string {
  const header = res.headers["set-cookie"];
  const first = Array.isArray(header) ? header[0] : header;
  if (!first) throw new Error("no Set-Cookie header");
  return first;
}

beforeEach(async () => {
  await resetDatabase();
  fakeGoogle.mockReset();
});

describe("POST /auth/google", () => {
  it("logs a student in and sets a hardened session cookie", async () => {
    const res = await loginAs(student);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: student.email, role: "STUDENT", scholarNumber: "25112011260" });

    const cookie = cookieOf(res);
    expect(cookie).toMatch(/^arena_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/arena/);
    expect(cookie).toMatch(/Max-Age=\d+/);
    // The response body must not contain the session token.
    expect(JSON.stringify(res.body)).not.toContain(cookie.split(";")[0]?.split("=")[1] ?? "never");
  });

  it("rejects a credential Google could not verify with a generic 401", async () => {
    fakeGoogle.mockRejectedValueOnce(new AppError(401, "INVALID_CREDENTIAL", "Google sign-in could not be verified."));
    const res = await request(app).post("/api/v1/arena/auth/google").set("Origin", ORIGIN).send({ credential: CREDENTIAL });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIAL");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses a Google account outside the student domain with 403", async () => {
    const res = await loginAs({ sub: "s2", email: "stranger@gmail.com", name: null, hd: null });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_NOT_ALLOWED");
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(await prisma.session.count()).toBe(0);
  });

  it("returns 400 with field details for a missing or malformed body", async () => {
    const res = await request(app).post("/api/v1/arena/auth/google").set("Origin", ORIGIN).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].path).toBe("credential");
    expect(fakeGoogle).not.toHaveBeenCalled();
  });

  it("returns 503 (not a crash) when Google sign-in is not configured", async () => {
    fakeGoogle.mockRejectedValueOnce(
      new AppError(503, "GOOGLE_LOGIN_NOT_CONFIGURED", "Google sign-in is not configured on this server."),
    );
    const res = await request(app).post("/api/v1/arena/auth/google").set("Origin", ORIGIN).send({ credential: CREDENTIAL });
    expect(res.status).toBe(503);
  });

  it("refuses a disabled account", async () => {
    await loginAs(student);
    await prisma.user.updateMany({ data: { isActive: false } });
    const res = await loginAs(student);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_DISABLED");
  });
});

describe("CSRF origin check", () => {
  it("rejects a state-changing request from an unknown origin", async () => {
    const res = await request(app)
      .post("/api/v1/arena/auth/google")
      .set("Origin", "https://evil.example.com")
      .send({ credential: CREDENTIAL });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN_ORIGIN");
    expect(fakeGoogle).not.toHaveBeenCalled();
  });

  it("rejects a state-changing request with no Origin header", async () => {
    const res = await request(app).post("/api/v1/arena/auth/logout");
    expect(res.status).toBe(403);
  });

  it("does not apply to safe GET requests", async () => {
    const res = await request(app).get("/api/v1/arena/health");
    expect(res.status).toBe(200);
  });
});

describe("session lifecycle", () => {
  it("GET /auth/me works with the cookie and returns 401 without it", async () => {
    const login = await loginAs(student);
    const me = await request(app).get("/api/v1/arena/auth/me").set("Cookie", cookieOf(login));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(student.email);

    const anonymous = await request(app).get("/api/v1/arena/auth/me");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("logout revokes the session on the server: the old cookie stops working", async () => {
    const login = await loginAs(student);
    const cookie = cookieOf(login);

    const logout = await request(app).post("/api/v1/arena/auth/logout").set("Origin", ORIGIN).set("Cookie", cookie);
    expect(logout.status).toBe(204);

    const replay = await request(app).get("/api/v1/arena/auth/me").set("Cookie", cookie);
    expect(replay.status).toBe(401);
  });

  it("logout without any cookie still succeeds (idempotent)", async () => {
    const res = await request(app).post("/api/v1/arena/auth/logout").set("Origin", ORIGIN);
    expect(res.status).toBe(204);
  });

  it("a garbage cookie value is simply unauthenticated", async () => {
    const res = await request(app).get("/api/v1/arena/auth/me").set("Cookie", "arena_session=garbage");
    expect(res.status).toBe(401);
  });
});
