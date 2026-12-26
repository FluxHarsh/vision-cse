import { describe, expect, it } from "vitest";
import { loadEnv as loadEnvRaw } from "./env.js";

// Every test starts from a valid base (DATABASE_URL is required) and overrides what it is testing.
const BASE = { DATABASE_URL: "postgresql://u:p@localhost:5433/arena" };
const loadEnv = (overrides: Record<string, string> = {}) => loadEnvRaw({ ...BASE, ...overrides });

describe("loadEnv", () => {
  it("applies safe defaults for development", () => {
    const env = loadEnv({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:5173"]);
    expect(env.DB_POOL_MAX).toBe(10);
    expect(env.STUDENT_EMAIL_DOMAIN).toBe("stu.manit.ac.in");
    expect(env.SESSION_TTL_DAYS).toBe(7);
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined(); // optional in development
  });

  it("parses PORT from a string", () => {
    expect(loadEnv({ PORT: "8080" }).PORT).toBe(8080);
  });

  it("parses a comma-separated CORS list and trims spaces", () => {
    const env = loadEnv({ CORS_ORIGINS: "https://a.example.com, https://b.example.com:3000" });
    expect(env.CORS_ORIGINS).toEqual(["https://a.example.com", "https://b.example.com:3000"]);
  });

  it("rejects an invalid PORT", () => {
    expect(() => loadEnv({ PORT: "abc" })).toThrow(/PORT/);
    expect(() => loadEnv({ PORT: "70000" })).toThrow(/PORT/);
    expect(() => loadEnv({ PORT: "0" })).toThrow(/PORT/);
  });

  it("rejects an unknown NODE_ENV and LOG_LEVEL", () => {
    expect(() => loadEnv({ NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
    expect(() => loadEnv({ LOG_LEVEL: "loud" })).toThrow(/LOG_LEVEL/);
  });

  it("rejects wildcard, trailing-slash and path origins", () => {
    expect(() => loadEnv({ CORS_ORIGINS: "*" })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ CORS_ORIGINS: "https://a.example.com/" })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ CORS_ORIGINS: "https://a.example.com/app" })).toThrow(/CORS_ORIGINS/);
  });

  it("requires CORS_ORIGINS and GOOGLE_CLIENT_ID in production (no guessing)", () => {
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/CORS_ORIGINS.*required/);
    expect(() => loadEnv({ NODE_ENV: "production", CORS_ORIGINS: "https://arena.example.com" })).toThrow(
      /GOOGLE_CLIENT_ID.*required/,
    );
    expect(() =>
      loadEnv({ NODE_ENV: "production", CORS_ORIGINS: "https://arena.example.com", GOOGLE_CLIENT_ID: "abc.apps.googleusercontent.com" }),
    ).toThrow(/S3_BUCKET.*required/);
    const env = loadEnv({
      NODE_ENV: "production",
      CORS_ORIGINS: "https://arena.example.com",
      GOOGLE_CLIENT_ID: "abc.apps.googleusercontent.com",
      S3_BUCKET: "arena-testdata",
      S3_ACCESS_KEY_ID: "key",
      S3_SECRET_ACCESS_KEY: "secret",
      REDIS_URL: "redis://localhost:6380",
      JUDGE0_URL: "http://10.0.1.5:2358",
      JUDGE0_WEBHOOK_SECRET: "a-very-long-random-webhook-secret",
    });
    expect(env.CORS_ORIGINS).toEqual(["https://arena.example.com"]);
    expect(() =>
      loadEnv({
        NODE_ENV: "production",
        CORS_ORIGINS: "https://arena.example.com",
        GOOGLE_CLIENT_ID: "abc.apps.googleusercontent.com",
        S3_BUCKET: "arena-testdata",
        S3_ACCESS_KEY_ID: "key",
        S3_SECRET_ACCESS_KEY: "secret",
      }),
    ).toThrow(/REDIS_URL.*required/);
  });

  it("has storage defaults and validates storage settings", () => {
    const env = loadEnv();
    expect(env).toMatchObject({
      S3_REGION: "auto",
      S3_FORCE_PATH_STYLE: false,
      UPLOAD_URL_TTL_SECONDS: 900,
      TESTCASE_MAX_FILE_BYTES: 10 * 1024 * 1024,
      TESTCASE_MAX_PER_PROBLEM: 100,
    });
    expect(loadEnv({ S3_FORCE_PATH_STYLE: "true" }).S3_FORCE_PATH_STYLE).toBe(true);
    expect(() => loadEnv({ S3_FORCE_PATH_STYLE: "yes" })).toThrow(/S3_FORCE_PATH_STYLE/);
    expect(() => loadEnv({ S3_ENDPOINT: "not a url" })).toThrow(/S3_ENDPOINT/);
    expect(() => loadEnv({ UPLOAD_URL_TTL_SECONDS: "5" })).toThrow(/UPLOAD_URL_TTL_SECONDS/);
    expect(() => loadEnv({ TESTCASE_MAX_FILE_BYTES: "10" })).toThrow(/TESTCASE_MAX_FILE_BYTES/);
  });

  it("requires a PostgreSQL DATABASE_URL", () => {
    expect(() => loadEnvRaw({})).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ DATABASE_URL: "mysql://u:p@localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("validates the pool size, session lifetime and student domain", () => {
    expect(() => loadEnv({ DB_POOL_MAX: "0" })).toThrow(/DB_POOL_MAX/);
    expect(() => loadEnv({ DB_POOL_MAX: "500" })).toThrow(/DB_POOL_MAX/);
    expect(() => loadEnv({ SESSION_TTL_DAYS: "0" })).toThrow(/SESSION_TTL_DAYS/);
    expect(() => loadEnv({ STUDENT_EMAIL_DOMAIN: "not a domain" })).toThrow(/STUDENT_EMAIL_DOMAIN/);
    expect(loadEnv({ STUDENT_EMAIL_DOMAIN: "STU.MANIT.AC.IN" }).STUDENT_EMAIL_DOMAIN).toBe("stu.manit.ac.in");
  });

  it("reports ALL problems in one error", () => {
    expect(() => loadEnv({ PORT: "abc", LOG_LEVEL: "loud" })).toThrow(/PORT[\s\S]*LOG_LEVEL/);
  });
});
