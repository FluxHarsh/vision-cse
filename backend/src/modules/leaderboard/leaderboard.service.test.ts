import { describe, expect, it } from "vitest";
import { encodeLeaderboardScore } from "./leaderboard.service.js";

describe("encodeLeaderboardScore", () => {
  it("ranks higher points above lower points regardless of penalty", () => {
    expect(encodeLeaderboardScore(200, 500)).toBeGreaterThan(encodeLeaderboardScore(100, 0));
  });

  it("breaks ties by lower penalty", () => {
    expect(encodeLeaderboardScore(200, 15)).toBeGreaterThan(encodeLeaderboardScore(200, 30));
  });

  it("stays within Number.MAX_SAFE_INTEGER", () => {
    expect(Number.isSafeInteger(encodeLeaderboardScore(260_000, 0))).toBe(true);
  });
});
