import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "./errorHandler.js";
import { createRateLimiter } from "./rateLimit.js";
import { requestId } from "./requestId.js";

describe("createRateLimiter", () => {
  it("allows up to the limit, then answers 429 in the standard error shape", async () => {
    const probe = express();
    probe.use(requestId);
    probe.post("/login", createRateLimiter({ limit: 3, windowMs: 60_000, message: "Slow down." }), (_req, res) => {
      res.json({ ok: true });
    });
    probe.use(errorHandler);

    for (let i = 0; i < 3; i++) {
      expect((await request(probe).post("/login")).status).toBe(200);
    }
    const blocked = await request(probe).post("/login");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({ code: "RATE_LIMITED", message: "Slow down." });
    expect(blocked.headers["ratelimit"] ?? blocked.headers["ratelimit-policy"]).toBeDefined();
  });
});
