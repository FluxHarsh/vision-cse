import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

describe("loadEnv", () => {
  it("applies safe defaults for development", () => {
    const env = loadEnv({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:5173"]);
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

  it("requires CORS_ORIGINS in production (no guessing)", () => {
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/CORS_ORIGINS.*required/);
    const env = loadEnv({ NODE_ENV: "production", CORS_ORIGINS: "https://arena.example.com" });
    expect(env.CORS_ORIGINS).toEqual(["https://arena.example.com"]);
  });

  it("reports ALL problems in one error", () => {
    expect(() => loadEnv({ PORT: "abc", LOG_LEVEL: "loud" })).toThrow(/PORT[\s\S]*LOG_LEVEL/);
  });
});
