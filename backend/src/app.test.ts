import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "./app.js";
import { AppError } from "./lib/errors.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestId } from "./middleware/requestId.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ALLOWED_ORIGIN = "http://localhost:5173"; // the dev default from env.ts

describe("health", () => {
  it("GET /api/v1/arena/health returns 200 { status: 'ok' }", async () => {
    const res = await request(app).get("/api/v1/arena/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("request id", () => {
  it("adds a server-generated X-Request-Id to every response", async () => {
    const res = await request(app).get("/api/v1/arena/health");
    expect(res.headers["x-request-id"]).toMatch(UUID);
  });

  it("ignores a client-supplied X-Request-Id", async () => {
    const res = await request(app).get("/api/v1/arena/health").set("X-Request-Id", "evil-value");
    expect(res.headers["x-request-id"]).not.toBe("evil-value");
    expect(res.headers["x-request-id"]).toMatch(UUID);
  });
});

describe("security headers", () => {
  it("sets helmet headers and hides x-powered-by", async () => {
    const res = await request(app).get("/api/v1/arena/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS", () => {
  it("allows the configured frontend origin and credentials", async () => {
    const res = await request(app).get("/api/v1/arena/health").set("Origin", ALLOWED_ORIGIN);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("sends no CORS headers to an unknown origin", async () => {
    const res = await request(app).get("/api/v1/arena/health").set("Origin", "https://evil.example.com");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a preflight OPTIONS request before routing", async () => {
    const res = await request(app)
      .options("/api/v1/arena/anything")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "POST");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
  });
});

describe("error responses", () => {
  it("returns a JSON 404 in the standard shape for unknown routes", async () => {
    const res = await request(app).get("/api/v1/arena/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body.error).toMatchObject({ code: "NOT_FOUND", message: "Route not found." });
    expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("returns 400 INVALID_JSON for a malformed JSON body (not 500)", async () => {
    const res = await request(app)
      .post("/api/v1/arena/anything")
      .set("Content-Type", "application/json")
      .send('{"broken": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("returns 413 PAYLOAD_TOO_LARGE when the body exceeds 100kb", async () => {
    const res = await request(app)
      .post("/api/v1/arena/anything")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ data: "x".repeat(200 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});

// These tests use a tiny throwaway app so we can force errors that the real app never throws.
describe("errorHandler", () => {
  const probe = express();
  probe.use(requestId);
  probe.get("/app-error", () => {
    throw new AppError(409, "CONFLICT", "Already registered.", { field: "contestId" });
  });
  probe.get("/sync-bug", () => {
    throw new Error("db password is hunter2");
  });
  probe.get("/async-bug", async () => {
    throw new Error("async secret detail");
  });
  probe.use(errorHandler);

  it("turns an AppError into its status, code, message and details", async () => {
    const res = await request(probe).get("/app-error");
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: "CONFLICT",
      message: "Already registered.",
      details: { field: "contestId" },
    });
  });

  it("hides the message and stack of an unexpected error (sync)", async () => {
    const res = await request(probe).get("/sync-bug");
    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: "INTERNAL_ERROR", message: "Something went wrong." });
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
    expect(JSON.stringify(res.body)).not.toContain("at ");
  });

  it("also catches errors thrown inside async handlers (Express 5)", async () => {
    const res = await request(probe).get("/async-bug");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("async secret detail");
  });
});
