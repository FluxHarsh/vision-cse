import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/testDatabase.js";
import { TEST_S3 } from "./src/test/testStorage.js";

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
      S3_ENDPOINT: TEST_S3.endpoint,
      S3_BUCKET: TEST_S3.bucket,
      S3_ACCESS_KEY_ID: TEST_S3.accessKeyId,
      S3_SECRET_ACCESS_KEY: TEST_S3.secretAccessKey,
      S3_FORCE_PATH_STYLE: "true",
    },
  },
});
