/**
 * k6 load test script for Vision CSE Arena backend (Task 17).
 * Usage:
 *   BASE_URL=http://localhost:4000 k6 run load-tests/contest-burst.js
 *
 * Tests health, server-time sync, and optionally leaderboard reads under a 1,000-VU contest surge.
 * Never point this at production without explicit approval.
 */
import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://localhost:4000";
const CONTEST_ID = __ENV.CONTEST_ID || "";
const SESSION_COOKIE = __ENV.SESSION_COOKIE || "";

export const options = {
  stages: [
    { duration: "30s", target: 200 },
    { duration: "1m", target: 1000 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1000"],
  },
};

export default function () {
  const timeRes = http.get(`${BASE_URL}/api/v1/arena/time`);
  check(timeRes, { "time 200": (r) => r.status === 200 });

  const healthRes = http.get(`${BASE_URL}/api/v1/arena/ready`);
  check(healthRes, { "ready 200": (r) => r.status === 200 });

  if (CONTEST_ID && SESSION_COOKIE) {
    const lbRes = http.get(`${BASE_URL}/api/v1/arena/contests/${CONTEST_ID}/leaderboard?limit=50`, {
      headers: { Cookie: SESSION_COOKIE },
    });
    check(lbRes, { "leaderboard 200": (r) => r.status === 200 });
  }

  sleep(2);
}
