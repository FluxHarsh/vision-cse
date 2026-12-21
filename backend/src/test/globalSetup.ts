import { execSync } from "node:child_process";
import { assertTestDatabase, TEST_DATABASE_URL } from "./testDatabase.js";

/** Runs once before all tests: make sure the test database has the latest migrations. */
export default function setup(): void {
  assertTestDatabase(TEST_DATABASE_URL);
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
