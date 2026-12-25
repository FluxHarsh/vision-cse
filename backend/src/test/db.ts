import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { assertTestDatabase } from "./testDatabase.js";

/** Empties every table. Refuses to run unless connected to a *_test database. */
export async function resetDatabase(): Promise<void> {
  assertTestDatabase(env.DATABASE_URL);
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "contest_registrations", "contest_problems", "problem_test_cases", "problems", "contests", "sessions", "users" CASCADE');
}
