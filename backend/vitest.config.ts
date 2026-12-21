import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/testDatabase.js";

export default defineConfig({
  test: {
    globalSetup: ["./src/test/globalSetup.ts"],
    // Tests that touch the database share ONE database, so test files must not run at the same time.
    fileParallelism: false,
    env: {
      LOG_LEVEL: "silent", // keep test output readable
      DATABASE_URL: TEST_DATABASE_URL,
      GOOGLE_CLIENT_ID: "test-client-id.apps.googleusercontent.com",
      LOGIN_RATE_LIMIT_PER_MINUTE: "1000", // the rate limiter has its own dedicated test
    },
  },
});
