import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { prisma } from "../../lib/prisma.js";

afterEach(() => vi.restoreAllMocks());

describe("GET /api/v1/arena/ready", () => {
  it("returns 200 when the database answers", async () => {
    const res = await request(app).get("/api/v1/arena/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ready" });
  });

  it("returns 503 when the database is down, and /health still returns 200", async () => {
    vi.spyOn(prisma, "$queryRaw").mockRejectedValueOnce(new Error("connection refused"));
    const ready = await request(app).get("/api/v1/arena/ready");
    expect(ready.status).toBe(503);
    expect(ready.body.error.code).toBe("NOT_READY");
    expect(JSON.stringify(ready.body)).not.toContain("connection refused"); // no internals leaked

    const health = await request(app).get("/api/v1/arena/health");
    expect(health.status).toBe(200);
  });
});
