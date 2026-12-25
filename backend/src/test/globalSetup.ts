import { execSync } from "node:child_process";
import { assertTestDatabase, TEST_DATABASE_URL } from "./testDatabase.js";
import { prepareTestBucket } from "./testStorage.js";

/** Runs once before all tests: latest migrations on the test database, clean test bucket. */
export default async function setup(): Promise<void> {
  assertTestDatabase(TEST_DATABASE_URL);
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
  await prepareTestBucket();
}
