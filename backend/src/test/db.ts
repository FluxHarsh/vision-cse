import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { assertTestDatabase } from "./testDatabase.js";

/** Empties every table. Refuses to run unless connected to a *_test database. */
export async function resetDatabase(): Promise<void> {
  assertTestDatabase(env.DATABASE_URL);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "integrity_events", "assessment_answers", "assessment_attempts", "assessment_options", "assessment_questions", "assessments", "contest_best_results", "submission_test_results", "submissions", "virtual_sessions", "contest_registrations", "contest_problems", "problem_test_cases", "problems", "contests", "sessions", "users" CASCADE',
  );
}
